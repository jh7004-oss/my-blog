// 화면에서 쓰는 순수 함수

const KOREA_OFFSET_MS = 9 * 60 * 60 * 1000;

// 한국 시간으로 2026-12-25-143012 형식의 slug를 만든다.
export function makeSlug(ms) {
  const [date, time] = new Date(ms + KOREA_OFFSET_MS).toISOString().split('T');
  return `${date}-${time.slice(0, 8).replaceAll(':', '')}`;
}

// 임시 저장한 글을 읽는다. 읽을 수 없는 값이면 null을 돌려준다.
export function parseDraft(text) {
  try {
    const { title, body, slug } = JSON.parse(text);
    if (typeof title !== 'string' || typeof body !== 'string') return null;
    return { title, body, slug: typeof slug === 'string' ? slug : null };
  } catch {
    return null;
  }
}

// 고치던 글을 읽는다. 읽을 수 없는 값이면 null을 돌려준다.
export function parseEditDraft(text) {
  try {
    const { slug, version, publishedTitle, title, body } = JSON.parse(text);
    const draft = { slug, version, publishedTitle, title, body };
    return Object.values(draft).every((value) => typeof value === 'string') ? draft : null;
  } catch {
    return null;
  }
}
