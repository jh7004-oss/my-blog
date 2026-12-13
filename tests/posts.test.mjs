import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { formatDate, isValidSlug, loadPosts, parsePost } from '../js/posts.js';

test('front matter를 해석한다', () => {
  const post = parsePost('a', '﻿---\r\ntitle: "제목: 부제"\r\ndate: 2026-01-31\r\ntags: 일상, 개발\r\n---\r\n\r\n본문\r\n---\r\n');
  assert.equal(post.title, '제목: 부제');
  assert.deepEqual(post.tags, ['일상', '개발']);
  assert.equal(post.description, '');
  assert.equal(post.body, '\n본문\n---\n');
  assert.equal(formatDate(post.date), '2026년 1월 31일');
});

test('필수 값이 없거나 잘못되면 오류를 낸다', () => {
  assert.throws(() => parsePost('a', '본문'), /front matter/);
  assert.throws(() => parsePost('a', '---\ndate: 2026-01-31\n---\n'), /title/);
  assert.throws(() => parsePost('a', '---\ntitle: 가\ndate: 2026-02-30\n---\n'), /date/);
});

test('slug를 검증한다', () => {
  assert.ok(isValidSlug('hello-world-2'));
  for (const slug of ['../secret', 'A', '', null, 'a/b', 'a.b', 'a\n']) assert.ok(!isValidSlug(slug));
});

test('글 하나가 잘못되어도 나머지를 날짜순으로 돌려준다', async (t) => {
  const files = {
    'posts/index.json': '["old", "broken", "missing", "new"]',
    'posts/old.md': '---\ntitle: 옛글\ndate: 2025-01-01\n---\n',
    'posts/broken.md': '본문만',
    'posts/new.md': '---\ntitle: 새글\ndate: 2026-01-01\n---\n',
  };
  t.mock.method(globalThis, 'fetch', async (path) =>
    path in files ? new Response(files[path]) : new Response('', { status: 404 }));
  const { posts, errors } = await loadPosts();
  assert.deepEqual(posts.map((post) => post.slug), ['new', 'old']);
  assert.equal(errors.length, 2);
});

test('저장소의 글은 모두 올바르다', async () => {
  const root = new URL('../posts/', import.meta.url);
  for (const slug of JSON.parse(await readFile(new URL('index.json', root), 'utf8'))) {
    assert.ok(isValidSlug(slug));
    parsePost(slug, await readFile(new URL(`${slug}.md`, root), 'utf8'));
  }
});
