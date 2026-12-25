import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGitHub } from '../dev/server.mjs';
import { GitHubError, createApi, exchangeCode, publishPost, revokeToken } from './github.mjs';
import { CONFIG } from './handlers.mjs';
import { PostError } from './post.mjs';

const app = { clientId: 'test-client', clientSecret: 'test-secret' };
const post = { slug: '2026-12-25-143012', title: '제목', body: '본문' };
const path = 'posts/2026-12-25-143012.md';
const files = { 'posts/index.json': '["old"]', 'posts/old.md': '옛글', 'index.html': '첫 화면' };

function setUp(startFiles = files) {
  const github = createFakeGitHub({ files: startFiles, config: CONFIG, ...app });
  github.tokens.set('fake-token', CONFIG.ownerId);
  const calls = [];
  const fetch = (url, init) => {
    calls.push({ url, ...init });
    return github.fetch(url, init);
  };
  return { github, calls, fetch, api: createApi({ fetch, config: CONFIG, token: 'fake-token' }) };
}

const hasCode = (code) => (error) => error instanceof PostError && error.code === code;

test('한 커밋에 파일 두 개만 담고 나머지는 그대로 둔다', async () => {
  const { github, calls, api } = setUp();
  await publishPost({ api, ...post });
  const [commit, ...before] = github.history();
  assert.equal(before.length, 1);
  assert.deepEqual(commit.changed.sort(), [path, 'posts/index.json']);
  assert.equal(commit.message, '글 추가: 2026-12-25-143012');
  assert.deepEqual(commit.parents, [before[0].sha]);
  assert.deepEqual(commit.author, { name: 'jh7004-oss', email: '363516773+jh7004-oss@users.noreply.github.com' });
  assert.deepEqual(commit.committer, commit.author);
  assert.deepEqual(JSON.parse(commit.files.get('posts/index.json')), [post.slug, 'old']);
  assert.equal(commit.files.get('index.html'), '첫 화면');
  for (const { url, headers, signal } of calls) {
    assert.ok(url.startsWith('https://api.github.com/repos/jh7004-oss/my-blog/'));
    assert.ok(headers['User-Agent'] && headers['X-GitHub-Api-Version'] && signal);
  }
  assert.equal(JSON.parse(calls.at(-1).body).force, false);
});

test('다른 커밋이 끼어들면 최신 상태에서 다시 올린다', async () => {
  const { github, api } = setUp();
  github.scenario = 'conflict';
  await publishPost({ api, ...post });
  const [commit, other] = github.history();
  assert.equal(commit.parents[0], other.sha);
  assert.equal(commit.files.get(other.changed[0]), '다른 변경');
  assert.ok(commit.files.has(path));
});

test('세 번 모두 겹치면 conflict', async () => {
  const { github, calls, api } = setUp();
  github.scenario = 'conflict-always';
  await assert.rejects(publishPost({ api, ...post }), hasCode('conflict'));
  assert.equal(calls.filter(({ method }) => method === 'PATCH').length, 3);
  assert.ok(!github.history()[0].files.has(path));
});

test('응답이 끊긴 뒤 같은 글을 다시 올리면 하나만 남는다', async () => {
  const { github, api } = setUp();
  github.scenario = 'github-lost';
  await assert.rejects(publishPost({ api, ...post }), (error) => error instanceof GitHubError && error.status === null);
  await publishPost({ api, ...post });
  assert.equal(github.history().length, 2);
});

test('같은 slug에 다른 글이 있으면 slug_taken', async () => {
  const { github, api } = setUp();
  await publishPost({ api, ...post });
  await assert.rejects(publishPost({ api, ...post, body: '다른 본문' }), hasCode('slug_taken'));
  assert.equal(github.history().length, 2);

  const missing = setUp({ 'posts/index.json': `["${post.slug}"]` });
  await assert.rejects(publishPost({ api: missing.api, ...post }), hasCode('slug_taken'));
});

test('글 목록이 잘못되어 있으면 아무것도 쓰지 않는다', async () => {
  const { github, calls, api } = setUp({ 'posts/index.json': '{}' });
  await assert.rejects(publishPost({ api, ...post }), hasCode('bad_index'));
  assert.equal(github.history().length, 1);
  assert.ok(calls.every(({ method }) => method === 'GET'));
});

test('오류에 응답 내용이 담기지 않는다', async () => {
  for (const [response, status] of [
    [() => Response.json({ message: 'SECRET' }, { status: 500 }), 500],
    [() => new Response('SECRET'), null],
    [() => { throw new Error('SECRET'); }, null],
  ]) {
    const api = createApi({ fetch: async () => response(), config: CONFIG, token: 'fake-token' });
    await assert.rejects(publishPost({ api, ...post }), (error) => {
      assert.ok(error instanceof GitHubError);
      assert.equal(error.status, status);
      assert.ok(!`${error.stack} ${JSON.stringify(error)} ${error.cause}`.includes('SECRET'));
      return true;
    });
  }
});

test('답이 없으면 10초 뒤 그만둔다', async (t) => {
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    assert.equal(ms, 10_000);
    return AbortSignal.abort();
  });
  const fetch = async (url, { signal }) => signal.throwIfAborted();
  await assert.rejects(createApi({ fetch, config: CONFIG, token: 'a' }).request('GET', 'x'), GitHubError);
});

test('exchangeCode: 200으로 온 오류도 실패로 본다', async () => {
  for (const data of [{ error: 'bad_verification_code' }, {}, null, { access_token: '' }, { access_token: 3 }]) {
    const fetch = async () => Response.json(data);
    await assert.rejects(exchangeCode({ fetch, config: CONFIG, ...app, code: 'a', verifier: 'b' }), GitHubError);
  }
});

test('revokeToken: 결과를 알려 주고 예외를 내지 않는다', async () => {
  const { github, fetch } = setUp();
  github.scenario = 'revoke-fails';
  assert.equal(await revokeToken({ fetch, config: CONFIG, ...app, token: 'fake-token' }), false);
  assert.equal(await revokeToken({ fetch, config: CONFIG, ...app, token: 'fake-token' }), true);
  assert.equal(github.tokens.size, 0);
});
