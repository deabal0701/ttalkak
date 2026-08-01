import crypto from 'node:crypto';
import { z } from 'zod';
import { parseBody } from '../lib/validate.js';
import { emailSchema } from '../services/auth.js';

const OAUTH_STATE_COOKIE = 'ttalkak_oauth';
const OAUTH_STATE_TTL = 60 * 10;

export async function authRoutes(app) {
  const { authService, oauthService, userService, config } = app;

  // 매직링크 요청 — 어뷰징 방지: IP당 15분 5회 (설계서 §14)
  app.post('/api/auth/magic-link', async (req) => {
    await app.rateLimiters.magicLink(req.ip);
    const { email } = parseBody(z.object({ email: emailSchema }), req.body);
    await authService.requestMagicLink(email);
    // 이메일 존재 여부를 노출하지 않는다 — 항상 동일 응답
    return { data: { sent: true } };
  });

  app.post('/api/auth/verify', async (req, reply) => {
    const { token } = parseBody(z.object({ token: z.string().min(1) }), req.body);
    const { user, isNew } = await authService.verifyMagicLink(token);
    await app.createSession(reply, user.id);
    app.audit(isNew ? 'auth.signup' : 'auth.login', {
      userId: user.id,
      email: user.email,
      method: 'magic_link',
      ip: req.ip,
    });
    return { data: { user: { id: user.id, email: user.email, name: user.name }, isNew } };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    await app.destroySession(req, reply);
    return { data: { ok: true } };
  });

  app.get('/api/auth/providers', async () => {
    return { data: { providers: oauthService.enabledProviders() } };
  });

  // ---- 소셜 로그인 (state 쿠키로 CSRF 방지) ----
  app.get('/api/auth/oauth/:provider', async (req, reply) => {
    const { provider } = req.params;
    const state = crypto.randomBytes(16).toString('base64url');
    const url = oauthService.buildAuthorizeUrl(provider, state);
    reply.setCookie(OAUTH_STATE_COOKIE, state, {
      path: '/api/auth/oauth',
      httpOnly: true,
      secure: config.NODE_ENV === 'production',
      sameSite: 'lax',
      signed: true,
      maxAge: OAUTH_STATE_TTL,
    });
    return reply.redirect(url);
  });

  app.get('/api/auth/oauth/:provider/callback', async (req, reply) => {
    const { provider } = req.params;
    const { code, state, error } = req.query;

    const rawCookie = req.cookies?.[OAUTH_STATE_COOKIE];
    const unsigned = rawCookie ? req.unsignCookie(rawCookie) : { valid: false };
    reply.clearCookie(OAUTH_STATE_COOKIE, { path: '/api/auth/oauth' });

    if (error || !code || !state || !unsigned.valid || unsigned.value !== state) {
      req.log.warn({ provider, error }, 'OAuth 콜백 검증 실패');
      return reply.redirect(`${config.APP_BASE_URL}/auth?error=oauth`);
    }

    try {
      const profile = await oauthService.fetchProfile(provider, code);
      const { user } = await authService.findOrCreateUser({
        email: profile.email,
        name: profile.name,
        authProvider: provider,
      });
      await app.createSession(reply, user.id);
      app.audit('auth.login', { userId: user.id, email: user.email, method: provider, ip: req.ip });
      return reply.redirect(`${config.APP_BASE_URL}/dashboard`);
    } catch (err) {
      req.log.warn({ err, provider }, 'OAuth 로그인 실패');
      app.audit('auth.failed', { method: provider, ip: req.ip, reason: err.code ?? 'unknown' });
      return reply.redirect(`${config.APP_BASE_URL}/auth?error=oauth`);
    }
  });

  // ---- 내 정보 ----
  app.get('/api/me', { preHandler: app.requireAuth }, async (req) => {
    return { data: await userService.getMe(req.user) };
  });

  /** 프로필 수정 (§12.8) — 이름만. 이메일은 로그인 식별자라 바꾸지 않는다. */
  app.patch('/api/me', { preHandler: app.requireAuth }, async (req) => {
    const { name } = parseBody(
      z.object({ name: z.string().trim().max(40).default('') }),
      req.body
    );
    return { data: { user: await userService.updateProfile(req.user, { name }) } };
  });

  /** 탈퇴 신청 — 30일 유예 후 완전 삭제 (§14). 삭제 잡은 S15. */
  app.delete('/api/me', { preHandler: app.requireAuth }, async (req) => {
    return { data: await userService.requestWithdrawal(req.user) };
  });

  /** 유예 기간 내 탈퇴 취소 */
  app.post('/api/me/restore', { preHandler: app.requireAuth }, async (req) => {
    return { data: await userService.cancelWithdrawal(req.user) };
  });

  /** 크레딧 원장 내역 (설계서 §10.1) — 설정 화면의 사용 내역 테이블이 소비한다 */
  app.get('/api/me/credits', { preHandler: app.requireAuth }, async (req) => {
    const take = Math.min(Number(req.query.limit) || 50, 100);
    const cursor = req.query.cursor ? BigInt(req.query.cursor) : undefined;
    const entries = await app.credits.listLedger(req.user.id, { take: take + 1, cursor });

    const hasMore = entries.length > take;
    const page = hasMore ? entries.slice(0, take) : entries;
    return {
      data: {
        balance: await app.credits.getBalance(req.user.id),
        entries: page.map((e) => ({
          id: String(e.id), // BigInt는 JSON으로 직렬화되지 않는다
          delta: e.delta,
          balanceAfter: e.balanceAfter,
          reason: e.reason,
          expiresAt: e.expiresAt,
          createdAt: e.createdAt,
        })),
        nextCursor: hasMore ? String(page[page.length - 1].id) : null,
      },
    };
  });
}
