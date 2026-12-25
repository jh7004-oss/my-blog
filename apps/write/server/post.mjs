// 글 파일과 글 목록의 내용을 만드는 순수 함수. 서버와 화면이 같은 규칙을 쓴다.

const TITLE_MAX = 100;
const BODY_MAX = 100_000;
const BLOG_SLUG = /^[a-z0-9-]+$/;
const NEW_SLUG = /^(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})$/;

export class PostError extends Error {
  constructor(code) {
    super(code);
    this.name = 'PostError';
    this.code = code;
  }
}

// 이모지도 한 글자로 센다.
const countCharacters = (text) => [...text].length;

export function cleanTitle(value) {
  if (typeof value !== 'string') throw new PostError('bad_title');
  const title = value.toWellFormed().replace(/[\s\p{Cc}]+/gu, ' ').trim();
  if (!title || countCharacters(title) > TITLE_MAX) throw new PostError('bad_title');
  return title;
}

export function cleanBody(value) {
  if (typeof value !== 'string') throw new PostError('bad_body');
  const body = value
    .replace(/\r\n?/g, '\n')
    .replaceAll('\0', '')
    .toWellFormed()
    .trimEnd()
    .replace(/^(?:[^\S\n]*\n)+/, ''); // 첫 줄의 들여쓰기는 목록과 코드에서 뜻이 있어 남긴다.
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

export function buildPost({ slug, title, body }) {
  // js/posts.js는 앞뒤가 같은 따옴표를 벗겨 내므로 한 겹을 더 씌운다.
  const quoted = /^(["']).*\1$/.test(title) ? `"${title}"` : title;
  return `---\ntitle: ${quoted}\ndate: ${slug.slice(0, 10)}\n---\n\n${body}\n`;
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

export function addSlug(indexText, slug) {
  return `${JSON.stringify([slug, ...parseIndex(indexText)], null, 2)}\n`;
}
