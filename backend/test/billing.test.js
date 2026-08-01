import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { loadConfig } from '../src/config/index.js';
import { buildApp } from '../src/app.js';
import { encryptSecret, decryptSecret, safeEqual } from '../src/lib/crypto.js';
import { signPayload } from '../src/api/webhooks.js';
import {
  addDays,
  addMonths,
  nextAttemptAt,
  renewalOrderId,
  CREDIT_PACK,
} from '../src/services/billing.js';

const WEBHOOK_SECRET = 'test-webhook-secret';

describe('billingKey 암호화 (§11.7)', () => {
  it('암복호화가 왕복하고, 같은 평문도 매번 다른 암호문이 된다', () => {
    const key = 'a'.repeat(40);
    const a = encryptSecret('bkey_secret_value', key);
    const b = encryptSecret('bkey_secret_value', key);
    expect(a).not.toBe(b); // IV가 매번 다르다
    expect(decryptSecret(a, key)).toBe('bkey_secret_value');
    expect(a.startsWith('v1:')).toBe(true);
    expect(a).not.toContain('bkey_secret_value');
  });

  it('키가 다르거나 변조되면 복호화가 실패한다 (GCM 인증)', () => {
    const cipher = encryptSecret('secret', 'key-one'.repeat(5));
    expect(() => decryptSecret(cipher, 'key-two'.repeat(5))).toThrow();

    const [v, iv, tag, data] = cipher.split(':');
    const tampered = [v, iv, tag, `${data.slice(0, -2)}AA`].join(':');
    expect(() => decryptSecret(tampered, 'key-one'.repeat(5))).toThrow();
  });

  it('safeEqual은 길이가 달라도 예외 없이 false', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual(null, undefined)).toBe(true); // 둘 다 빈 문자열
  });
});

describe('기간·더닝 계산 (§11.3·§11.4)', () => {
  it('월 단위 기간은 말일을 넘기지 않는다', () => {
    expect(addMonths(new Date('2026-01-31T00:00:00Z'), 1).toISOString().slice(0, 10)).toBe(
      '2026-02-28'
    );
    expect(addMonths(new Date('2026-03-15T00:00:00Z'), 12).toISOString().slice(0, 10)).toBe(
      '2027-03-15'
    );
  });

  it('더닝 재시도는 D+0/1/3/5이고 그 뒤에는 없다', () => {
    const end = new Date('2026-05-01T00:00:00Z');
    expect(nextAttemptAt(end, 0)).toEqual(end);
    expect(nextAttemptAt(end, 1)).toEqual(addDays(end, 1));
    expect(nextAttemptAt(end, 2)).toEqual(addDays(end, 3));
    expect(nextAttemptAt(end, 3)).toEqual(addDays(end, 5));
    expect(nextAttemptAt(end, 4)).toBe(null);
  });

  it('갱신 orderId는 같은 주기·같은 시도면 동일하다 (멱등 키)', () => {
    const end = new Date('2026-05-01T00:00:00Z');
    expect(renewalOrderId('sub-1', end, 0)).toBe(renewalOrderId('sub-1', end, 0));
    expect(renewalOrderId('sub-1', end, 0)).not.toBe(renewalOrderId('sub-1', end, 1));
    expect(renewalOrderId('sub-1', end, 0)).not.toBe(renewalOrderId('sub-2', end, 0));
  });
});

describe('결제 API (TOSS_MODE=mock)', () => {
  let app;
  let user;
  let sid;
  const email = `test-billing-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`;
  let lastLink = null;
  const auth = () => ({ cookies: { ttalkak_sid: sid } });

  const post = (url, payload) => app.inject({ method: 'POST', url, ...auth(), payload });

  async function registerCard(fail = false) {
    const mock = await post('/api/billing/mock/auth', { fail });
    return post('/api/billing/register', { authKey: mock.json().data.authKey });
  }

  async function subscribe(planCode = 'pro_monthly') {
    await registerCard();
    return post('/api/billing/subscribe', { planCode });
  }

  beforeAll(async () => {
    app = await buildApp(
      loadConfig({
        ...process.env,
        NODE_ENV: 'test',
        QUEUE_MODE: 'inline',
        AI_MODE: 'mock',
        TOSS_MODE: 'mock',
        TOSS_SECRET_KEY: 'test_sk_mock',
        BILLING_KEY_ENC_KEY: 'test-billing-encryption-key-32chars!',
        TOSS_WEBHOOK_SECRET: WEBHOOK_SECRET,
      }),
      {
        mailer: {
          async sendMagicLink(_to, link) {
            lastLink = link;
          },
        },
      }
    );
    await app.inject({ method: 'POST', url: '/api/auth/magic-link', payload: { email } });
    const token = new URL(lastLink).searchParams.get('token');
    const verify = await app.inject({ method: 'POST', url: '/api/auth/verify', payload: { token } });
    const cookie = [].concat(verify.headers['set-cookie']).find((c) => c.startsWith('ttalkak_sid='));
    sid = decodeURIComponent(cookie.split(';')[0].split('=').slice(1).join('='));
    user = await app.prisma.user.findUnique({ where: { email } });
  });

  beforeEach(async () => {
    // 매 테스트를 같은 출발점(Free·잔액 0·결제 이력 없음)에서 시작한다
    await app.prisma.payment.deleteMany({ where: { userId: user.id } });
    await app.prisma.subscription.deleteMany({ where: { userId: user.id } });
    await app.prisma.billingKey.deleteMany({ where: { userId: user.id } });
    await app.prisma.creditLedger.deleteMany({ where: { userId: user.id } });
    await app.prisma.deck.deleteMany({ where: { userId: user.id } });
  });

  afterAll(async () => {
    if (user) {
      await app.prisma.payment.deleteMany({ where: { userId: user.id } });
      await app.prisma.subscription.deleteMany({ where: { userId: user.id } });
      await app.prisma.billingKey.deleteMany({ where: { userId: user.id } });
      await app.prisma.generationJob.deleteMany({ where: { userId: user.id } });
      await app.prisma.deck.deleteMany({ where: { userId: user.id } });
      await app.prisma.creditLedger.deleteMany({ where: { userId: user.id } });
      await app.prisma.user.delete({ where: { id: user.id } });
    }
    await app.prisma.webhookEvent.deleteMany({ where: { eventId: { startsWith: 'test-evt-' } } });
    await app.close();
  });

  it('카드 등록 → 구독 시작 → 크레딧 지급', async () => {
    const res = await subscribe('pro_monthly');
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.status).toBe('active');
    expect(data.planCode).toBe('pro_monthly');
    expect(await app.credits.getBalance(user.id)).toBe(1200);

    const payment = await app.prisma.payment.findFirst({ where: { userId: user.id } });
    expect(payment.amount).toBe(14900);
    expect(payment.status).toBe('paid');
    expect(payment.tossPaymentKey).toBeTruthy();
  });

  it('빌링키는 암호화 저장되고 어떤 응답에도 실리지 않는다 (§11.7)', async () => {
    await registerCard();
    const record = await app.prisma.billingKey.findUnique({ where: { userId: user.id } });
    expect(record.tossBillingKey.startsWith('v1:')).toBe(true);
    expect(record.tossBillingKey).not.toContain('bkey_');

    const res = await app.inject({ method: 'GET', url: '/api/billing/subscription', ...auth() });
    const body = res.body;
    expect(body).not.toContain(record.tossBillingKey);
    expect(body).not.toContain('bkey_');
    expect(res.json().data.card.summary).toContain('****');
  });

  it('카드 등록 실패는 402로 떨어지고 빌링키가 저장되지 않는다', async () => {
    const res = await registerCard(true);
    expect(res.statusCode).toBe(402);
    expect(await app.prisma.billingKey.findUnique({ where: { userId: user.id } })).toBe(null);
  });

  it('결제 수단 없이 구독하면 400', async () => {
    const res = await post('/api/billing/subscribe', { planCode: 'pro_monthly' });
    expect(res.statusCode).toBe(400);
  });

  it('중복 구독을 막는다', async () => {
    await subscribe();
    const again = await post('/api/billing/subscribe', { planCode: 'pro_monthly' });
    expect(again.statusCode).toBe(400);
  });

  it('구독 요청이 동시에 들어와도 한 번만 청구된다 (버튼 연타)', async () => {
    await registerCard();
    const results = await Promise.all([
      post('/api/billing/subscribe', { planCode: 'pro_monthly' }),
      post('/api/billing/subscribe', { planCode: 'pro_monthly' }),
      post('/api/billing/subscribe', { planCode: 'pro_monthly' }),
    ]);
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(await app.prisma.payment.count({ where: { userId: user.id, status: 'paid' } })).toBe(1);
    expect(await app.credits.getBalance(user.id)).toBe(1200);
  });

  it('크레딧 팩 연타도 한 번만 청구된다', async () => {
    await subscribe();
    const results = await Promise.all([
      post('/api/billing/purchase-credits', {}),
      post('/api/billing/purchase-credits', {}),
    ]);
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(await app.credits.getBalance(user.id)).toBe(1200 + CREDIT_PACK.credits);
  });

  it('해지 예약 → 철회 (§11.4)', async () => {
    await subscribe();
    const cancel = await post('/api/billing/cancel');
    expect(cancel.statusCode).toBe(200);
    expect(cancel.json().data.status).toBe('canceled');

    // 해지 예약 상태에서도 Pro 기능은 기간 종료까지 유지된다
    expect((await app.planService.resolve(user.id)).isPaid).toBe(true);

    const resume = await post('/api/billing/resume');
    expect(resume.statusCode).toBe(200);
    expect(resume.json().data.status).toBe('active');
    const sub = await app.prisma.subscription.findUnique({ where: { userId: user.id } });
    expect(sub.cancelAtPeriodEnd).toBe(false);
  });

  it('월→연 전환은 즉시이고 잔여 가치를 차감한다 (§11.6)', async () => {
    await subscribe('pro_monthly');
    const res = await post('/api/billing/change-plan', { planCode: 'pro_yearly' });
    expect(res.statusCode).toBe(200);
    const data = res.json().data;
    expect(data.planCode).toBe('pro_yearly');
    expect(data.scheduled).toBe(false);
    // 방금 결제한 월 구독이 거의 통째로 남아 있으므로 연간가에서 크게 차감된다
    expect(data.charged).toBeLessThan(142800);
    expect(data.charged).toBeGreaterThan(142800 - 14900 - 1);
  });

  it('연→월 전환은 만료 후로 예약된다 (§11.6)', async () => {
    await subscribe('pro_yearly');
    const res = await post('/api/billing/change-plan', { planCode: 'pro_monthly' });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.scheduled).toBe(true);
    expect(res.json().data.planCode).toBe('pro_yearly'); // 아직 연간
    expect(res.json().data.pendingPlanCode).toBe('pro_monthly');
  });

  it('크레딧 팩은 구독자만 살 수 있고 6개월 유효기간이 붙는다', async () => {
    const denied = await post('/api/billing/purchase-credits');
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe('PLAN_REQUIRED');

    await subscribe();
    const res = await post('/api/billing/purchase-credits');
    expect(res.statusCode).toBe(200);
    expect(res.json().data.credits).toBe(CREDIT_PACK.credits);
    expect(await app.credits.getBalance(user.id)).toBe(1200 + CREDIT_PACK.credits);

    const entry = await app.prisma.creditLedger.findFirst({
      where: { userId: user.id, reason: 'purchase' },
    });
    expect(entry.expiresAt).toBeTruthy();
    expect(entry.expiresAt.getTime()).toBeGreaterThan(Date.now() + 150 * 864e5);
  });

  it('7일 이내·미사용이면 전액 환불되고 크레딧이 회수된다 (§11.6)', async () => {
    await subscribe();
    const payment = await app.prisma.payment.findFirst({ where: { userId: user.id } });

    const res = await post('/api/billing/refund', { paymentId: payment.id });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.refunded).toBe(14900);
    expect(await app.credits.getBalance(user.id)).toBe(0);

    const after = await app.prisma.payment.findUnique({ where: { id: payment.id } });
    expect(after.status).toBe('canceled');
    expect((await app.planService.resolve(user.id)).code).toBe('free');
  });

  it('크레딧을 쓴 뒤에는 환불되지 않는다', async () => {
    await subscribe();
    const payment = await app.prisma.payment.findFirst({ where: { userId: user.id } });
    await app.credits.charge(user.id, 40, { reason: 'generation', refType: 'job' });

    const res = await post('/api/billing/refund', { paymentId: payment.id });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toContain('사용');
    expect(await app.credits.getBalance(user.id)).toBe(1160); // 회수되지 않았다
  });

  it('7일이 지나면 환불되지 않는다', async () => {
    await subscribe();
    const payment = await app.prisma.payment.findFirst({ where: { userId: user.id } });
    await app.prisma.payment.update({
      where: { id: payment.id },
      data: { paidAt: addDays(new Date(), -8) },
    });
    const res = await post('/api/billing/refund', { paymentId: payment.id });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toContain('7일');
  });

  it('남의 결제는 환불할 수 없다', async () => {
    const other = await app.prisma.user.create({
      data: { email: `other-bill-${Date.now()}@test.local`, authProvider: 'email' },
    });
    const payment = await app.prisma.payment.create({
      data: {
        userId: other.id,
        type: 'subscription',
        orderId: `other_${Date.now()}`,
        amount: 14900,
        status: 'paid',
        paidAt: new Date(),
      },
    });
    const res = await post('/api/billing/refund', { paymentId: payment.id });
    expect(res.statusCode).toBe(404);

    await app.prisma.payment.delete({ where: { id: payment.id } });
    await app.prisma.user.delete({ where: { id: other.id } });
  });

  describe('갱신 배치 (§11.3)', () => {
    async function makeDue(overrides = {}) {
      await subscribe();
      const past = addDays(new Date(), -1);
      return app.prisma.subscription.update({
        where: { userId: user.id },
        data: { currentPeriodStart: addMonths(past, -1), currentPeriodEnd: past, ...overrides },
      });
    }

    it('만료된 주기를 갱신하고 크레딧을 새로 지급한다', async () => {
      const sub = await makeDue();
      await app.credits.charge(user.id, 1000, { reason: 'generation', refType: 'job' });

      const summary = await app.billingService.runRenewalBatch({ now: new Date() });
      expect(summary.renewed).toBe(1);

      const after = await app.prisma.subscription.findUnique({ where: { userId: user.id } });
      expect(after.status).toBe('active');
      expect(after.currentPeriodEnd.getTime()).toBeGreaterThan(sub.currentPeriodEnd.getTime());
      // 이월 없음 — 남은 200은 소멸하고 1200이 새로 지급된다 (계획서 §5.1)
      expect(await app.credits.getBalance(user.id)).toBe(1200);
    });

    it('같은 날 두 번 돌려도 이중 청구가 없다 (멱등)', async () => {
      await makeDue();
      const now = new Date();
      await app.billingService.runRenewalBatch({ now });
      const first = await app.prisma.payment.count({ where: { userId: user.id, status: 'paid' } });

      await app.billingService.runRenewalBatch({ now });
      expect(await app.prisma.payment.count({ where: { userId: user.id, status: 'paid' } })).toBe(
        first
      );
    });

    it('결제 실패 → past_due → 재시도 일정 → D+7 만료 강등 (§11.4)', async () => {
      await makeDue();
      // 실패 주입: 이 사용자의 승인 요청이 전부 거절되도록 orderId에 표식이 들어가게 한다
      const sub = await app.prisma.subscription.findUnique({ where: { userId: user.id } });
      const periodEnd = sub.currentPeriodEnd;
      await app.prisma.subscription.update({
        where: { userId: user.id },
        data: { id: sub.id },
      });

      // mock 어댑터는 orderId에 'fail-'이 들어가면 거절한다 — 구독 id를 그렇게 만들 수 없으므로
      // 카드 등록을 지워 승인 자체가 실패하는 경로로 더닝을 재현한다.
      await app.prisma.billingKey.updateMany({
        where: { userId: user.id },
        data: { status: 'removed' },
      });

      const first = await app.billingService.runRenewalBatch({ now: new Date() });
      expect(first.failed).toBe(1);
      let after = await app.prisma.subscription.findUnique({ where: { userId: user.id } });
      expect(after.status).toBe('past_due');
      expect(after.failCount).toBe(1);

      // past_due 동안 Pro 기능은 유지되지만 신규 생성은 막힌다 (§11.4)
      expect((await app.planService.resolve(user.id)).isPaid).toBe(true);
      await expect(app.planService.assertCanCreateDeck(user.id)).rejects.toThrow(/결제/);

      // D+0.5 — 아직 재시도 시각(D+1)이 아니므로 건드리지 않는다
      const waiting = await app.billingService.runRenewalBatch({
        now: addDays(periodEnd, 0.5),
      });
      expect(waiting.waiting).toBe(1);

      // D+1, D+3, D+5 재시도 모두 실패
      for (const [day, expected] of [
        [1, 2],
        [3, 3],
        [5, 4],
      ]) {
        await app.billingService.runRenewalBatch({ now: addDays(periodEnd, day) });
        after = await app.prisma.subscription.findUnique({ where: { userId: user.id } });
        expect(after.failCount, `D+${day}`).toBe(expected);
      }

      // D+7 — 만료·Free 강등·잔여 크레딧 소멸
      const last = await app.billingService.runRenewalBatch({ now: addDays(periodEnd, 7) });
      expect(last.expired).toBe(1);
      after = await app.prisma.subscription.findUnique({ where: { userId: user.id } });
      expect(after.status).toBe('expired');
      expect(await app.credits.getBalance(user.id)).toBe(0);
      expect((await app.planService.resolve(user.id)).code).toBe('free');
    });

    it('해지 예약분은 갱신하지 않고 기간 종료 시 만료된다', async () => {
      await makeDue();
      await post('/api/billing/cancel');

      const summary = await app.billingService.runRenewalBatch({ now: new Date() });
      expect(summary.expired).toBe(1);
      expect(summary.renewed).toBe(0);
      const after = await app.prisma.subscription.findUnique({ where: { userId: user.id } });
      expect(after.status).toBe('expired');
      expect(await app.prisma.payment.count({ where: { userId: user.id, status: 'paid' } })).toBe(1);
    });

    it('예약된 연→월 전환이 갱신 시점에 적용된다 (§11.6)', async () => {
      await subscribe('pro_yearly');
      await post('/api/billing/change-plan', { planCode: 'pro_monthly' });
      const past = addDays(new Date(), -1);
      await app.prisma.subscription.update({
        where: { userId: user.id },
        data: { currentPeriodStart: addMonths(past, -12), currentPeriodEnd: past },
      });

      await app.billingService.runRenewalBatch({ now: new Date() });
      const after = await app.prisma.subscription.findUnique({ where: { userId: user.id } });
      expect(after.planCode).toBe('pro_monthly');
      expect(after.pendingPlanCode).toBe(null);

      const renewal = await app.prisma.payment.findFirst({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
      });
      expect(renewal.amount).toBe(14900); // 월간 금액으로 청구
    });
  });

  describe('웹훅 (§11.5)', () => {
    const send = (payload, { secret = WEBHOOK_SECRET } = {}) => {
      const raw = JSON.stringify(payload);
      return app.inject({
        method: 'POST',
        url: '/api/webhooks/toss',
        headers: {
          'content-type': 'application/json',
          ...(secret ? { 'tosspayments-webhook-signature': signPayload(raw, secret) } : {}),
        },
        payload: raw,
      });
    };

    it('서명이 없거나 틀리면 401', async () => {
      const payload = { eventId: `test-evt-${Date.now()}`, data: { orderId: 'x', status: 'DONE' } };
      expect((await send(payload, { secret: '' })).statusCode).toBe(401);
      expect((await send(payload, { secret: 'wrong-secret' })).statusCode).toBe(401);
    });

    it('중복 수신은 무시된다 (event_id UNIQUE 멱등)', async () => {
      await subscribe();
      const payment = await app.prisma.payment.findFirst({ where: { userId: user.id } });
      const eventId = `test-evt-dup-${Date.now()}`;
      const payload = {
        eventId,
        data: { orderId: payment.orderId, status: 'CANCELED', paymentKey: payment.tossPaymentKey },
      };

      const first = await send(payload);
      expect(first.statusCode).toBe(200);
      expect(first.json().data.processed).toBe(true);

      const second = await send(payload);
      expect(second.statusCode).toBe(200);
      expect(second.json().data.duplicate).toBe(true);

      expect(await app.prisma.webhookEvent.count({ where: { eventId } })).toBe(1);
    });

    it('취소 이벤트가 결제 상태를 보정한다', async () => {
      await subscribe();
      const payment = await app.prisma.payment.findFirst({ where: { userId: user.id } });
      const res = await send({
        eventId: `test-evt-cancel-${Date.now()}`,
        data: { orderId: payment.orderId, status: 'CANCELED' },
      });
      expect(res.statusCode).toBe(200);
      const after = await app.prisma.payment.findUnique({ where: { id: payment.id } });
      expect(after.status).toBe('canceled');
    });

    it('모르는 주문은 200으로 흘려보낸다 (재전송 유발 금지)', async () => {
      const res = await send({
        eventId: `test-evt-unknown-${Date.now()}`,
        data: { orderId: 'not-our-order', status: 'DONE' },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().data.matched).toBe(false);
    });
  });

  describe('무료 플랜 게이트 (계획서 §5.2)', () => {
    async function makeDecks(count) {
      for (let i = 0; i < count; i++) {
        await app.prisma.deck.create({
          data: {
            userId: user.id,
            title: `문서 ${i}`,
            templateId: 'biz-report-navy',
            doc: { version: 1, templateId: 'biz-report-navy', locale: 'ko', slides: [] },
            status: 'ready',
          },
        });
      }
    }

    it('Free는 문서 3개까지', async () => {
      await makeDecks(3);
      await expect(app.planService.assertCanCreateDeck(user.id)).rejects.toThrow(/3개/);

      const res = await post('/api/generations', {
        topic: '한도 확인',
        templateId: 'biz-report-navy',
        outline: { slides: [{ title: '표지', summary: '' }] },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe('PLAN_REQUIRED');
    });

    it('삭제한 문서는 한도에서 빠진다', async () => {
      await makeDecks(3);
      const one = await app.prisma.deck.findFirst({ where: { userId: user.id } });
      await app.prisma.deck.update({ where: { id: one.id }, data: { deletedAt: new Date() } });
      await expect(app.planService.assertCanCreateDeck(user.id)).resolves.toBeTruthy();
    });

    it('Pro는 문서 수 제한이 없다', async () => {
      await subscribe();
      await makeDecks(5);
      await expect(app.planService.assertCanCreateDeck(user.id)).resolves.toBeTruthy();
    });

    it('Free는 PPTX 내보내기가 막히고 워터마크가 붙는다', async () => {
      const plan = await app.planService.resolve(user.id);
      expect(plan.features.exportFormats).toEqual(['pdf']);
      expect(plan.features.watermark).toBe(true);

      await subscribe();
      const pro = await app.planService.resolve(user.id);
      expect(pro.features.exportFormats).toContain('pptx');
      expect(pro.features.watermark).toBe(false);
    });
  });
});
