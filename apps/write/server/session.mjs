// 쿠키에 넣을 값을 암호화하고 읽는다. 키는 GitHub 앱의 비밀 값에서 용도별로 만든다.

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function deriveKey(secret, purpose) {
  return Buffer.from(hkdfSync('sha256', secret, '', `my-blog-write:${purpose}`, 32));
}

export function seal(data, secret, purpose) {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, deriveKey(secret, purpose), iv, { authTagLength: TAG_LENGTH });
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

// 변조됐거나, 용도나 키가 다르거나, 기한이 지났으면 null을 돌려준다.
export function open(text, secret, purpose, now = Date.now()) {
  try {
    const sealed = Buffer.from(text, 'base64url');
    // Node.js는 잘못된 글자를 건너뛰고 읽으므로, 다시 적었을 때 같은 값만 받는다.
    if (sealed.toString('base64url') !== text) return null;
    const iv = sealed.subarray(0, IV_LENGTH);
    const tag = sealed.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
    const decipher = createDecipheriv(ALGORITHM, deriveKey(secret, purpose), iv, { authTagLength: TAG_LENGTH });
    decipher.setAuthTag(tag);
    const encrypted = sealed.subarray(IV_LENGTH + TAG_LENGTH);
    const data = JSON.parse(Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8'));
    return data.expiresAt > now ? data : null;
  } catch {
    return null;
  }
}
