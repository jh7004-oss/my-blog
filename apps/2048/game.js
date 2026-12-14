// 2048 게임 규칙. 화면과 저장소를 모르는 순수 함수만 둔다. 입력값은 변경하지 않는다.

const SIZE = 4;
const CELL_COUNT = SIZE * SIZE;
const GOAL = 2048;
const MAX_VALUE = 131072;
const STATUSES = ['playing', 'won', 'over'];

// 방향마다 네 줄의 판 위치를 벽에 가까운 칸부터 적는다.
const LINES = {
  left: buildLines((line, step) => line * SIZE + step),
  right: buildLines((line, step) => line * SIZE + (SIZE - 1 - step)),
  up: buildLines((line, step) => step * SIZE + line),
  down: buildLines((line, step) => (SIZE - 1 - step) * SIZE + line),
};

function buildLines(toIndex) {
  return Array.from({ length: SIZE }, (_, line) =>
    Array.from({ length: SIZE }, (_, step) => toIndex(line, step)));
}

export function slideLine(line) {
  const result = [];
  const absorbed = [];
  let gained = 0;
  let canMerge = false;

  for (const tile of line) {
    if (!tile) continue;
    const last = result.at(-1);
    if (canMerge && last.value === tile.value) {
      const value = last.value * 2;
      result[result.length - 1] = { id: last.id, value };
      absorbed.push({ id: tile.id, index: result.length - 1, intoId: last.id });
      gained += value;
      canMerge = false;
    } else {
      result.push(tile);
      canMerge = true;
    }
  }

  while (result.length < SIZE) result.push(null);
  return { line: result, gained, absorbed };
}

export function moveBoard(board, direction) {
  const next = Array(CELL_COUNT).fill(null);
  const absorbed = [];
  let gained = 0;

  for (const indexes of LINES[direction]) {
    const slid = slideLine(indexes.map((index) => board[index]));
    slid.line.forEach((tile, step) => { next[indexes[step]] = tile; });
    for (const item of slid.absorbed) absorbed.push({ ...item, index: indexes[item.index] });
    gained += slid.gained;
  }

  const moved = next.some((tile, index) => tile?.id !== board[index]?.id);
  return { board: next, gained, absorbed, moved };
}

export function addRandomTile(board, id, random) {
  const next = [...board];
  const empty = [...board.keys()].filter((index) => !board[index]);
  if (empty.length === 0) return next;

  const index = empty[Math.floor(random() * empty.length)];
  next[index] = { id, value: random() < 0.9 ? 2 : 4 };
  return next;
}

export function canMove(board) {
  return board.some((tile, index) => {
    if (!tile) return true;
    const right = index % SIZE < SIZE - 1 ? board[index + 1] : null;
    const below = board[index + SIZE];
    return right?.value === tile.value || below?.value === tile.value;
  });
}

export function newGame(random) {
  const board = addRandomTile(Array(CELL_COUNT).fill(null), 1, random);
  return { board: addRandomTile(board, 2, random), score: 0, nextId: 3, reached: false, status: 'playing' };
}

export function play(game, direction, random) {
  const result = game.status === 'playing' ? moveBoard(game.board, direction) : null;
  if (!result?.moved) return { game, moved: false, gained: 0, absorbed: [], newId: null };

  const { gained, absorbed } = result;
  const newId = game.nextId;
  const board = addRandomTile(result.board, newId, random);
  const next = { ...game, board, score: game.score + gained, nextId: newId + 1 };

  if (!game.reached && board.some((tile) => tile?.value >= GOAL)) {
    next.reached = true;
    next.status = 'won';
  } else if (!canMove(board)) {
    next.status = 'over';
  }
  return { game: next, moved: true, gained, absorbed, newId };
}

export function continueGame(game) {
  if (game.status !== 'won') return game;
  return { ...game, status: canMove(game.board) ? 'playing' : 'over' };
}

export function parseSaved(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return {
    best: isCount(data?.best) ? data.best : 0,
    game: isValidGame(data?.game) ? data.game : null,
  };
}

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function isValidGame(game) {
  if (!game || !Array.isArray(game.board) || game.board.length !== CELL_COUNT) return false;

  const tiles = game.board.filter((tile) => tile !== null);
  const ids = tiles.map((tile) => tile?.id);
  return tiles.length > 0
    && tiles.every(isValidTile)
    && new Set(ids).size === ids.length
    && isCount(game.score)
    && Number.isSafeInteger(game.nextId)
    && ids.every((id) => id < game.nextId)
    && typeof game.reached === 'boolean'
    && STATUSES.includes(game.status)
    && (game.status !== 'playing' || canMove(game.board));
}

function isValidTile(tile) {
  return Number.isSafeInteger(tile?.id) && tile.id > 0
    && Number.isInteger(tile.value) && tile.value >= 2 && tile.value <= MAX_VALUE
    && Number.isInteger(Math.log2(tile.value));
}
