import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGitHub } from '../dev/server.mjs';
import { CONFIG, createHandlers } from './handlers.mjs';
import { seal } from './session.mjs';

const { origin } = CONFIG;
const SECRET = 'test-secret';
const LOGIN = '__Host-write-login';
const SESSION = '__Host-write-session';
const START = Date.UTC(2026, 11, 25, 5, 30);
const post = { slug: '2026-12-25-143012', title: '제목', body: '본문' };
const oldText = '---\ntitle: 옛글\ndate: 2026-12-14\n---\n\n본문\n';

// 브라우저처럼 쿠키를 모아 두었다가 함께 보낸다.
function setUp({ env = { GITHUB_CLIENT_ID: 'test-client', GITHUB_CLIENT_SECRET: SECRET }, wrap = (fetch) => fetch } = {}) {
  let time = START;
  const files = { 'posts/index.json': '["old"]', 'posts/old.md': '옛글' };
  const github = createFakeGitHub({ files, config: CONFIG, clientId: 'test-client', clientSecret: SECRET });
  const handlers = createHandlers({ env, fetch: wrap(github.fetch), now: () => time });
  const cookies = new Map();

  async function call(name, { method = 'GET', query = '', body, headers = { Origin: origin } } = {}) {
    const cookie = [...cookies].map(([key, value]) => `${key}=${value}`).join('; ');
    const response = await handlers[name](new Request(`${origin}/api/write/${name}${query}`, {
      method, body, headers: { ...headers, ...(cookie && { Cookie: cookie }) },
    }));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    for (const line of response.headers.getSetCookie()) {
      const [, key, value] = line.match(/^([^=]+)=([^;]*)/);
      if (line.includes('Max-Age=0')) cookies.delete(key);
      else cookies.set(key, value);
    }
    return response;
  }

  async function startLogin() {
    const response = await call('login');
    return { response, query: new URL(response.headers.get('location')).searchParams };
  }
  async function logIn(userId = CONFIG.ownerId) {
    const { query } = await startLogin();
    return call('callback', { query: `?code=${github.grant(query, userId)}&state=${query.get('state')}` });
  }
  const publish = (input = post, options = {}) =>
    call('publish', { method: 'POST', body: typeof input === 'string' ? input : JSON.stringify(input), ...options });
  return { github, cookies, call, startLogin, logIn, publish, wait: (ms) => { time += ms; } };
}

async function expectError(response, status, error) {
  assert.deepEqual([response.status, await response.json()], [status, { error }]);
}

test('login: state와 PKCE를 넣어 GitHub로 보낸다', async () => {
  const { response, query } = await setUp().startLogin();
  assert.equal(response.status, 302);
  assert.ok(response.headers.get('location').startsWith('https://github.com/login/oauth/authorize?'));
  assert.equal(query.get('client_id'), 'test-client');
  assert.equal(query.get('redirect_uri'), 'https://jhri-blog.vercel.app/api/write/callback');
  assert.equal(query.get('code_challenge_method'), 'S256');
  assert.match(query.get('code_challenge'), /^[\w-]{43}$/);
  assert.match(query.get('state'), /^[\w-]{43}$/);
  const [cookie, ...rest] = response.headers.getSetCookie();
  assert.equal(rest.length, 0);
  assert.match(cookie, /^__Host-write-login=[\w-]+; Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/);
});

test('callback: 주인이면 로그인 쿠키를 지우고 세션 쿠키를 넣는다', async () => {
  const { logIn, call, cookies, github } = setUp();
  const response = await logIn();
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/apps/write/');
  const [cleared, session] = response.headers.getSetCookie();
  assert.equal(cleared, '__Host-write-login=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax');
  assert.match(session, /^__Host-write-session=[\w-]+; Path=\/; Max-Age=28500; HttpOnly; Secure; SameSite=Strict$/);
  assert.deepEqual([...cookies.keys()], [SESSION]);
  const [token] = github.tokens.keys();
  const status = await call('session');
  const text = await status.text();
  assert.deepEqual(JSON.parse(text), { loggedIn: true, expiresAt: START + 28500 * 1000 });
  assert.ok(!text.includes(token) && !session.includes(token));
});

test('callback: 주인이 아니면 토큰을 폐기한다', async () => {
  const { logIn, cookies, github } = setUp();
  const response = await logIn(1);
  assert.equal(response.headers.get('location'), '/apps/write/#login=not-owner');
  assert.deepEqual([cookies.size, github.tokens.size], [0, 0]);
});

test('callback: 취소, 틀린 state, 없는 코드, 만료된 로그인', async () => {
  const expectReason = (response, reason) => {
    assert.equal(response.headers.get('location'), `/apps/write/#login=${reason}`);
    assert.equal(response.headers.getSetCookie().length, 1);
    assert.match(response.headers.getSetCookie()[0], /^__Host-write-login=; .*Max-Age=0/);
  };
  const attempt = async (makeQuery, { wait = 0, change = () => {} } = {}) => {
    const app = setUp();
    const { query } = await app.startLogin();
    app.wait(wait);
    change(app.cookies);
    const code = app.github.grant(query, CONFIG.ownerId);
    return app.call('callback', { query: makeQuery(query.get('state'), code) });
  };
  expectReason(await attempt((state) => `?error=access_denied&state=${state}`), 'denied');
  expectReason(await attempt((state) => `?error=redirect_uri_mismatch&state=${state}`), 'failed');
  expectReason(await attempt((state) => `?state=${state}`), 'failed');
  expectReason(await attempt((state) => `?code=wrong&state=${state}`), 'failed');
  expectReason(await attempt((state, code) => `?code=${code}`), 'failed');
  expectReason(await attempt((state, code) => `?code=${code}&state=wrong`), 'failed');
  const valid = (state, code) => `?code=${code}&state=${state}`;
  expectReason(await attempt(valid, { wait: 600_000 }), 'failed');
  expectReason(await attempt(valid, { change: (cookies) => cookies.clear() }), 'failed');
  expectReason(await attempt(valid, { change: (cookies) => cookies.set(LOGIN, 'abc') }), 'failed');
});

test('callback: 다른 로그인의 state와 코드를 섞을 수 없다', async () => {
  const { startLogin, call, github } = setUp();
  const first = await startLogin();
  const code = github.grant(first.query, CONFIG.ownerId);
  const second = await startLogin();
  const response = await call('callback', { query: `?code=${code}&state=${second.query.get('state')}` });
  assert.equal(response.headers.get('location'), '/apps/write/#login=failed', 'PKCE 값이 다르다');
});

test('callback: 토큰을 받은 뒤 실패하면 폐기한다', async () => {
  const changeToken = (change) => (fetch) => async (url, init) => {
    if (url.endsWith('/user') && change === 'user') return new Response('', { status: 500 });
    const response = await fetch(url, init);
    if (url !== CONFIG.tokenUrl || change === 'user') return response;
    return Response.json({ ...(await response.json()), expires_in: change });
  };
  // expires_in이 없으면 만료되지 않는 토큰이다.
  for (const change of ['user', undefined, 200]) {
    const { logIn, cookies, github } = setUp({ wrap: changeToken(change) });
    const response = await logIn();
    assert.equal(response.headers.get('location'), '/apps/write/#login=failed');
    assert.deepEqual([cookies.size, github.tokens.size], [0, 0]);
  }
  const short = setUp({ wrap: changeToken(3600) });
  assert.match((await short.logIn()).headers.getSetCookie()[1], /Max-Age=3300;/);
  const long = setUp({ wrap: changeToken(100_000) });
  assert.match((await long.logIn()).headers.getSetCookie()[1], /Max-Age=28500;/);
});

test('session: 만료되거나 변조된 쿠키', async () => {
  const { logIn, call, cookies, wait } = setUp();
  const loggedOut = { loggedIn: false, expiresAt: null };
  assert.deepEqual(await (await call('session')).json(), loggedOut);
  await logIn();
  const value = cookies.get(SESSION);
  cookies.set(SESSION, `A${value.slice(1)}` === value ? `B${value.slice(1)}` : `A${value.slice(1)}`);
  assert.deepEqual(await (await call('session')).json(), loggedOut);
  cookies.set(SESSION, value);
  assert.equal((await (await call('session')).json()).loggedIn, true);
  wait(28500 * 1000);
  assert.deepEqual(await (await call('session')).json(), loggedOut);
});

test('session: 로그인 쿠키를 세션 쿠키로 쓸 수 없다', async () => {
  const { startLogin, call, cookies } = setUp();
  await startLogin();
  cookies.set(SESSION, cookies.get(LOGIN));
  assert.equal((await (await call('session')).json()).loggedIn, false);
});

test('logout: 토큰을 폐기하고 쿠키를 지운다', async () => {
  const { logIn, call, cookies, github } = setUp();
  await logIn();
  await expectError(await call('logout', { method: 'POST', headers: {} }), 403, 'bad_origin');
  assert.equal(cookies.size, 1);
  assert.deepEqual(await (await call('logout', { method: 'POST' })).json(), { revoked: true });
  assert.deepEqual([cookies.size, github.tokens.size], [0, 0]);
});

test('logout: 폐기에 실패해도 쿠키를 지운다', async () => {
  const { logIn, call, cookies, github } = setUp();
  await logIn();
  github.scenario = 'revoke-fails';
  const response = await call('logout', { method: 'POST' });
  assert.deepEqual([response.status, await response.json(), cookies.size], [200, { revoked: false }, 0]);
});

test('publish: 글을 올리고, 같은 요청을 다시 보내도 하나만 남는다', async () => {
  const { logIn, publish, github } = setUp();
  await logIn();
  for (let i = 0; i < 2; i += 1) {
    const response = await publish({ ...post, title: ' 제목\n둘 ', body: '\r\n본문\r\n' });
    assert.deepEqual([response.status, await response.json()], [200, { slug: post.slug }]);
  }
  const history = github.history();
  assert.equal(history.length, 2);
  assert.equal(history[0].files.get(`posts/${post.slug}.md`), '---\ntitle: 제목 둘\ndate: 2026-12-25\n---\n\n본문\n');
  await expectError(await publish({ ...post, body: '다른 글' }), 409, 'slug_taken');
});

test('publish: Origin, 로그인, 형식, 값의 순서로 확인한다', async () => {
  const { logIn, publish, github, cookies } = setUp();
  for (const headers of [{}, { Origin: 'null' }, { Origin: 'https://example.com' }, { Origin: `${origin}.example.com` }]) {
    await expectError(await publish('{', { headers }), 403, 'bad_origin');
  }
  await expectError(await publish('{'), 401, 'login');
  cookies.set(SESSION, seal({ token: 'a', expiresAt: START }, SECRET, 'session'));
  await expectError(await publish(), 401, 'login');
  await logIn();
  for (const input of ['', '{', 'null', '3', '[]', JSON.stringify({ ...post, body: 'a'.repeat(1024 * 1024) })]) {
    await expectError(await publish(input), 400, 'bad_request');
  }
  await expectError(await publish({ ...post, slug: '../../index' }), 400, 'bad_slug');
  await expectError(await publish({ ...post, slug: '2026-12-25-143012/../a' }), 400, 'bad_slug');
  await expectError(await publish({ ...post, title: ' ' }), 400, 'bad_title');
  await expectError(await publish({ ...post, body: 3 }), 400, 'bad_body');
  assert.equal(github.history().length, 1);
});

test('publish: GitHub의 실패를 정해진 오류로 바꾼다', async () => {
  const status = { value: 0 };
  const wrap = (fetch) => async (url, init) =>
    (status.value && url.includes('/repos/') ? Response.json({ message: 'SECRET' }, { status: status.value }) : fetch(url, init));
  const { logIn, publish, cookies, github } = setUp({ wrap });
  await logIn();
  for (const [value, code] of [[403, 'github_denied'], [404, 'github_denied'], [429, 'github_failed'], [500, 'github_failed']]) {
    status.value = value;
    await expectError(await publish(), 502, code);
  }
  status.value = 0;
  github.scenario = 'conflict-always';
  await expectError(await publish(), 409, 'conflict');
  github.scenario = 'github-lost';
  await expectError(await publish(), 502, 'github_failed');
  assert.equal(cookies.size, 1);
  status.value = 401;
  await expectError(await publish(), 401, 'login');
  assert.equal(cookies.size, 0, '쓸 수 없는 토큰의 쿠키는 지운다');
});

test('정해진 방식이 아니면 405', async () => {
  const { call } = setUp();
  for (const [name, method] of [['login', 'POST'], ['callback', 'HEAD'], ['session', 'PUT'], ['logout', 'GET'], ['publish', 'GET']]) {
    assert.equal((await call(name, { method })).status, 405);
  }
});

test('환경 변수가 없으면 not_configured', async () => {
  for (const env of [{}, { GITHUB_CLIENT_ID: 'a' }, { GITHUB_CLIENT_SECRET: 'a' }]) {
    const { call, publish } = setUp({ env });
    await expectError(await call('session'), 500, 'not_configured');
    await expectError(await call('login'), 500, 'not_configured');
    await expectError(await call('logout', { method: 'POST' }), 500, 'not_configured');
    await expectError(await publish(), 500, 'not_configured');
    assert.equal((await call('callback')).headers.get('location'), '/apps/write/#login=failed');
  }
});

test('아무것도 기록하지 않는다', async (t) => {
  const spies = ['log', 'info', 'warn', 'error', 'debug'].map((name) => t.mock.method(console, name, () => {}));
  const { logIn, publish, github } = setUp();
  await logIn(1);
  await logIn();
  github.scenario = 'github-lost';
  await publish();
  await publish();
  assert.ok(spies.every((spy) => spy.mock.callCount() === 0));
});

// 'old'가 올바른 글인 상태에서 로그인하고 그 글을 연다.
async function openOld(options) {
  const app = setUp(options);
  app.github.commitFiles('준비', { 'posts/old.md': oldText });
  await app.logIn();
  const { version } = await (await app.call('posts', { query: '?slug=old' })).json();
  const send = (name, input, more = {}) =>
    app.call(name, { method: 'POST', body: typeof input === 'string' ? input : JSON.stringify(input), ...more });
  return { ...app, version, send, commits: () => app.github.history().length };
}

test('posts: 목록과 글 하나를 읽는다', async () => {
  const { call, version } = await openOld();
  const list = await call('posts', { headers: {} });
  assert.deepEqual([list.status, await list.json()], [200, { posts: [{ slug: 'old', head: oldText.slice(0, -5) }] }]);
  const one = await call('posts', { query: '?slug=old', headers: {} });
  assert.deepEqual([one.status, await one.json()], [200, { slug: 'old', text: oldText, version }]);
});

test('posts: 로그인, 주소, 없는 글, 잘못된 목록', async () => {
  await expectError(await setUp().call('posts'), 401, 'login');
  await expectError(await setUp().call('posts', { query: '?slug=old' }), 401, 'login');
  const { call, github } = await openOld();
  for (const slug of ['', 'Old', '../index', '..%2Findex', 'old.md', 'a%0A']) {
    await expectError(await call('posts', { query: `?slug=${slug}` }), 400, 'bad_slug');
  }
  await expectError(await call('posts', { query: '?slug=none' }), 404, 'gone');
  github.commitFiles('목록 깨기', { 'posts/index.json': '{}' });
  await expectError(await call('posts'), 400, 'bad_index');
});

test('update: 글을 고치고, 같은 요청을 다시 보내면 커밋하지 않는다', async () => {
  const { send, version, github, commits } = await openOld();
  const before = commits();
  const input = { slug: 'old', version, title: ' 고친\n글 ', body: '\r\n고친 본문\r\n' };
  for (const committed of [true, false]) {
    const response = await send('update', input);
    assert.deepEqual([response.status, await response.json()], [200, { slug: 'old', committed }]);
  }
  assert.equal(commits(), before + 1);
  assert.equal(github.history()[0].files.get('posts/old.md'), '---\ntitle: 고친 글\ndate: 2026-12-14\n---\n\n고친 본문\n');
});

test('remove: 글을 지우고, 다시 보내도 성공한다', async () => {
  const { send, version, github, commits } = await openOld();
  const before = commits();
  for (const committed of [true, false]) {
    const response = await send('remove', { slug: 'old', version });
    assert.deepEqual([response.status, await response.json()], [200, { slug: 'old', committed }]);
  }
  assert.equal(commits(), before + 1);
  assert.deepEqual([...github.history()[0].files.keys()], ['posts/index.json']);
});

test('update, remove: Origin, 로그인, 형식, 값의 순서로 확인한다', async () => {
  const input = { slug: 'old', version: '0'.repeat(64), title: '제목', body: '본문' };
  const { send, cookies, commits } = await openOld();
  const session = cookies.get(SESSION);
  const before = commits();
  for (const name of ['update', 'remove']) {
    cookies.clear();
    for (const headers of [{}, { Origin: 'null' }, { Origin: 'https://example.com' }]) {
      await expectError(await send(name, '{', { headers }), 403, 'bad_origin');
    }
    await expectError(await send(name, '{'), 401, 'login');
    cookies.set(SESSION, session);
    for (const text of ['', '{', 'null', '[]', 'a'.repeat(1024 * 1024 + 1)]) {
      await expectError(await send(name, text), 400, 'bad_request');
    }
    for (const slug of ['../index', 'Old', 'old/../a', '', null, ['old']]) {
      await expectError(await send(name, { ...input, slug }), 400, 'bad_slug');
    }
    for (const version of ['', 'a', '0'.repeat(65), 'G'.repeat(64), `${'0'.repeat(64)}\n`, null, ['0'.repeat(64)]]) {
      await expectError(await send(name, { ...input, version }), 400, 'bad_request');
    }
    await expectError(await send(name, input), 409, 'changed');
  }
  await expectError(await send('update', { ...input, title: ' ' }), 400, 'bad_title');
  await expectError(await send('update', { ...input, body: 3 }), 400, 'bad_body');
  assert.equal(commits(), before);
});

test('update, remove: 실패를 정해진 오류로 바꾼다', async () => {
  const { send, version, github, cookies } = await openOld();
  const input = { slug: 'old', version, title: '제목', body: '본문' };
  await expectError(await send('update', { ...input, slug: 'none' }), 404, 'gone');
  for (const name of ['update', 'remove']) {
    github.scenario = 'forbidden';
    await expectError(await send(name, input), 502, 'github_denied');
    github.scenario = 'conflict-always';
    await expectError(await send(name, input), 409, 'conflict');
    github.scenario = 'normal';
  }
  github.commitFiles('깨기', { 'posts/old.md': '형식이 틀린 글', 'posts/index.json': '{}' });
  await expectError(await send('update', input), 400, 'bad_post');
  await expectError(await send('remove', input), 400, 'bad_index');
  github.scenario = 'unauthorized';
  await expectError(await send('update', input), 401, 'login');
  assert.equal(cookies.size, 0);
});

test('posts, update, remove: 정해진 방식, 환경 변수, 기록', async (t) => {
  const spies = ['log', 'info', 'warn', 'error', 'debug'].map((name) => t.mock.method(console, name, () => {}));
  const { send, call, version, github } = await openOld();
  for (const [name, method] of [['posts', 'POST'], ['posts', 'HEAD'], ['update', 'GET'], ['remove', 'DELETE']]) {
    assert.equal((await call(name, { method })).status, 405);
  }
  github.scenario = 'github-lost';
  await expectError(await send('update', { slug: 'old', version, title: '제목', body: '본문' }), 502, 'github_failed');
  const empty = setUp({ env: {} });
  await expectError(await empty.call('posts'), 500, 'not_configured');
  for (const name of ['update', 'remove']) {
    await expectError(await empty.call(name, { method: 'POST', body: '{}' }), 500, 'not_configured');
  }
  assert.ok(spies.every((spy) => spy.mock.callCount() === 0));
});
