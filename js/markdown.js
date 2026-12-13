// 마크다운 → HTML 변환. DOM에 의존하지 않으며, 원문의 HTML은 모두 이스케이프한다.

const FENCE = /^\s*(`{3,}|~{3,})\s*([^`]*)$/;
const HEADING = /^\s*(#{1,6})(?:\s+(.*))?$/;
const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s*> ?/;
// "2026. 12. 14."처럼 연도로 시작하는 문장이 목록이 되지 않도록 번호는 세 자리까지만 받는다.
const LIST_ITEM = /^(\s*)([-*+]|\d{1,3}[.)])(\s+|$)(.*)$/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

const ESCAPABLE = /[!-/:-@[-`{-~]/;
const ENTITY = /&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});/iy;
const BARE_URL = /https?:\/\/[^\s<>]+/iy;
const ANGLE_URL = /<((?:https?:\/\/|mailto:)[^\s<>]+)>/iy;
const LINK_TARGET = /\(\s*(?:<([^<>\n]*)>|((?:\\.|[^\s()\\]|\((?:\\.|[^\s()\\])*\))*))(?:\s+(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'))?\s*\)/y;

export function renderMarkdown(source) {
  const lines = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  return renderBlocks(lines, { tight: false, ids: new Map() });
}

export function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 허용된 주소면 정리해서 돌려주고, 아니면 null을 돌려준다.
export function safeUrl(url) {
  // 브라우저는 주소 안의 제어 문자를 무시하므로("java\nscript:") 검사 전에 없앤다.
  const cleaned = url.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const scheme = cleaned.match(/^([^/?#:]*):/);
  if (scheme && !/^(https?|mailto)$/i.test(scheme[1])) return null;
  return cleaned;
}

/* ---------- 블록 ---------- */

function renderBlocks(lines, context) {
  const html = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    let block;

    if (isBlank(line)) {
      i += 1;
      continue;
    }

    if (FENCE.test(line)) block = readFence(lines, i);
    else if (HEADING.test(line)) block = readHeading(lines, i, context);
    else if (RULE.test(line)) block = { html: '<hr>', next: i + 1 };
    else if (QUOTE.test(line)) block = readQuote(lines, i, context);
    else if (LIST_ITEM.test(line)) block = readList(lines, i, context);
    else if (isTableStart(lines, i)) block = readTable(lines, i);
    else block = readParagraph(lines, i, context);

    html.push(block.html);
    i = block.next;
  }

  return html.join('\n');
}

function readFence(lines, start) {
  const [, marker, info] = lines[start].match(FENCE);
  const indent = indentOf(lines[start]);
  const code = [];
  let i = start + 1;

  while (i < lines.length && !closesFence(lines[i], marker)) {
    code.push(stripIndent(lines[i], indent));
    i += 1;
  }

  const language = info.trim().split(/\s+/)[0];
  const attribute = language ? ` class="language-${escapeHtml(language)}"` : '';
  const body = code.length ? `${escapeHtml(code.join('\n'))}\n` : '';
  return { html: `<pre><code${attribute}>${body}</code></pre>`, next: i + 1 };
}

function closesFence(line, marker) {
  const text = line.trim();
  return text.length >= marker.length && text === marker[0].repeat(text.length);
}

function readHeading(lines, start, context) {
  const [, hashes, rawText = ''] = lines[start].match(HEADING);
  const text = rawText.trim().replace(/(^|\s)#+$/, '').trim();
  const content = renderInline(text);
  const id = uniqueId(content, context.ids);
  const level = hashes.length;
  return { html: `<h${level} id="${id}">${content}</h${level}>`, next: start + 1 };
}

function uniqueId(html, ids) {
  const base = html
    .replace(/<[^>]*>/g, '')
    .replace(/&[^;\s]+;/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s+/g, '-') || 'section';

  let id = base;
  for (let n = ids.get(base) ?? 1; ids.has(id); n += 1) {
    id = `${base}-${n}`;
    ids.set(base, n + 1);
  }
  ids.set(id, 1);
  return id;
}

function readQuote(lines, start, context) {
  const inner = [];
  let i = start;

  while (i < lines.length) {
    if (QUOTE.test(lines[i])) inner.push(lines[i].replace(QUOTE, ''));
    else if (canContinueLazily(lines, i, inner.at(-1))) inner.push(lines[i]);
    else break;
    i += 1;
  }

  const content = renderBlocks(inner, { ...context, tight: false });
  return { html: `<blockquote>\n${content}\n</blockquote>`, next: i };
}

function readList(lines, start, context) {
  const first = lines[start].match(LIST_ITEM);
  const ordered = /\d/.test(first[2]);
  const items = [];
  let loose = false;
  let i = start;

  while (i < lines.length) {
    const match = lines[i].match(LIST_ITEM);
    if (!match || /\d/.test(match[2]) !== ordered || RULE.test(lines[i])) break;

    const item = readListItem(lines, i, match);
    items.push(item.lines);
    loose ||= item.loose;
    i = item.next;

    const next = skipBlank(lines, i);
    if (next === i) continue;
    const sibling = lines[next]?.match(LIST_ITEM);
    if (!sibling || /\d/.test(sibling[2]) !== ordered || RULE.test(lines[next])) break;
    loose = true;
    i = next;
  }

  const tag = ordered ? 'ol' : 'ul';
  const number = ordered ? Number.parseInt(first[2], 10) : 1;
  const attribute = number === 1 ? '' : ` start="${number}"`;
  const body = items
    .map((item) => `<li>${renderBlocks(item, { ...context, tight: !loose })}</li>`)
    .join('\n');
  return { html: `<${tag}${attribute}>\n${body}\n</${tag}>`, next: i };
}

// 항목 하나와 그 안에 들여 쓴 줄을 모은다. 두 칸 이상 들여 쓰면 항목의 내용으로 본다.
function readListItem(lines, start, match) {
  const [, , marker, gap, text] = match;
  const base = indentOf(lines[start]);
  const childIndent = base + 2;
  let strip = base + marker.length + (text && gap.length <= 4 ? gap.length : 1);
  let hasChild = false;
  let loose = false;
  let fence = null;
  const collected = [text];
  if (FENCE.test(text)) fence = text.match(FENCE)[1];
  let i = start + 1;

  while (i < lines.length) {
    const line = lines[i];

    if (isBlank(line)) {
      const next = skipBlank(lines, i);
      if (next >= lines.length || indentOf(lines[next]) < childIndent) break;
      if (!fence && !LIST_ITEM.test(lines[next])) loose = true;
      while (i < next) {
        collected.push('');
        i += 1;
      }
      continue;
    }

    if (indentOf(line) >= childIndent) {
      if (!hasChild) strip = Math.min(strip, indentOf(line));
      hasChild = true;
      collected.push(stripIndent(line, strip));
      if (fence) {
        if (closesFence(line, fence)) fence = null;
      } else if (FENCE.test(line)) {
        fence = line.match(FENCE)[1];
      }
    } else if (!fence && canContinueLazily(lines, i, collected.at(-1))) {
      collected.push(line);
    } else {
      break;
    }
    i += 1;
  }

  return { lines: collected, loose, next: i };
}

function isTableStart(lines, i) {
  const divider = lines[i + 1];
  return (
    divider !== undefined &&
    lines[i].includes('|') &&
    divider.includes('|') &&
    TABLE_DIVIDER.test(divider) &&
    splitRow(lines[i]).length === splitRow(divider).length
  );
}

function readTable(lines, start) {
  const header = splitRow(lines[start]);
  const alignments = splitRow(lines[start + 1]).map((cell) => {
    if (/^:.*:$/.test(cell)) return 'center';
    if (cell.endsWith(':')) return 'right';
    return '';
  });

  const renderRow = (cells, tag) => {
    const columns = alignments.map((align, n) => {
      const attribute = align ? ` class="align-${align}"` : '';
      return `<${tag}${attribute}>${renderInline(cells[n] ?? '')}</${tag}>`;
    });
    return `<tr>${columns.join('')}</tr>`;
  };

  const rows = [];
  let i = start + 2;
  while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines, i)) {
    rows.push(renderRow(splitRow(lines[i]), 'td'));
    i += 1;
  }

  const body = rows.length ? `\n<tbody>\n${rows.join('\n')}\n</tbody>` : '';
  const html = `<div class="table-wrap"><table>\n<thead>\n${renderRow(header, 'th')}\n</thead>${body}\n</table></div>`;
  return { html, next: i };
}

// 인라인 코드 안의 |와 \|는 칸을 나누지 않는다.
function splitRow(line) {
  const row = line.trim();
  const cells = [];
  let cell = '';
  let i = row.startsWith('|') ? 1 : 0;

  while (i < row.length) {
    if (row[i] === '\\' && row[i + 1] === '|') {
      cell += '|';
      i += 2;
    } else if (row[i] === '\\' && i + 1 < row.length) {
      cell += row.slice(i, i + 2);
      i += 2;
    } else if (row[i] === '`') {
      const end = matchCode(row, i)?.end ?? i + runLength(row, i);
      cell += row.slice(i, end).replaceAll('\\|', '|');
      i = end;
    } else if (row[i] === '|') {
      cells.push(cell.trim());
      cell = '';
      i += 1;
    } else {
      cell += row[i];
      i += 1;
    }
  }

  if (cell.trim() || !row.endsWith('|')) cells.push(cell.trim());
  return cells;
}

function readParagraph(lines, start, context) {
  const text = [lines[start]];
  let i = start + 1;
  while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines, i)) {
    text.push(lines[i]);
    i += 1;
  }
  const content = renderInline(text.map((line) => line.trimStart()).join('\n').trimEnd());
  return { html: context.tight ? content : `<p>${content}</p>`, next: i };
}

// 문단 중간에서 새 블록을 시작할 수 있는 줄인지 확인한다.
function startsBlock(lines, i) {
  const line = lines[i];
  if (FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line)) return true;
  const item = line.match(LIST_ITEM);
  if (item && item[4] && (!/\d/.test(item[2]) || Number.parseInt(item[2], 10) === 1)) return true;
  return isTableStart(lines, i);
}

// 인용이나 목록의 문단이 들여쓰기나 > 없이 다음 줄로 이어지는 경우를 허용한다.
function canContinueLazily(lines, i, previous) {
  return (
    previous !== undefined &&
    !isBlank(previous) &&
    !isBlank(lines[i]) &&
    !FENCE.test(previous) &&
    !HEADING.test(previous) &&
    !RULE.test(previous) &&
    !LIST_ITEM.test(lines[i]) &&
    !startsBlock(lines, i)
  );
}

function isBlank(line) {
  return line.trim() === '';
}

function skipBlank(lines, i) {
  let next = i;
  while (next < lines.length && isBlank(lines[next])) next += 1;
  return next;
}

// 들여쓰기 폭을 잰다. 탭은 네 칸 단위로 맞춘다.
function indentOf(line) {
  let width = 0;
  for (const char of line) {
    if (char === ' ') width += 1;
    else if (char === '\t') width += 4 - (width % 4);
    else break;
  }
  return width;
}

function stripIndent(line, amount) {
  let width = 0;
  let i = 0;
  while (width < amount && (line[i] === ' ' || line[i] === '\t')) {
    width += line[i] === ' ' ? 1 : 4 - (width % 4);
    i += 1;
  }
  return ' '.repeat(Math.max(0, width - amount)) + line.slice(i);
}

/* ---------- 인라인 ---------- */

function renderInline(text, insideLink = false) {
  let html = '';
  let i = 0;

  while (i < text.length) {
    const token = readInline(text, i, insideLink);
    html += token.html;
    i = token.end;
  }
  return html;
}

function readInline(text, i, insideLink) {
  const char = text[i];

  if (char === '\\') {
    if (text[i + 1] === '\n') return { html: '<br>\n', end: i + 2 };
    if (ESCAPABLE.test(text[i + 1] ?? '')) return { html: escapeHtml(text[i + 1]), end: i + 2 };
  }

  if (char === ' ') {
    const run = runLength(text, i);
    if (text[i + run] === '\n') return { html: run >= 2 ? '<br>\n' : '\n', end: i + run + 1 };
    return { html: text.slice(i, i + run), end: i + run };
  }

  if (char === '`') {
    const code = matchCode(text, i);
    if (code) return { html: `<code>${escapeHtml(code.content)}</code>`, end: code.end };
    const run = runLength(text, i);
    return { html: text.slice(i, i + run), end: i + run };
  }

  if (char === '!' && text[i + 1] === '[') {
    const image = matchLink(text, i + 1);
    if (image) return { html: renderImage(image), end: image.end };
  }

  if (char === '[') {
    const link = matchLink(text, i);
    if (link) return { html: renderLink(link, insideLink), end: link.end };
  }

  if (char === '<') {
    const match = matchAt(ANGLE_URL, text, i);
    if (match) return { html: renderAutoLink(match[1], insideLink), end: i + match[0].length };
  }

  if ((char === 'h' || char === 'H') && !/[a-z\d]/i.test(text[i - 1] ?? '')) {
    const match = matchAt(BARE_URL, text, i);
    if (match) {
      const url = trimUrl(match[0]);
      return { html: renderAutoLink(url, insideLink), end: i + url.length };
    }
  }

  if (char === '&') {
    const match = matchAt(ENTITY, text, i);
    if (match) return { html: match[0], end: i + match[0].length };
  }

  if (char === '*' || char === '_' || char === '~') {
    const emphasis = matchEmphasis(text, i);
    if (emphasis) {
      const content = renderInline(emphasis.content, insideLink);
      return { html: emphasis.wrap(content), end: emphasis.end };
    }
    const run = runLength(text, i);
    return { html: text.slice(i, i + run), end: i + run };
  }

  return { html: escapeHtml(char), end: i + 1 };
}

const WRAPPERS = {
  1: (content) => `<em>${content}</em>`,
  2: (content) => `<strong>${content}</strong>`,
  3: (content) => `<em><strong>${content}</strong></em>`,
};

function matchEmphasis(text, i) {
  const char = text[i];
  const run = runLength(text, i);
  const after = text[i + run] ?? ' ';
  if (/\s/.test(after)) return null;

  if (char === '~') {
    const end = run === 2 ? findCloser(text, i + 2, char, 2) : -1;
    if (end < 0) return null;
    return { content: text.slice(i + 2, end), end: end + 2, wrap: (content) => `<del>${content}</del>` };
  }

  // snake_case 같은 단어 안의 밑줄은 강조로 보지 않는다.
  if (char === '_' && /[\p{L}\p{N}]/u.test(text[i - 1] ?? '')) return null;
  if (run > 3) return null;

  const pick = (size) => {
    const end = findCloser(text, i + size, char, size);
    return end < 0 ? null : { content: text.slice(i + size, end), end: end + size, wrap: WRAPPERS[size] };
  };

  if (run < 3) return pick(run);
  const whole = pick(3);
  if (whole) return whole;
  // ***a** b* 와 ***a* b** 는 더 뒤에서 닫히는 쪽이 바깥 강조다.
  const [em, strong] = [pick(1), pick(2)];
  if (em && strong) return em.end > strong.end ? em : strong;
  return em ?? strong;
}

function findCloser(text, from, char, size) {
  let i = from;
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2;
    } else if (text[i] === '`') {
      i = matchCode(text, i)?.end ?? i + runLength(text, i);
    } else if (text[i] === '[') {
      i = matchLink(text, i)?.end ?? i + 1;
    } else if (text[i] === char) {
      const run = runLength(text, i);
      const closes =
        i > from &&
        !/\s/.test(text[i - 1]) &&
        (run === size || (run === 3 && size < 3)) &&
        !(char === '_' && /[a-z\d]/i.test(text[i + run] ?? ''));
      if (closes) return i + run - size;
      i += run;
    } else {
      i += 1;
    }
  }
  return -1;
}

function matchCode(text, i) {
  const size = runLength(text, i);
  let end = i + size;
  while (end < text.length) {
    if (text[end] !== '`') {
      end += 1;
      continue;
    }
    const run = runLength(text, end);
    if (run === size) {
      let content = text.slice(i + size, end).replace(/\n/g, ' ');
      if (/^ .*[^ ].* $/.test(content) || /^ [^ ] $/.test(content)) content = content.slice(1, -1);
      return { content, end: end + size };
    }
    end += run;
  }
  return null;
}

// [글자](주소 "제목") 형태를 찾는다. i는 여는 대괄호의 위치다.
function matchLink(text, i) {
  let depth = 0;
  let close = i;
  for (; close < text.length; close += 1) {
    if (text[close] === '\\') {
      close += 1;
    } else if (text[close] === '`') {
      close = (matchCode(text, close)?.end ?? close + runLength(text, close)) - 1;
    } else if (text[close] === '[') {
      depth += 1;
    } else if (text[close] === ']') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  if (close >= text.length) return null;

  const target = matchAt(LINK_TARGET, text, close + 1);
  if (!target) return null;
  return {
    label: text.slice(i + 1, close),
    url: unescapeMarkdown(target[1] ?? target[2] ?? ''),
    title: unescapeMarkdown(target[3] ?? target[4] ?? ''),
    end: close + 1 + target[0].length,
  };
}

function renderLink({ label, url, title }, insideLink) {
  const content = renderInline(label, true);
  const href = safeUrl(url);
  if (insideLink || href === null) return content;
  return `<a href="${escapeHtml(href)}"${titleAttribute(title)}>${content}</a>`;
}

function renderImage({ label, url, title }) {
  const alt = escapeHtml(unescapeMarkdown(label));
  const src = safeUrl(url);
  if (!src) return alt;
  return `<img src="${escapeHtml(src)}" alt="${alt}"${titleAttribute(title)} loading="lazy">`;
}

function renderAutoLink(url, insideLink) {
  const text = escapeHtml(url.replace(/^mailto:/i, ''));
  return insideLink ? text : `<a href="${escapeHtml(url)}">${text}</a>`;
}

function titleAttribute(title) {
  return title ? ` title="${escapeHtml(title)}"` : '';
}

// 문장 끝의 부호와 짝이 맞지 않는 닫는 괄호는 주소에서 뺀다.
function trimUrl(url) {
  let result = url;
  for (;;) {
    const last = result.at(-1);
    const unbalanced = last === ')' && result.split(')').length > result.split('(').length;
    if (!unbalanced && !/[.,:;!?'"*_~]/.test(last)) return result;
    result = result.slice(0, -1);
  }
}

function unescapeMarkdown(text) {
  return text.replace(/\\([!-/:-@[-`{-~])/g, '$1');
}

function runLength(text, i) {
  let end = i;
  while (text[end] === text[i]) end += 1;
  return end - i;
}

function matchAt(pattern, text, i) {
  pattern.lastIndex = i;
  return pattern.exec(text);
}
