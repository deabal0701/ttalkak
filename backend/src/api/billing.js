import { z } from 'zod';
import { parseBody } from '../lib/validate.js';
import { AppError, ErrorCodes } from '../lib/errors.js';
import { CREDIT_PACK, PAID_PLANS } from '../services/billing.js';

// 결제 API (설계서 §10.1·§11). 금액은 어느 엔드포인트도 클라이언트에서 받지 않는다 (§11.1).

const planSchema = z.object({
  planCode: z.enum(['pro_monthly', 'pro_yearly']),
});

const LOCK_TTL_SECONDS = 30;

export async function billingRoutes(app) {
  const { prisma, billingService, config, kv } = app;

  /**
   * 결제를 일으키는 요청은 사용자당 한 번에 하나만 처리한다.
   * orderId 멱등 키는 "같은 주문"의 중복만 막는다 — 버튼 두 번 클릭처럼
   * 주문 자체가 두 개 생기는 경우는 여기서 막아야 이중 청구가 없다.
   */
  async function withUserLock(userId, fn) {
    const key = `billing:lock:${userId}`;
    if (await kv.get(key)) {
      throw new AppError(
        ErrorCodes.RATE_LIMITED,
        '결제를 처리하고 있어요. 잠시만 기다려 주세요',
        429
      );
    }
    await kv.set(key, { at: Date.now() }, LOCK_TTL_SECONDS);
    try {
      return await fn();
    } finally {
      await kv.del(key);
    }
  }

  /** 결제 위젯 초기화에 필요한 공개 정보 — 클라이언트 키는 공개 값이다 */
  app.get('/api/billing/config', { preHandler: app.requireAuth }, async (req) => {
    const plans = await prisma.plan.findMany({ orderBy: { price: 'asc' } });
    return {
      data: {
        mode: config.TOSS_MODE,
        clientKey: config.TOSS_CLIENT_KEY || null,
        customerKey: billingService.customerKeyFor(req.user.id),
        successUrl: `${config.APP_BASE_URL}/billing/callback`,
        failUrl: `${config.APP_BASE_URL}/billing/callback?fail=1`,
        creditPack: CREDIT_PACK,
        plans: plans.map((p) => ({
          code: p.code,
          price: p.price,
          monthlyCredits: p.monthlyCredits,
          features: p.features,
        })),
      },
    };
  });

  /** 내 구독·결제 수단 현황 */
  app.get('/api/billing/subscription', { preHandler: app.requireAuth }, async (req) => {
    const [subscription, billingKey, payments] = await Promise.all([
      prisma.subscription.findUnique({ where: { userId: req.user.id } }),
      prisma.billingKey.findUnique({ where: { userId: req.user.id } }),
      prisma.payment.findMany({
        where: { userId: req.user.id },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);

    return {
      data: {
        subscription: subscription && {
          planCode: subscription.planCode,
          status: subscription.status,
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          pendingPlanCode: subscription.pendingPlanCode,
          currentPeriodEnd: subscription.currentPeriodEnd,
          failCount: subscription.failCount,
        },
        // 카드 요약만 — 빌링키 자체는 어떤 경로로도 응답에 실리지 않는다 (§11.7)
        card: billingKey?.status === 'active' ? { summary: billingKey.cardSummary } : null,
        payments: payments.map((p) => ({
          id: p.id,
          type: p.type,
          amount: p.amount,
          status: p.status,
          receiptUrl: p.receiptUrl,
          paidAt: p.paidAt,
          createdAt: p.createdAt,
        })),
      },
    };
  });

  /** 카드 등록창 통과 후 authKey → billingKey 교환 (§11.2) */
  app.post('/api/billing/register', { preHandler: app.requireAuth }, async (req) => {
    const { authKey } = parseBody(z.object({ authKey: z.string().min(1).max(200) }), req.body);
    const result = await billingService.registerBillingKey({ userId: req.user.id, authKey });
    return { data: result };
  });

  app.delete('/api/billing/register', { preHandler: app.requireAuth }, async (req) => {
    await billingService.removeBillingKey({ userId: req.user.id });
    return { data: { removed: true } };
  });

  /** 구독 시작 — 첫 결제까지 (§11.2) */
  app.post('/api/billing/subscribe', { preHandler: app.requireAuth }, async (req) => {
    const { planCode } = parseBody(planSchema, req.body);
    const { subscription, payment } = await withUserLock(req.user.id, () =>
      billingService.subscribe({ userId: req.user.id, planCode })
    );
    return {
      data: {
        planCode: subscription.planCode,
        status: subscription.status,
        currentPeriodEnd: subscription.currentPeriodEnd,
        receiptUrl: payment.receiptUrl,
      },
    };
  });

  /** 해지 예약 / 철회 (§11.4) */
  app.post('/api/billing/cancel', { preHandler: app.requireAuth }, async (req) => {
    const subscription = await billingService.cancel({ userId: req.user.id });
    return {
      data: { status: subscription.status, currentPeriodEnd: subscription.currentPeriodEnd },
    };
  });

  app.post('/api/billing/resume', { preHandler: app.requireAuth }, async (req) => {
    const subscription = await billingService.resume({ userId: req.user.id });
    return {
      data: { status: subscription.status, currentPeriodEnd: subscription.currentPeriodEnd },
    };
  });

  /** 월↔연 전환 (§11.6) */
  app.post('/api/billing/change-plan', { preHandler: app.requireAuth }, async (req) => {
    const { planCode } = parseBody(planSchema, req.body);
    const result = await withUserLock(req.user.id, () =>
      billingService.changePlan({ userId: req.user.id, planCode })
    );
    return {
      data: {
        planCode: result.subscription.planCode,
        pendingPlanCode: result.subscription.pendingPlanCode,
        scheduled: result.scheduled,
        charged: result.charged,
        currentPeriodEnd: result.subscription.currentPeriodEnd,
      },
    };
  });

  /** 크레딧 팩 구매 — 구독자 전용 */
  app.post('/api/billing/purchase-credits', { preHandler: app.requireAuth }, async (req) => {
    const payment = await withUserLock(req.user.id, () =>
      billingService.purchaseCredits({ userId: req.user.id })
    );
    return {
      data: {
        credits: CREDIT_PACK.credits,
        amount: payment.amount,
        receiptUrl: payment.receiptUrl,
      },
    };
  });

  /** 환불 요청 (§11.6 — 7일 이내·미사용) */
  app.post('/api/billing/refund', { preHandler: app.requireAuth }, async (req) => {
    const { paymentId } = parseBody(
      z.object({ paymentId: z.string().uuid('결제 정보를 찾을 수 없습니다') }),
      req.body
    );
    const result = await withUserLock(req.user.id, () =>
      billingService.refund({ userId: req.user.id, paymentId })
    );
    return { data: result };
  });

  // ---- 개발 전용: 토스 카드 등록창 대역 (TOSS_MODE=mock) ----
  // 실제로는 프론트가 토스 SDK를 띄우고 authKey를 받는다. mock에서는 그 왕복을 여기서 흉내낸다.
  if (config.TOSS_MODE === 'mock' && config.NODE_ENV !== 'production') {
    app.post('/api/billing/mock/auth', { preHandler: app.requireAuth }, async (req) => {
      const { fail } = parseBody(
        z.object({ fail: z.boolean().default(false) }),
        req.body ?? {}
      );
      return { data: { authKey: `${fail ? 'fail-' : ''}mockauth_${Date.now()}` } };
    });

    /** 갱신 배치를 임의 시각으로 실행 — 더닝·만료 시나리오를 손으로 확인할 때 쓴다 */
    app.post('/api/billing/mock/run-renewal', { preHandler: app.requireAuth }, async (req) => {
      if (req.user.role !== 'admin') {
        throw new AppError(ErrorCodes.FORBIDDEN, '관리자만 실행할 수 있습니다', 403);
      }
      const { now } = parseBody(
        z.object({ now: z.string().datetime().optional() }),
        req.body ?? {}
      );
      const summary = await billingService.runRenewalBatch({
        now: now ? new Date(now) : new Date(),
      });
      return { data: summary };
    });
  }

  app.get('/api/plans', async () => {
    const plans = await prisma.plan.findMany({ orderBy: { price: 'asc' } });
    return {
      data: {
        plans: plans.map((p) => ({
          code: p.code,
          price: p.price,
          monthlyCredits: p.monthlyCredits,
          features: p.features,
          paid: PAID_PLANS.has(p.code),
        })),
        creditPack: CREDIT_PACK,
      },
    };
  });
}
