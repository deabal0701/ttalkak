import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { parseBody } from '../lib/validate.js';
import { AppError, ErrorCodes } from '../lib/errors.js';
import { assertOwner } from '../plugins/auth.js';

// 내보내기 API (설계서 §10.1·§13) — 잡 등록 → 상태 조회 → 다운로드.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const createSchema = z.object({
  deckId: z.string().regex(UUID_RE, '잘못된 문서 ID'),
  format: z.enum(['pptx', 'pdf']),
});

const CONTENT_TYPE = {
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  pdf: 'application/pdf',
};

/** 파일명에 쓸 수 없는 문자 제거 + RFC 5987 인코딩 (한국어 제목 대응) */
function contentDisposition(title, format) {
  const safe = String(title ?? 'presentation')
    .replace(/[\\/:*?"<>|]/g, '')
    .trim()
    .slice(0, 80) || 'presentation';
  return `attachment; filename="deck.${format}"; filename*=UTF-8''${encodeURIComponent(safe)}.${format}`;
}

export async function exportRoutes(app) {
  const { prisma, exportService } = app;

  app.post('/api/exports', { preHandler: app.requireAuth }, async (req, reply) => {
    const { deckId, format } = parseBody(createSchema, req.body);
    const deck = await prisma.deck.findUnique({ where: { id: deckId } });
    if (!deck || deck.deletedAt) {
      throw new AppError(ErrorCodes.DECK_NOT_FOUND, '문서를 찾을 수 없습니다', 404);
    }
    assertOwner(deck.userId, req.user);
    if (deck.status !== 'ready') {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '아직 생성 중인 문서입니다', 400);
    }

    const { plan } = await app.userService.getMe(req.user);
    const result = await exportService.enqueueExport({
      deck,
      format,
      plan,
      queue: app.exportQueue,
    });
    reply.status(202);
    return { data: result };
  });

  app.get('/api/exports/:id', { preHandler: app.requireAuth }, async (req) => {
    if (!UUID_RE.test(req.params.id)) {
      throw new AppError(ErrorCodes.NOT_FOUND, '내보내기를 찾을 수 없습니다', 404);
    }
    const record = await exportService.statusOf(req.params.id);
    if (!record) throw new AppError(ErrorCodes.NOT_FOUND, '내보내기를 찾을 수 없습니다', 404);

    const deck = await prisma.deck.findUnique({ where: { id: record.deckId } });
    assertOwner(deck.userId, req.user);

    return {
      data: {
        id: record.id,
        format: record.format,
        state: record.state,
        downloadUrl: record.state === 'ready' ? `/api/exports/${record.id}/download` : null,
        expiresInDays: 7,
      },
    };
  });

  /**
   * 다운로드 — 권한 검사 후 파일 전송.
   * 운영에서는 Nginx X-Accel-Redirect로 위임한다(§13.1: Node가 대용량 스트리밍을 하지 않는다).
   */
  app.get('/api/exports/:id/download', { preHandler: app.requireAuth }, async (req, reply) => {
    const record = await exportService.statusOf(req.params.id);
    if (!record || record.state !== 'ready') {
      throw new AppError(ErrorCodes.NOT_FOUND, '다운로드할 파일이 없습니다', 404);
    }
    const deck = await prisma.deck.findUnique({ where: { id: record.deckId } });
    assertOwner(deck.userId, req.user);

    reply.header('Content-Type', CONTENT_TYPE[record.format]);
    reply.header('Content-Disposition', contentDisposition(deck.title, record.format));

    if (app.config.NODE_ENV === 'production') {
      // /internal-exports/는 Nginx internal location (S16에서 설정)
      reply.header('X-Accel-Redirect', `/internal-exports/${path.basename(record.filePath)}`);
      return reply.send();
    }

    const absolute = path.join(app.config.DATA_DIR, 'exports', path.basename(record.filePath));
    if (!fs.existsSync(absolute)) {
      throw new AppError(ErrorCodes.NOT_FOUND, '파일이 만료되었거나 삭제되었습니다', 404);
    }
    return reply.send(fs.createReadStream(absolute));
  });
}
