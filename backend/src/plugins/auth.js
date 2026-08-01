import crypto from 'node:crypto';
import fp from 'fastify-plugin';
import cookie from '@fastify/cookie';
import { AppError, ErrorCodes } from '../lib/errors.js';
import { withinGrace } from '../services/users.js';

// 세션 (설계서 §14): sid 쿠키(httpOnly/secure/lax, 서명) + KV 스토어(sess:<sid> → {userId}).
const SESSION_COOKIE = 'ttalkak_sid';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30일

export const authPlugin = fp(async (app) => {
  const { config, kv } = app;

  await app.register(cookie, { secret: config.SESSION_SECRET });

  app.decorate('createSession', async (reply, userId) => {
    const sid = crypto.randomBytes(32).toString('base64url');
    await kv.set(`sess:${sid}`, { userId, createdAt: Date.now() }, SESSION_TTL_SECONDS);
    reply.setCookie(SESSION_COOKIE, sid, {
      path: '/',
      httpOnly: true,
      secure: config.NODE_ENV === 'production',
      sameSite: 'lax',
      signed: true,
      maxAge: SESSION_TTL_SECONDS,
    });
    return sid;
  });

  app.decorate('destroySession', async (req, reply) => {
    const sid = readSid(req);
    if (sid) await kv.del(`sess:${sid}`);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
  });

  function readSid(req) {
    const raw = req.cookies?.[SESSION_COOKIE];
    if (!raw) return null;
    const { valid, value } = req.unsignCookie(raw);
    return valid ? value : null;
  }

  app.decorateRequest('user', null);

  /** preHandler: 로그인 필수 라우트에 사용. req.user에 유저 행을 채운다. */
  app.decorate('requireAuth', async (req) => {
    const sid = readSid(req);
    const session = sid ? await kv.get(`sess:${sid}`) : null;
    if (!session) {
      throw new AppError(ErrorCodes.UNAUTHORIZED, '로그인이 필요합니다', 401);
    }
    const user = await app.prisma.user.findUnique({ where: { id: session.userId } });
    // 탈퇴 신청 계정은 유예 기간(30일) 동안 로그인을 유지한다 — 스스로 취소할 수 있어야 한다(§14).
    // 유예가 지났는데 아직 남아 있다면(삭제 잡 지연 등) 접근을 막는다.
    if (!user || !withinGrace(user.deletedAt)) {
      await kv.del(`sess:${sid}`);
      throw new AppError(ErrorCodes.UNAUTHORIZED, '로그인이 필요합니다', 401);
    }
    req.user = user;
  });

  /** preHandler: admin 전용 라우트 — requireAuth 뒤에 배치한다. */
  app.decorate('requireAdmin', async (req) => {
    if (req.user?.role !== 'admin') {
      throw new AppError(ErrorCodes.FORBIDDEN, '접근 권한이 없습니다', 403);
    }
  });

  /** 선택적 인증 — 로그인했으면 req.user를 채우고, 아니면 null. 비회원 허용 경로용. */
  app.decorate('tryAuth', async (req) => {
    try {
      await app.requireAuth(req);
      return req.user;
    } catch {
      return null;
    }
  });
});

/** 리소스 소유권 검사 (설계서 §14 인가) — 소유자 또는 admin만 통과 */
export function assertOwner(resourceUserId, user) {
  if (user.role !== 'admin' && resourceUserId !== user.id) {
    throw new AppError(ErrorCodes.FORBIDDEN, '접근 권한이 없습니다', 403);
  }
}
