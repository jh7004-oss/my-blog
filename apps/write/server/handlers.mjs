// 로그인과 글 올리기, 고치기, 지우기 요청을 처리한다. api/write/의 함수와 확인용 로컬 서버가 함께 쓴다.
// 토큰, 코드, 쿠키가 새지 않도록 아무것도 기록(log)하지 않는다.

import { createHash, randomBytes } from 'node:crypto';
import {
  GitHubError, authorizeUrl, createApi, exchangeCode, getUserId, listPosts, publishPost, readPost, removePost,
  revokeToken, updatePost,
} from './github.mjs';
import { PostError, checkPostSlug, checkSlug, cleanBody, cleanTitle } from './post.mjs';
import { open, seal } from './session.mjs';

// 주소와 주인 번호는 코드에만 둔다. 요청 값이나 환경 변수로 바꿀 수 없어야 한다.
export const CONFIG = Object.freeze({
  origin: 'https://jhri-blog.vercel.app',
  repo: 'jh7004-oss/my-blog',
  repoId: 1495172408,
  ownerId: 363516773,
  branch: 'main',
  author: Object.freeze({ name: 'jh7004-oss', email: '363516773+jh7004-oss@users.noreply.github.com' }),
  authorizeUrl: 'https://github.com/login/oauth/authorize',
  tokenUrl: 'https://github.com/login/oauth/access_token',
  apiUrl: 'https://api.github.com',
});

const PAGE_PATH = '/apps/write/';
const CALLBACK_PATH = '/api/write/callback';
const LOGIN_COOKIE = '__Host-write-login';
const SESSION_COOKIE = '__Host-write-session';
const LOGIN_SECONDS = 10 * 60;
const SESSION_SECONDS = 8 * 60 * 60;
const SESSION_MARGIN_SECONDS = 5 * 60;
const MAX_REQUEST_BYTES = 1024 * 1024;

const STATUS_BY_CODE = { slug_taken: 409, conflict: 409, changed: 409, gone: 404 };

const makeCookie = (name, value, sameSite, maxAge) =>
  `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=${sameSite}`;
const clearLogin = () => makeCookie(LOGIN_COOKIE, '', 'Lax', 0);
const clearSession = () => makeCookie(SESSION_COOKIE, '', 'Strict', 0);

function readCookie(request, name) {
  const pairs = (request.headers.get('cookie') ?? '').split(';').map((pair) => pair.trim());
  return pairs.find((pair) => pair.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';
}

// 쿠키는 한 줄로 합치면 브라우저가 읽지 못하므로 하나씩 따로 붙인다.
function respond(status, body, headers, cookies) {
  const response = new Response(body, { status, headers: { ...headers, 'Cache-Control': 'no-store' } });
  for (const cookie of cookies) response.headers.append('Set-Cookie', cookie);
  return response;
}

const sendJson = (status, data, { cookies = [], headers = {} } = {}) =>
  respond(status, JSON.stringify(data), { ...headers, 'Content-Type': 'application/json; charset=utf-8' }, cookies);
const redirect = (location, cookies) => respond(302, null, { Location: location }, cookies);

async function readInput(request) {
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_REQUEST_BYTES) return null;
  try {
    const input = JSON.parse(text);
    return typeof input === 'object' && !Array.isArray(input) ? input : null;
  } catch {
    return null;
  }
}

function checkVersion(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) throw new PostError('bad_request');
  return value;
}

export function createHandlers({
  env = process.env, fetch = globalThis.fetch, now = Date.now, config = CONFIG,
} = {}) {
  const redirectUri = `${config.origin}${CALLBACK_PATH}`;

  const readApp = () => {
    const { GITHUB_CLIENT_ID: clientId, GITHUB_CLIENT_SECRET: clientSecret } = env;
    return clientId && clientSecret ? { fetch, config, clientId, clientSecret } : null;
  };
  const readSession = (request, app) =>
    open(readCookie(request, SESSION_COOKIE), app.clientSecret, 'session', now());

  const only = (method, handle) => async (request) => {
    if (request.method !== method) {
      return sendJson(405, { error: 'method_not_allowed' }, { headers: { Allow: method } });
    }
    return handle(request);
  };
  const isFromBlog = (request) => request.headers.get('origin') === config.origin;

  async function login() {
    const app = readApp();
    if (!app) return sendJson(500, { error: 'not_configured' });
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const sealed = seal({ state, verifier, expiresAt: now() + LOGIN_SECONDS * 1000 }, app.clientSecret, 'login');
    return redirect(authorizeUrl({ config, clientId: app.clientId, redirectUri, state, challenge }), [
      makeCookie(LOGIN_COOKIE, sealed, 'Lax', LOGIN_SECONDS),
    ]);
  }

  // 성공하면 { cookie }, 실패하면 화면에 알릴 { reason }을 돌려준다.
  async function finishLogin(request) {
    const app = readApp();
    if (!app) return { reason: 'failed' };
    const query = new URL(request.url, config.origin).searchParams;
    const pending = open(readCookie(request, LOGIN_COOKIE), app.clientSecret, 'login', now());
    if (!pending || query.get('state') !== pending.state) return { reason: 'failed' };
    if (query.get('error') === 'access_denied') return { reason: 'denied' };
    if (!query.get('code')) return { reason: 'failed' };

    const startedAt = now();
    const { token, expiresIn } = await exchangeCode({
      ...app, redirectUri, code: query.get('code'), verifier: pending.verifier,
    });
    try {
      const isOwner = (await getUserId({ fetch, config, token })) === config.ownerId;
      const seconds = Math.min(expiresIn, SESSION_SECONDS) - SESSION_MARGIN_SECONDS;
      // GitHub는 만료되지 않는 토큰이면 expires_in을 뺀다. 그런 토큰은 쿠키에 두지 않는다.
      if (isOwner && seconds > 0) {
        const sealed = seal({ token, expiresAt: startedAt + seconds * 1000 }, app.clientSecret, 'session');
        return { cookie: makeCookie(SESSION_COOKIE, sealed, 'Strict', seconds) };
      }
      await revokeToken({ ...app, token });
      return { reason: isOwner ? 'failed' : 'not-owner' };
    } catch (error) {
      await revokeToken({ ...app, token });
      throw error;
    }
  }

  async function callback(request) {
    let result;
    try {
      result = await finishLogin(request);
    } catch {
      result = { reason: 'failed' };
    }
    const hash = result.reason ? `#login=${result.reason}` : '';
    return redirect(`${PAGE_PATH}${hash}`, [clearLogin(), ...(result.cookie ? [result.cookie] : [])]);
  }

  async function session(request) {
    const app = readApp();
    if (!app) return sendJson(500, { error: 'not_configured' });
    const current = readSession(request, app);
    return sendJson(200, { loggedIn: current !== null, expiresAt: current?.expiresAt ?? null });
  }

  async function logout(request) {
    if (!isFromBlog(request)) return sendJson(403, { error: 'bad_origin' });
    const cookies = [clearSession()];
    const app = readApp();
    if (!app) return sendJson(500, { error: 'not_configured' }, { cookies });
    const current = readSession(request, app);
    const revoked = current !== null && (await revokeToken({ ...app, token: current.token }));
    return sendJson(200, { revoked }, { cookies });
  }

  // 로그인한 요청이면 { api }, 아니면 거절하는 응답 { refusal }을 돌려준다.
  function authorize(request) {
    const app = readApp();
    if (!app) return { refusal: sendJson(500, { error: 'not_configured' }) };
    const current = readSession(request, app);
    if (!current) return { refusal: sendJson(401, { error: 'login' }) };
    return { api: createApi({ fetch, config, token: current.token }) };
  }

  // run의 결과를 보낸다. 글과 GitHub의 오류는 정해진 코드로 바꾼다.
  async function answer(run) {
    try {
      return sendJson(200, await run());
    } catch (error) {
      if (error instanceof PostError) return sendJson(STATUS_BY_CODE[error.code] ?? 400, { error: error.code });
      const status = error instanceof GitHubError ? error.status : null;
      if (status === 401) return sendJson(401, { error: 'login' }, { cookies: [clearSession()] });
      const denied = status === 403 || status === 404;
      return sendJson(502, { error: denied ? 'github_denied' : 'github_failed' });
    }
  }

  // 블로그를 바꾸는 요청에 공통으로 필요한 확인을 한 뒤 change(api, input)를 부른다.
  const changing = (change) => async (request) => {
    if (!isFromBlog(request)) return sendJson(403, { error: 'bad_origin' });
    const { api, refusal } = authorize(request);
    if (refusal) return refusal;
    const input = await readInput(request);
    if (!input) return sendJson(400, { error: 'bad_request' });
    return answer(() => change(api, input));
  };

  const publish = changing(async (api, input) => {
    const slug = checkSlug(input.slug);
    const title = cleanTitle(input.title);
    const body = cleanBody(input.body);
    await publishPost({ api, slug, title, body });
    return { slug };
  });

  const update = changing(async (api, input) => {
    const slug = checkPostSlug(input.slug);
    const version = checkVersion(input.version);
    const title = cleanTitle(input.title);
    const body = cleanBody(input.body);
    return { slug, committed: await updatePost({ api, slug, version, title, body }) };
  });

  const remove = changing(async (api, input) => {
    const slug = checkPostSlug(input.slug);
    const version = checkVersion(input.version);
    return { slug, committed: await removePost({ api, slug, version }) };
  });

  // slug가 있으면 그 글을, 없으면 목록을 보낸다. 같은 주소의 GET에는 Origin이 없어 로그인만 확인한다.
  async function posts(request) {
    const { api, refusal } = authorize(request);
    if (refusal) return refusal;
    const slug = new URL(request.url, config.origin).searchParams.get('slug');
    return answer(async () => (slug === null
      ? { posts: await listPosts({ api }) }
      : readPost({ api, slug: checkPostSlug(slug) })));
  }

  return {
    login: only('GET', login),
    callback: only('GET', callback),
    session: only('GET', session),
    logout: only('POST', logout),
    publish: only('POST', publish),
    posts: only('GET', posts),
    update: only('POST', update),
    remove: only('POST', remove),
  };
}
