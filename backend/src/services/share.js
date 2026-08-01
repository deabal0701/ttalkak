import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { AppError, ErrorCodes } from '../lib/errors.js';

// 공유 링크 (설계서 §14) — 추측 불가 토큰 22자 base62 + 선택적 비밀번호(bcrypt) + 만료.

const TOKEN_LENGTH = 22;
const BASE62 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const BCRYPT_ROUNDS = 10;
const UNLOCK_TTL = 60 * 60 * 6; // 비밀번호 통과 후 6시간 열람 허용

/** 22자 base62 = 약 131비트 — 추측 불가 (§14) */
export function generateShareToken() {
  const bytes = crypto.randomBytes(TOKEN_LENGTH * 2);
  let token = '';
  for (let i = 0; token.length < TOKEN_LENGTH; i++) {
    // 모듈로 편향을 피하려 62의 배수 범위 밖 값은 버린다
    const value = bytes[i % bytes.length];
    if (value >= 248) continue;
    token += BASE62[value % 62];
  }
  return token;
}

export function createShareService({ prisma, kv }) {
  /** 링크 생성 또는 갱신 — 덱당 하나만 유지한다(재발급 시 기존 토큰 무효) */
  async function upsertShareLink(deck, { visibility, password, expiresInDays }) {
    if (visibility === 'password' && !password) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '비밀번호를 입력해 주세요', 400);
    }
    const existing = await prisma.shareLink.findFirst({ where: { deckId: deck.id } });
    const expiresAt = expiresInDays
      ? new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000)
      : null;
    const passwordHash =
      visibility === 'password'
        ? await bcrypt.hash(password, BCRYPT_ROUNDS)
        : null;

    if (existing) {
      // 비밀번호를 새로 주지 않았고 기존에도 password 모드였다면 해시를 유지한다
      const keepHash = visibility === 'password' && !password ? existing.passwordHash : passwordHash;
      const updated = await prisma.shareLink.update({
        where: { id: existing.id },
        data: { visibility, passwordHash: keepHash, expiresAt },
      });
      return updated;
    }
    return prisma.shareLink.create({
      data: { deckId: deck.id, token: generateShareToken(), visibility, passwordHash, expiresAt },
    });
  }

  async function findByToken(token) {
    if (!token || typeof token !== 'string' || token.length > 64) return null;
    return prisma.shareLink.findUnique({ where: { token } });
  }

  function isExpired(link) {
    return Boolean(link.expiresAt && link.expiresAt.getTime() < Date.now());
  }

  /** 비밀번호 검증 → 열람 티켓 발급 (쿠키에 담아 재입력 없이 열람) */
  async function unlock(link, password) {
    if (link.visibility !== 'password') return null;
    const ok = link.passwordHash && (await bcrypt.compare(password ?? '', link.passwordHash));
    if (!ok) throw new AppError(ErrorCodes.INVALID_PASSWORD, '비밀번호가 올바르지 않습니다', 401);
    const ticket = crypto.randomBytes(24).toString('base64url');
    await kv.set(`share-unlock:${ticket}`, { token: link.token }, UNLOCK_TTL);
    return ticket;
  }

  async function verifyTicket(ticket, token) {
    if (!ticket) return false;
    const entry = await kv.get(`share-unlock:${ticket}`);
    return Boolean(entry && entry.token === token);
  }

  return { upsertShareLink, findByToken, isExpired, unlock, verifyTicket, UNLOCK_TTL };
}
