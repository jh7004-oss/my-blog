import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSlug, parseDraft, parseEditDraft } from './draft.js';
import { checkSlug } from './server/post.mjs';

test('makeSlug: 한국 시간으로 만든다', () => {
  assert.equal(makeSlug(Date.UTC(2026, 11, 25, 5, 30, 12, 999)), '2026-12-25-143012');
});

test('makeSlug: 한국의 자정 전후로 날짜가 바뀐다', () => {
  assert.equal(makeSlug(Date.UTC(2026, 11, 31, 14, 59, 59)), '2026-12-31-235959');
  assert.equal(makeSlug(Date.UTC(2026, 11, 31, 15, 0, 0)), '2027-01-01-000000');
});

test('makeSlug: 서버의 검사를 통과한다', () => {
  for (const ms of [0, Date.UTC(2028, 1, 28, 20), Date.now()]) assert.equal(checkSlug(makeSlug(ms)), makeSlug(ms));
});

test('parseDraft: 저장한 글을 읽는다', () => {
  const draft = { title: '제목', body: '본문\n', slug: '2026-12-25-143012' };
  assert.deepEqual(parseDraft(JSON.stringify(draft)), draft);
  assert.deepEqual(parseDraft('{"title":"","body":"","slug":3,"more":1}'), { title: '', body: '', slug: null });
});

test('parseDraft: 읽을 수 없으면 null', () => {
  for (const text of [null, undefined, '', '{', 'null', '3', '[]', '{}', '{"title":"가"}', '{"title":1,"body":""}']) {
    assert.equal(parseDraft(text), null);
  }
});

test('parseEditDraft: 고치던 글을 읽는다', () => {
  const draft = { slug: 'old', version: 'a', publishedTitle: '옛 제목', title: '', body: '본문\n' };
  assert.deepEqual(parseEditDraft(JSON.stringify(draft)), draft);
  assert.deepEqual(parseEditDraft(JSON.stringify({ ...draft, more: 1 })), draft);
});

test('parseEditDraft: 하나라도 없거나 문자열이 아니면 null', () => {
  const draft = { slug: 'old', version: 'a', publishedTitle: '옛 제목', title: '제목', body: '본문' };
  for (const key of Object.keys(draft)) {
    assert.equal(parseEditDraft(JSON.stringify({ ...draft, [key]: undefined })), null);
    assert.equal(parseEditDraft(JSON.stringify({ ...draft, [key]: 3 })), null);
  }
  for (const text of [null, undefined, '', '{', 'null', '3', '[]', '{}']) assert.equal(parseEditDraft(text), null);
});
