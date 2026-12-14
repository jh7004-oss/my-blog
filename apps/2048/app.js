// 입력, 화면 그리기, 저장. 게임 규칙은 game.js에 있다.

import { continueGame, newGame, parseSaved, play } from './game.js';

const STORAGE_KEY = 'my-blog-2048';
const SLIDE_MS = 120;
const SWIPE_PX = 24;
const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

const $ = (id) => document.getElementById(id);
const boardElement = $('board');
const tileLayer = $('tiles');
const notice = $('notice');
const continueButton = $('continue');
const noticeNewGameButton = $('notice-new-game');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const tileElements = new Map();
let game;
let best = 0;
let pending = null; // 밀기 애니메이션이 끝나면 화면에 반영할 play() 결과
let timer;
let swipeStart = null;

// 저장

function load() {
  try {
    return parseSaved(localStorage.getItem(STORAGE_KEY));
  } catch {
    return { best: 0, game: null };
  }
}

function setGame(next) {
  game = next;
  best = Math.max(best, game.score);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ best, game }));
  } catch {
    // 저장할 수 없는 환경에서도 게임은 계속한다.
  }
}

// 그리기

function placeTile(element, index) {
  element.style.setProperty('--row', Math.floor(index / 4));
  element.style.setProperty('--col', index % 4);
}

// 요소를 새로 만들면 확대 효과가 매번 처음부터 재생된다.
function drawFace(element, value, effect) {
  const face = document.createElement('div');
  face.className = effect ? `face ${effect}` : 'face';
  face.dataset.value = value;
  face.dataset.digits = String(value).length;
  face.textContent = value;
  element.replaceChildren(face);
}

function addTile(tile, index, effect) {
  const element = document.createElement('div');
  element.className = 'tile';
  placeTile(element, index);
  drawFace(element, tile.value, effect);
  tileLayer.append(element);
  tileElements.set(tile.id, element);
}

function describeBoard() {
  return [0, 1, 2, 3].map((row) => {
    const values = game.board.slice(row * 4, row * 4 + 4).map((tile) => tile?.value ?? '빈칸');
    return `${row + 1}행: ${values.join(', ')}.`;
  }).join(' ');
}

function updateNotice() {
  const wasOpen = !notice.hidden;
  const won = game.status === 'won';
  notice.hidden = game.status === 'playing';
  if (notice.hidden) {
    if (wasOpen) boardElement.focus({ preventScroll: true });
    return;
  }
  $('notice-title').textContent = won ? '2048 달성!' : '게임 오버';
  $('notice-text').textContent = won ? '축하합니다. 계속해서 더 큰 숫자에 도전할 수 있습니다.' : `점수 ${game.score}점`;
  continueButton.hidden = !won;
  noticeNewGameButton.classList.toggle('primary', !won);
  (won ? continueButton : noticeNewGameButton).focus();
}

function updateTexts(message) {
  $('score').textContent = game.score;
  $('best').textContent = best;
  $('board-text').textContent = describeBoard();
  const ending = { playing: '', won: ' 2048을 달성했습니다.', over: ` 게임 오버입니다. 점수 ${game.score}점.` };
  $('status').textContent = message + ending[game.status];
}

function redraw(message) {
  clearTimeout(timer);
  pending = null;
  swipeStart = null;
  tileLayer.replaceChildren();
  tileElements.clear();
  game.board.forEach((tile, index) => tile && addTile(tile, index));
  updateTexts(message);
  updateNotice();
}

function finish() {
  if (!pending) return;
  const { gained, absorbed, newId } = pending;
  clearTimeout(timer);
  pending = null;

  const mergedIds = new Set(absorbed.map(({ intoId }) => intoId));
  for (const { id } of absorbed) {
    tileElements.get(id).remove();
    tileElements.delete(id);
  }
  game.board.forEach((tile, index) => {
    if (tile?.id === newId) addTile(tile, index, 'new');
    else if (mergedIds.has(tile?.id)) drawFace(tileElements.get(tile.id), tile.value, 'merged');
  });

  const newIndex = game.board.findIndex((tile) => tile?.id === newId);
  const newText = `새 타일 ${game.board[newIndex].value}, ${Math.floor(newIndex / 4) + 1}행 ${newIndex % 4 + 1}열.`;
  updateTexts(gained ? `${gained}점을 얻었습니다. ${newText}` : newText);
  updateNotice();
}

// 조작

function move(direction) {
  finish();
  const result = play(game, direction, Math.random);
  if (!result.moved) return;

  setGame(result.game);
  game.board.forEach((tile, index) => {
    if (tile && tile.id !== result.newId) placeTile(tileElements.get(tile.id), index);
  });
  for (const { id, index } of result.absorbed) {
    const element = tileElements.get(id);
    element.classList.add('absorbed');
    placeTile(element, index);
  }

  pending = result;
  if (reducedMotion.matches) finish();
  else timer = setTimeout(finish, SLIDE_MS);
}

function startNewGame() {
  setGame(newGame(Math.random));
  redraw('새 게임을 시작했습니다.');
}

document.addEventListener('keydown', (event) => {
  const direction = KEYS[event.key];
  if (!direction || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
  if (game.status !== 'playing') return;
  event.preventDefault();
  if (!event.repeat) move(direction);
});

boardElement.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary || event.button !== 0 || game.status !== 'playing') return;
  swipeStart = { x: event.clientX, y: event.clientY };
  // 마우스로 끌다가 게임판을 벗어나도 이어서 받는다.
  boardElement.setPointerCapture(event.pointerId);
});

function trackSwipe(event) {
  if (!event.isPrimary || !swipeStart) return;
  const dx = event.clientX - swipeStart.x;
  const dy = event.clientY - swipeStart.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
  swipeStart = null;
  if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 'right' : 'left');
  else move(dy > 0 ? 'down' : 'up');
}

boardElement.addEventListener('pointermove', trackSwipe);
// 아주 빠른 스와이프는 pointermove 없이 끝날 수 있어 손을 뗄 때도 확인한다.
boardElement.addEventListener('pointerup', (event) => {
  trackSwipe(event);
  if (event.isPrimary) swipeStart = null;
});
boardElement.addEventListener('pointercancel', (event) => {
  if (event.isPrimary) swipeStart = null;
});

// touch-action만 쓰면 Chrome이 빠른 스와이프를 관성 스크롤로 여겨 바로 다음 탭의 click을 없앤다.
// 안내가 뜬 뒤에도 계속 미는 일이 많으므로 안내에도 적용한다. 버튼에서 시작한 탭은 건드리지 않는다.
for (const element of [boardElement, notice]) {
  element.addEventListener('touchmove', (event) => {
    if (!event.target.closest('button')) event.preventDefault();
  }, { passive: false });
}

$('new-game').addEventListener('click', startNewGame);
noticeNewGameButton.addEventListener('click', startNewGame);
continueButton.addEventListener('click', () => {
  setGame(continueGame(game));
  redraw('게임을 계속합니다.');
});

// 시작

$('cells').append(...Array.from({ length: 16 }, () => document.createElement('div')));
const saved = load();
best = saved.best;
setGame(saved.game ?? newGame(Math.random));
redraw(saved.game ? '저장된 게임을 이어서 합니다.' : '새 게임을 시작했습니다.');
