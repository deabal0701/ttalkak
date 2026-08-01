import crypto from 'node:crypto';

// billingKey 암호화 (설계서 §11.7) — AES-256-GCM.
// 키는 VM `.env`(권한 600)에 두고 토스 시크릿과 분리 관리한다.
// GCM을 쓰는 이유: 인증 태그가 함께 저장돼 DB가 변조되면 복호화가 실패한다(무결성까지 보장).

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12; // GCM 권장 길이
const VERSION = 'v1'; // 키 교체 시 포맷을 구분하기 위한 접두사

/**
 * 설정 문자열에서 32바이트 키를 만든다.
 * 32바이트 hex/base64를 그대로 받는 것이 정석이지만, 임의 길이 문자열도
 * 안전하게 받도록 SHA-256으로 한 번 접는다(운영 실수로 짧은 키가 들어와도 동작).
 */
export function deriveKey(secret) {
  if (!secret) throw new Error('BILLING_KEY_ENC_KEY가 설정되지 않았습니다');
  return crypto.createHash('sha256').update(String(secret), 'utf8').digest();
}

/** 평문 → `v1:iv:tag:ciphertext` (전부 base64url) */
export function encryptSecret(plaintext, secret) {
  const key = deriveKey(secret);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join(
    ':'
  );
}

/** `v1:iv:tag:ciphertext` → 평문. 변조·키 불일치면 예외. */
export function decryptSecret(payload, secret) {
  const [version, iv, tag, data] = String(payload).split(':');
  if (version !== VERSION || !iv || !tag || !data) {
    throw new Error('암호문 형식이 올바르지 않습니다');
  }
  const decipher = crypto.createDecipheriv(ALGORITHM, deriveKey(secret), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString(
    'utf8'
  );
}

/** 타이밍 공격에 안전한 문자열 비교 — 웹훅 시크릿·서명 검증용 */
export function safeEqual(a, b) {
  const left = Buffer.from(String(a ?? ''), 'utf8');
  const right = Buffer.from(String(b ?? ''), 'utf8');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}
