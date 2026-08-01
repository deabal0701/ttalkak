// 인증 통합 테스트 — 실제 개발 DB + 인메모리 KV + 캡처 메일러.
import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { loadConfig } from '../src/config/index.js';
import { buildApp } from '../src/app.js';

const baseEnv = { ...process.env, NODE_ENV: 'test', QUEUE_MODE: 'inline', MAIL_MODE: 'console' };
const testEmail = `test-auth-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`;

let app;
let lastLink = null;
const captureMailer = {
  async sendMagicLink(_to, link) {
    lastLink = link;
  },
};

function tokenFromLink() {
  return new URL(lastLink).searchParams.get('token');
}

function sidCookieOf(res) {
  const header = res.headers['set-cookie'];
  const cookies = Array.isArray(header) ? header : [header];
  const sid = cookies.find((c) => c && c.startsWith('ttalkak_sid='));
  if (!sid) return null;
  return decodeURIComponent(sid.split(';')[0].split('=').slice(1).join('='));
}

beforeAll(async () => {
  app = await buildApp(loadConfig(baseEnv), { mailer: captureMailer });
});

afterAll(async () => {
  const user = await app.prisma.user.findUnique({ where: { email: testEmail } });
  if (user) {
    await app.prisma.creditLedger.deleteMany({ where: { userId: user.id } });
    await app.prisma.user.delete({ where: { id: user.id } });
  }
  await app.close();
});

describe('이메일 매직링크', () => {
  it('잘못된 이메일은 VALIDATION_ERROR', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/magic-link',
      payload: { email: 'not-an-email' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });

  let sid;

  it('발송 → 검증 → 가입(보너스 120) + 세션 쿠키', async () => {
    const send = await app.inject({
      method: 'POST',
      url: '/api/auth/magic-link',
      payload: { email: testEmail },
    });
    expect(send.statusCode).toBe(200);
    expect(send.json().data.sent).toBe(true);
    expect(lastLink).toContain('/auth/verify?token=');

    const verify = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { token: tokenFromLink() },
    });
    expect(verify.statusCode).toBe(200);
    expect(verify.json().data.isNew).toBe(true);
    sid = sidCookieOf(verify);
    expect(sid).toBeTruthy();
  });

  it('같은 토큰 재사용은 거부(단회용)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { token: tokenFromLink() },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('INVALID_TOKEN');
  });

  it('/api/me — 플랜 free, 크레딧 120', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/me',
      cookies: { ttalkak_sid: sid },
    });
    expect(res.statusCode).toBe(200);
    const { data } = res.json();
    expect(data.user.email).toBe(testEmail);
    expect(data.plan).toBe('free');
    expect(data.credits).toBe(120);
  });

  it('세션 없이 /api/me는 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/me' });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('UNAUTHORIZED');
  });

  it('재로그인은 기존 유저(isNew=false), 보너스 중복 지급 없음', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/auth/magic-link',
      payload: { email: testEmail },
    });
    const verify = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { token: tokenFromLink() },
    });
    expect(verify.json().data.isNew).toBe(false);

    const me = await app.inject({
      method: 'GET',
      url: '/api/me',
      cookies: { ttalkak_sid: sidCookieOf(verify) },
    });
    expect(me.json().data.credits).toBe(120);
  });

  it('로그아웃 후 세션 무효', async () => {
    const out = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      cookies: { ttalkak_sid: sid },
    });
    expect(out.statusCode).toBe(200);
    const me = await app.inject({
      method: 'GET',
      url: '/api/me',
      cookies: { ttalkak_sid: sid },
    });
    expect(me.statusCode).toBe(401);
  });
});

describe('레이트리밋', () => {
  it('매직링크 15분 5회 초과 시 429', async () => {
    const rlApp = await buildApp(loadConfig(baseEnv), { mailer: captureMailer });
    try {
      for (let i = 0; i < 5; i++) {
        const res = await rlApp.inject({
          method: 'POST',
          url: '/api/auth/magic-link',
          payload: { email: `rl-${i}@test.local` },
        });
        expect(res.statusCode).toBe(200);
      }
      const blocked = await rlApp.inject({
        method: 'POST',
        url: '/api/auth/magic-link',
        payload: { email: 'rl-last@test.local' },
      });
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json().error.code).toBe('RATE_LIMITED');
    } finally {
      await rlApp.close();
    }
  });
});

describe('소셜 로그인', () => {
  it('미설정 상태: providers 비어 있음, 진입 시 OAUTH_NOT_CONFIGURED', async () => {
    const list = await app.inject({ method: 'GET', url: '/api/auth/providers' });
    expect(list.json().data.providers).toEqual([]);
    const go = await app.inject({ method: 'GET', url: '/api/auth/oauth/google' });
    expect(go.statusCode).toBe(400);
    expect(go.json().error.code).toBe('OAUTH_NOT_CONFIGURED');
  });

  it('설정 시: 인가 URL 리다이렉트 + state 쿠키', async () => {
    const oauthApp = await buildApp(
      loadConfig({
        ...baseEnv,
        OAUTH_GOOGLE_CLIENT_ID: 'fake-client-id',
        OAUTH_GOOGLE_CLIENT_SECRET: 'fake-secret',
      }),
      { mailer: captureMailer }
    );
    try {
      const list = await oauthApp.inject({ method: 'GET', url: '/api/auth/providers' });
      expect(list.json().data.providers).toEqual(['google']);

      const res = await oauthApp.inject({ method: 'GET', url: '/api/auth/oauth/google' });
      expect(res.statusCode).toBe(302);
      const loc = res.headers.location;
      expect(loc).toContain('accounts.google.com');
      expect(loc).toContain('client_id=fake-client-id');
      expect(loc).toContain('state=');
      const cookies = res.headers['set-cookie'];
      expect(String(cookies)).toContain('ttalkak_oauth=');
    } finally {
      await oauthApp.close();
    }
  });

  it('state 불일치 콜백은 에러 리다이렉트', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/auth/oauth/google/callback?code=abc&state=tampered',
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toContain('error=oauth');
  });
});
