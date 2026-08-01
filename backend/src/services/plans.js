import { AppError, ErrorCodes } from '../lib/errors.js';

// 플랜 게이트 (계획서 §5.2 요금제 · 설계서 §11.4 상태별 서비스 범위).
// 게이트 판단을 한 곳에 모아 둔다 — 화면마다 다른 기준이 생기면 상용 서비스에서 사고가 난다.

/**
 * 유료 플랜으로 인정하는 구독 상태 — expired만 Free로 강등된다 (§11.4).
 * `past_due`는 **기간이 이미 지난 상태**(그래서 갱신 대상)이므로 만료일 검사에서 제외한다.
 * 결제가 계속 실패하면 D+7에 배치가 expired로 바꾸고, 그때 강등된다.
 */
const ENTITLED_STATUSES = new Set(['active', 'canceled']);

export function createPlanService({ prisma }) {
  /**
   * 사용자의 실효 플랜과 기능 플래그.
   * @returns {Promise<{code, features, status, isPaid}>}
   */
  async function resolve(userId) {
    const subscription = await prisma.subscription.findUnique({ where: { userId } });
    const entitled =
      subscription &&
      (subscription.status === 'past_due' ||
        (ENTITLED_STATUSES.has(subscription.status) && subscription.currentPeriodEnd > new Date()));

    const code = entitled ? subscription.planCode : 'free';
    const plan = await prisma.plan.findUnique({ where: { code } });
    return {
      code,
      features: plan?.features ?? {},
      status: entitled ? subscription.status : null,
      isPaid: code !== 'free',
    };
  }

  /**
   * 새 문서를 만들 수 있는지 (§11.4 past_due는 신규 생성만 차단, 계획서 §5.2 Free 3개).
   * 삭제된 문서는 세지 않는다.
   */
  async function assertCanCreateDeck(userId, context) {
    const plan = context ?? (await resolve(userId));

    if (plan.status === 'past_due') {
      throw new AppError(
        ErrorCodes.PAYMENT_FAILED,
        '결제가 확인되지 않아 새 문서를 만들 수 없어요. 결제 수단을 확인해 주세요',
        402
      );
    }

    const limit = plan.features?.maxDecks ?? null;
    if (limit === null || limit === undefined) return plan;

    const count = await prisma.deck.count({ where: { userId, deletedAt: null } });
    if (count >= limit) {
      throw new AppError(
        ErrorCodes.PLAN_REQUIRED,
        `무료 플랜은 문서를 ${limit}개까지 저장할 수 있어요. 기존 문서를 지우거나 Pro로 업그레이드해 주세요`,
        403
      );
    }
    return plan;
  }

  return { resolve, assertCanCreateDeck };
}
