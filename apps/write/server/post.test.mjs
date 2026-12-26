import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parsePost } from '../../../js/posts.js';
import {
  PostError, addSlug, buildPost, checkPostSlug, checkSlug, cleanBody, cleanTitle, editPost, removeSlug, splitPost,
  tidyBody, tidyTitle,
} from './post.mjs';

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

test('removeSlug: 그 글만 빼고 순서를 지킨다', () => {
  assert.equal(removeSlug('["c","b","a"]', 'b'), '[\n  "c",\n  "a"\n]\n');
  assert.equal(removeSlug('["b"]', 'b'), '[]\n');
  assert.equal(removeSlug('["a"]', 'b'), '[\n  "a"\n]\n');
  assert.equal(removeSlug(addSlug('["b","a"]', SLUG), SLUG), addSlug('["a"]', 'b'));
  fails(() => removeSlug('{}', 'a'), 'bad_index');
});

test('checkPostSlug: 블로그에서 쓰는 이름만 받는다', () => {
  for (const slug of ['hello-world', 'a', '3', SLUG]) assert.equal(checkPostSlug(slug), slug);
  for (const slug of ['', 'A', 'a.b', '../a', 'a/b', 'a\n', '가', 'a%2fb', null, undefined, 3, ['a']]) {
    fails(() => checkPostSlug(slug), 'bad_slug');
  }
});

const SOURCE = '---\ntitle: 옛 제목\ndate: 2026-12-14\ndescription: 요약: 하나\ntags: 일상, 개발\n---\n\n옛 본문\n';

test('splitPost: 머리 부분과 본문을 나눈다', () => {
  assert.deepEqual(splitPost('---\ntitle: 가\n---\n\n나\n---\n'), { head: '---\ntitle: 가\n---', body: '\n\n나\n---\n' });
  assert.deepEqual(splitPost('\uFEFF--- \r\ntitle: 가\r\n---\t\r\n나'), { head: '--- \ntitle: 가\n---\t', body: '\n나' });
  assert.deepEqual(splitPost('---\ntitle: 가\n---'), { head: '---\ntitle: 가\n---', body: '' });
  for (const text of ['', '본문', '---\ntitle: 가', '\n---\ntitle: 가\n---\n', '---\ntitle: 가\n---나']) {
    fails(() => splitPost(text), 'bad_post');
  }
});

test('editPost: 제목 줄과 본문만 바꾼다', () => {
  assert.equal(
    editPost(SOURCE, { title: '새 제목', body: '새 본문' }),
    SOURCE.replace('옛 제목', '새 제목').replace('옛 본문', '새 본문'),
  );
  assert.equal(editPost(SOURCE, { title: '옛 제목', body: '새 본문' }), SOURCE.replace('옛 본문', '새 본문'));
  assert.equal(editPost(SOURCE, { title: '새 제목', body: '옛 본문' }), SOURCE.replace('옛 제목', '새 제목'));
  assert.equal(editPost(SOURCE, { title: '옛 제목', body: '옛 본문' }), null);
});

test('editPost: 줄바꿈 방식과 파일 맨 앞 표시는 바뀐 것으로 보지 않는다', () => {
  const text = `\uFEFF${SOURCE.replaceAll('\n', '\r\n')}\r\n`;
  assert.equal(editPost(text, { title: '옛 제목', body: '옛 본문' }), null);
  assert.equal(editPost(text, { title: '옛 제목', body: '새 본문' }), SOURCE.replace('옛 본문', '새 본문'));
});

test('editPost: 제목을 바꾸지 않으면 제목 줄을 그대로 둔다', () => {
  for (const [line, title] of [
    ['title: "콜론: 둘"', '콜론: 둘'], ["Title :  '가' ", '가'], ['title: ""가""', '"가"'], ['TITLE:가\t 나', '가 나'],
    ['title: 하나\ntitle: 둘', '둘'],
  ]) {
    const text = `---\n${line}\ndate: 2026-12-14\n---\n\n본문\n`;
    assert.equal(tidyTitle(parsePost('a', text).title), title);
    assert.equal(editPost(text, { title, body: '본문' }), null);
    assert.equal(editPost(text, { title, body: '새 본문' }), text.replace('본문', '새 본문'));
  }
});

test('editPost: 제목 줄이 여럿이면 블로그가 읽는 마지막 줄을 바꾼다', () => {
  const text = '---\ntitle: 하나\nTitle: 둘\ndate: 2026-12-14\n---\n\ntitle: 본문\n';
  assert.equal(
    editPost(text, { title: '셋', body: 'title: 본문' }),
    '---\ntitle: 하나\ntitle: 셋\ndate: 2026-12-14\n---\n\ntitle: 본문\n',
  );
});

test('editPost: 형식이 틀리면 bad_post', () => {
  for (const text of ['본문', '---\ndate: 2026-12-14\n---\n', '---\nsubtitle: 가\n---\ntitle: 가\n']) {
    fails(() => editPost(text, { title: '가', body: '나' }), 'bad_post');
  }
});

test('editPost: 고친 글을 parsePost로 읽으면 제목과 본문만 다르다', async () => {
  const root = new URL('../../../posts/', import.meta.url);
  const slugs = JSON.parse(await readFile(new URL('index.json', root), 'utf8'));
  const sources = await Promise.all(slugs.map((slug) => readFile(new URL(`${slug}.md`, root), 'utf8')));
  const titles = ['새 제목', '"따옴표"', "'작은따옴표'", '콜론: 둘 #3', '$& $1', '---', '😀'];
  const body = '---\ntitle: 가짜\n---\n\n$& 끝';
  for (const source of [SOURCE, ...sources]) {
    const before = parsePost('a', source);
    assert.equal(editPost(source, { title: tidyTitle(before.title), body: tidyBody(before.body) }), null);
    for (const title of titles) {
      const text = editPost(source, { title, body });
      assert.deepEqual(parsePost('a', text), { ...before, title, body: `\n${body}\n` });
      const otherLines = (value) => splitPost(value).head.split('\n').filter((line) => !/^title/i.test(line));
      assert.deepEqual(otherLines(text), otherLines(source));
      assert.equal(editPost(text, { title, body }), null);
    }
  }
});
