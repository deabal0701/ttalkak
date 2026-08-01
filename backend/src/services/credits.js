import { AppError, ErrorCodes } from '../lib/errors.js';

// 크레딧 원장 (설계서 §9.2) — 잔액은 유저별 최신 balance_after 파생값.
// 모든 증감은 users 행 FOR UPDATE로 직렬화해 음수 잔액과 balance_after 경합을 방지한다.

const VALID_REASONS = new Set([
  'signup_bonus',
  'sub_grant',
  'purchase',
  'generation',
  'generation_refund',
  'expire',
  'refund', // 결제 환불에 따른 지급 크레딧 회수 (§11.6)
  'admin',
]);

export function createCreditService(prisma) {
  async function readBalance(tx, userId) {
    const last = await tx.creditLedger.findFirst({
      where: { userId },
      orderBy: { id: 'desc' },
      select: { balanceAfter: true },
    });
    return last?.balanceAfter ?? 0;
  }

  /** 원장에 delta를 기록한다. 잔액이 음수가 되면 INSUFFICIENT_CREDITS. */
  async function apply(userId, delta, { reason, refType = null, refId = null, expiresAt = null }) {
    if (!Number.isInteger(delta) || delta === 0) {
      throw new AppError(ErrorCodes.INTERNAL_ERROR, '크레딧 delta는 0이 아닌 정수여야 합니다', 500);
    }
    if (!VALID_REASONS.has(reason)) {
      throw new AppError(ErrorCodes.INTERNAL_ERROR, `알 수 없는 크레딧 사유: ${reason}`, 500);
    }
    return prisma.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
        if (locked.length === 0) {
          throw new AppError(ErrorCodes.USER_NOT_FOUND, '사용자를 찾을 수 없습니다', 404);
        }
        const balance = await readBalance(tx, userId);
        const balanceAfter = balance + delta;
        if (balanceAfter < 0) {
          throw new AppError(ErrorCodes.INSUFFICIENT_CREDITS, '크레딧이 부족합니다', 402);
        }
        return tx.creditLedger.create({
          data: { userId, delta, balanceAfter, reason, refType, refId, expiresAt },
        });
      },
      { timeout: 15000 } // 원격 개발 DB 지연 감안
    );
  }

  function assertPositiveInt(amount, label) {
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new AppError(ErrorCodes.INTERNAL_ERROR, `${label}은 양의 정수여야 합니다`, 500);
    }
  }

  /** 지급 (가입 보너스·구독·구매·환불·admin) */
  function grant(userId, amount, meta) {
    assertPositiveInt(amount, '지급액');
    return apply(userId, amount, meta);
  }

  /** 차감 (생성 선차감 등) — 잔액 부족 시 INSUFFICIENT_CREDITS */
  function charge(userId, amount, meta) {
    assertPositiveInt(amount, '차감액');
    return apply(userId, -amount, meta);
  }

  /** 생성 실패 자동 환불 (§8.4) */
  function refund(userId, amount, { refType = 'job', refId = null } = {}) {
    return grant(userId, amount, { reason: 'generation_refund', refType, refId });
  }

  /** 원장 내역 (설정 > 크레딧 내역) */
  function listLedger(userId, { take = 50, cursor } = {}) {
    return prisma.creditLedger.findMany({
      where: { userId },
      orderBy: { id: 'desc' },
      take,
      ...(cursor ? { cursor: { id: BigInt(cursor) }, skip: 1 } : {}),
    });
  }

  return {
    /** 현재 잔액 (파생값 조회 — 잠금 없음) */
    getBalance: (userId) => readBalance(prisma, userId),
    grant,
    charge,
    refund,
    listLedger,
  };
}
