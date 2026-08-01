import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { loadConfig } from '../src/config/index.js';
import { buildApp } from '../src/app.js';
import { withinGrace, purgeAt, WITHDRAWAL_GRACE_DAYS } from '../src/services/users.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (n) => new Date(Date.now() - n * DAY_MS);

describe('탈퇴 유예 계산 (§14)', () => {
  it('30일 안이면 유예 중, 지나면 아니다', () => {
    expect(withinGrace(null)).toBe(true);
    expect(withinGrace(daysAgo(1))).toBe(true);
    expect(withinGrace(daysAgo(29))).toBe(true);
    expect(withinGrace(daysAgo(31))).toBe(false);
  });

  it('완전 삭제 예정일은 신청일 + 30일', () => {
    const at = new Date('2026-08-01T00:00:00Z');
    expect(purgeAt(at).toISOString().slice(0, 10)).toBe('2026-08-31');
    expect(WITHDRAWAL_GRACE_DAYS).toBe(30);
  });
});

describe('계정 API', () => {
  let app;
  let user;
  let sid;
  const email = `test-account-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`;
  let lastLink = null;
  const auth = () => ({ cookies: { ttalkak_sid: sid } });

  async function login() {
    await app.inject({ method: 'POST', url: '/api/auth/magic-link', payload: { email } });
    const token = new URL(lastLink).searchParams.get('token');
    const verify = await app.inject({ method: 'POST', url: '/api/auth/verify', payload: { token } });
    const cookie = [].concat(verify.headers['set-cookie']).find((c) => c?.startsWith('ttalkak_sid='));
    if (cookie) sid = decodeURIComponent(cookie.split(';')[0].split('=').slice(1).join('='));
    return verify;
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
      }),
      {
        mailer: {
          async sendMagicLink(_to, link) {
            lastLink = link;
          },
        },
      }
    );
    await login();
    user = await app.prisma.user.findUnique({ where: { email } });
  });

  beforeEach(async () => {
    await app.prisma.user.update({ where: { id: user.id }, data: { deletedAt: null, name: null } });
    await app.prisma.payment.deleteMany({ where: { userId: user.id } });
    await app.prisma.subscription.deleteMany({ where: { userId: user.id } });
    await app.prisma.billingKey.deleteMany({ where: { userId: user.id } });
  });

  afterAll(async () => {
    if (user) {
      await app.prisma.payment.deleteMany({ where: { userId: user.id } });
      await app.prisma.subscription.deleteMany({ where: { userId: user.id } });
      await app.prisma.billingKey.deleteMany({ where: { userId: user.id } });
      await app.prisma.creditLedger.deleteMany({ where: { userId: user.id } });
      await app.prisma.user.delete({ where: { id: user.id } });
    }
    await app.close();
  });

  it('이름을 수정하고 /api/me에 반영된다', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/me',
      ...auth(),
      payload: { name: '  홍길동  ' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.user.name).toBe('홍길동'); // 앞뒤 공백 제거

    const me = await app.inject({ method: 'GET', url: '/api/me', ...auth() });
    expect(me.json().data.user.name).toBe('홍길동');
    expect(me.json().data.user.authProvider).toBe('email');
  });

  it('빈 이름은 미설정으로 저장된다', async () => {
    await app.inject({ method: 'PATCH', url: '/api/me', ...auth(), payload: { name: '홍길동' } });
    const res = await app.inject({ method: 'PATCH', url: '/api/me', ...auth(), payload: { name: '' } });
    expect(res.json().data.user.name).toBe(null);
  });

  it('탈퇴 신청 → 30일 유예 상태가 /api/me에 나온다', async () => {
    const res = await app.inject({ method: 'DELETE', url: '/api/me', ...auth() });
    expect(res.statusCode).toBe(200);
    const { requestedAt, purgeAt: purge } = res.json().data;
    expect(new Date(purge) - new Date(requestedAt)).toBe(WITHDRAWAL_GRACE_DAYS * DAY_MS);

    const row = await app.prisma.user.findUnique({ where: { id: user.id } });
    expect(row.deletedAt).toBeTruthy();

    // 유예 중에는 계속 로그인 상태여야 스스로 취소할 수 있다 (§14)
    const me = await app.inject({ method: 'GET', url: '/api/me', ...auth() });
    expect(me.statusCode).toBe(200);
    expect(me.json().data.withdrawal.purgeAt).toBeTruthy();
  });

  it('유예 기간 내 탈퇴 취소', async () => {
    await app.inject({ method: 'DELETE', url: '/api/me', ...auth() });
    const res = await app.inject({ method: 'POST', url: '/api/me/restore', ...auth(), payload: {} });
    expect(res.statusCode).toBe(200);

    const row = await app.prisma.user.findUnique({ where: { id: user.id } });
    expect(row.deletedAt).toBe(null);
    const me = await app.inject({ method: 'GET', url: '/api/me', ...auth() });
    expect(me.json().data.withdrawal).toBe(null);
  });

  it('탈퇴 신청 중에도 매직링크 로그인이 된다 (취소 경로 확보)', async () => {
    await app.inject({ method: 'DELETE', url: '/api/me', ...auth() });
    const verify = await login();
    expect(verify.statusCode).toBe(200);
  });

  it('유예가 지난 계정은 세션도 로그인도 막힌다', async () => {
    await app.prisma.user.update({
      where: { id: user.id },
      data: { deletedAt: daysAgo(WITHDRAWAL_GRACE_DAYS + 1) },
    });

    const me = await app.inject({ method: 'GET', url: '/api/me', ...auth() });
    expect(me.statusCode).toBe(401);

    await app.inject({ method: 'POST', url: '/api/auth/magic-link', payload: { email } });
    const token = new URL(lastLink).searchParams.get('token');
    const verify = await app.inject({ method: 'POST', url: '/api/auth/verify', payload: { token } });
    expect(verify.statusCode).toBe(403);

    // 이후 테스트를 위해 되돌리고 세션 재발급
    await app.prisma.user.update({ where: { id: user.id }, data: { deletedAt: null } });
    await login();
  });

  it('중복 탈퇴 신청·신청 없는 취소는 400', async () => {
    await app.inject({ method: 'DELETE', url: '/api/me', ...auth() });
    expect((await app.inject({ method: 'DELETE', url: '/api/me', ...auth() })).statusCode).toBe(400);

    await app.inject({ method: 'POST', url: '/api/me/restore', ...auth(), payload: {} });
    const again = await app.inject({ method: 'POST', url: '/api/me/restore', ...auth(), payload: {} });
    expect(again.statusCode).toBe(400);
  });

  it('구독 중 탈퇴하면 해지가 함께 예약된다 (갱신 결제 방지)', async () => {
    const mock = await app.inject({
      method: 'POST',
      url: '/api/billing/mock/auth',
      ...auth(),
      payload: {},
    });
    await app.inject({
      method: 'POST',
      url: '/api/billing/register',
      ...auth(),
      payload: { authKey: mock.json().data.authKey },
    });
    await app.inject({
      method: 'POST',
      url: '/api/billing/subscribe',
      ...auth(),
      payload: { planCode: 'pro_monthly' },
    });

    const res = await app.inject({ method: 'DELETE', url: '/api/me', ...auth() });
    expect(res.statusCode).toBe(200);

    const sub = await app.prisma.subscription.findUnique({ where: { userId: user.id } });
    expect(sub.status).toBe('canceled');
    expect(sub.cancelAtPeriodEnd).toBe(true);
  });

  it('비로그인은 프로필 수정·탈퇴 모두 401', async () => {
    expect(
      (await app.inject({ method: 'PATCH', url: '/api/me', payload: { name: 'x' } })).statusCode
    ).toBe(401);
    expect((await app.inject({ method: 'DELETE', url: '/api/me' })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: 'POST', url: '/api/me/restore', payload: {} })).statusCode
    ).toBe(401);
  });

  it('크레딧 원장 내역이 커서로 이어진다', async () => {
    for (let i = 0; i < 3; i++) {
      await app.credits.grant(user.id, 10, { reason: 'admin' });
    }
    const first = await app.inject({ method: 'GET', url: '/api/me/credits?limit=2', ...auth() });
    expect(first.statusCode).toBe(200);
    const page = first.json().data;
    expect(page.entries).toHaveLength(2);
    expect(page.nextCursor).toBeTruthy();
    expect(typeof page.entries[0].id).toBe('string'); // BigInt 직렬화 확인

    const second = await app.inject({
      method: 'GET',
      url: `/api/me/credits?limit=2&cursor=${page.nextCursor}`,
      ...auth(),
    });
    const ids = new Set([...page.entries, ...second.json().data.entries].map((e) => e.id));
    expect(ids.size).toBe(page.entries.length + second.json().data.entries.length); // 중복 없음
  });
});
