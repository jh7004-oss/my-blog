// 입력, 화면 그리기, 자동 저장, PNG 만들기. 그림 데이터를 다루는 함수는 art.js에 있다.

import {
  PALETTE, SIZE, cellAt, commit, describeCell, emptyPixels, isEmpty, lineCells, paint, parseSaved, toRgba, undo,
} from './art.js';

const STORAGE_KEY = 'my-blog-pixel-art';
const PNG_SCALE = 32;
const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

const $ = (id) => document.getElementById(id);
const board = $('board');
const cursorElement = $('cursor');
const result = $('result');
const cellElements = Array.from({ length: SIZE * SIZE }, () => document.createElement('div'));

let art;
let shown = emptyPixels(); // 지금 화면에 그려져 있는 그림
let color = 0; // 고른 팔레트 번호. 지우개는 null
let stroke = null; // 긋는 중인 획 { pointerId, value, last, pixels }
let cursor = { row: 0, col: 0 };
let saving = false;

// 자동 저장

function load() {
  try {
    return parseSaved(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

function store() {
  let warning = '';
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ pixels: art.pixels }));
  } catch {
    warning = '이 브라우저에서는 그림이 자동 저장되지 않습니다. 나가기 전에 PNG로 저장해 주세요.';
  }
  // 같은 글을 다시 넣으면 화면 낭독기가 획마다 되풀이해 읽을 수 있다.
  if ($('save-warning').textContent !== warning) $('save-warning').textContent = warning;
}

// 그리기

function render(pixels) {
  pixels.forEach((value, index) => {
    if (value !== shown[index]) cellElements[index].style.backgroundColor = PALETTE[value]?.color ?? '';
  });
  shown = pixels;
}

function notify(message) {
  $('notice').textContent = message;
}

function setArt(next, message = '') {
  if (next === art) return;
  art = next;
  render(art.pixels);
  store();
  notify(message);
}

// 획

function extendStroke(event) {
  const { left, top, width } = board.getBoundingClientRect();
  const cell = cellAt(event.clientX - left, event.clientY - top, width);
  stroke.pixels = paint(stroke.pixels, lineCells(stroke.last ?? cell, cell), stroke.value);
  stroke.last = cell;
  render(stroke.pixels);
}

function endStroke() {
  if (!stroke) return;
  const { pixels } = stroke;
  stroke = null;
  setArt(commit(art, pixels));
}

board.addEventListener('pointerdown', (event) => {
  cursorElement.hidden = true;
  if (!event.isPrimary || event.button !== 0) return;
  endStroke();
  stroke = { pointerId: event.pointerId, value: color, last: null, pixels: art.pixels };
  extendStroke(event);
  board.setPointerCapture(event.pointerId);
});

board.addEventListener('pointermove', (event) => {
  if (event.pointerId !== stroke?.pointerId) return;
  extendStroke(event);
  // 오른쪽 버튼도 누른 채 왼쪽 버튼을 떼면 pointerup 대신 pointermove가 온다.
  if (!(event.buttons & 1)) endStroke();
});

board.addEventListener('pointerup', (event) => {
  if (event.pointerId !== stroke?.pointerId) return;
  extendStroke(event);
  endStroke();
});

for (const type of ['pointercancel', 'lostpointercapture']) {
  board.addEventListener(type, (event) => {
    if (event.pointerId === stroke?.pointerId) endStroke();
  });
}

// touch-action만 쓰면 Chrome이 빠른 획을 관성 스크롤로 여겨 바로 다음 탭의 click을 없앤다.
board.addEventListener('touchmove', (event) => {
  if (event.cancelable) event.preventDefault();
}, { passive: false });

// 키보드

function showCursor() {
  cursorElement.style.setProperty('--row', cursor.row);
  cursorElement.style.setProperty('--col', cursor.col);
  cursorElement.hidden = false;
  $('cell-status').textContent = describeCell(art.pixels, cursor.row * SIZE + cursor.col);
}

board.addEventListener('focus', () => {
  if (board.matches(':focus-visible')) showCursor();
});
board.addEventListener('blur', () => {
  cursorElement.hidden = true;
});

board.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  const arrow = ARROWS[event.key];
  if (!arrow && event.key !== ' ' && event.key !== 'Enter') return;
  event.preventDefault();
  endStroke();
  if (arrow) {
    const clamp = (position) => Math.min(Math.max(position, 0), SIZE - 1);
    cursor = { row: clamp(cursor.row + arrow[0]), col: clamp(cursor.col + arrow[1]) };
  } else {
    setArt(commit(art, paint(art.pixels, lineCells(cursor, cursor), color)));
  }
  showCursor();
});

document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
  if (event.key.toLowerCase() !== 'z' || result.open) return;
  event.preventDefault();
  undoLast();
});

// 버튼

function undoLast() {
  endStroke();
  if (art.past.length === 0) notify('되돌릴 것이 없습니다.');
  else setArt(undo(art), '되돌렸습니다.');
}

function clearAll() {
  endStroke();
  if (isEmpty(art.pixels)) notify('이미 비어 있습니다.');
  else setArt(commit(art, emptyPixels()), '모두 지웠습니다. 되돌리기로 복구할 수 있습니다.');
}

async function makePng(pixels) {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE * PNG_SCALE;
  canvas.height = SIZE * PNG_SCALE;
  const image = new ImageData(toRgba(pixels, PNG_SCALE), canvas.width, canvas.height);
  canvas.getContext('2d').putImageData(image, 0, 0);
  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob || !dataUrl.startsWith('data:image/png')) throw new Error('PNG를 만들지 못했다');
  return { dataUrl, blob };
}

function download(blob) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'pixel-art.png';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

async function savePng() {
  if (saving) return;
  endStroke();
  if (isEmpty(art.pixels)) {
    notify('먼저 그림을 그려 주세요.');
    return;
  }
  saving = true;
  try {
    const { dataUrl, blob } = await makePng(art.pixels);
    download(blob);
    $('result-image').src = dataUrl;
    notify('');
    result.showModal();
  } catch {
    notify('PNG를 만들지 못했습니다. 그림은 그대로 있으니 다시 시도해 주세요.');
  } finally {
    saving = false;
  }
}

$('undo').addEventListener('click', undoLast);
$('clear').addEventListener('click', clearAll);
$('save').addEventListener('click', savePng);

// Enter를 누르고 있으면 저장과 창 닫기가 되풀이되어 파일이 여러 개 생긴다.
for (const element of [$('save'), result]) {
  element.addEventListener('keydown', (event) => {
    if (event.repeat && event.key === 'Enter') event.preventDefault();
  });
}

$('colors').addEventListener('change', (event) => {
  color = event.target.value === 'eraser' ? null : Number(event.target.value);
  $('selected').textContent = `선택: ${PALETTE[color]?.name ?? '지우개'}`;
});

// 시작

$('cells').append(...cellElements);
$('palette').append(...PALETTE.map(({ name, color: background }, index) => {
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = 'color';
  input.value = index;
  input.checked = index === color;
  input.autocomplete = 'off';
  input.ariaLabel = name;
  input.style.backgroundColor = background;
  return input;
}));

art = { pixels: load() ?? emptyPixels(), past: [] };
render(art.pixels);
store();
