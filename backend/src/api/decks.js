import { z } from 'zod';
import { AppError, ErrorCodes } from '../lib/errors.js';
import { assertOwner } from '../plugins/auth.js';
import { parseBody } from '../lib/validate.js';

// 덱 CRUD (설계서 §10.1) — 목록은 커서 페이지네이션, 저장은 version 낙관적 잠금(§12.3).

const listQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(24),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['updated', 'title']).default('updated'),
});

const patchSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    doc: z.object({ version: z.number(), templateId: z.string(), slides: z.array(z.any()) }).passthrough().optional(),
    templateId: z.string().min(1).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, '변경할 내용이 없습니다');

function toSummary(deck) {
  return {
    id: deck.id,
    title: deck.title,
    templateId: deck.templateId,
    status: deck.status,
    slideCount: Array.isArray(deck.doc?.slides) ? deck.doc.slides.length : 0,
    thumbnailPath: deck.thumbnailPath,
    updatedAt: deck.updatedAt,
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadOwnedDeck(app, req, { includeDeleted = false } = {}) {
  // 잘못된 형식은 Prisma에 넘기지 않는다(그대로 두면 500이 난다)
  if (!UUID_RE.test(req.params.id ?? '')) {
    throw new AppError(ErrorCodes.DECK_NOT_FOUND, '문서를 찾을 수 없습니다', 404);
  }
  const deck = await app.prisma.deck.findUnique({ where: { id: req.params.id } });
  if (!deck || (!includeDeleted && deck.deletedAt)) {
    throw new AppError(ErrorCodes.DECK_NOT_FOUND, '문서를 찾을 수 없습니다', 404);
  }
  assertOwner(deck.userId, req.user);
  return deck;
}

export async function deckRoutes(app) {
  const { prisma } = app;

  app.get('/api/decks', { preHandler: app.requireAuth }, async (req) => {
    const { cursor, limit, q, sort } = listQuerySchema.parse(req.query);
    const decks = await prisma.deck.findMany({
      where: {
        userId: req.user.id,
        deletedAt: null,
        ...(q ? { title: { contains: q, mode: 'insensitive' } } : {}),
      },
      orderBy: sort === 'title' ? [{ title: 'asc' }, { id: 'asc' }] : [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1, // 다음 페이지 존재 여부 판별용 1건 더
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    const hasMore = decks.length > limit;
    const page = hasMore ? decks.slice(0, limit) : decks;
    return {
      data: {
        decks: page.map(toSummary),
        nextCursor: hasMore ? page[page.length - 1].id : null,
      },
    };
  });

  /**
   * 덱 상세. 세션 인증이 기본이지만, 워커의 인쇄 페이지 렌더를 위해
   * 1회용 렌더 토큰(`?renderToken=`)으로도 읽을 수 있다 (§13.2 — 워커에는 사용자 세션이 없다).
   */
  app.get('/api/decks/:id', async (req) => {
    // 잘못된 형식은 Prisma에 넘기지 않는다(그대로 두면 500이 난다)
    if (!UUID_RE.test(req.params.id ?? '')) {
      throw new AppError(ErrorCodes.DECK_NOT_FOUND, '문서를 찾을 수 없습니다', 404);
    }
    const renderEntry = await app.exportService.verifyRenderToken(
      req.query.renderToken,
      req.params.id
    );
    if (!renderEntry) await app.requireAuth(req);

    const deck = await app.prisma.deck.findUnique({ where: { id: req.params.id } });
    if (!deck || deck.deletedAt) {
      throw new AppError(ErrorCodes.DECK_NOT_FOUND, '문서를 찾을 수 없습니다', 404);
    }
    if (!renderEntry) assertOwner(deck.userId, req.user);

    return {
      data: {
        id: deck.id,
        title: deck.title,
        templateId: deck.templateId,
        doc: deck.doc,
        status: deck.status,
        version: deck.version,
        updatedAt: deck.updatedAt,
      },
    };
  });

  /**
   * 저장 — If-Match 헤더로 낙관적 잠금 (§12.3).
   * 헤더의 version이 서버와 다르면 409 DECK_VERSION_CONFLICT.
   */
  app.patch('/api/decks/:id', { preHandler: app.requireAuth }, async (req) => {
    const deck = await loadOwnedDeck(app, req);
    const body = parseBody(patchSchema, req.body);

    const ifMatch = req.headers['if-match'];
    if (ifMatch !== undefined && Number(ifMatch) !== deck.version) {
      throw new AppError(
        ErrorCodes.DECK_VERSION_CONFLICT,
        '다른 탭에서 문서가 수정되었습니다. 새로고침 후 다시 시도해 주세요',
        409
      );
    }
    if (body.templateId && !app.templates.has(body.templateId)) {
      throw new AppError(ErrorCodes.TEMPLATE_NOT_FOUND, '템플릿을 찾을 수 없습니다', 404);
    }

    // updateMany + version 조건 = 원자적 CAS. 동시 저장 경합에서 한쪽만 성공한다.
    const result = await prisma.deck.updateMany({
      where: { id: deck.id, version: deck.version },
      data: {
        ...(body.title ? { title: body.title } : {}),
        ...(body.doc ? { doc: body.doc } : {}),
        ...(body.templateId ? { templateId: body.templateId } : {}),
        version: { increment: 1 },
      },
    });
    if (result.count === 0) {
      throw new AppError(
        ErrorCodes.DECK_VERSION_CONFLICT,
        '다른 탭에서 문서가 수정되었습니다. 새로고침 후 다시 시도해 주세요',
        409
      );
    }
    return { data: { version: deck.version + 1, updatedAt: new Date() } };
  });

  /** 소프트 삭제 (§12.3 undo 토스트와 짝) */
  app.delete('/api/decks/:id', { preHandler: app.requireAuth }, async (req) => {
    const deck = await loadOwnedDeck(app, req);
    await prisma.deck.update({ where: { id: deck.id }, data: { deletedAt: new Date() } });
    return { data: { ok: true } };
  });

  app.post('/api/decks/:id/restore', { preHandler: app.requireAuth }, async (req) => {
    const deck = await loadOwnedDeck(app, req, { includeDeleted: true });
    await prisma.deck.update({ where: { id: deck.id }, data: { deletedAt: null } });
    return { data: { ok: true } };
  });

  app.post('/api/decks/:id/duplicate', { preHandler: app.requireAuth }, async (req) => {
    const deck = await loadOwnedDeck(app, req);
    await app.planService.assertCanCreateDeck(req.user.id); // 복제도 저장 한도에 포함된다
    const copy = await prisma.deck.create({
      data: {
        userId: req.user.id,
        title: `${deck.title} (복사본)`.slice(0, 200),
        templateId: deck.templateId,
        doc: deck.doc,
        status: deck.status === 'generating' ? 'draft' : deck.status,
      },
    });
    return { data: { id: copy.id } };
  });

  /** 템플릿 전환 — 블록 데이터 불변, templateId만 교체 (설계서 §6.4) */
  app.post('/api/decks/:id/change-template', { preHandler: app.requireAuth }, async (req) => {
    const deck = await loadOwnedDeck(app, req);
    const { templateId } = parseBody(z.object({ templateId: z.string().min(1) }), req.body);
    if (!app.templates.has(templateId)) {
      throw new AppError(ErrorCodes.TEMPLATE_NOT_FOUND, '템플릿을 찾을 수 없습니다', 404);
    }
    const target = app.templates.get(templateId);
    const fallback = target.layouts['bullets-full'] ? 'bullets-full' : Object.keys(target.layouts)[0];

    // 대상 템플릿이 구현하지 않은 레이아웃만 폴백으로 교체한다
    const slides = (deck.doc.slides ?? []).map((slide) =>
      target.layouts[slide.layout] ? slide : { ...slide, layout: fallback }
    );

    await prisma.deck.update({
      where: { id: deck.id },
      data: {
        templateId,
        doc: { ...deck.doc, templateId, slides },
        version: { increment: 1 },
      },
    });
    return { data: { templateId, version: deck.version + 1 } };
  });

  /** 문서함 요약 — Free 플랜 문서 수 배너(§12.3)에 필요 */
  app.get('/api/decks/stats', { preHandler: app.requireAuth }, async (req) => {
    const count = await prisma.deck.count({ where: { userId: req.user.id, deletedAt: null } });
    // 한도 값은 plans.features가 유일한 출처다 — 배너와 실제 게이트가 어긋나면 안 된다
    const plan = await app.planService.resolve(req.user.id);
    return {
      data: { count, limit: plan.features?.maxDecks ?? null, plan: plan.code },
    };
  });
}
