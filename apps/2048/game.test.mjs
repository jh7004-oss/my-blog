import test from 'node:test';
import assert from 'node:assert/strict';
import { addRandomTile, canMove, continueGame, moveBoard, newGame, parseSaved, play, slideLine } from './game.js';

// 0은 빈칸. id는 위치 + 1로 붙인다.
const toTiles = (values) => values.map((value, index) => (value ? { id: index + 1, value } : null));
const toValues = (tiles) => tiles.map((tile) => tile?.value ?? 0);
const makeGame = (values, extra) => ({
  board: toTiles(values), score: 0, nextId: 17, reached: false, status: 'playing', ...extra,
});
const sequence = (...numbers) => () => {
  assert.ok(numbers.length > 0, 'random을 예상보다 많이 불렀다');
  return numbers.shift();
};
const noRandom = sequence();

const EMPTY = Array(16).fill(0);
const STUCK = [2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2];
const BEFORE_OVER = [0, 8, 16, 32, 16, 32, 64, 128, 8, 16, 32, 64, 16, 32, 64, 128];

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

test('slideLine: 계획의 규칙 예', () => {
  const cases = [
    [[2, 2, 2, 2], [4, 4, 0, 0], 8],
    [[4, 2, 2, 0], [4, 4, 0, 0], 4],
    [[2, 2, 2, 0], [4, 2, 0, 0], 4],
    [[2, 0, 0, 2], [4, 0, 0, 0], 4],
    [[2, 4, 2, 0], [2, 4, 2, 0], 0],
    [[0, 0, 0, 0], [0, 0, 0, 0], 0],
    [[2, 2, 4, 8], [4, 4, 8, 0], 4],
  ];
  for (const [before, after, gained] of cases) {
    const result = slideLine(deepFreeze(toTiles(before)));
    assert.deepEqual(toValues(result.line), after, before.join(' '));
    assert.equal(result.gained, gained, before.join(' '));
  }
});

test('slideLine: 벽 쪽 타일이 id를 유지하고 사라진 타일을 알려 준다', () => {
  assert.deepEqual(slideLine(toTiles([2, 2, 2, 2])), {
    line: [{ id: 1, value: 4 }, { id: 3, value: 4 }, null, null],
    gained: 8,
    absorbed: [{ id: 2, index: 0, intoId: 1 }, { id: 4, index: 1, intoId: 3 }],
  });
});

test('moveBoard: 네 방향으로 벽에 가까운 쌍부터 합친다', () => {
  const row = toTiles([0, 0, 0, 0, 2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const column = toTiles([0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0]);
  const cases = [
    [row, 'left', { 4: 4, 5: 2 }, { id: 6, index: 4, intoId: 5 }],
    [row, 'right', { 7: 4, 6: 2 }, { id: 6, index: 7, intoId: 7 }],
    [column, 'up', { 1: 4, 5: 2 }, { id: 6, index: 1, intoId: 2 }],
    [column, 'down', { 13: 4, 9: 2 }, { id: 6, index: 13, intoId: 10 }],
  ];
  for (const [board, direction, filled, absorbed] of cases) {
    const result = moveBoard(deepFreeze(board), direction);
    assert.deepEqual(toValues(result.board), EMPTY.map((_, index) => filled[index] ?? 0), direction);
    assert.deepEqual(result.absorbed, [absorbed], direction);
    assert.equal(result.gained, 4, direction);
    assert.equal(result.moved, true, direction);
  }
});

test('moveBoard: 변화가 없으면 moved가 false다', () => {
  const board = toTiles([2, 4, 2, 0, ...Array(12).fill(0)]);
  assert.equal(moveBoard(board, 'left').moved, false);
  assert.equal(moveBoard(board, 'up').moved, false);
  assert.equal(moveBoard(board, 'right').moved, true);
});

test('addRandomTile: 위치와 값을 차례로 고른다', () => {
  const board = deepFreeze(toTiles([2, 0, 2, 0, 0, ...Array(11).fill(2)]));
  assert.deepEqual(addRandomTile(board, 99, sequence(0, 0.8999))[1], { id: 99, value: 2 });
  assert.deepEqual(addRandomTile(board, 99, sequence(0.5, 0.9))[3], { id: 99, value: 4 });
  assert.deepEqual(addRandomTile(board, 99, sequence(0.9999, 0))[4], { id: 99, value: 2 });
});

test('addRandomTile: 빈칸이 없으면 그대로다', () => {
  assert.deepEqual(addRandomTile(toTiles(STUCK), 99, noRandom), toTiles(STUCK));
});

test('canMove', () => {
  assert.equal(canMove(toTiles(STUCK)), false);
  assert.equal(canMove(toTiles(STUCK.with(15, 0))), true);
  assert.equal(canMove(toTiles(STUCK.with(15, 4))), true);
  // 위치 3과 4는 번호만 이어질 뿐 서로 다른 줄의 끝과 처음이다.
  assert.equal(canMove(toTiles([2, 4, 8, 16, 16, 32, 64, 128, 2, 4, 8, 16, 16, 32, 64, 128])), false);
});

test('newGame', () => {
  const game = newGame(sequence(0, 0, 0, 0.95));
  assert.deepEqual(game, {
    board: [{ id: 1, value: 2 }, { id: 2, value: 4 }, ...Array(14).fill(null)],
    score: 0, nextId: 3, reached: false, status: 'playing',
  });
});

test('play: 점수를 더하고 새 타일을 하나 넣는다', () => {
  const game = deepFreeze(makeGame([2, 2, ...Array(14).fill(0)], { score: 10 }));
  const result = play(game, 'left', sequence(0, 0));
  assert.deepEqual(result, {
    game: {
      board: [{ id: 1, value: 4 }, { id: 17, value: 2 }, ...Array(14).fill(null)],
      score: 14, nextId: 18, reached: false, status: 'playing',
    },
    moved: true, gained: 4, absorbed: [{ id: 2, index: 0, intoId: 1 }], newId: 17,
  });
});

test('play: 움직임이 없거나 게임 중이 아니면 원래 게임을 돌려준다', () => {
  const values = [2, 4, ...Array(14).fill(0)];
  for (const [game, direction] of [
    [makeGame(values), 'left'],
    [makeGame(values, { status: 'won' }), 'right'],
    [makeGame(values, { status: 'over' }), 'right'],
  ]) {
    const result = play(game, direction, noRandom);
    assert.equal(result.game, game);
    assert.deepEqual(result, { game, moved: false, gained: 0, absorbed: [], newId: null });
  }
});

test('play: 2048 달성은 한 번만 알린다', () => {
  const values = [1024, 1024, ...Array(14).fill(0)];
  const first = play(makeGame(values), 'left', sequence(0, 0)).game;
  assert.equal(first.status, 'won');
  assert.equal(first.reached, true);
  assert.equal(first.score, 2048);
  assert.equal(play(makeGame(values, { reached: true }), 'left', sequence(0, 0)).game.status, 'playing');
});

test('play: 새 타일까지 놓고 움직일 수 없으면 게임 오버다', () => {
  const { game } = play(makeGame(BEFORE_OVER), 'left', sequence(0, 0));
  assert.equal(game.status, 'over');
  assert.equal(game.reached, false);
});

test('continueGame', () => {
  const won = deepFreeze(makeGame([2048, ...Array(15).fill(0)], { reached: true, status: 'won' }));
  assert.deepEqual(continueGame(won), { ...won, status: 'playing' });
  assert.equal(continueGame({ ...won, board: toTiles(STUCK) }).status, 'over');
  const playing = makeGame([2, ...Array(15).fill(0)]);
  assert.equal(continueGame(playing), playing);
});

test('parseSaved: 저장한 값을 그대로 읽는다', () => {
  for (const game of [
    makeGame([2, 131072, ...Array(14).fill(0)], { score: 8 }),
    makeGame([2048, 2, ...Array(14).fill(0)], { reached: true, status: 'won' }),
    makeGame(STUCK, { status: 'over' }),
  ]) {
    assert.deepEqual(parseSaved(JSON.stringify({ best: 20, game })), { best: 20, game });
  }
});

test('parseSaved: 읽을 수 없는 값이면 처음 상태다', () => {
  for (const text of [null, undefined, '', '깨진 값', 'null', '1', '[]', '{}', '"글"']) {
    assert.deepEqual(parseSaved(text), { best: 0, game: null }, String(text));
  }
});

test('parseSaved: best와 game을 따로 검사한다', () => {
  const good = makeGame([2, 2, ...Array(14).fill(0)]);
  for (const best of [-1, 1.5, '10', null]) {
    assert.deepEqual(parseSaved(JSON.stringify({ best, game: good })), { best: 0, game: good });
  }

  const withTile = (tile) => ({ ...good, board: good.board.with(0, tile) });
  const badGames = {
    '판 길이': { ...good, board: good.board.slice(1) },
    '판이 배열이 아님': { ...good, board: 'x'.repeat(16) },
    '타일 없음': { ...good, board: toTiles(EMPTY) },
    'id 중복': withTile({ id: 2, value: 2 }),
    'id 0': withTile({ id: 0, value: 2 }),
    'id 소수': withTile({ id: 1.5, value: 2 }),
    '타일이 숫자': withTile(2),
    '값 1': withTile({ id: 1, value: 1 }),
    '값 3': withTile({ id: 1, value: 3 }),
    '값 문자열': withTile({ id: 1, value: '2' }),
    '값이 너무 큼': withTile({ id: 1, value: 262144 }),
    '점수 음수': { ...good, score: -4 },
    '점수 문자열': { ...good, score: '4' },
    'nextId가 작음': { ...good, nextId: 2 },
    'nextId 문자열': { ...good, nextId: '17' },
    'reached 없음': { ...good, reached: undefined },
    'status 오류': { ...good, status: 'paused' },
    '움직일 수 없는 playing': makeGame(STUCK),
  };
  for (const [name, game] of Object.entries(badGames)) {
    assert.deepEqual(parseSaved(JSON.stringify({ best: 30, game })), { best: 30, game: null }, name);
  }
});
