import { AppError, ErrorCodes } from '../lib/errors.js';

// 프로필 + 플랜 + 크레딧 잔액 (설계서 §10 /api/me) · 탈퇴 30일 유예 (§14)

/** 탈퇴 신청 후 완전 삭제까지의 유예 기간 (§14) — 실제 삭제 잡은 S15 */
export const WITHDRAWAL_GRACE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 유예가 아직 남아 있는가 — 남아 있으면 로그인해서 탈퇴를 취소할 수 있다 */
export function withinGrace(deletedAt, now = new Date()) {
  if (!deletedAt) return true;
  return now.getTime() - deletedAt.getTime() < WITHDRAWAL_GRACE_DAYS * DAY_MS;
}

export function purgeAt(deletedAt) {
  return deletedAt ? new Date(deletedAt.getTime() + WITHDRAWAL_GRACE_DAYS * DAY_MS) : null;
}

export function createUserService({ prisma, credits, plans, billing, logger }) {
  async function getMe(user) {
    // 플랜 판정은 planService 한 곳에서만 한다 — 화면마다 기준이 갈리면 게이트가 새 나간다.
    const [plan, subscription, creditBalance] = await Promise.all([
      plans.resolve(user.id),
      prisma.subscription.findUnique({ where: { userId: user.id } }),
      credits.getBalance(user.id),
    ]);

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        authProvider: user.authProvider, // 설정 화면에서 "무엇으로 로그인했는지" 표시
      },
      plan: plan.code,
      planFeatures: plan.features,
      subscriptionStatus: plan.status,
      // 결제 실패 배너·해지 예약 안내에 필요한 최소 정보 (§11.4)
      subscription: plan.isPaid
        ? {
            cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
            currentPeriodEnd: subscription.currentPeriodEnd,
            pendingPlanCode: subscription.pendingPlanCode,
          }
        : null,
      credits: creditBalance,
      // 탈퇴 예정이면 복구 배너를 띄우기 위해 내려준다 (§14 30일 유예)
      withdrawal: user.deletedAt
        ? { requestedAt: user.deletedAt, purgeAt: purgeAt(user.deletedAt) }
        : null,
    };
  }

  async function updateProfile(user, { name }) {
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { name: name === '' ? null : name },
    });
    return { id: updated.id, email: updated.email, name: updated.name, role: updated.role };
  }

  /**
   * 탈퇴 신청 (§14) — 소프트 삭제 + 30일 유예. 실제 데이터 삭제는 S15 잡이 수행한다.
   * 구독이 살아 있으면 먼저 해지 예약해 갱신 결제가 나가지 않게 한다.
   */
  async function requestWithdrawal(user) {
    if (user.deletedAt) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '이미 탈퇴 신청된 계정입니다', 400);
    }
    const subscription = await prisma.subscription.findUnique({ where: { userId: user.id } });
    if (subscription && ['active', 'past_due'].includes(subscription.status)) {
      // 탈퇴했는데 다음 달 결제가 나가면 분쟁이 된다 — 반드시 먼저 끊는다
      await billing.cancel({ userId: user.id });
      logger.info({ userId: user.id }, '탈퇴 신청에 따라 구독 해지 예약');
    }

    const deletedAt = new Date();
    await prisma.user.update({ where: { id: user.id }, data: { deletedAt } });
    logger.info({ userId: user.id, purgeAt: purgeAt(deletedAt) }, '탈퇴 신청');
    return { requestedAt: deletedAt, purgeAt: purgeAt(deletedAt) };
  }

  /** 유예 기간 내 탈퇴 취소 — 구독 해지 예약은 되돌리지 않는다(사용자가 따로 철회) */
  async function cancelWithdrawal(user) {
    if (!user.deletedAt) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '탈퇴 신청 상태가 아닙니다', 400);
    }
    await prisma.user.update({ where: { id: user.id }, data: { deletedAt: null } });
    logger.info({ userId: user.id }, '탈퇴 신청 취소');
    return { restored: true };
  }

  return { getMe, updateProfile, requestWithdrawal, cancelWithdrawal };
}
