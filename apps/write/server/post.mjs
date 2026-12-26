// 글 파일과 글 목록의 내용을 만드는 순수 함수. 서버와 화면이 같은 규칙을 쓴다.

const TITLE_MAX = 100;
const BODY_MAX = 100_000;
const BLOG_SLUG = /^[a-z0-9-]+$/;
const NEW_SLUG = /^(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})$/;
// 머리 부분과 제목 줄을 찾는 규칙은 js/posts.js의 parsePost와 같아야 한다.
const HEAD = /^---[ \t]*\n[\s\S]*?\n---[ \t]*(?=\n|$)/;
const TITLE_LINE = /^title\s*:\s*(.*)$/i;

export class PostError extends Error {
  constructor(code) {
    super(code);
    this.name = 'PostError';
    this.code = code;
  }
}

// 이모지도 한 글자로 센다.
const countCharacters = (text) => [...text].length;

const normalizeNewlines = (text) => text.replace(/\r\n?/g, '\n');

export const tidyTitle = (text) => text.toWellFormed().replace(/[\s\p{Cc}]+/gu, ' ').trim();

export const tidyBody = (text) =>
  normalizeNewlines(text)
    .replaceAll('\0', '')
    .toWellFormed()
    .trimEnd()
    .replace(/^(?:[^\S\n]*\n)+/, ''); // 첫 줄의 들여쓰기는 목록과 코드에서 뜻이 있어 남긴다.

export function cleanTitle(value) {
  if (typeof value !== 'string') throw new PostError('bad_title');
  const title = tidyTitle(value);
  if (!title || countCharacters(title) > TITLE_MAX) throw new PostError('bad_title');
  return title;
}

export function cleanBody(value) {
  if (typeof value !== 'string') throw new PostError('bad_body');
  const body = tidyBody(value);
  if (!body || countCharacters(body) > BODY_MAX) throw new PostError('bad_body');
  return body;
}

export function checkSlug(value) {
  const match = typeof value === 'string' && value.match(NEW_SLUG);
  if (!match) throw new PostError('bad_slug');
  const [, date, hour, minute, second] = match;
  const time = `${date}T${hour}:${minute}:${second}`;
  const parsed = new Date(`${time}Z`);
  // 2월 30일이나 24시는 다른 시각으로 바뀌므로 다시 적어 비교한다.
  if (Number.isNaN(parsed.getTime()) || !parsed.toISOString().startsWith(time)) throw new PostError('bad_slug');
  return value;
}

// 이미 올라와 있는 글의 slug. 직접 만든 글은 이름이 자유롭다.
export function checkPostSlug(value) {
  if (typeof value !== 'string' || !BLOG_SLUG.test(value)) throw new PostError('bad_slug');
  return value;
}

export function titleLine(title) {
  // js/posts.js는 앞뒤가 같은 따옴표를 벗겨 내므로 한 겹을 더 씌운다.
  const quoted = /^(["']).*\1$/.test(title) ? `"${title}"` : title;
  return `title: ${quoted}`;
}

export function buildPost({ slug, title, body }) {
  return `---\n${titleLine(title)}\ndate: ${slug.slice(0, 10)}\n---\n\n${body}\n`;
}

export function splitPost(text) {
  const plain = normalizeNewlines(text.replace(/^\uFEFF/, ''));
  const head = plain.match(HEAD)?.[0];
  if (head === undefined) throw new PostError('bad_post');
  return { head, body: plain.slice(head.length) };
}

// 제목 줄과 본문만 바꾼 파일 내용을 돌려준다. 달라질 것이 없으면 null을 돌려준다.
export function editPost(text, { title, body }) {
  const { head, body: oldBody } = splitPost(text);
  const lines = head.split('\n');
  const index = lines.findLastIndex((line) => TITLE_LINE.test(line));
  if (index === -1) throw new PostError('bad_post');

  const oldTitle = lines[index].match(TITLE_LINE)[1].trim().replace(/^(["'])(.*)\1$/, '$2');
  const isSameTitle = tidyTitle(oldTitle) === title;
  if (isSameTitle && tidyBody(oldBody) === body) return null;
  if (!isSameTitle) lines[index] = titleLine(title);
  return `${lines.join('\n')}\n\n${body}\n`;
}

export function parseIndex(indexText) {
  let slugs;
  try {
    slugs = JSON.parse(indexText);
  } catch {
    throw new PostError('bad_index');
  }
  const valid = Array.isArray(slugs) && slugs.every((slug) => typeof slug === 'string' && BLOG_SLUG.test(slug));
  if (!valid) throw new PostError('bad_index');
  return slugs;
}

const formatIndex = (slugs) => `${JSON.stringify(slugs, null, 2)}\n`;

export const addSlug = (indexText, slug) => formatIndex([slug, ...parseIndex(indexText)]);

export const removeSlug = (indexText, slug) => formatIndex(parseIndex(indexText).filter((other) => other !== slug));
