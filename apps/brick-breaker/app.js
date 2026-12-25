// 입력, 화면 그리기, 멈춤, 저장. 게임 규칙은 game.js에 있다.

import {
  BALL_RADIUS, BOARD, BRICK, PADDLE, STEP, WIDE_SECONDS,
  launch, movePaddle, newGame, paddleWidth, parseSaved, step, takeSteps,
} from './game.js';
import { STAGES } from './stages.js';

const STORAGE_KEY = 'my-blog-brick-breaker';
const RESUME_MS = 1000;
const LAUNCH_WAIT_MS = 500;
const DRAG_RATIO = 1.2;
const HELP_TEXT = '두 겹 벽돌은 두 번 맞아야 깨집니다. 떨어지는 아이템은 막대로 받으세요.';
const DIRECTIONS = { ArrowLeft: -1, ArrowRight: 1 };

const $ = (id) => document.getElementById(id);
const board = $('board');
const field = $('field');
const notice = $('notice');
const firstButton = $('notice-first');
const restartButton = $('notice-restart');
const pauseButton = $('pause');

let game;
let best = 0;
let reached = 1;
let paused = true; // 안내 창이 떠 있는 동안
let resumeAt = 0; // 계속하기를 누른 뒤 공이 다시 움직일 시각
let launchAt = 0; // 이 시각 전에는 쏘기를 받지 않는다
let onFirstButton;

let frameId;
let lastTime = null; // 이전 화면 시각
let carry = 0; // 아직 한 걸음이 되지 못한 시간
let drawnBricks;

const heldKeys = new Set();
let drag = null; // 막대를 끄는 손가락 { id, x }
let mouse = {}; // 마지막 마우스 위치 { x, y }

// 저장

function load() {
  try {
    return parseSaved(localStorage.getItem(STORAGE_KEY));
  } catch {
    return parseSaved(null);
  }
}

function save() {
  if (game.score <= best && game.stage <= reached) return;
  // 다른 탭에서 세운 기록을 지우지 않도록 큰 쪽을 남긴다.
  const stored = load();
  best = Math.max(best, stored.best, game.score);
  reached = Math.max(reached, stored.reached, game.stage);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ best, reached }));
  } catch {
    // 저장할 수 없는 환경에서도 게임은 계속한다.
  }
}

// 그리기

function setAttributes(element, attributes) {
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

function createSvg(tag, attributes) {
  return setAttributes(document.createElementNS('http://www.w3.org/2000/svg', tag), attributes);
}

function setText(id, text) {
  const element = $(id);
  if (element.textContent !== String(text)) element.textContent = text;
}

function announce(text) {
  $('status').textContent = text;
}

function drawBricks() {
  if (game.bricks === drawnBricks) return;
  drawnBricks = game.bricks;
  $('bricks').replaceChildren(...game.bricks.flatMap(({ x, y, color, hits }) => {
    const brick = createSvg('rect', { class: `brick-${color}`, x, y, ...BRICK, rx: 2 });
    if (hits === 1) return [brick];
    const inner = { x: x + 4, y: y + 4, width: BRICK.width - 8, height: BRICK.height - 8 };
    return [brick, createSvg('rect', { class: 'inner', ...inner })];
  }));
}

// 요소 수를 목록에 맞춘 뒤 위치만 바꾼다.
function drawList(layer, list, tag, attributesOf) {
  while (layer.childElementCount > list.length) layer.lastElementChild.remove();
  while (layer.childElementCount < list.length) layer.append(createSvg(tag, {}));
  list.forEach((entry, index) => setAttributes(layer.children[index], attributesOf(entry)));
}

function draw() {
  drawBricks();
  // 걸음이 되지 못한 시간만큼 앞당겨 그려야 화면마다 공이 움직인 거리가 고르다.
  const ahead = resumeAt ? 0 : carry;
  drawList($('balls'), game.balls, 'circle', ({ x, y, vx, vy }) => (
    { class: 'ball', cx: x + vx * ahead, cy: y + vy * ahead, r: BALL_RADIUS }
  ));
  drawList($('items'), game.items, 'use', ({ kind, x, y }) => (
    { href: `#icon-${kind}`, transform: `translate(${x} ${y})` }
  ));

  const width = paddleWidth(game);
  setAttributes($('paddle'), { x: game.paddleX - width / 2, width });
  const leftWidth = (width - PADDLE.height) * game.wideLeft / WIDE_SECONDS;
  setAttributes($('wide-left'), { x: game.paddleX - leftWidth / 2, width: leftWidth });

  setText('score', game.score);
  setText('best', Math.max(best, game.score));
  setText('stage', `${game.stage}/${STAGES.length}`);
  setText('lives', game.lives);
  setText('message', messageText());
}

function messageText() {
  if (paused) return '';
  if (game.status === 'ready') return `${describeStage()}. 누르면 공이 나갑니다`;
  return resumeAt ? '곧 다시 시작합니다' : '';
}

function describeStage() {
  return `${game.stage}스테이지 ${STAGES[game.stage - 1].name}`;
}

// 진행

function frame(now) {
  frameId = requestAnimationFrame(frame);
  const elapsed = lastTime === null ? 0 : (now - lastTime) / 1000;
  lastTime = now;
  const taken = takeSteps(carry, elapsed);
  carry = taken.carry;

  const direction = [...heldKeys].reduce((sum, code) => sum + DIRECTIONS[code], 0);
  if (resumeAt) {
    game = movePaddle(game, game.paddleX + direction * PADDLE.speed * STEP * taken.steps);
    if (now >= resumeAt) resumeAt = 0;
  } else {
    for (let count = 0; count < taken.steps; count += 1) {
      const before = game;
      game = step(game, direction, Math.random);
      reportChanges(before);
    }
  }
  if (!paused) draw();
}

function reportChanges(before) {
  if (game.status === 'over' || game.status === 'won') {
    if (before.status === 'playing') finish();
  } else if (game.stage !== before.stage) {
    launchAt = performance.now() + LAUNCH_WAIT_MS;
    save();
    announce(`${describeStage()}. 목숨 ${game.lives}개`);
  } else if (game.lives !== before.lives) {
    launchAt = performance.now() + LAUNCH_WAIT_MS;
    save();
    announce(`공을 놓쳤습니다. 남은 목숨 ${game.lives}개`);
  } else if (game.wideLeft > before.wideLeft) {
    announce('막대가 12초 동안 길어집니다');
  } else if (game.balls.length > before.balls.length) {
    announce('공이 3개가 됩니다');
  }
}

function tryLaunch() {
  if (paused || performance.now() < launchAt) return;
  game = launch(game, Math.random);
}

function play() {
  paused = false;
  notice.hidden = true;
  pauseButton.disabled = false;
  board.focus({ preventScroll: true });
  draw();
  frameId = requestAnimationFrame(frame);
}

function start(stage) {
  game = newGame(stage);
  resumeAt = 0;
  launchAt = 0;
  announce(`${describeStage()}. 목숨 ${game.lives}개`);
  play();
}

function resume() {
  // 공이 막대 위에서 기다리던 중이면 준비할 시간이 필요 없다.
  resumeAt = game.status === 'playing' ? performance.now() + RESUME_MS : 0;
  announce(resumeAt ? '곧 다시 시작합니다' : describeStage());
  play();
}

// 안내 창

function openNotice({ title, text, showItems, firstLabel, showRestart, onFirst }) {
  cancelAnimationFrame(frameId);
  forgetInput();
  paused = true;
  // 멈춰 있던 시간이 다시 시작할 때 한꺼번에 흐르지 않게 한다.
  lastTime = null;
  carry = 0;
  $('notice-title').textContent = title;
  $('notice-text').textContent = text;
  $('notice-items').hidden = !showItems;
  firstButton.textContent = firstLabel;
  restartButton.hidden = !showRestart;
  onFirstButton = onFirst;
  notice.hidden = false;
  firstButton.focus({ preventScroll: true });
  pauseButton.disabled = true;
  draw();
}

// 시작과 끝에서는 가장 멀리 간 스테이지부터 할 수 있다.
function openStageNotice(title, text, showItems, singleLabel) {
  const showRestart = reached > 1;
  openNotice({
    title,
    text,
    showItems,
    firstLabel: showRestart ? `${reached}스테이지부터` : singleLabel,
    showRestart,
    onFirst: () => start(reached),
  });
}

function finish() {
  save();
  const title = game.status === 'won' ? '완주했습니다' : '게임 오버';
  const text = `점수 ${game.score}점, 최고 점수 ${best}점`;
  announce(`${title}. ${text}`);
  openStageNotice(title, text, false, '다시 하기');
}

function pause() {
  if (paused) return;
  save();
  announce('일시 정지했습니다');
  openNotice({
    title: '일시 정지',
    text: HELP_TEXT,
    showItems: true,
    firstLabel: '계속하기',
    showRestart: true,
    onFirst: resume,
  });
}

function pauseAutomatically() {
  forgetInput();
  if (game.status === 'playing') pause();
}

function forgetInput() {
  heldKeys.clear();
  drag = null;
}

pauseButton.addEventListener('click', pause);
// 다른 손가락이 막대를 끄는 중에는 click이 생기지 않는다. 기본 동작을 막아야 "계속하기"로 옮긴 포커스가 남는다.
pauseButton.addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'mouse') return;
  event.preventDefault();
  pause();
});
firstButton.addEventListener('click', () => onFirstButton());
restartButton.addEventListener('click', () => start(1));

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  pauseAutomatically();
  save();
});
window.addEventListener('pagehide', () => {
  pauseAutomatically();
  save();
});
window.addEventListener('blur', pauseAutomatically);
matchMedia('(orientation: portrait)').addEventListener('change', pauseAutomatically);

// 키보드. 한글 입력 상태에서도 되도록 글자가 아니라 자판의 위치(code)로 본다.

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  const { code, repeat, target } = event;
  if (target.closest('button, a')) {
    // 버튼에서 Enter를 누르고 있으면 멈춤과 계속이 되풀이된다.
    if (repeat && ['Enter', 'NumpadEnter', 'Space'].includes(code)) event.preventDefault();
  } else if (code === 'Space') {
    event.preventDefault();
    if (!repeat) tryLaunch();
  }
  if (DIRECTIONS[code]) {
    event.preventDefault();
    if (!repeat) heldKeys.add(code);
  } else if (code === 'KeyP' && !repeat) {
    if (!paused) pause();
    else if (onFirstButton === resume) resume();
  }
});

document.addEventListener('keyup', ({ code }) => heldKeys.delete(code));

// 마우스와 터치

function toBoardX(pixels) {
  return pixels / field.getBoundingClientRect().width * BOARD.width;
}

for (const area of [board, $('help')]) {
  area.addEventListener('pointerdown', (event) => {
    if (paused || event.button !== 0) return;
    if (event.pointerType !== 'mouse') drag = { id: event.pointerId, x: event.clientX };
    tryLaunch();
  });
}

window.addEventListener('pointermove', (event) => {
  const { pointerType, pointerId, clientX: x, clientY: y } = event;
  if (pointerType === 'mouse') {
    // 화면이 바뀌기만 해도 가만히 있는 마우스의 이벤트가 올 수 있다.
    if (x === mouse.x && y === mouse.y) return;
    mouse = { x, y };
    if (!paused) game = movePaddle(game, toBoardX(x - field.getBoundingClientRect().left));
  } else if (pointerId === drag?.id) {
    game = movePaddle(game, game.paddleX + toBoardX(x - drag.x) * DRAG_RATIO);
    drag.x = x;
  }
});

for (const type of ['pointerup', 'pointercancel']) {
  window.addEventListener(type, ({ pointerId }) => {
    if (pointerId === drag?.id) drag = null;
  });
}

// touch-action만 쓰면 Chrome이 빠르게 민 것을 관성 스크롤로 여겨 바로 다음 탭의 click을 없앤다.
for (const area of [board, $('help'), notice]) {
  area.addEventListener('touchmove', (event) => {
    if (event.cancelable && !event.target.closest('button')) event.preventDefault();
  }, { passive: false });
}

// 시작

({ best, reached } = load());
game = newGame(reached);
openStageNotice('벽돌깨기', HELP_TEXT, true, '시작하기');
