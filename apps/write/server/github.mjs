// GitHub 요청. 오류에는 GitHub의 원래 응답이나 토큰을 담지 않는다.

import { createHash } from 'node:crypto';
import { PostError, addSlug, buildPost, editPost, parseIndex, removeSlug, splitPost } from './post.mjs';

const TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 3;
const LIST_BATCH = 20; // GitHub는 동시 요청을 100개까지 받는다.
const INDEX_PATH = 'posts/index.json';
const FILE = { mode: '100644', type: 'blob' };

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

// 글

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

const postPath = (slug) => `posts/${slug}.md`;
const versionOf = (text) => createHash('sha256').update(text).digest('hex');
const readLatestCommit = async (api) => (await api.request('GET', `git/ref/heads/${api.branch}`)).object.sha;

// 커밋은 이미 읽었으므로 여기서 난 404는 권한 문제가 아니라 파일이 없다는 뜻이다. 없으면 null을 돌려준다.
async function readPostFile(api, slug, commit) {
  try {
    return await api.readFile(postPath(slug), commit);
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

// decide(parent)가 돌려준 트리 항목을 한 커밋으로 올리고 true, null이면 커밋하지 않고 false를 돌려준다.
async function commitChanges({ api, message, decide }) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const parent = await readLatestCommit(api);
    const baseTree = (await api.request('GET', `git/commits/${parent}`)).tree.sha;
    const changes = await decide(parent);
    if (changes === null) return false;

    const tree = await api.request('POST', 'git/trees', { base_tree: baseTree, tree: changes });
    const commit = await api.request('POST', 'git/commits', {
      message,
      tree: tree.sha,
      parents: [parent],
      author: api.author,
      committer: api.author,
    });

    try {
      await api.request('PATCH', `git/refs/heads/${api.branch}`, { sha: commit.sha, force: false });
      return true;
    } catch (error) {
      // 그 사이 다른 커밋이 생겼다. 최신 상태에서 다시 만든다.
      if (error.status !== 409 && error.status !== 422) throw error;
    }
  }
  throw new PostError('conflict');
}

// 새 글과 목록을 한 커밋에 담는다. 같은 글을 다시 보내면 새로 올리지 않고 성공으로 끝낸다.
export async function publishPost({ api, slug, title, body }) {
  const content = buildPost({ slug, title, body });
  await commitChanges({
    api,
    message: `글 추가: ${slug}`,
    async decide(parent) {
      const indexText = await api.readFile(INDEX_PATH, parent);
      if (parseIndex(indexText).includes(slug)) {
        if ((await readPostFile(api, slug, parent)) === content) return null;
        throw new PostError('slug_taken');
      }
      return [
        { ...FILE, path: postPath(slug), content },
        { ...FILE, path: INDEX_PATH, content: addSlug(indexText, slug) },
      ];
    },
  });
}

function headOf(text) {
  try {
    return splitPost(text).head;
  } catch {
    return null;
  }
}

// 파일이 없거나 형식이 틀린 글은 head가 null이다.
export async function listPosts({ api }) {
  const commit = await readLatestCommit(api);
  const slugs = parseIndex(await api.readFile(INDEX_PATH, commit));
  const posts = [];
  for (let start = 0; start < slugs.length; start += LIST_BATCH) {
    posts.push(...await Promise.all(slugs.slice(start, start + LIST_BATCH).map(async (slug) => {
      const text = await readPostFile(api, slug, commit);
      return { slug, head: text === null ? null : headOf(text) };
    })));
  }
  return posts;
}

export async function readPost({ api, slug }) {
  const text = await readPostFile(api, slug, await readLatestCommit(api));
  if (text === null) throw new PostError('gone');
  return { slug, text, version: versionOf(text) };
}

export function updatePost({ api, slug, version, title, body }) {
  return commitChanges({
    api,
    message: `글 수정: ${slug}`,
    async decide(parent) {
      const text = await readPostFile(api, slug, parent);
      if (text === null) throw new PostError('gone');
      const content = editPost(text, { title, body });
      // 버전보다 먼저 확인해야, 응답을 잃은 뒤 같은 내용을 다시 보냈을 때 성공으로 끝난다.
      if (content === null) return null;
      if (versionOf(text) !== version) throw new PostError('changed');
      return [{ ...FILE, path: postPath(slug), content }];
    },
  });
}

export function removePost({ api, slug, version }) {
  return commitChanges({
    api,
    message: `글 삭제: ${slug}`,
    async decide(parent) {
      const text = await readPostFile(api, slug, parent);
      const indexText = await api.readFile(INDEX_PATH, parent);
      const isListed = parseIndex(indexText).includes(slug);
      if (text === null && !isListed) return null;
      if (text !== null && versionOf(text) !== version) throw new PostError('changed');
      // 없는 파일을 지우려고 하면 GitHub가 오류를 내므로 있는 것만 담는다.
      return [
        ...(text === null ? [] : [{ ...FILE, path: postPath(slug), sha: null }]),
        ...(isListed ? [{ ...FILE, path: INDEX_PATH, content: removeSlug(indexText, slug) }] : []),
      ];
    },
  });
}
