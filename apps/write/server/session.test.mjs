import test from 'node:test';
import assert from 'node:assert/strict';
import { open, seal } from './session.mjs';

const SECRET = 'test-secret';
const data = { token: 'fake-token', expiresAt: Date.now() + 60_000 };

test('봉인한 값을 다시 읽는다', () => {
  const text = seal(data, SECRET, 'session');
  assert.match(text, /^[\w-]+$/);
  assert.deepEqual(open(text, SECRET, 'session'), data);
  assert.notEqual(seal(data, SECRET, 'session'), text, '같은 값도 봉인할 때마다 달라야 한다');
  assert.ok(!Buffer.from(text, 'base64url').includes('fake-token'));
});

test('용도나 비밀 값이 다르면 읽을 수 없다', () => {
  const text = seal(data, SECRET, 'login');
  assert.equal(open(text, SECRET, 'session'), null);
  assert.equal(open(text, 'other-secret', 'login'), null);
});

test('한 글자라도 바뀌면 읽을 수 없다', () => {
  const text = seal(data, SECRET, 'session');
  for (let i = 0; i < text.length; i += 1) {
    const changed = text.slice(0, i) + (text[i] === 'A' ? 'B' : 'A') + text.slice(i + 1);
    assert.equal(open(changed, SECRET, 'session'), null);
  }
  for (const wrong of ['', 'a', `${text}A`, `${text}=`, ` ${text}`, text.slice(0, -4), null, undefined]) {
    assert.equal(open(wrong, SECRET, 'session'), null);
  }
});

test('기한이 지났거나 기한이 없으면 읽을 수 없다', () => {
  const text = seal({ expiresAt: 1000 }, SECRET, 'session');
  assert.deepEqual(open(text, SECRET, 'session', 999), { expiresAt: 1000 });
  assert.equal(open(text, SECRET, 'session', 1000), null);
  assert.equal(open(text, SECRET, 'session'), null);
  for (const value of [{ token: 'a' }, null, { expiresAt: 'later' }]) {
    assert.equal(open(seal(value, SECRET, 'session'), SECRET, 'session'), null);
  }
});
