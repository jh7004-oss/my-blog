// 벽돌깨기 규칙과 움직임. 화면을 모르는 순수 함수만 두고, 입력으로 받은 값은 변경하지 않는다.
// Game: { status, stage, lives, score, broken, paddleX, wideLeft, balls, bricks, items }
// Ball: { x, y, vx, vy }, Brick: { id, x, y, color, hits }, Item: { id, kind, x, y }

import { STAGES } from './stages.js';

export const STEP = 1 / 240;
export const BOARD = { width: 320, height: 400 };
export const BALL_RADIUS = 6;
export const PADDLE = { y: 368, height: 10, speed: 440 };
export const BRICK = { width: 22, height: 16 };
export const WIDE_SECONDS = 12;

const ITEM = { halfWidth: 14, halfHeight: 8, speed: 110 };
const COLUMNS = 13;
const LIVES = 3;
const MAX_BALLS = 3;
const BRICKS_PER_ITEM = 10;
const MAX_ELAPSED = 0.05;
const MIN_ANGLE = 8;
const MAX_ANGLE = 60;

const BRICK_COUNTS = STAGES.map((_, index) => stageBricks(index + 1).length);

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

export function stageBricks(stage) {
  return STAGES[stage - 1].map.flatMap((line, row) => [...line].flatMap((letter, column) => {
    if (letter === '.') return [];
    const color = letter.toLowerCase();
    return [{
      id: row * COLUMNS + column,
      x: 5 + 24 * column,
      y: 30 + 18 * row,
      color,
      hits: letter === color ? 1 : 2,
    }];
  }));
}

export function newGame(stage) {
  return {
    status: 'ready',
    stage,
    lives: LIVES,
    score: 0,
    broken: 0,
    paddleX: BOARD.width / 2,
    wideLeft: 0,
    balls: [restingBall(BOARD.width / 2)],
    bricks: stageBricks(stage),
    items: [],
  };
}

function restingBall(x) {
  return { x, y: PADDLE.y - BALL_RADIUS, vx: 0, vy: 0 };
}

export function paddleWidth(game) {
  return (78 - 2 * game.stage) * (game.wideLeft > 0 ? 1.5 : 1);
}

export function ballSpeed(game) {
  return (210 + 10 * game.stage) * (1 + 0.2 * game.broken / BRICK_COUNTS[game.stage - 1]);
}

// 각도는 도 단위이고 위아래 방향이 0, 오른쪽이 +다.
export function limitAngle(angle, side) {
  const limited = clamp(angle, -MAX_ANGLE, MAX_ANGLE);
  if (Math.abs(limited) >= MIN_ANGLE) return limited;
  return MIN_ANGLE * (Math.sign(limited) || Math.sign(side) || 1);
}

function velocity(angle, speed, verticalSign) {
  const radians = angle * Math.PI / 180;
  return { vx: speed * Math.sin(radians), vy: verticalSign * speed * Math.cos(radians) };
}

export function movePaddle(game, x) {
  if (game.status === 'over' || game.status === 'won') return game;
  const half = paddleWidth(game) / 2;
  const paddleX = clamp(x, half, BOARD.width - half);
  const balls = game.status === 'ready' ? [restingBall(paddleX)] : game.balls;
  return { ...game, paddleX, balls };
}

export function launch(game, random) {
  if (game.status !== 'ready') return game;
  const angle = limitAngle(60 * random() - 30, 1);
  const ball = { ...restingBall(game.paddleX), ...velocity(angle, ballSpeed(game), -1) };
  return { ...game, status: 'playing', balls: [ball] };
}

export function splitBalls(balls) {
  const [first] = balls;
  const speed = Math.hypot(first.vx, first.vy);
  const verticalSign = first.vy < 0 ? -1 : 1;
  // 막대 끝에 맞은 공은 정확히 60도다. 계산 오차 때문에 0도의 좌우가 바뀌지 않게 반올림한다.
  const angle = Number((Math.atan2(first.vx, Math.abs(first.vy)) * 180 / Math.PI).toFixed(9));
  const added = [30, -30].slice(0, Math.max(0, MAX_BALLS - balls.length)).map((offset) => {
    const turned = Math.abs(angle + offset) > MAX_ANGLE ? angle - 2 * offset : angle + offset;
    return { ...first, ...velocity(limitAngle(turned, 0), speed, verticalSign) };
  });
  return [...balls, ...added];
}

// 공을 정사각형으로 보고 한 축에서 겹친 길이를 구한다. 변만 맞닿으면 0이다.
function overlap(center, start, size) {
  return Math.min(center + BALL_RADIUS, start + size) - Math.max(center - BALL_RADIUS, start);
}

// 공이 방금 옮긴 축에서 부딪힌 벽돌. 여럿이면 다른 축으로 가장 많이 겹친 것을 고른다.
function findHit(bricks, ball, axis) {
  let hit = null;
  let most = 0;
  for (const brick of bricks) {
    const overlapX = overlap(ball.x, brick.x, BRICK.width);
    const overlapY = overlap(ball.y, brick.y, BRICK.height);
    const amount = axis === 'x' ? overlapY : overlapX;
    if (overlapX > 0 && overlapY > 0 && amount > most) {
      hit = brick;
      most = amount;
    }
  }
  return hit;
}

function bounceOffBrick(ball, brick, axis) {
  if (axis === 'x') {
    const x = ball.vx > 0 ? brick.x - BALL_RADIUS : brick.x + BRICK.width + BALL_RADIUS;
    return { ...ball, x, vx: -ball.vx };
  }
  const y = ball.vy > 0 ? brick.y - BALL_RADIUS : brick.y + BRICK.height + BALL_RADIUS;
  return { ...ball, y, vy: -ball.vy };
}

function bounceOffWall(ball, axis) {
  if (axis === 'y') {
    return ball.y < BALL_RADIUS ? { ...ball, y: BALL_RADIUS, vy: Math.abs(ball.vy) } : ball;
  }
  const right = BOARD.width - BALL_RADIUS;
  if (ball.x < BALL_RADIUS) return { ...ball, x: BALL_RADIUS, vx: Math.abs(ball.vx) };
  if (ball.x > right) return { ...ball, x: right, vx: -Math.abs(ball.vx) };
  return ball;
}

function hitBrick(game, brick, random) {
  const score = game.score + 10;
  if (brick.hits > 1) {
    const bricks = game.bricks.map((other) => (other === brick ? { ...brick, hits: brick.hits - 1 } : other));
    return { ...game, score, bricks };
  }
  const bricks = game.bricks.filter((other) => other !== brick);
  const broken = game.broken + 1;
  if (broken % BRICKS_PER_ITEM !== 0 || bricks.length === 0) return { ...game, score, bricks, broken };
  const item = {
    id: broken,
    kind: random() < 0.5 ? 'wide' : 'multi',
    x: brick.x + BRICK.width / 2,
    y: brick.y + BRICK.height / 2,
  };
  return { ...game, score, bricks, broken, items: [...game.items, item] };
}

function moveBalls(game, random) {
  let next = game;
  const balls = game.balls.map((start) => {
    let ball = start;
    for (const axis of ['x', 'y']) {
      ball = axis === 'x'
        ? { ...ball, x: ball.x + ball.vx * STEP }
        : { ...ball, y: ball.y + ball.vy * STEP };
      const brick = findHit(next.bricks, ball, axis);
      if (brick) {
        ball = bounceOffBrick(ball, brick, axis);
        next = hitBrick(next, brick, random);
      }
      ball = bounceOffWall(ball, axis);
    }
    return ball;
  });
  return { ...next, balls };
}

function catchBall(game, ball) {
  const half = paddleWidth(game) / 2;
  const distance = ball.x - game.paddleX;
  const caught = ball.vy > 0
    && ball.y + BALL_RADIUS >= PADDLE.y
    && ball.y <= PADDLE.y + PADDLE.height
    && Math.abs(distance) <= half + BALL_RADIUS;
  if (!caught) return ball;
  const angle = limitAngle(MAX_ANGLE * clamp(distance / half, -1, 1), ball.vx);
  return { x: ball.x, y: PADDLE.y - BALL_RADIUS, ...velocity(angle, ballSpeed(game), -1) };
}

function clearStage(game) {
  const score = game.score + game.lives * 100;
  if (game.stage === STAGES.length) return { ...game, status: 'won', score };
  return movePaddle({ ...newGame(game.stage + 1), score }, game.paddleX);
}

function loseLife(game) {
  const next = { ...game, lives: game.lives - 1, balls: [], items: [], wideLeft: 0 };
  if (next.lives === 0) return { ...next, status: 'over' };
  return { ...next, status: 'ready', balls: [restingBall(game.paddleX)] };
}

function moveItems(game) {
  let next = { ...game, items: [] };
  for (const previous of game.items) {
    const item = { ...previous, y: previous.y + ITEM.speed * STEP };
    const top = item.y - ITEM.halfHeight;
    const caught = item.y + ITEM.halfHeight > PADDLE.y
      && top < PADDLE.y + PADDLE.height
      && Math.abs(item.x - next.paddleX) <= paddleWidth(next) / 2 + ITEM.halfWidth;
    if (caught && item.kind === 'wide') {
      next = movePaddle({ ...next, wideLeft: WIDE_SECONDS }, next.paddleX);
    } else if (caught) {
      next = { ...next, balls: splitBalls(next.balls) };
    } else if (top <= BOARD.height) {
      next = { ...next, items: [...next.items, item] };
    }
  }
  return next;
}

export function step(game, direction, random) {
  if (game.status === 'over' || game.status === 'won') return game;

  let next = { ...game, wideLeft: Math.max(0, game.wideLeft - STEP) };
  next = movePaddle(next, next.paddleX + direction * PADDLE.speed * STEP);
  if (next.status === 'ready') return next;

  next = moveBalls(next, random);
  next = { ...next, balls: next.balls.map((ball) => catchBall(next, ball)) };
  if (next.bricks.length === 0) return clearStage(next);

  next = { ...next, balls: next.balls.filter((ball) => ball.y - BALL_RADIUS <= BOARD.height) };
  if (next.balls.length === 0) return loseLife(next);

  return moveItems(next);
}

// 1초에 60번 그리는 화면은 정확히 네 걸음이다. 계산 오차로 세 걸음이 되지 않게 아주 작은 값을 더해 센다.
export function takeSteps(carry, elapsed) {
  const time = carry + clamp(elapsed, 0, MAX_ELAPSED);
  const steps = Math.floor(time / STEP + 1e-9);
  return { steps, carry: Math.max(0, time - steps * STEP) };
}

export function parseSaved(text) {
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // 깨진 값은 저장된 것이 없는 것과 같게 다룬다.
  }
  const { best, reached } = data ?? {};
  return {
    best: Number.isSafeInteger(best) && best >= 0 ? best : 0,
    reached: Number.isInteger(reached) && reached >= 1 && reached <= STAGES.length ? reached : 1,
  };
}
