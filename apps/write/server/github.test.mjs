import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGitHub } from '../dev/server.mjs';
import {
  GitHubError, createApi, exchangeCode, listPosts, publishPost, readPost, removePost, revokeToken, updatePost,
} from './github.mjs';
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

const oldPost = '---\ntitle: 옛글\ndate: 2026-12-14\ntags: 일상\n---\n\n본문\n';
const blog = { 'posts/index.json': '["b","old","a"]', 'posts/old.md': oldPost, 'index.html': '첫 화면' };
const edit = { slug: 'old', title: '고친 글', body: '고친 본문' };
const NOREPLY = '363516773+jh7004-oss@users.noreply.github.com';

async function openOld(startFiles = blog) {
  const app = setUp(startFiles);
  const { version } = await readPost({ api: app.api, slug: 'old' });
  return { ...app, version };
}

// main을 옮기기 직전에 다른 곳에서 커밋한다.
function changeBeforeMove(github, changes) {
  let isDone = false;
  const fetch = (url, init) => {
    if (init.method === 'PATCH' && !isDone) {
      isDone = true;
      github.commitFiles('다른 곳', changes);
    }
    return github.fetch(url, init);
  };
  return createApi({ fetch, config: CONFIG, token: 'fake-token' });
}

test('listPosts: 목록의 순서대로 머리 부분만 읽고, 문제가 있는 글은 null이다', async () => {
  const { api, calls } = setUp({ ...blog, 'posts/a.md': '형식이 틀린 글' });
  assert.deepEqual(await listPosts({ api }), [
    { slug: 'b', head: null },
    { slug: 'old', head: '---\ntitle: 옛글\ndate: 2026-12-14\ntags: 일상\n---' },
    { slug: 'a', head: null },
  ]);
  assert.equal(new Set(calls.slice(1).map(({ url }) => new URL(url).searchParams.get('ref'))).size, 1);
});

test('listPosts: 글이 많으면 스무 개씩 나눠 읽는다', async () => {
  const slugs = Array.from({ length: 45 }, (_, i) => `post-${i}`);
  const { github } = setUp({
    'posts/index.json': JSON.stringify(slugs),
    ...Object.fromEntries(slugs.map((slug) => [`posts/${slug}.md`, oldPost])),
  });
  let running = 0;
  let most = 0;
  const fetch = async (url, init) => {
    running += 1;
    most = Math.max(most, running);
    await new Promise(setImmediate);
    running -= 1;
    return github.fetch(url, init);
  };
  const posts = await listPosts({ api: createApi({ fetch, config: CONFIG, token: 'fake-token' }) });
  assert.deepEqual(posts.map(({ slug }) => slug), slugs);
  assert.equal(most, 20);
});

test('listPosts: 빈 목록과 잘못된 목록', async () => {
  assert.deepEqual(await listPosts({ api: setUp({ 'posts/index.json': '[]' }).api }), []);
  await assert.rejects(listPosts({ api: setUp({ 'posts/index.json': '{}' }).api }), hasCode('bad_index'));
});

test('readPost: 글과 버전을 읽는다', async () => {
  const { api } = setUp(blog);
  const post = await readPost({ api, slug: 'old' });
  assert.deepEqual([post.slug, post.text], ['old', oldPost]);
  assert.match(post.version, /^[0-9a-f]{64}$/);
  const other = await readPost({ api: setUp({ ...blog, 'posts/old.md': `${oldPost} ` }).api, slug: 'old' });
  assert.notEqual(other.version, post.version);
  await assert.rejects(readPost({ api, slug: 'b' }), hasCode('gone'));
});

test('저장소를 읽을 수 없으면 글이 없는 것으로 보지 않는다', async () => {
  const api = createApi({ fetch: async () => new Response('', { status: 404 }), config: CONFIG, token: 'a' });
  const is404 = (error) => error instanceof GitHubError && error.status === 404;
  await assert.rejects(readPost({ api, slug: 'old' }), is404);
  await assert.rejects(updatePost({ api, ...edit, version: '' }), is404);
  await assert.rejects(removePost({ api, slug: 'old', version: '' }), is404);
});

test('updatePost: 글 파일 하나만 바꾼다', async () => {
  const { github, api, version } = await openOld();
  assert.equal(await updatePost({ api, ...edit, version }), true);
  const [commit, ...before] = github.history();
  assert.equal(before.length, 1);
  assert.deepEqual(commit.changed, ['posts/old.md']);
  assert.equal(commit.message, '글 수정: old');
  assert.deepEqual([commit.author.email, commit.committer.email], [NOREPLY, NOREPLY]);
  assert.equal(commit.files.get('posts/old.md'), oldPost.replace('옛글', '고친 글').replace('본문', '고친 본문'));
});

test('updatePost: 바뀐 것이 없으면 커밋하지 않는다', async () => {
  const { github, api, version } = await openOld();
  assert.equal(await updatePost({ api, slug: 'old', version, title: '옛글', body: '본문' }), false);
  assert.equal(github.history().length, 1);
});

test('updatePost: 없는 글, 다른 곳에서 바뀐 글, 형식이 틀린 글', async () => {
  const { github, api, version } = await openOld();
  await assert.rejects(updatePost({ api, ...edit, slug: 'b', version }), hasCode('gone'));
  github.commitFiles('다른 곳', { 'posts/old.md': `${oldPost}더함\n` });
  await assert.rejects(updatePost({ api, ...edit, version }), hasCode('changed'));
  github.commitFiles('다른 곳', { 'posts/old.md': '형식이 틀린 글' });
  await assert.rejects(updatePost({ api, ...edit, version }), hasCode('bad_post'));
  assert.equal(github.history().length, 3);
});

test('updatePost: 응답이 끊긴 뒤 다시 보내면 한 번만 반영된다', async () => {
  const { github, api, version } = await openOld();
  github.scenario = 'github-lost';
  await assert.rejects(updatePost({ api, ...edit, version }), GitHubError);
  assert.equal(await updatePost({ api, ...edit, version }), false);
  assert.equal(github.history().length, 2);
});

test('updatePost: 올리는 사이 다른 파일이 바뀌면 둘 다 남고, 같은 글이 바뀌면 막는다', async () => {
  const { github, version } = await openOld();
  assert.equal(await updatePost({ api: changeBeforeMove(github, { 'index.html': '새 화면' }), ...edit, version }), true);
  const [{ files: current }] = github.history();
  assert.equal(current.get('index.html'), '새 화면');
  assert.match(current.get('posts/old.md'), /고친 본문/);

  const other = await openOld();
  const api = changeBeforeMove(other.github, { 'posts/old.md': `${oldPost}더함\n` });
  await assert.rejects(updatePost({ api, ...edit, version: other.version }), hasCode('changed'));
  assert.equal(other.github.history()[0].files.get('posts/old.md'), `${oldPost}더함\n`);
});

test('removePost: 글 파일과 목록을 한 커밋에서 지운다', async () => {
  const { github, api, version } = await openOld();
  assert.equal(await removePost({ api, slug: 'old', version }), true);
  const [commit, ...before] = github.history();
  assert.equal(before.length, 1);
  assert.deepEqual(commit.changed.sort(), ['posts/index.json', 'posts/old.md']);
  assert.equal(commit.message, '글 삭제: old');
  assert.deepEqual([commit.author.email, commit.committer.email], [NOREPLY, NOREPLY]);
  assert.ok(!commit.files.has('posts/old.md'));
  assert.deepEqual(JSON.parse(commit.files.get('posts/index.json')), ['b', 'a']);
  assert.equal(commit.files.get('index.html'), '첫 화면');
});

test('removePost: 파일과 목록 가운데 있는 것만 지운다', async () => {
  const unlisted = await openOld({ ...blog, 'posts/index.json': '["b"]' });
  assert.equal(await removePost({ api: unlisted.api, slug: 'old', version: unlisted.version }), true);
  assert.deepEqual(unlisted.github.history()[0].changed, ['posts/old.md']);

  const { github, api, version } = await openOld();
  assert.equal(await removePost({ api, slug: 'b', version }), true);
  assert.deepEqual(github.history()[0].changed, ['posts/index.json']);
  assert.equal(await removePost({ api, slug: 'b', version }), false, '이미 지워진 글');
  assert.equal(github.history().length, 2);
});

test('removePost: 마지막 글도 지운다', async () => {
  const { github, api, version } = await openOld({ ...blog, 'posts/index.json': '["old"]' });
  await removePost({ api, slug: 'old', version });
  assert.equal(github.history()[0].files.get('posts/index.json'), '[]\n');
  assert.deepEqual(await listPosts({ api }), []);
});

test('removePost: 다른 곳에서 바뀐 글과 잘못된 목록은 그대로 둔다', async () => {
  const { github, api, version } = await openOld();
  github.commitFiles('다른 곳', { 'posts/old.md': `${oldPost}더함\n` });
  await assert.rejects(removePost({ api, slug: 'old', version }), hasCode('changed'));
  assert.equal(github.history().length, 2);
  const broken = await openOld({ ...blog, 'posts/index.json': '{}' });
  await assert.rejects(removePost({ api: broken.api, slug: 'old', version: broken.version }), hasCode('bad_index'));
  assert.equal(broken.github.history().length, 1);
});

test('removePost: 충돌과 응답 끊김', async () => {
  const { github, api, version } = await openOld();
  await assert.rejects(removePost({
    api: changeBeforeMove(github, { 'posts/old.md': `${oldPost}더함\n` }), slug: 'old', version,
  }), hasCode('changed'));

  const lost = await openOld();
  lost.github.scenario = 'conflict';
  assert.equal(await removePost({ api: lost.api, slug: 'old', version: lost.version }), true);
  assert.equal(lost.github.history().length, 3);

  const { github: again, api: againApi, version: againVersion } = await openOld();
  again.scenario = 'github-lost';
  await assert.rejects(removePost({ api: againApi, slug: 'old', version: againVersion }), GitHubError);
  assert.equal(await removePost({ api: againApi, slug: 'old', version: againVersion }), false);
  assert.equal(again.history().length, 2);
});
