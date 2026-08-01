import { AppError, ErrorCodes } from '../lib/errors.js';
import { assertOwner } from '../plugins/auth.js';

// 덱 조회 (설계서 §10.1) — 목록·저장·삭제 등 전체 CRUD는 S08 에디터에서 완성한다.

export async function deckRoutes(app) {
  app.get('/api/decks/:id', { preHandler: app.requireAuth }, async (req) => {
    const deck = await app.prisma.deck.findUnique({ where: { id: req.params.id } });
    if (!deck || deck.deletedAt) {
      throw new AppError(ErrorCodes.DECK_NOT_FOUND, '문서를 찾을 수 없습니다', 404);
    }
    assertOwner(deck.userId, req.user);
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
}
