import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError, ErrorCodes } from '../lib/errors.js';
import { withinGrace } from './users.js';

// 이메일 매직링크 (설계서 §14): 토큰 15분 단회용. 신규 가입 시 120크레딧(signup_bonus).
const MAGIC_LINK_TTL_SECONDS = 60 * 15;
export const SIGNUP_BONUS_CREDITS = 120;

export const emailSchema = z.string().trim().toLowerCase().email('올바른 이메일이 아닙니다');

export function createAuthService({ prisma, kv, mailer, credits, config, logger }) {
  /** 매직링크 요청 — 항상 성공 응답(이메일 존재 여부 노출 금지) */
  async function requestMagicLink(rawEmail) {
    const email = emailSchema.parse(rawEmail);
    const token = crypto.randomBytes(32).toString('base64url');
    await kv.set(`ml:${token}`, { email }, MAGIC_LINK_TTL_SECONDS);
    const link = `${config.APP_BASE_URL}/auth/verify?token=${token}`;
    await mailer.sendMagicLink(email, link);
    return { email };
  }

  /** 토큰 검증 → 기존 유저 로그인 / 신규 가입(+보너스). 토큰은 단회용. */
  async function verifyMagicLink(token) {
    if (!token || typeof token !== 'string' || token.length > 128) {
      throw new AppError(ErrorCodes.INVALID_TOKEN, '유효하지 않은 링크입니다', 400);
    }
    const entry = await kv.get(`ml:${token}`);
    if (!entry) {
      throw new AppError(ErrorCodes.INVALID_TOKEN, '만료되었거나 이미 사용된 링크입니다', 400);
    }
    await kv.del(`ml:${token}`); // 단회용 — 검증 전에 소모해 재사용 차단
    return findOrCreateUser({ email: entry.email, authProvider: 'email' });
  }

  /** 이메일 기준 로그인/가입 공통 — OAuth 콜백도 사용한다 */
  async function findOrCreateUser({ email, authProvider, name = null }) {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      // 유예 기간이 남아 있으면 로그인시킨다 — 설정에서 스스로 탈퇴를 취소할 수 있어야 한다(§14).
      if (!withinGrace(existing.deletedAt)) {
        throw new AppError(
          ErrorCodes.FORBIDDEN,
          '탈퇴 처리된 계정입니다. 고객센터로 문의해 주세요',
          403
        );
      }
      return { user: existing, isNew: false };
    }
    const user = await prisma.user.create({ data: { email, authProvider, name } });
    try {
      await credits.grant(user.id, SIGNUP_BONUS_CREDITS, { reason: 'signup_bonus' });
    } catch (err) {
      // 보너스 실패가 가입을 막지 않는다 — 감사 로그로 남기고 운영에서 보정
      logger.error({ err, userId: user.id }, 'signup_bonus 지급 실패');
    }
    return { user, isNew: true };
  }

  return { requestMagicLink, verifyMagicLink, findOrCreateUser };
}
