// 확인용 로컬 서버: node apps/write/dev/server.mjs [포트]
// 로그인과 글 올리기, 고치기, 지우기를 메모리의 가짜 GitHub로 처리한다. 실제 GitHub나 Vercel에는 아무 요청도 보내지 않는다.

import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { CONFIG, createHandlers } from '../server/handlers.mjs';
import { removeSlug } from '../server/post.mjs';

const ROOT = new URL('../../../', import.meta.url);
const PUBLISH_DELAY_MS = 8000; // 올린 글이 블로그에 늦게 나타나는 것을 흉내 낸다.
const OTHER_USER_ID = 1;
const CHANGING_PATHS = ['/api/write/publish', '/api/write/update', '/api/write/remove'];

// 고른 상황은 한 번 일어나면 '정상'으로 돌아간다. 충돌(계속)만 바꿀 때까지 이어진다.
const SCENARIOS = {
  normal: '정상',
  unauthorized: 'GitHub가 401로 답함 (로그인 만료)',
  forbidden: 'GitHub가 403으로 답함 (권한 없음)',
  conflict: '충돌 한 번 (다른 커밋이 먼저 올라감)',
  'conflict-always': '충돌 계속',
  'github-lost': '반영됐지만 GitHub의 응답이 끊김',
  'browser-lost': '반영됐지만 브라우저가 받을 응답이 끊김',
  'revoke-fails': '로그아웃할 때 토큰 폐기 실패',
};

export function createFakeGitHub({ files, config, clientId, clientSecret, now = Date.now }) {
  const commits = new Map();
  const trees = new Map(); // sha → Map(경로 → 내용)
  const codes = new Map();
  const tokens = new Map(); // 토큰 → 사용자 번호
  const heads = []; // main이 가리킨 커밋의 기록 { sha, at }
  let scenario = 'normal';

  const makeSha = () => createHash('sha1').update(randomUUID()).digest('hex');
  const head = () => heads.at(-1).sha;
  const store = (map, value) => {
    const sha = makeSha();
    map.set(sha, value);
    return sha;
  };
  const filesAt = (commit) => trees.get(commits.get(commit).tree);
  const setHead = (sha) => heads.push({ sha, at: now() });
  const take = (name) => {
    if (scenario !== name) return false;
    scenario = 'normal';
    return true;
  };

  // 내용이 null인 파일은 지운다.
  function applyChanges(files, changes) {
    const result = new Map(files);
    for (const [path, content] of changes) {
      if (content === null) result.delete(path);
      else result.set(path, content);
    }
    return result;
  }

  function commitFiles(message, changes) {
    const tree = store(trees, applyChanges(heads.length ? filesAt(head()) : [], Object.entries(changes)));
    const author = { name: 'other', email: 'other@example.com' };
    setHead(store(commits, { message, tree, parents: heads.length ? [head()] : [], author, committer: author }));
  }

  function isAncestor(ancestor, sha) {
    const queue = [sha];
    while (queue.length) {
      const current = queue.pop();
      if (current === ancestor) return true;
      queue.push(...(commits.get(current)?.parents ?? []));
    }
    return false;
  }

  const reply = (status, data = {}) => Response.json(data, { status });

  function exchange(form) {
    const issued = codes.get(form.get('code'));
    codes.delete(form.get('code'));
    const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
    const valid = issued
      && form.get('client_id') === clientId
      && form.get('client_secret') === clientSecret
      && form.get('redirect_uri') === issued.redirectUri
      && form.get('repository_id') === String(config.repoId)
      && challenge === issued.challenge;
    if (!valid) return reply(200, { error: 'bad_verification_code' });
    const token = `fake-token-${randomUUID()}`;
    tokens.set(token, issued.userId);
    return reply(200, { access_token: token, expires_in: 28800, token_type: 'bearer', scope: '' });
  }

  function updateRef({ sha, force }) {
    if (scenario === 'conflict-always' || take('conflict')) {
      commitFiles('다른 곳에서 만든 커밋', { [`other/${makeSha()}.txt`]: '다른 변경' });
    }
    if (force !== false || !commits.has(sha)) return reply(422);
    if (!isAncestor(head(), sha)) return reply(422, { message: 'Update is not a fast forward' });
    setHead(sha);
    if (take('github-lost')) throw new TypeError('fetch failed');
    return reply(200, { object: { sha } });
  }

  function repository(method, path, query, body, raw) {
    if (take('unauthorized')) return reply(401);
    if (take('forbidden')) return reply(403);
    if (method === 'GET' && path === `git/ref/heads/${config.branch}`) return reply(200, { object: { sha: head() } });
    if (method === 'GET' && path.startsWith('git/commits/')) {
      const commit = commits.get(path.slice('git/commits/'.length));
      return commit ? reply(200, { tree: { sha: commit.tree } }) : reply(404);
    }
    if (method === 'GET' && path.startsWith('contents/')) {
      const content = filesAt(query.get('ref'))?.get(path.slice('contents/'.length));
      return content === undefined || !raw ? reply(404) : new Response(content);
    }
    if (method === 'POST' && path === 'git/trees') {
      const base = trees.get(body.base_tree);
      const isDeleted = (item) => item.sha === null;
      if (!base || body.tree.some((item) => isDeleted(item) && !base.has(item.path))) return reply(422);
      const changes = body.tree.map((item) => [item.path, isDeleted(item) ? null : item.content]);
      return reply(201, { sha: store(trees, applyChanges(base, changes)) });
    }
    if (method === 'POST' && path === 'git/commits') return reply(201, { sha: store(commits, body) });
    if (method === 'PATCH' && path === `git/refs/heads/${config.branch}`) return updateRef(body);
    return reply(404);
  }

  // 전역 fetch 대신 넣는 함수
  async function fakeFetch(address, { method = 'GET', headers = {}, body } = {}) {
    const url = new URL(address);
    if (url.href === config.tokenUrl && method === 'POST') return exchange(new URLSearchParams(body));
    if (url.origin !== new URL(config.apiUrl).origin) throw new TypeError(`예상하지 못한 주소: ${url.origin}`);

    const input = body ? JSON.parse(body) : undefined;
    const authorization = headers.Authorization ?? '';
    if (url.pathname === `/applications/${clientId}/token` && method === 'DELETE') {
      if (take('revoke-fails')) return reply(500);
      if (authorization !== `Basic ${btoa(`${clientId}:${clientSecret}`)}`) return reply(401);
      return tokens.delete(input.access_token) ? new Response(null, { status: 204 }) : reply(404);
    }
    const userId = tokens.get(authorization.replace('Bearer ', ''));
    if (userId === undefined) return reply(401);
    if (url.pathname === '/user') return reply(200, { id: userId });
    const prefix = `/repos/${config.repo}/`;
    if (!url.pathname.startsWith(prefix)) return reply(404);
    if (method !== 'GET' && userId !== config.ownerId) return reply(403);
    const raw = headers.Accept === 'application/vnd.github.raw+json';
    return repository(method, url.pathname.slice(prefix.length), url.searchParams, input, raw);
  }

  commitFiles('처음 상태', files);

  return {
    fetch: fakeFetch,
    tokens,
    take,
    commitFiles,
    // 허용을 누른 것처럼 코드를 만든다.
    grant(authorizeQuery, userId) {
      const code = `fake-code-${randomUUID()}`;
      codes.set(code, {
        userId,
        redirectUri: authorizeQuery.get('redirect_uri'),
        challenge: authorizeQuery.get('code_challenge'),
      });
      return code;
    },
    get scenario() { return scenario; },
    set scenario(name) { scenario = name; },
    // main의 커밋을 새것부터 { sha, message, author, committer, parents, files, changed }로 돌려준다.
    history() {
      return heads.map(({ sha }) => {
        const { message, author, committer, parents } = commits.get(sha);
        const current = filesAt(sha);
        const before = parents.length ? filesAt(parents[0]) : new Map();
        const paths = new Set([...before.keys(), ...current.keys()]);
        const changed = [...paths].filter((path) => before.get(path) !== current.get(path));
        return { sha, message, author, committer, parents, files: current, changed };
      }).reverse();
    },
    // delayMs 전에 main이 가리키던 파일들
    filesBefore: (delayMs) => filesAt((heads.findLast(({ at }) => at <= now() - delayMs) ?? heads[0]).sha),
  };
}

// 아래는 브라우저로 볼 때만 쓰는 부분이다.

const TYPES = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.md': 'text/markdown',
};

const escapeHtml = (text) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const page = (title, content) => new Response(`<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><link rel="icon" href="/images/favicon.svg"><link rel="stylesheet" href="/css/style.css"></head>
<body><h1>${title}</h1>${content}</body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

function authorizePage(github, config, query) {
  const link = (label, answer) => {
    const url = new URL(query.get('redirect_uri'));
    url.search = new URLSearchParams({ ...answer, state: query.get('state') ?? '' });
    return `<p><a href="${escapeHtml(url.href)}">${label}</a></p>`;
  };
  return page('가짜 GitHub 로그인', [
    link('주인으로 허용', { code: github.grant(query, config.ownerId) }),
    link('다른 사용자로 허용', { code: github.grant(query, OTHER_USER_ID) }),
    link('취소', { error: 'access_denied' }),
  ].join(''));
}

// 글을 연 뒤 다른 기기나 PC에서 그 글을 바꾼 상황을 만든다.
function changeElsewhere(github, action, path) {
  const [{ files }, ...before] = github.history();
  if (!files.has(path)) return;
  if (action === 'edit') {
    github.commitFiles('다른 곳에서 고침', { [path]: `${files.get(path)}\n다른 곳에서 고친 문장 ${before.length}\n` });
  }
  if (action === 'remove') {
    const slug = path.slice('posts/'.length, -'.md'.length);
    const index = removeSlug(files.get('posts/index.json'), slug);
    github.commitFiles('다른 곳에서 지움', { [path]: null, 'posts/index.json': index });
  }
}

function controlPage(github) {
  const buttons = Object.entries(SCENARIOS).map(([name, label]) =>
    `<p><button name="scenario" value="${name}">${label}</button>${github.scenario === name ? ' ← 지금' : ''}</p>`);
  const commits = github.history().map(({ message, author, changed }) =>
    `<li>${escapeHtml(`${message} / ${author.name} <${author.email}> / 바뀐 파일: ${changed.join(', ')}`)}</li>`);
  const options = [...github.history()[0].files.keys()].filter((path) => path.endsWith('.md'))
    .map((path) => `<option>${escapeHtml(path)}</option>`);
  return page('가짜 GitHub', `<p><a href="/apps/write/">글쓰기 페이지</a></p>
<h2>다음에 일어날 일</h2><form method="post" action="/fake-github/">${buttons.join('')}</form>
<h2>다른 곳에서 바꾸기</h2><form method="post" action="/fake-github/">
<p><select name="path" aria-label="글">${options.join('')}</select></p>
<p><button name="action" value="edit">다른 곳에서 고치기</button> <button name="action" value="remove">다른 곳에서 지우기</button></p></form>
<h2>커밋</h2><ol reversed>${commits.join('')}</ol>`);
}

async function serveFile(github, pathname) {
  const path = decodeURIComponent(pathname).slice(1).replace(/(^|\/)$/, '$1index.html');
  if (path.split(/[/\\]/).some((part) => part.startsWith('.'))) return new Response('', { status: 404 });
  const headers = { 'Content-Type': `${TYPES[extname(path)] ?? 'application/octet-stream'}; charset=utf-8` };
  if (path.startsWith('posts/')) {
    const content = github.filesBefore(PUBLISH_DELAY_MS).get(path);
    return new Response(content ?? '', { status: content === undefined ? 404 : 200, headers });
  }
  try {
    return new Response(await readFile(new URL(encodeURI(path), ROOT)), { headers });
  } catch {
    return new Response('', { status: 404 });
  }
}

async function start(port) {
  const origin = `http://localhost:${port}`;
  const config = { ...CONFIG, origin, authorizeUrl: `${origin}/fake-github/authorize` };
  const app = { clientId: 'local-client-id', clientSecret: 'local-client-secret' };
  const names = (await readdir(new URL('posts/', ROOT))).map((name) => `posts/${name}`);
  const files = Object.fromEntries(await Promise.all(
    names.map(async (name) => [name, await readFile(new URL(name, ROOT), 'utf8')]),
  ));
  const github = createFakeGitHub({ files, config, ...app });
  const handlers = createHandlers({
    env: { GITHUB_CLIENT_ID: app.clientId, GITHUB_CLIENT_SECRET: app.clientSecret },
    fetch: github.fetch,
    config,
  });

  async function handle(request) {
    const { pathname, searchParams } = new URL(request.url);
    const name = pathname.match(/^\/api\/write\/(\w+)$/)?.[1];
    if (name && Object.hasOwn(handlers, name)) return handlers[name](request);
    if (pathname === '/fake-github/authorize') return authorizePage(github, config, searchParams);
    if (pathname === '/fake-github/') {
      if (request.method === 'POST') {
        const form = new URLSearchParams(await request.text());
        if (Object.hasOwn(SCENARIOS, form.get('scenario'))) github.scenario = form.get('scenario');
        changeElsewhere(github, form.get('action'), form.get('path'));
      }
      return controlPage(github);
    }
    return serveFile(github, pathname);
  }

  createServer(async (incoming, outgoing) => {
    try {
      const { method, headers } = incoming;
      const body = method === 'GET' || method === 'HEAD' ? undefined : incoming;
      const response = await handle(new Request(new URL(incoming.url, origin), { method, headers, body, duplex: 'half' }));
      if (CHANGING_PATHS.includes(incoming.url) && github.take('browser-lost')) {
        // 아무것도 보내지 않고 끊으면 브라우저가 스스로 다시 요청해 버린다.
        outgoing.writeHead(200, { 'Content-Length': 100 });
        outgoing.write('{', () => outgoing.destroy());
        return;
      }
      outgoing.statusCode = response.status;
      for (const [key, value] of response.headers) if (key !== 'set-cookie') outgoing.setHeader(key, value);
      const cookies = response.headers.getSetCookie();
      if (cookies.length) outgoing.setHeader('Set-Cookie', cookies);
      if (!response.headers.has('Cache-Control')) outgoing.setHeader('Cache-Control', 'no-store');
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error(error);
      outgoing.writeHead(500).end();
    }
  }).listen(port, '127.0.0.1', () => {
    console.log(`글쓰기 페이지: ${origin}/apps/write/`);
    console.log(`상황 고르기와 커밋 보기: ${origin}/fake-github/`);
  });
}

if (import.meta.main) await start(Number(process.argv[2] ?? 8787));
