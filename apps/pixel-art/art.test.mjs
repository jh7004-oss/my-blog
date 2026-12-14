import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PALETTE, SIZE, cellAt, commit, describeCell, emptyPixels, isEmpty, lineCells, paint, parseSaved, toRgba, undo,
} from './art.js';

const cell = (row, col) => ({ row, col });
const at = (row, col) => row * 16 + col;
const frozen = (cells = {}) => Object.freeze(Array.from({ length: 256 }, (_, i) => cells[i] ?? null));
const freezeArt = (art) => Object.freeze({ pixels: Object.freeze(art.pixels), past: Object.freeze(art.past) });

test('PALETTE: 이름과 색이 서로 다른 16색', () => {
  assert.equal(SIZE, 16);
  assert.equal(PALETTE.length, 16);
  assert.equal(new Set(PALETTE.map(({ name }) => name)).size, 16);
  assert.equal(new Set(PALETTE.map(({ color }) => color)).size, 16);
  for (const { color } of PALETTE) assert.match(color, /^#[0-9a-f]{6}$/);
  assert.deepEqual(PALETTE[0], { name: '검정', color: '#000000' });
  assert.deepEqual(PALETTE[15], { name: '갈색', color: '#8a4b20' });
});

test('emptyPixels, isEmpty', () => {
  assert.deepEqual(emptyPixels(), Array(256).fill(null));
  assert.equal(isEmpty(emptyPixels()), true);
  assert.equal(isEmpty(frozen({ 255: 0 })), false, '0번 검정도 칠한 칸이다');
});

test('cellAt: 칸 경계와 격자 밖', () => {
  assert.deepEqual(cellAt(0, 0, 320), cell(0, 0));
  assert.deepEqual(cellAt(19.9, 20, 320), cell(1, 0));
  assert.deepEqual(cellAt(319.9, 319.9, 320), cell(15, 15));
  assert.deepEqual(cellAt(320, -1, 320), cell(-1, 16));
});

test('lineCells: 한 칸, 가로, 세로, 대각선', () => {
  assert.deepEqual(lineCells(cell(2, 3), cell(2, 3)), [at(2, 3)]);
  assert.deepEqual(lineCells(cell(1, 2), cell(1, 5)), [at(1, 2), at(1, 3), at(1, 4), at(1, 5)]);
  assert.deepEqual(lineCells(cell(4, 0), cell(2, 0)), [at(4, 0), at(3, 0), at(2, 0)]);
  assert.deepEqual(lineCells(cell(0, 2), cell(2, 0)), [at(0, 2), at(1, 1), at(2, 0)]);
});

test('lineCells: 완만한 선도 칸이 끊기지 않는다', () => {
  assert.deepEqual(
    lineCells(cell(0, 0), cell(2, 6)),
    [at(0, 0), at(0, 1), at(1, 2), at(1, 3), at(1, 4), at(2, 5), at(2, 6)],
  );
  for (let end = 0; end < 256; end += 1) {
    const line = lineCells(cell(5, 7), cell(Math.floor(end / 16), end % 16));
    assert.equal(line[0], at(5, 7));
    assert.equal(line.at(-1), end);
    for (let i = 1; i < line.length; i += 1) {
      const rows = Math.abs(Math.floor(line[i] / 16) - Math.floor(line[i - 1] / 16));
      const cols = Math.abs(line[i] % 16 - line[i - 1] % 16);
      assert.equal(Math.max(rows, cols), 1);
    }
  }
});

test('lineCells: 격자 밖의 칸은 뺀다', () => {
  assert.deepEqual(lineCells(cell(3, -2), cell(3, 1)), [at(3, 0), at(3, 1)]);
  assert.deepEqual(lineCells(cell(15, 14), cell(15, 18)), [at(15, 14), at(15, 15)]);
  assert.deepEqual(lineCells(cell(-1, 3), cell(-1, 9)), []);
  assert.deepEqual(lineCells(cell(-1, 0), cell(0, 2)), [1, 2], '행이 -0으로 반올림돼도 된다');
  assert.deepEqual(lineCells(cell(0, -1), cell(2, 0)), [at(1, 0), at(2, 0)]);
  assert.ok(Object.is(lineCells(cell(-1, -1), cell(1, 0))[0], 0), '위치 번호는 -0이 아니다');
});

test('paint: 새 배열을 만들고 입력값은 그대로 둔다', () => {
  const before = frozen({ 0: 4 });
  const indexes = Object.freeze([0, 1, 1]);
  const after = paint(before, indexes, 3);
  assert.deepEqual(after, [...frozen({ 0: 3, 1: 3 })]);
  assert.deepEqual(before, frozen({ 0: 4 }));
  assert.deepEqual(paint(after, [0], null), [...frozen({ 1: 3 })]);
});

test('paint: 달라진 칸이 없으면 받은 배열을 돌려준다', () => {
  const pixels = frozen({ 5: 0 });
  assert.equal(paint(pixels, [5], 0), pixels);
  assert.equal(paint(pixels, [6], null), pixels);
  assert.equal(paint(pixels, [], 2), pixels);
});

test('commit, undo: 한 번에 한 그림씩 되돌린다', () => {
  const [a, b, c] = [frozen(), frozen({ 1: 1 }), frozen({ 2: 2 })];
  const first = freezeArt({ pixels: a, past: [] });
  const second = freezeArt(commit(first, b));
  const third = freezeArt(commit(second, c));
  assert.deepEqual(third, { pixels: c, past: [a, b] });
  assert.equal(commit(third, c), third);
  assert.deepEqual(undo(third), { pixels: b, past: [a] });
  assert.deepEqual(undo(undo(third)), { pixels: a, past: [] });
  assert.equal(undo(first), first);
});

test('commit: 최근 100개만 남긴다', () => {
  let art = { pixels: emptyPixels(), past: [] };
  const history = [art.pixels];
  for (let i = 0; i < 105; i += 1) {
    art = commit(freezeArt(art), paint(art.pixels, [i], 1));
    history.push(art.pixels);
  }
  assert.equal(art.past.length, 100);
  assert.equal(art.past[0], history[5]);
  for (let i = 0; i < 100; i += 1) art = undo(art);
  assert.equal(art.pixels, history[5]);
  assert.equal(undo(art), art);
});

test('toRgba: 크기, 색, 투명한 빈칸', () => {
  const data = toRgba(frozen({ 0: 4, 17: 3, 255: 0 }), 32);
  const pixel = (x, y) => [...data.slice((y * 512 + x) * 4, (y * 512 + x) * 4 + 4)];
  assert.ok(data instanceof Uint8ClampedArray);
  assert.equal(data.length, 512 * 512 * 4);
  assert.deepEqual(pixel(0, 0), [224, 49, 49, 255]);
  assert.deepEqual(pixel(31, 31), [224, 49, 49, 255]);
  assert.deepEqual(pixel(32, 0), [0, 0, 0, 0]);
  assert.deepEqual(pixel(32, 32), [255, 255, 255, 255]);
  assert.deepEqual(pixel(63, 63), [255, 255, 255, 255]);
  assert.deepEqual(pixel(64, 63), [0, 0, 0, 0]);
  assert.deepEqual(pixel(511, 511), [0, 0, 0, 255]);

  let opaque = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] === 255) opaque += 1;
  assert.equal(opaque, 3 * 32 * 32);
  assert.equal(toRgba(emptyPixels(), 1).length, 16 * 16 * 4);
});

test('describeCell: 행과 열은 1부터', () => {
  const pixels = frozen({ [at(2, 4)]: 4, 0: 0 });
  assert.equal(describeCell(pixels, at(2, 4)), '3행 5열, 빨강');
  assert.equal(describeCell(pixels, 0), '1행 1열, 검정');
  assert.equal(describeCell(pixels, 255), '16행 16열, 빈칸');
});

test('parseSaved: 저장한 그림을 그대로 읽는다', () => {
  const pixels = [...frozen({ 0: 0, 100: 15 })];
  assert.deepEqual(parseSaved(JSON.stringify({ pixels })), pixels);
});

test('parseSaved: 잘못된 값이면 null', () => {
  const withValue = (value) => JSON.stringify({ pixels: [value, ...Array(255).fill(null)] });
  const invalid = [
    null, undefined, '', '깨진 값', 'null', '1', '[]', '{}', '{"pixels":null}', '{"pixels":{"length":256}}',
    JSON.stringify({ pixels: Array(255).fill(null) }), JSON.stringify({ pixels: Array(257).fill(null) }),
    withValue(-1), withValue(16), withValue(1.5), withValue('1'), withValue(true), withValue([]),
  ];
  for (const text of invalid) assert.equal(parseSaved(text), null, String(text).slice(0, 40));
});
