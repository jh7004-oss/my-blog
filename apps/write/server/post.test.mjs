import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parsePost } from '../../../js/posts.js';
import { PostError, addSlug, buildPost, checkSlug, cleanBody, cleanTitle } from './post.mjs';

const SLUG = '2026-12-25-143012';
const fails = (run, code) => assert.throws(run, (error) => error instanceof PostError && error.code === code);

test('cleanTitle: 공백과 제어 문자를 빈칸 하나로 바꾼다', () => {
  assert.equal(cleanTitle('  가\r\n나\t\u0000 다\u2028라\u0085 '), '가 나 다 라');
  assert.equal(cleanTitle('가\ud800'), '가\ufffd');
});

test('cleanTitle: 길이와 형식', () => {
  assert.equal(cleanTitle('가'.repeat(100)).length, 100);
  assert.equal(cleanTitle('😀'.repeat(100)), '😀'.repeat(100));
  for (const value of ['', ' \n\t', '\u0000', '가'.repeat(101), null, undefined, 3, ['가'], {}]) {
    fails(() => cleanTitle(value), 'bad_title');
  }
});

test('cleanBody: 줄바꿈, NUL, 짝 없는 서로게이트, 앞뒤 공백', () => {
  assert.equal(cleanBody(' \r\n\t\r\n  - 가\r나\u0000\n\n다  \n \n'), '  - 가\n나\n\n다');
  assert.equal(cleanBody('가\udc00나'), '가\ufffd나');
  assert.equal(cleanBody('---\n가'), '---\n가');
});

test('cleanBody: 길이와 형식', () => {
  assert.equal(cleanBody('가'.repeat(100_000)).length, 100_000);
  for (const value of ['', ' \n \n', '\u0000', '가'.repeat(100_001), null, 3, ['가']]) {
    fails(() => cleanBody(value), 'bad_body');
  }
});

test('checkSlug: 실제 있는 날짜와 시각만 받는다', () => {
  for (const slug of [SLUG, '2028-02-29-000000', '2026-01-01-235959']) assert.equal(checkSlug(slug), slug);
  for (const slug of [
    '2026-02-29-000000', '2026-13-01-000000', '2026-00-10-000000', '2026-12-32-000000', '2026-12-25-240000',
    '2026-12-25-126000', '2026-12-25-120060', '2026-12-25', 'hello-world', '../2026-12-25-143012',
    `${SLUG}\n`, `${SLUG}/../a`, '２026-12-25-143012', '', null, undefined, [SLUG],
  ]) fails(() => checkSlug(slug), 'bad_slug');
});

test('buildPost: 정해진 형식', () => {
  assert.equal(
    buildPost({ slug: SLUG, title: '제목: #1', body: '본문' }),
    '---\ntitle: 제목: #1\ndate: 2026-12-25\n---\n\n본문\n',
  );
});

test('buildPost: parsePost로 다시 읽으면 같다', () => {
  const titles = [
    '줄\n바꿈', '콜론: 둘: 셋', ': 시작', '# 우물', '"따옴표"', "'작은따옴표'", '""', '"', '"가" 나 "다"', '"가\'',
    '😀 이모지 👨‍👩‍👧', '---', 'title: 제목', '<b>&amp;', '\\n $& $1',
  ];
  const bodies = ['본문', '---\n가\n---\n나', '  들여쓰기\n\n끝', '😀', '---\ntitle: 가짜\ndate: 2000-01-01\n---'];
  for (const title of titles) {
    for (const body of bodies) {
      const post = parsePost(SLUG, buildPost({ slug: SLUG, title: cleanTitle(title), body: cleanBody(body) }));
      assert.equal(post.title, title.replace('\n', ' '));
      assert.equal(post.date, '2026-12-25');
      assert.equal(post.body, `\n${body}\n`);
      assert.deepEqual([post.description, post.tags], ['', []]);
    }
  }
});

test('addSlug: 맨 앞에 넣고 나머지는 그대로 둔다', async () => {
  assert.equal(addSlug('["b","a"]', SLUG), `[\n  "${SLUG}",\n  "b",\n  "a"\n]\n`);
  assert.equal(addSlug('[]', SLUG), `[\n  "${SLUG}"\n]\n`);
  const current = await readFile(new URL('../../../posts/index.json', import.meta.url), 'utf8');
  assert.deepEqual(JSON.parse(addSlug(current, SLUG)), [SLUG, ...JSON.parse(current)]);
});

test('addSlug: 올바른 목록이 아니면 오류', () => {
  for (const text of ['', '{', '{}', 'null', '"a"', '[1]', '["A"]', '["../a"]', '[["a"]]']) {
    fails(() => addSlug(text, SLUG), 'bad_index');
  }
});
