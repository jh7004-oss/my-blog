// 글 목록과 본문을 불러오고 front matter를 해석한다.

const SLUG = /^[a-z0-9-]+$/;
const FRONT_MATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;

export class PostNotFoundError extends Error {}

export function isValidSlug(slug) {
  return typeof slug === 'string' && SLUG.test(slug);
}

export function parsePost(slug, source) {
  const text = source.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const match = text.match(FRONT_MATTER);
  if (!match) throw new Error(`${slug}: 파일 맨 위에 front matter(---)가 없습니다.`);

  const fields = parseFields(match[1]);
  if (!fields.title) throw new Error(`${slug}: title이 없습니다.`);
  if (!isValidDate(fields.date)) throw new Error(`${slug}: date는 2026-01-31 형식이어야 합니다.`);

  return {
    slug,
    title: fields.title,
    date: fields.date,
    description: fields.description ?? '',
    tags: (fields.tags ?? '').split(',').map((tag) => tag.trim()).filter(Boolean),
    body: text.slice(match[0].length),
  };
}

function parseFields(block) {
  const fields = {};
  for (const line of block.split('\n')) {
    const match = line.match(/^([a-z]+)\s*:\s*(.*)$/i);
    if (match) fields[match[1].toLowerCase()] = match[2].trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  return fields;
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function formatDate(date) {
  const [year, month, day] = date.split('-').map(Number);
  return `${year}년 ${month}월 ${day}일`;
}

export async function loadPost(slug) {
  if (!isValidSlug(slug)) throw new PostNotFoundError(`잘못된 글 주소: ${slug}`);
  const response = await fetch(`posts/${slug}.md`, { cache: 'no-cache' });
  if (response.status === 404) throw new PostNotFoundError(`글이 없습니다: ${slug}`);
  if (!response.ok) throw new Error(`${slug}: 불러오지 못했습니다 (${response.status}).`);
  return parsePost(slug, await response.text());
}

// 글 하나에 문제가 있어도 나머지는 보여줄 수 있도록 성공과 실패를 나눠 돌려준다.
export async function loadPosts() {
  const response = await fetch('posts/index.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error(`글 목록을 불러오지 못했습니다 (${response.status}).`);
  const slugs = await response.json();
  if (!Array.isArray(slugs)) throw new Error('posts/index.json은 배열이어야 합니다.');

  const results = await Promise.allSettled(slugs.map(loadPost));
  const posts = results
    .filter((result) => result.status === 'fulfilled')
    .map((result) => result.value)
    .sort((a, b) => b.date.localeCompare(a.date));
  const errors = results
    .filter((result) => result.status === 'rejected')
    .map((result) => result.reason);
  return { posts, errors };
}
