// 팔레트와 그림 데이터를 다루는 순수 함수. 화면(DOM)을 모르며 입력값을 변경하지 않는다.
//
// Pixels: 길이 256 배열. 위치는 행 * 16 + 열, 값은 팔레트 번호 또는 빈칸 null
// Art:    { pixels, past } past는 이전 Pixels 목록이고 마지막이 가장 최근이다
// Cell:   { row, col } 격자 밖이면 음수나 16 이상일 수 있다

export const SIZE = 16;

export const PALETTE = [
  { name: '검정', color: '#000000' },
  { name: '진회색', color: '#4b5359' },
  { name: '회색', color: '#9aa3a9' },
  { name: '흰색', color: '#ffffff' },
  { name: '빨강', color: '#e03131' },
  { name: '주황', color: '#f76707' },
  { name: '노랑', color: '#ffd43b' },
  { name: '연두', color: '#94d82d' },
  { name: '초록', color: '#2f9e44' },
  { name: '하늘', color: '#4dabf7' },
  { name: '파랑', color: '#1c5fd0' },
  { name: '남색', color: '#1b2a6b' },
  { name: '보라', color: '#7b3fd1' },
  { name: '분홍', color: '#f783ac' },
  { name: '살구', color: '#ffd3b0' },
  { name: '갈색', color: '#8a4b20' },
];

const CELLS = SIZE * SIZE;
const MAX_PAST = 100;

const inside = (position) => position >= 0 && position < SIZE;

export function emptyPixels() {
  return Array(CELLS).fill(null);
}

export function cellAt(x, y, width) {
  return { row: Math.floor(y / width * SIZE), col: Math.floor(x / width * SIZE) };
}

export function lineCells(from, to) {
  const rows = to.row - from.row;
  const cols = to.col - from.col;
  const steps = Math.max(Math.abs(rows), Math.abs(cols));
  const indexes = [];
  for (let i = 0; i <= steps; i += 1) {
    const row = Math.round(from.row + rows * i / (steps || 1));
    const col = Math.round(from.col + cols * i / (steps || 1));
    // Math.round(-0.5)는 -0이므로 0을 더해 위치 번호를 보통의 0으로 만든다.
    if (inside(row) && inside(col)) indexes.push(row * SIZE + col + 0);
  }
  return indexes;
}

export function paint(pixels, indexes, value) {
  if (indexes.every((index) => pixels[index] === value)) return pixels;
  const next = [...pixels];
  for (const index of indexes) next[index] = value;
  return next;
}

export function commit(art, pixels) {
  if (pixels === art.pixels) return art;
  return { pixels, past: [...art.past, art.pixels].slice(-MAX_PAST) };
}

export function undo(art) {
  if (art.past.length === 0) return art;
  return { pixels: art.past.at(-1), past: art.past.slice(0, -1) };
}

export function isEmpty(pixels) {
  return pixels.every((value) => value === null);
}

export function toRgba(pixels, scale) {
  const side = SIZE * scale;
  const colors = PALETTE.map(({ color }) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)));
  const data = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      const value = pixels[Math.floor(y / scale) * SIZE + Math.floor(x / scale)];
      if (value !== null) data.set([...colors[value], 255], (y * side + x) * 4);
    }
  }
  return data;
}

export function describeCell(pixels, index) {
  const name = PALETTE[pixels[index]]?.name ?? '빈칸';
  return `${Math.floor(index / SIZE) + 1}행 ${index % SIZE + 1}열, ${name}`;
}

export function parseSaved(text) {
  try {
    const { pixels } = JSON.parse(text);
    const valid = Array.isArray(pixels) && pixels.length === CELLS
      && pixels.every((value) => value === null || (Number.isInteger(value) && value >= 0 && value < PALETTE.length));
    return valid ? pixels : null;
  } catch {
    return null;
  }
}
