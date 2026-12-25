// GitHub 요청. 오류에는 GitHub의 원래 응답이나 토큰을 담지 않는다.

import { PostError, addSlug, buildPost, parseIndex } from './post.mjs';

const TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 3;

export class GitHubError extends Error {
  // status가 null이면 응답을 받지 못했거나 읽을 수 없었다는 뜻이다.
  constructor(status = null) {
    super(`GitHub 요청 실패 (${status ?? '응답 없음'})`);
    this.name = 'GitHubError';
    this.status = status;
  }
}

async function send(fetch, url, { method = 'GET', headers = {}, body } = {}, read = 'json') {
  let response;
  let result;
  try {
    response = await fetch(url, {
      method,
      headers: { 'User-Agent': 'my-blog-write', ...headers },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok && response.status !== 204) result = await response[read]();
  } catch {
    throw new GitHubError();
  }
  if (!response.ok) throw new GitHubError(response.status);
  return result;
}

const API_HEADERS = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' };

// 로그인

export function authorizeUrl({ config, clientId, redirectUri, state, challenge }) {
  const url = new URL(config.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return url.href;
}

export async function exchangeCode({ fetch, config, clientId, clientSecret, redirectUri, code, verifier }) {
  const result = await send(fetch, config.tokenUrl, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
      repository_id: String(config.repoId),
    }),
  });
  // GitHub는 코드가 틀려도 200으로 답하고 본문에 error를 넣는다.
  if (typeof result?.access_token !== 'string' || !result.access_token) throw new GitHubError();
  return { token: result.access_token, expiresIn: result.expires_in };
}

export async function getUserId({ fetch, config, token }) {
  const user = await send(fetch, `${config.apiUrl}/user`, {
    headers: { ...API_HEADERS, Authorization: `Bearer ${token}` },
  });
  return user?.id;
}

export async function revokeToken({ fetch, config, clientId, clientSecret, token }) {
  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  try {
    await send(fetch, `${config.apiUrl}/applications/${encodeURIComponent(clientId)}/token`, {
      method: 'DELETE',
      headers: { ...API_HEADERS, Authorization: `Basic ${credentials}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ access_token: token }),
    });
    return true;
  } catch {
    return false;
  }
}

// 글 올리기

export function createApi({ fetch, config, token }) {
  const request = (method, path, body, accept = API_HEADERS.Accept, read = 'json') =>
    send(fetch, `${config.apiUrl}/repos/${config.repo}/${path}`, {
      method,
      headers: {
        ...API_HEADERS,
        Accept: accept,
        Authorization: `Bearer ${token}`,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    }, read);

  return {
    branch: config.branch,
    author: config.author,
    request,
    readFile: (path, commit) =>
      request('GET', `contents/${path}?ref=${commit}`, undefined, 'application/vnd.github.raw+json', 'text'),
  };
}

async function isSamePost(api, path, commit, content) {
  try {
    return (await api.readFile(path, commit)) === content;
  } catch (error) {
    if (error.status === 404) return false;
    throw error;
  }
}

// 새 글과 목록을 한 커밋에 담는다. 같은 글을 다시 보내면 새로 올리지 않고 성공으로 끝낸다.
export async function publishPost({ api, slug, title, body }) {
  const path = `posts/${slug}.md`;
  const content = buildPost({ slug, title, body });

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const parent = (await api.request('GET', `git/ref/heads/${api.branch}`)).object.sha;
    const baseTree = (await api.request('GET', `git/commits/${parent}`)).tree.sha;
    const indexText = await api.readFile('posts/index.json', parent);

    if (parseIndex(indexText).includes(slug)) {
      if (await isSamePost(api, path, parent, content)) return;
      throw new PostError('slug_taken');
    }

    const file = { mode: '100644', type: 'blob' };
    const tree = await api.request('POST', 'git/trees', {
      base_tree: baseTree,
      tree: [
        { ...file, path, content },
        { ...file, path: 'posts/index.json', content: addSlug(indexText, slug) },
      ],
    });
    const commit = await api.request('POST', 'git/commits', {
      message: `글 추가: ${slug}`,
      tree: tree.sha,
      parents: [parent],
      author: api.author,
      committer: api.author,
    });

    try {
      await api.request('PATCH', `git/refs/heads/${api.branch}`, { sha: commit.sha, force: false });
      return;
    } catch (error) {
      // 그 사이 다른 커밋이 생겼다. 최신 상태에서 다시 만든다.
      if (error.status !== 409 && error.status !== 422) throw error;
    }
  }
  throw new PostError('conflict');
}
