import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BALL_RADIUS, STEP, ballSpeed, launch, limitAngle, movePaddle, newGame, paddleWidth, parseSaved, splitBalls,
  stageBricks, step, takeSteps,
} from './game.js';
import { STAGES } from './stages.js';

// 계획 2절의 표: 이름, 처음 속도, 막대 너비, 벽돌 수, 두 겹 수
const TABLE = [
  ['하트', 220, 76, 46, 0],
  ['트리', 230, 74, 46, 0],
  ['물고기', 240, 72, 61, 2],
  ['꽃', 250, 70, 52, 6],
  ['버섯', 260, 68, 71, 11],
  ['로켓', 270, 66, 48, 14],
  ['고양이', 280, 64, 75, 19],
  ['집', 290, 62, 72, 23],
  ['나비', 300, 60, 83, 23],
  ['성', 310, 58, 93, 31],
];

const noRandom = () => assert.fail('random을 부르면 안 된다');

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const near = (actual, expected, message) => {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${message ?? ''} ${actual} ≠ ${expected}`);
};
const angleOf = ({ vx, vy }) => Math.atan2(vx, Math.abs(vy)) * 180 / Math.PI;
const speedOf = ({ vx, vy }) => Math.hypot(vx, vy);
const makeBall = (x, y, angle, vertical, speed = 240) => ({
  x, y, vx: speed * Math.sin(angle * Math.PI / 180), vy: vertical * speed * Math.cos(angle * Math.PI / 180),
});
const makeBrick = (x, y, extra) => ({ id: 0, x, y, color: 'r', hits: 1, ...extra });
// 판 위쪽 구석의 벽돌 하나는 시험하는 공이 닿지 않아 스테이지가 끝나지 않게 한다.
const FAR_BRICK = makeBrick(5, 30, { id: 99 });
const makeGame = (extra) => deepFreeze({ ...newGame(1), status: 'playing', bricks: [FAR_BRICK], ...extra });
const run = (game, steps, direction = 0, random = noRandom) => {
  let next = game;
  for (let count = 0; count < steps; count += 1) next = step(deepFreeze(next), direction, random);
  return next;
};
const overlaps = (ball, brick) => (
  ball.x + BALL_RADIUS > brick.x && ball.x - BALL_RADIUS < brick.x + 22
  && ball.y + BALL_RADIUS > brick.y && ball.y - BALL_RADIUS < brick.y + 16
);

test('스테이지: 칸 수, 벽돌 수, 두 겹 수, 속도, 막대 너비가 계획의 표와 같다', () => {
  assert.equal(STAGES.length, 10);
  TABLE.forEach(([name, speed, width, bricks, doubles], index) => {
    const { map } = STAGES[index];
    assert.equal(STAGES[index].name, name);
    assert.equal(map.length, 10, name);
    for (const line of map) assert.match(line, /^[.rygbnRYGBN]{13}$/, name);

    const game = newGame(index + 1);
    assert.equal(game.bricks.length, bricks, name);
    assert.equal(game.bricks.filter(({ hits }) => hits === 2).length, doubles, name);
    assert.equal(ballSpeed(game), speed, name);
    assert.equal(paddleWidth(game), width, name);
    near(ballSpeed({ ...game, broken: bricks }), speed * 1.2, name);
  });
});

test('stageBricks: 글자의 자리가 벽돌의 위치와 번호가 된다', () => {
  const bricks = stageBricks(6);
  assert.deepEqual(bricks[0], { id: 6, x: 149, y: 30, color: 'r', hits: 2 });
  assert.deepEqual(bricks.at(-1), { id: 9 * 13 + 6, x: 149, y: 192, color: 'y', hits: 1 });
  assert.deepEqual(bricks.map(({ id }) => id), bricks.map(({ id }) => id).toSorted((a, b) => a - b));
});

test('newGame: 공이 막대 위에서 기다린다', () => {
  const { bricks, ...rest } = newGame(3);
  assert.equal(bricks.length, 61);
  assert.deepEqual(rest, {
    status: 'ready', stage: 3, lives: 3, score: 0, broken: 0, paddleX: 160, wideLeft: 0,
    balls: [{ x: 160, y: 362, vx: 0, vy: 0 }], items: [],
  });
});

test('limitAngle: 8~60도로 맞추고 좌우를 지킨다', () => {
  const cases = [
    [75, 0, 60], [-75, 0, -60], [30, -1, 30], [8, 0, 8], [3, -1, 8], [-3, 1, -8], [0, -5, -8], [0, 5, 8], [0, 0, 8],
  ];
  for (const [angle, side, expected] of cases) assert.equal(limitAngle(angle, side), expected, `${angle}, ${side}`);
});

test('movePaddle: 판 안에 머물고, 기다리는 공만 따라간다', () => {
  const ready = deepFreeze(newGame(1));
  assert.equal(movePaddle(ready, -50).paddleX, 38);
  assert.deepEqual(movePaddle(ready, 999).balls, [{ x: 282, y: 362, vx: 0, vy: 0 }]);
  const playing = makeGame({ wideLeft: 5, balls: [makeBall(100, 300, 20, -1)] });
  assert.equal(movePaddle(playing, 0).paddleX, 57);
  assert.deepEqual(movePaddle(playing, 0).balls, playing.balls);
  for (const status of ['over', 'won']) {
    const ended = makeGame({ status });
    assert.equal(movePaddle(ended, 50), ended);
  }
});

test('launch: 위쪽 좌우 30도 안에서 나가고 기다릴 때만 쏜다', () => {
  const ready = deepFreeze(movePaddle(newGame(2), 100));
  for (const [value, angle] of [[0, -30], [0.25, -15], [0.49, -8], [0.5, 8], [0.75, 15], [0.999, 29.94]]) {
    const { status, balls } = launch(ready, () => value);
    assert.equal(status, 'playing');
    assert.equal(balls.length, 1);
    assert.deepEqual([balls[0].x, balls[0].y], [100, 362]);
    near(angleOf(balls[0]), angle);
    near(speedOf(balls[0]), 230);
    assert.ok(balls[0].vy < 0);
  }
  for (const status of ['playing', 'over', 'won']) {
    const game = makeGame({ status });
    assert.equal(launch(game, noRandom), game);
  }
});

test('splitBalls: 3개까지 30도씩 벌어진다', () => {
  const cases = [[10, [40, -20]], [50, [-10, 20]], [-50, [-20, 10]], [60, [8, 30]], [-60, [-30, 8]], [-28, [8, -58]]];
  for (const vertical of [1, -1]) {
    for (const [angle, added] of cases) {
      const first = deepFreeze(makeBall(120, 200, angle, vertical, 250));
      const balls = splitBalls([first]);
      assert.equal(balls[0], first);
      assert.equal(balls.length, 3);
      balls.slice(1).forEach((ball, index) => {
        near(angleOf(ball), added[index], `${angle}도`);
        near(speedOf(ball), 250);
        assert.deepEqual([ball.x, ball.y, Math.sign(ball.vy)], [120, 200, vertical]);
      });
    }
  }
  const pair = [makeBall(50, 200, 10, 1), makeBall(90, 200, -10, 1)];
  const three = splitBalls(deepFreeze(pair));
  assert.equal(three.length, 3);
  near(angleOf(three[2]), 40);
  assert.deepEqual(splitBalls(deepFreeze(three)), three);
});

test('step: 벽에서 튕기고 각도와 빠르기를 지킨다', () => {
  const cases = [
    [makeBall(6.1, 250, -30, 1), { x: 6 }, [30, 1]],
    [makeBall(313.9, 250, 30, 1), { x: 314 }, [-30, 1]],
    [makeBall(200, 6.1, 20, -1), { y: 6 }, [20, 1]],
  ];
  for (const [ball, position, [angle, vertical]] of cases) {
    const [next] = step(makeGame({ balls: [ball] }), 0, noRandom).balls;
    for (const [axis, value] of Object.entries(position)) assert.equal(next[axis], value);
    near(angleOf(next), angle);
    near(speedOf(next), 240);
    assert.equal(Math.sign(next.vy), vertical);
  }
});

test('step: 벽돌의 옆면은 좌우, 위아랫면은 상하를 바꾼다', () => {
  const brick = makeBrick(149, 120);
  const cases = [
    ['왼쪽', makeBall(142.9, 128, 40, 1), { x: 143 }, [-40, 1]],
    ['오른쪽', makeBall(177.1, 128, -40, 1), { x: 177 }, [40, 1]],
    ['아래', makeBall(160, 142.1, 20, -1), { y: 142 }, [20, 1]],
    ['위', makeBall(160, 113.9, 20, 1), { y: 114 }, [20, -1]],
  ];
  for (const [side, ball, position, [angle, vertical]] of cases) {
    const next = step(makeGame({ bricks: [FAR_BRICK, brick], balls: [ball] }), 0, noRandom);
    for (const [axis, value] of Object.entries(position)) assert.equal(next.balls[0][axis], value, side);
    near(angleOf(next.balls[0]), angle, side);
    assert.equal(Math.sign(next.balls[0].vy), vertical, side);
    assert.deepEqual([next.bricks, next.score, next.broken], [[FAR_BRICK], 10, 1], side);
  }
});

test('step: 변만 맞닿은 벽돌은 맞지 않는다', () => {
  // 벽돌의 왼쪽 면에 붙어 곧게 지나가는 자리
  const ball = { x: 143, y: 128, vx: 0, vy: 240 };
  const game = makeGame({ bricks: [FAR_BRICK, makeBrick(149, 120)], balls: [ball] });
  assert.equal(step(game, 0, noRandom).bricks.length, 2);
});

test('step: 모서리에서는 먼저 닿은 축으로만 튕긴다', () => {
  const brick = makeBrick(149, 120);
  // 대각선으로 다가가 좌우를 옮길 때 겹치면 옆면, 위아래로 옮길 때 겹치면 아랫면에 맞은 것이다.
  const fromSide = step(makeGame({ bricks: [FAR_BRICK, brick], balls: [makeBall(142.9, 141.5, 45, -1)] }), 0, noRandom);
  assert.ok(fromSide.balls[0].vx < 0 && fromSide.balls[0].vy < 0);
  const fromBelow = step(makeGame({ bricks: [FAR_BRICK, brick], balls: [makeBall(142.9, 142.1, 45, -1)] }), 0, noRandom);
  assert.ok(fromBelow.balls[0].vx > 0 && fromBelow.balls[0].vy > 0);
  for (const { score, balls } of [fromSide, fromBelow]) {
    assert.equal(score, 10);
    assert.ok(!overlaps(balls[0], brick));
  }
});

test('step: 두 벽돌에 닿으면 더 많이 닿은 하나만, 같으면 앞의 것만 맞는다', () => {
  const left = makeBrick(125, 120, { id: 1 });
  const right = makeBrick(149, 120, { id: 2 });
  const hitFrom = (x) => {
    const balls = [{ x, y: 142.5, vx: 0, vy: -240 }];
    return step(makeGame({ bricks: [FAR_BRICK, left, right], balls }), 0, noRandom).bricks.map(({ id }) => id);
  };
  assert.deepEqual(hitFrom(147), [99, 2]);
  assert.deepEqual(hitFrom(149), [99, 1]);
  assert.deepEqual(hitFrom(148), [99, 2]);
});

test('step: 두 겹 벽돌은 두 번 맞아야 깨지고 모두 20점이다', () => {
  const brick = makeBrick(149, 120, { hits: 2 });
  const balls = [makeBall(160, 142.5, 20, -1)];
  const once = step(makeGame({ bricks: [brick, FAR_BRICK], balls }), 0, noRandom);
  assert.deepEqual([once.bricks[0].hits, once.score, once.broken], [1, 10, 0]);
  const twice = step(deepFreeze({ ...once, balls }), 0, noRandom);
  assert.deepEqual([twice.bricks, twice.score, twice.broken], [[FAR_BRICK], 20, 1]);
});

test('step: 막대에 맞은 자리에 따라 최대 60도까지 꺾인다', () => {
  // 막대 너비 76, 가운데 160
  const cases = [[0, 1, 8], [0, -1, -8], [2, -1, 8], [-2, 1, -8], [19, 1, 30], [-19, 1, -30], [38, 1, 60], [43.9, 1, 60]];
  for (const [distance, side, angle] of cases) {
    const balls = [{ x: 160 + distance, y: 361.5, vx: side * 1e-9, vy: 240 }];
    const [next] = step(makeGame({ broken: 23, balls }), 0, noRandom).balls;
    near(angleOf(next), angle, `${distance}`);
    near(speedOf(next), 220 * 1.1);
    assert.equal(next.y, 362);
    assert.ok(next.vy < 0);
  }
  const missed = step(makeGame({ balls: [{ x: 204.1, y: 361.5, vx: 0, vy: 240 }] }), 0, noRandom);
  assert.ok(missed.balls[0].vy > 0);
});

test('step: 공이 막대 윗면을 조금 지난 뒤 대도 받는다', () => {
  const catches = (y, vy) => step(makeGame({ balls: [{ x: 160, y, vx: 0, vy }] }), 0, noRandom).balls[0].y === 362;
  assert.equal(catches(376.9, 240), true);
  assert.equal(catches(377.1, 240), false);
  assert.equal(catches(370, -240), false);
});

test('step: 키보드로 1초에 440만큼 움직이고 판을 벗어나지 않는다', () => {
  const ready = newGame(1);
  near(run(ready, 24, 1).paddleX, 204);
  near(run(ready, 24, -1).paddleX, 116);
  assert.equal(run(ready, 240, 1).paddleX, 282);
  assert.equal(run(ready, 240, 1).balls[0].x, 282);
});

test('step: 벽돌을 10개 깰 때마다 아이템이 하나 나오고 마지막 벽돌에서는 나오지 않는다', () => {
  const brick = makeBrick(149, 120);
  const balls = [makeBall(160, 142.5, 20, -1)];
  const breakAt = (broken, bricks, random) => step(makeGame({ broken, bricks, balls }), 0, random);

  assert.deepEqual(breakAt(8, [brick, FAR_BRICK], noRandom).items, []);
  for (const [value, kind] of [[0.49, 'wide'], [0.5, 'multi']]) {
    const [item, ...others] = breakAt(9, [brick, FAR_BRICK], () => value).items;
    assert.deepEqual(others, []);
    near(item.y, 128 + 110 * STEP);
    assert.deepEqual({ ...item, y: 128 }, { id: 10, kind, x: 160, y: 128 });
  }
  assert.equal(breakAt(9, [brick], noRandom).stage, 2);
});

test('step: 막대 늘리기는 12초 동안 1.5배이고 다시 받으면 시간만 되돌아간다', () => {
  // 공을 옆 벽에 붙여 두고 받을 때마다 되돌려, 놓치지 않고 시간을 보낸다.
  const balls = [makeBall(300, 100, 8, -1)];
  const item = { id: 10, kind: 'wide', x: 40, y: 359.9 };
  const caught = step(makeGame({ balls, paddleX: 38, items: [item] }), 0, noRandom);
  assert.deepEqual([caught.wideLeft, caught.paddleX, paddleWidth(caught), caught.items], [12, 57, 114, []]);

  const wait = (game, steps) => {
    let next = game;
    for (let count = 0; count < steps; count += 1) next = step({ ...next, balls }, 0, noRandom);
    return next;
  };
  const later = wait(caught, 240 * 5);
  near(later.wideLeft, 7);
  const again = step({ ...later, items: [item] }, 0, noRandom);
  assert.deepEqual([again.wideLeft, paddleWidth(again)], [12, 114]);
  assert.equal(paddleWidth(wait(again, 240 * 12 - 2)), 114);
  assert.equal(paddleWidth(wait(again, 240 * 12 + 1)), 76);
});

test('step: 공 여러 개는 3개까지 늘리고, 놓친 아이템은 손해 없이 사라진다', () => {
  const item = { id: 10, kind: 'multi', x: 160, y: 359.9 };
  const ball = makeBall(200, 250, 20, -1);
  for (const count of [1, 2, 3]) {
    const next = step(makeGame({ balls: Array(count).fill(ball), items: [item] }), 0, noRandom);
    assert.deepEqual([next.balls.length, next.items], [3, []], `공 ${count}개`);
  }
  // 닿는 거리는 막대 절반 38 + 아이템 절반 14
  const caughtAt = (x) => step(makeGame({ balls: [ball], items: [{ ...item, x }] }), 0, noRandom).items.length === 0;
  assert.deepEqual([caughtAt(212), caughtAt(212.1), caughtAt(108), caughtAt(107.9)], [true, false, true, false]);

  const lost = step(makeGame({ balls: [ball], items: [{ ...item, x: 20, y: 407.9 }] }), 0, noRandom);
  assert.deepEqual([lost.items, lost.lives, lost.balls.length], [[], 3, 1]);
});

test('step: 마지막 공을 놓쳤을 때만 목숨이 줄고 아이템과 효과가 사라진다', () => {
  const falling = makeBall(20, 405.9, 10, 1);
  const flying = makeBall(200, 250, 10, -1);
  const items = [{ id: 10, kind: 'wide', x: 300, y: 200 }];
  const two = step(makeGame({ balls: [falling, flying], items, wideLeft: 5 }), 0, noRandom);
  assert.deepEqual([two.status, two.lives, two.balls.length, two.items.length], ['playing', 3, 1, 1]);

  const one = step(makeGame({ balls: [falling], items, wideLeft: 5, score: 70, broken: 7 }), 0, noRandom);
  assert.deepEqual(one, {
    ...newGame(1), lives: 2, score: 70, broken: 7, bricks: [FAR_BRICK], balls: [{ x: 160, y: 362, vx: 0, vy: 0 }],
  });

  const over = step(makeGame({ balls: [falling], lives: 1, score: 70 }), 0, noRandom);
  assert.deepEqual([over.status, over.lives, over.score], ['over', 0, 70]);
  assert.equal(step(over, 1, noRandom), over);
});

test('step: 스테이지를 깨면 목숨마다 100점을 더하고 다음 스테이지에서 기다린다', () => {
  const brick = makeBrick(149, 120);
  const last = {
    bricks: [brick], balls: [makeBall(160, 142.5, 20, -1), makeBall(20, 405.9, 10, 1)], paddleX: 100, lives: 2,
    score: 450, broken: 45, wideLeft: 5, items: [{ id: 40, kind: 'multi', x: 300, y: 200 }],
  };
  const next = step(makeGame(last), 0, noRandom);
  assert.deepEqual(next, movePaddle({ ...newGame(2), score: 660 }, 100));

  const won = step(makeGame({ ...last, stage: 10, bricks: [brick], paddleX: 100 }), 0, noRandom);
  assert.deepEqual([won.status, won.stage, won.score], ['won', 10, 660]);
  assert.equal(step(won, 1, noRandom), won);

  // 마지막 공이 떨어지는 걸음에 깨면 깬 것이 먼저다.
  const together = [makeBall(20, 405.9, 10, 1), makeBall(160, 142.5, 20, -1)];
  assert.equal(step(makeGame({ ...last, balls: together, lives: 1 }), 0, noRandom).stage, 2);
});

test('takeSteps: 화면 속도가 달라도 1초에 240걸음이다', () => {
  for (const rate of [60, 75, 120, 144, 240, 360]) {
    let carry = 0;
    let total = 0;
    for (let frame = 0; frame < rate * 10; frame += 1) {
      const taken = takeSteps(carry, 1 / rate);
      assert.ok(taken.carry >= 0 && taken.carry < STEP, `${rate}Hz`);
      carry = taken.carry;
      total += taken.steps;
    }
    assert.ok(Math.abs(total - 2400) <= 1, `${rate}Hz에서 ${total}걸음`);
  }
  assert.equal(takeSteps(0, 1 / 60).steps, 4);
  assert.equal(takeSteps(0, 3).steps, 12);
  assert.deepEqual(takeSteps(0.001, -1), { steps: 0, carry: 0.001 });
});

test('parseSaved: 잘못된 값만 바꾸고 예외를 던지지 않는다', () => {
  const cases = [
    ['{"best":660,"reached":7}', 660, 7],
    ['{"best":-1,"reached":7}', 0, 7],
    ['{"best":660,"reached":11}', 660, 1],
    ['{"best":1.5,"reached":0}', 0, 1],
    ['{"best":"660","reached":"7"}', 0, 1],
    ['{"best":1e300,"reached":2.5}', 0, 1],
    ['깨진 값', 0, 1], ['', 0, 1], ['null', 0, 1], ['[]', 0, 1], ['3', 0, 1], [null, 0, 1], [undefined, 0, 1],
  ];
  for (const [text, best, reached] of cases) assert.deepEqual(parseSaved(text), { best, reached }, String(text));
});

test('자동 플레이: 놓치지 않으면 완주하고, 공은 언제나 규칙을 지킨다', () => {
  // 실행할 때마다 같은 순서의 난수를 쓴다.
  let seed = 1;
  const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  let game = newGame(1);
  let aim = 0;
  let steps = 0;
  while (game.status !== 'won') {
    game = launch(game, random);
    const lowest = game.balls.reduce((a, b) => (b.vy > 0 && (a.vy <= 0 || b.y > a.y) ? b : a));
    if (steps % 120 === 0) aim = (random() - 0.5) * paddleWidth(game) * 0.9;
    game = step(movePaddle(game, lowest.x + aim), 0, random);
    steps += 1;

    assert.ok(steps < 240 * 60 * 30, `${game.stage}스테이지가 끝나지 않는다`);
    assert.ok(game.balls.length >= 1 && game.balls.length <= 3);
    if (game.status !== 'playing') continue;
    for (const ball of game.balls) {
      const angle = Math.abs(angleOf(ball));
      if (!(ball.x >= 6 && ball.x <= 314 && ball.y >= 6 && angle > 7.999 && angle < 60.001)
        || game.bricks.some((brick) => overlaps(ball, brick))) assert.fail(JSON.stringify(ball));
    }
  }
  assert.equal(game.lives, 3);
  assert.equal(game.score, 10760);
});
