import { z } from 'zod';
import { parseBody } from '../lib/validate.js';
import { AppError, ErrorCodes } from '../lib/errors.js';
import { assertOwner } from '../plugins/auth.js';

// 공유 API (설계서 §10.1·§14) — 소유자용 링크 관리 + 공개 열람.
// 공개 열람은 읽기 전용이며, 편집 API에는 절대 접근할 수 없다.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNLOCK_COOKIE = 'ttalkak_share';

const shareSchema = z.object({
  visibility: z.enum(['public', 'password']).default('public'),
  password: z.string().min(4).max(100).optional(),
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
});

function publicView(deck, link) {
  return {
    title: deck.title,
    templateId: deck.templateId,
    doc: deck.doc,
    updatedAt: deck.updatedAt,
    expiresAt: link.expiresAt,
  };
}

export async function shareRoutes(app) {
  const { prisma, shareService, config } = app;

  /** 링크 생성·갱신 (소유자) */
  app.post('/api/decks/:id/share', { preHandler: app.requireAuth }, async (req) => {
    if (!UUID_RE.test(req.params.id ?? '')) {
      throw new AppError(ErrorCodes.DECK_NOT_FOUND, '문서를 찾을 수 없습니다', 404);
    }
    const deck = await prisma.deck.findUnique({ where: { id: req.params.id } });
    if (!deck || deck.deletedAt) {
      throw new AppError(ErrorCodes.DECK_NOT_FOUND, '문서를 찾을 수 없습니다', 404);
    }
    assertOwner(deck.userId, req.user);

    const body = parseBody(shareSchema, req.body ?? {});
    const link = await shareService.upsertShareLink(deck, body);
    return {
      data: {
        token: link.token,
        url: `${config.APP_BASE_URL}/s/${link.token}`,
        visibility: link.visibility,
        expiresAt: link.expiresAt,
      },
    };
  });

  /** 현재 링크 조회 (소유자) */
  app.get('/api/decks/:id/share', { preHandler: app.requireAuth }, async (req) => {
    if (!UUID_RE.test(req.params.id ?? '')) {
      throw new AppError(ErrorCodes.DECK_NOT_FOUND, '문서를 찾을 수 없습니다', 404);
    }
    const deck = await prisma.deck.findUnique({ where: { id: req.params.id } });
    if (!deck || deck.deletedAt) {
      throw new AppError(ErrorCodes.DECK_NOT_FOUND, '문서를 찾을 수 없습니다', 404);
    }
    assertOwner(deck.userId, req.user);

    const link = await prisma.shareLink.findFirst({ where: { deckId: deck.id } });
    if (!link) return { data: { link: null } };
    return {
      data: {
        link: {
          token: link.token,
          url: `${config.APP_BASE_URL}/s/${link.token}`,
          visibility: link.visibility,
          expiresAt: link.expiresAt,
        },
      },
    };
  });

  /** 링크 해제 (소유자) */
  app.delete('/api/decks/:id/share', { preHandler: app.requireAuth }, async (req) => {
    const deck = await prisma.deck.findUnique({ where: { id: req.params.id } });
    if (!deck || deck.deletedAt) {
      throw new AppError(ErrorCodes.DECK_NOT_FOUND, '문서를 찾을 수 없습니다', 404);
    }
    assertOwner(deck.userId, req.user);
    await prisma.shareLink.deleteMany({ where: { deckId: deck.id } });
    return { data: { ok: true } };
  });

  // ---- 공개 열람 (인증 없음) ----

  /**
   * 공유 뷰어 데이터.
   * - public: 바로 열람
   * - password: 잠금 상태를 알리고, 티켓이 있으면 열람 (§12.7 비밀번호 게이트)
   */
  app.get('/api/share/:token', async (req, reply) => {
    const link = await shareService.findByToken(req.params.token);
    if (!link) throw new AppError(ErrorCodes.NOT_FOUND, '링크를 찾을 수 없습니다', 404);
    if (shareService.isExpired(link)) {
      throw new AppError(ErrorCodes.SHARE_EXPIRED, '만료된 링크입니다', 410);
    }

    const deck = await prisma.deck.findUnique({ where: { id: link.deckId } });
    if (!deck || deck.deletedAt || deck.status !== 'ready') {
      throw new AppError(ErrorCodes.NOT_FOUND, '문서를 찾을 수 없습니다', 404);
    }

    if (link.visibility === 'password') {
      const raw = req.cookies?.[UNLOCK_COOKIE];
      const unsigned = raw ? req.unsignCookie(raw) : { valid: false };
      const allowed =
        unsigned.valid && (await shareService.verifyTicket(unsigned.value, link.token));
      if (!allowed) {
        reply.status(401);
        return { data: { locked: true } };
      }
    }
    return { data: { locked: false, deck: publicView(deck, link) } };
  });

  /** 비밀번호 확인 → 열람 티켓 쿠키 발급 */
  app.post('/api/share/:token/unlock', async (req, reply) => {
    await app.rateLimiters.shareUnlock(req.ip);
    const link = await shareService.findByToken(req.params.token);
    if (!link) throw new AppError(ErrorCodes.NOT_FOUND, '링크를 찾을 수 없습니다', 404);
    if (shareService.isExpired(link)) {
      throw new AppError(ErrorCodes.SHARE_EXPIRED, '만료된 링크입니다', 410);
    }

    const { password } = parseBody(z.object({ password: z.string().max(100) }), req.body);
    const ticket = await shareService.unlock(link, password);
    reply.setCookie(UNLOCK_COOKIE, ticket, {
      path: '/',
      httpOnly: true,
      secure: config.NODE_ENV === 'production',
      sameSite: 'lax',
      signed: true,
      maxAge: shareService.UNLOCK_TTL,
    });
    return { data: { ok: true } };
  });
}
