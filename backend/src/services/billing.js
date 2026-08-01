import crypto from 'node:crypto';
import { AppError, ErrorCodes } from '../lib/errors.js';
import { encryptSecret, decryptSecret } from '../lib/crypto.js';

// 결제·구독 (설계서 §11). 금액·주기 판단은 전부 여기서 — 클라이언트가 보낸 값은 신뢰하지 않는다(§11.1).
// 토스는 자동 갱신을 대행하지 않으므로 갱신 결제는 우리가 주도한다(§11.3).

export const PAID_PLANS = new Set(['pro_monthly', 'pro_yearly']);
export const CREDIT_PACK = { credits: 400, price: 5500, validMonths: 6 }; // 계획서 §5.2
export const REFUND_WINDOW_DAYS = 7; // §11.6 전자상거래법 기준
/** 더닝 재시도 시점 — 만료일 기준 D+1/D+3/D+5, D+7에 만료 (§11.4) */
export const DUNNING_OFFSET_DAYS = [0, 1, 3, 5];
export const DUNNING_EXPIRE_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

export function addDays(date, days) {
  return new Date(date.getTime() + days * DAY_MS);
}

/** 월 단위 기간 계산 — 말일 보정(1/31 + 1개월 = 2/28) */
export function addMonths(date, months) {
  const result = new Date(date);
  const targetDay = result.getUTCDate();
  result.setUTCMonth(result.getUTCMonth() + months);
  if (result.getUTCDate() < targetDay) result.setUTCDate(0); // 넘친 날짜는 전월 말일로
  return result;
}

export function periodLengthMonths(planCode) {
  return planCode === 'pro_yearly' ? 12 : 1;
}

/** 갱신 결제의 멱등 키 (§11.3) — 같은 주기는 몇 번 시도해도 같은 orderId */
export function renewalOrderId(subscriptionId, periodEnd, attempt) {
  const stamp = new Date(periodEnd).toISOString().slice(0, 10).replace(/-/g, '');
  // 시도마다 orderId를 바꿔야 재시도가 토스에서 "중복 주문"으로 거절되지 않는다.
  // 같은 시도(attempt)는 같은 키 → 배치가 두 번 돌아도 이중 청구가 없다.
  return `sub_${subscriptionId}_${stamp}_r${attempt}`;
}

/** 상태 머신 §11.4 — 다음 재시도 시각. null이면 더 이상 시도하지 않는다(만료 대상). */
export function nextAttemptAt(periodEnd, failCount) {
  const offset = DUNNING_OFFSET_DAYS[failCount];
  return offset === undefined ? null : addDays(new Date(periodEnd), offset);
}

export function createBillingService({ prisma, credits, toss, config, logger, audit }) {
  const encKey = config.BILLING_KEY_ENC_KEY || config.SESSION_SECRET;

  /** 토스 customerKey — 사용자 식별자를 그대로 노출하지 않도록 파생값을 쓴다 */
  function customerKeyFor(userId) {
    return crypto
      .createHash('sha256')
      .update(`ttalkak:${userId}:${encKey}`)
      .digest('base64url')
      .slice(0, 32);
  }

  async function getPlan(planCode) {
    const plan = await prisma.plan.findUnique({ where: { code: planCode } });
    if (!plan || !PAID_PLANS.has(planCode)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '존재하지 않는 요금제입니다', 400);
    }
    return plan;
  }

  async function requireBillingKey(userId) {
    const record = await prisma.billingKey.findUnique({ where: { userId } });
    if (!record || record.status !== 'active') {
      throw new AppError(ErrorCodes.PAYMENT_FAILED, '등록된 결제 수단이 없습니다', 400);
    }
    return { ...record, plain: decryptSecret(record.tossBillingKey, encKey) };
  }

  /** 결제 시도 → payments 기록. 실패해도 기록을 남긴다(감사·분쟁 대응 §11.7). */
  async function charge({ userId, subscriptionId, type, orderId, orderName, amount }) {
    const existing = await prisma.payment.findUnique({ where: { orderId } });
    if (existing?.status === 'paid') return existing; // 멱등 — 이미 승인된 주문

    const billing = await requireBillingKey(userId);
    const payment =
      existing ??
      (await prisma.payment.create({
        data: { userId, subscriptionId, type, orderId, amount, status: 'ready' },
      }));

    try {
      const result = await toss.chargeBillingKey({
        billingKey: billing.plain,
        customerKey: customerKeyFor(userId),
        orderId,
        orderName,
        amount,
      });
      logger.info({ userId, orderId, amount, type }, '결제 승인');
      audit('payment.approved', { userId, orderId, amount, type });
      return prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: 'paid',
          tossPaymentKey: result.paymentKey,
          receiptUrl: result.receiptUrl,
          paidAt: new Date(result.approvedAt ?? Date.now()),
        },
      });
    } catch (err) {
      logger.warn({ userId, orderId, amount, code: err.tossCode }, '결제 실패');
      audit('payment.failed', { userId, orderId, amount, code: err.tossCode });
      await prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed' } });
      throw err;
    }
  }

  /**
   * 구독 크레딧 지급 + 이전 주기 잔여 소멸 (§11.3 3단계, 계획서 §5.1 "이월 없음").
   * 팩 크레딧은 자체 유효기간(6개월)이 있으므로 소멸 대상에서 제외한다.
   */
  async function grantPeriodCredits({ userId, amount, paymentId }) {
    const balance = await credits.getBalance(userId);
    const livePack = await livePackCredits(userId);
    const expireAmount = Math.max(0, balance - livePack);
    if (expireAmount > 0) {
      await credits.charge(userId, expireAmount, {
        reason: 'expire',
        refType: 'payment',
        refId: paymentId,
      });
    }
    if (amount > 0) {
      await credits.grant(userId, amount, {
        reason: 'sub_grant',
        refType: 'payment',
        refId: paymentId,
      });
    }
  }

  /** 아직 유효기간이 남은 팩 크레딧 총액 — 소비는 구독 크레딧에서 먼저 빠진다고 본다(사용자에게 유리) */
  async function livePackCredits(userId) {
    const rows = await prisma.creditLedger.findMany({
      where: { userId, reason: 'purchase', expiresAt: { gt: new Date() } },
      select: { delta: true },
    });
    return rows.reduce((sum, row) => sum + row.delta, 0);
  }

  // ---- 결제 수단 ----

  /** authKey → billingKey 교환 후 암호화 저장 (§11.2) */
  async function registerBillingKey({ userId, authKey }) {
    const { billingKey, cardSummary } = await toss.issueBillingKey({
      authKey,
      customerKey: customerKeyFor(userId),
    });
    const encrypted = encryptSecret(billingKey, encKey);
    await prisma.billingKey.upsert({
      where: { userId },
      create: { userId, tossBillingKey: encrypted, cardSummary, status: 'active' },
      update: { tossBillingKey: encrypted, cardSummary, status: 'active' },
    });
    logger.info({ userId }, '빌링키 등록');
    return { cardSummary };
  }

  async function removeBillingKey({ userId }) {
    const subscription = await prisma.subscription.findUnique({ where: { userId } });
    if (subscription && ['active', 'past_due'].includes(subscription.status)) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        '구독을 먼저 해지한 뒤 결제 수단을 삭제할 수 있어요',
        400
      );
    }
    await prisma.billingKey.updateMany({ where: { userId }, data: { status: 'removed' } });
  }

  // ---- 구독 ----

  /** 첫 결제 → 구독 개시 (§11.2) */
  async function subscribe({ userId, planCode }) {
    const plan = await getPlan(planCode);
    const current = await prisma.subscription.findUnique({ where: { userId } });
    if (current && ['active', 'past_due'].includes(current.status)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '이미 구독 중입니다', 400);
    }

    // 결제를 먼저 통과시킨 뒤에 구독을 active로 만든다 — 상태 머신(§11.4)에 없는
    // 중간 상태를 만들지 않기 위해, 첫 결제는 subscriptionId 없이 기록하고 나중에 연결한다.
    const now = new Date();
    const payment = await charge({
      userId,
      subscriptionId: null,
      type: 'subscription',
      orderId: `sub_new_${userId}_${now.getTime()}`,
      orderName: `딸깍 슬라이드 ${planCode === 'pro_yearly' ? '연간' : '월간'} 구독`,
      amount: plan.price,
    });

    const periodEnd = addMonths(now, periodLengthMonths(planCode));
    const fields = {
      planCode,
      status: 'active',
      cancelAtPeriodEnd: false,
      pendingPlanCode: null,
      failCount: 0,
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
    };
    const subscription = await prisma.subscription.upsert({
      where: { userId },
      create: { userId, ...fields },
      update: fields,
    });
    await prisma.payment.update({
      where: { id: payment.id },
      data: { subscriptionId: subscription.id },
    });

    await grantPeriodCredits({ userId, amount: plan.monthlyCredits, paymentId: payment.id });
    logger.info({ userId, planCode, amount: plan.price }, '구독 시작');
    audit('subscription.started', { userId, planCode, amount: plan.price });
    return { subscription, payment };
  }

  /** 해지 예약 (§11.4 active → canceled). 기간 종료까지는 계속 쓸 수 있다. */
  async function cancel({ userId }) {
    const subscription = await prisma.subscription.findUnique({ where: { userId } });
    if (!subscription || !['active', 'past_due'].includes(subscription.status)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '해지할 구독이 없습니다', 400);
    }
    return prisma.subscription.update({
      where: { userId },
      data: { status: 'canceled', cancelAtPeriodEnd: true, pendingPlanCode: null },
    });
  }

  /** 해지 철회 (§11.4 canceled → active). 기간이 아직 남아 있어야 한다. */
  async function resume({ userId }) {
    const subscription = await prisma.subscription.findUnique({ where: { userId } });
    if (!subscription || subscription.status !== 'canceled') {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '철회할 해지 예약이 없습니다', 400);
    }
    if (subscription.currentPeriodEnd <= new Date()) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '이미 종료된 구독입니다', 400);
    }
    return prisma.subscription.update({
      where: { userId },
      data: { status: 'active', cancelAtPeriodEnd: false },
    });
  }

  /**
   * 플랜 변경 (§11.6) — 월→연은 즉시 전환(잔여 일할 차감 후 결제), 연→월은 만료 후 예약.
   */
  async function changePlan({ userId, planCode }) {
    const plan = await getPlan(planCode);
    const subscription = await prisma.subscription.findUnique({ where: { userId } });
    if (!subscription || !['active', 'canceled'].includes(subscription.status)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '변경할 구독이 없습니다', 400);
    }
    if (subscription.planCode === planCode) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '이미 사용 중인 요금제입니다', 400);
    }

    // 연→월(다운그레이드): 만료 후 전환 예약 — 남은 연간 기간을 그대로 쓴다
    if (planCode === 'pro_monthly') {
      const updated = await prisma.subscription.update({
        where: { userId },
        data: { pendingPlanCode: planCode },
      });
      logger.info({ userId, planCode }, '플랜 전환 예약(만료 후 적용)');
      return { subscription: updated, scheduled: true, charged: 0 };
    }

    // 월→연(업그레이드): 즉시 전환 + 잔여 가치 일할 차감
    const now = new Date();
    const currentPlan = await prisma.plan.findUnique({ where: { code: subscription.planCode } });
    const amount = Math.max(0, plan.price - unusedValue(subscription, now, currentPlan?.price ?? 0));
    const payment = await charge({
      userId,
      subscriptionId: subscription.id,
      type: 'subscription',
      orderId: `chg_${subscription.id}_${now.getTime()}`,
      orderName: '딸깍 슬라이드 연간 구독 전환',
      amount,
    });

    await grantPeriodCredits({ userId, amount: plan.monthlyCredits, paymentId: payment.id });
    const updated = await prisma.subscription.update({
      where: { userId },
      data: {
        planCode,
        status: 'active',
        cancelAtPeriodEnd: false,
        pendingPlanCode: null,
        failCount: 0,
        currentPeriodStart: now,
        currentPeriodEnd: addMonths(now, periodLengthMonths(planCode)),
      },
    });
    logger.info({ userId, planCode, amount }, '플랜 즉시 전환');
    return { subscription: updated, scheduled: false, charged: amount };
  }

  /** 현재 주기의 미사용 가치(원) — 월→연 전환 시 차감분 (§11.6). 요금은 항상 DB 값을 쓴다. */
  function unusedValue(subscription, now, currentPrice) {
    const total = subscription.currentPeriodEnd - subscription.currentPeriodStart;
    if (total <= 0) return 0;
    const remaining = Math.max(0, subscription.currentPeriodEnd - now);
    return Math.floor((currentPrice * remaining) / total);
  }

  // ---- 크레딧 팩 ----

  /** 크레딧 팩 구매 — 구독자 전용, 6개월 유효 (계획서 §5.2) */
  async function purchaseCredits({ userId }) {
    const subscription = await prisma.subscription.findUnique({ where: { userId } });
    if (!subscription || !['active', 'past_due', 'canceled'].includes(subscription.status)) {
      throw new AppError(ErrorCodes.PLAN_REQUIRED, '크레딧 팩은 구독 중에만 구매할 수 있어요', 403);
    }

    const payment = await charge({
      userId,
      subscriptionId: subscription.id,
      type: 'credit_pack',
      orderId: `pack_${userId}_${Date.now()}`,
      orderName: `딸깍 슬라이드 크레딧 ${CREDIT_PACK.credits}`,
      amount: CREDIT_PACK.price,
    });

    await credits.grant(userId, CREDIT_PACK.credits, {
      reason: 'purchase',
      refType: 'payment',
      refId: payment.id,
      expiresAt: addMonths(new Date(), CREDIT_PACK.validMonths),
    });
    logger.info({ userId, credits: CREDIT_PACK.credits }, '크레딧 팩 구매');
    return payment;
  }

  // ---- 환불 (§11.6) ----

  /** 결제 후 7일 이내 & 지급 크레딧 미사용이면 전액 환불 */
  async function refund({ userId, paymentId }) {
    const payment = await prisma.payment.findFirst({ where: { id: paymentId, userId } });
    if (!payment || payment.status !== 'paid') {
      throw new AppError(ErrorCodes.NOT_FOUND, '환불할 결제를 찾을 수 없습니다', 404);
    }
    const paidAt = payment.paidAt ?? payment.createdAt;
    if (Date.now() - paidAt.getTime() > REFUND_WINDOW_DAYS * DAY_MS) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        `결제 후 ${REFUND_WINDOW_DAYS}일이 지나 환불할 수 없습니다`,
        400
      );
    }

    const granted = await prisma.creditLedger.findFirst({
      where: { userId, refType: 'payment', refId: payment.id, delta: { gt: 0 } },
    });
    if (granted) {
      // "미사용" 판정: 지급 이후 차감 기록이 하나도 없어야 한다
      const used = await prisma.creditLedger.count({
        where: { userId, id: { gt: granted.id }, delta: { lt: 0 }, reason: { not: 'expire' } },
      });
      if (used > 0) {
        throw new AppError(
          ErrorCodes.VALIDATION_ERROR,
          '지급된 크레딧을 이미 사용해 환불할 수 없습니다 (약관 §환불)',
          400
        );
      }
    }

    await toss.cancelPayment({ paymentKey: payment.tossPaymentKey, reason: '고객 환불 요청' });
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'canceled' } });
    if (granted) {
      // 만료 등으로 잔액이 지급액보다 적을 수 있다 — 원장이 음수가 되지 않게 잔액까지만 회수
      const clawback = Math.min(granted.delta, await credits.getBalance(userId));
      if (clawback > 0) {
        await credits.charge(userId, clawback, {
          reason: 'refund',
          refType: 'payment',
          refId: payment.id,
        });
      }
    }
    if (payment.type === 'subscription' && payment.subscriptionId) {
      await prisma.subscription.update({
        where: { id: payment.subscriptionId },
        data: { status: 'expired', cancelAtPeriodEnd: false, pendingPlanCode: null },
      });
    }
    logger.info({ userId, paymentId, amount: payment.amount }, '환불 처리');
    audit('payment.refunded', { userId, paymentId, amount: payment.amount });
    return { refunded: payment.amount };
  }

  // ---- 갱신 배치 (§11.3) ----

  /** 만료 처리 — Free 강등 + 잔여 유료 크레딧 소멸 (§11.4) */
  async function expireSubscription(subscription) {
    await prisma.subscription.update({
      where: { id: subscription.id },
      data: { status: 'expired', cancelAtPeriodEnd: false, pendingPlanCode: null },
    });
    const balance = await credits.getBalance(subscription.userId);
    if (balance > 0) {
      await credits.charge(subscription.userId, balance, {
        reason: 'expire',
        refType: 'admin',
        refId: null,
      });
    }
    logger.info({ userId: subscription.userId, subscriptionId: subscription.id }, '구독 만료·강등');
    audit('subscription.expired', { userId: subscription.userId });
  }

  /** 한 건 갱신. 배치가 건별로 호출하며, 실패해도 다른 건에 영향을 주지 않는다. */
  async function renewOne(subscription, now) {
    // 해지 예약분은 갱신하지 않고 기간 종료 시 만료시킨다
    if (subscription.status === 'canceled') {
      await expireSubscription(subscription);
      return { result: 'expired' };
    }
    // D+7 도달 = 더닝 종료
    if (now >= addDays(subscription.currentPeriodEnd, DUNNING_EXPIRE_DAYS)) {
      await expireSubscription(subscription);
      return { result: 'expired' };
    }
    const attemptAt = nextAttemptAt(subscription.currentPeriodEnd, subscription.failCount);
    if (!attemptAt) {
      await expireSubscription(subscription);
      return { result: 'expired' };
    }
    if (now < attemptAt) return { result: 'waiting' }; // 아직 재시도 시각이 아니다

    // 예약된 플랜 전환은 이 시점에 적용된다 (§11.6 연→월)
    const planCode = subscription.pendingPlanCode ?? subscription.planCode;
    const plan = await prisma.plan.findUnique({ where: { code: planCode } });

    try {
      const payment = await charge({
        userId: subscription.userId,
        subscriptionId: subscription.id,
        type: 'subscription',
        orderId: renewalOrderId(subscription.id, subscription.currentPeriodEnd, subscription.failCount),
        orderName: `딸깍 슬라이드 ${planCode === 'pro_yearly' ? '연간' : '월간'} 구독 갱신`,
        amount: plan.price,
      });

      await grantPeriodCredits({
        userId: subscription.userId,
        amount: plan.monthlyCredits,
        paymentId: payment.id,
      });
      const start = subscription.currentPeriodEnd;
      await prisma.subscription.update({
        where: { id: subscription.id },
        data: {
          planCode,
          pendingPlanCode: null,
          status: 'active',
          failCount: 0,
          currentPeriodStart: start,
          currentPeriodEnd: addMonths(start, periodLengthMonths(planCode)),
        },
      });
      return { result: 'renewed' };
    } catch (err) {
      const failCount = subscription.failCount + 1;
      await prisma.subscription.update({
        where: { id: subscription.id },
        data: { status: 'past_due', failCount },
      });
      logger.warn(
        { userId: subscription.userId, failCount, code: err.tossCode },
        '갱신 결제 실패 — past_due 전환'
      );
      return { result: 'failed', failCount };
    }
  }

  /**
   * 갱신 배치 (§11.3). 멱등 — 같은 날 여러 번 돌려도 이중 청구가 없다(orderId가 막는다).
   * 크론 등록은 S15 스케줄러가 담당하고, 여기서는 순수 실행 함수만 제공한다.
   */
  async function runRenewalBatch({ now = new Date() } = {}) {
    const due = await prisma.subscription.findMany({
      where: {
        status: { in: ['active', 'past_due', 'canceled'] },
        currentPeriodEnd: { lte: now },
      },
      orderBy: { currentPeriodEnd: 'asc' },
    });

    const summary = { renewed: 0, failed: 0, expired: 0, waiting: 0 };
    for (const subscription of due) {
      try {
        const { result } = await renewOne(subscription, now);
        summary[result] += 1;
      } catch (err) {
        // 건별 예외가 배치 전체를 멈추면 안 된다
        logger.error({ err, subscriptionId: subscription.id }, '갱신 처리 중 예외');
        summary.failed += 1;
      }
    }
    if (due.length) logger.info(summary, '갱신 배치 완료');
    return summary;
  }

  return {
    customerKeyFor,
    registerBillingKey,
    removeBillingKey,
    subscribe,
    cancel,
    resume,
    changePlan,
    purchaseCredits,
    refund,
    renewOne,
    runRenewalBatch,
    expireSubscription,
  };
}
