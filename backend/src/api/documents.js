import { z } from 'zod';
import { parseBody } from '../lib/validate.js';
import { AppError, ErrorCodes } from '../lib/errors.js';
import { DOC_MAX_BYTES } from '../lib/documents.js';
import { assertDocumentPlan } from '../services/documents.js';

// 참고자료 API (계획서 §4.2) — 위저드 Step1 dropzone이 소비한다.
// 응답은 요약 결과만 담는다: 원문은 서버 디스크에만 남고 클라이언트로 나가지 않는다.

const urlSchema = z.object({ url: z.string().trim().min(8).max(2000) });
// 붙여넣기 상한 2000자 — 그 이상은 파일 업로드가 맞다(추출·페이지 정보가 살아 있는 경로).
// 하한 50자 — 요약할 거리가 없는 입력은 주제란(300자)에 쓰는 편이 낫다.
const textSchema = z.object({ text: z.string().trim().min(50).max(2000) });

/** 클라이언트에 노출할 형태 — 파일 경로 등 서버 내부 정보는 제외 */
function publicSource(source) {
  return {
    id: source.id,
    origin: source.origin,
    label: source.label,
    kind: source.kind,
    chars: source.chars,
    pageCount: source.pageCount,
    topic: source.topic,
    summary: source.summary,
    keyPoints: source.keyPoints,
    sourceText: source.sourceText,
  };
}

export async function documentRoutes(app) {
  /** Pro 게이트 + 레이트리밋 — 요약은 Sonnet 장문 호출이라 남용되면 원가가 크다 */
  async function guard(req) {
    const { plan } = await app.userService.getMe(req.user);
    assertDocumentPlan(plan);
    await app.rateLimiters.documentIngest(req.user.id);
  }

  app.post('/api/documents/upload', { preHandler: app.requireAuth }, async (req) => {
    await guard(req);

    const file = await req.file({ limits: { fileSize: DOC_MAX_BYTES, files: 1 } });
    if (!file) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '업로드할 파일이 없습니다', 400);
    }
    let buffer;
    try {
      buffer = await file.toBuffer();
    } catch (err) {
      // multipart는 크기 초과 시 자체 에러를 던진다 — 우리 봉투로 통일한다
      if (err?.code === 'FST_REQ_FILE_TOO_LARGE' || file.file?.truncated) {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, '파일이 20MB를 넘습니다', 413);
      }
      throw err;
    }

    const source = await app.documentService.ingestFile({
      userId: req.user.id,
      buffer,
      mime: file.mimetype,
      filename: file.filename ?? '',
    });
    return { data: { source: publicSource(source) } };
  });

  app.post('/api/documents/from-url', { preHandler: app.requireAuth }, async (req) => {
    await guard(req);
    const { url } = parseBody(urlSchema, req.body);
    const source = await app.documentService.ingestUrl({ userId: req.user.id, url });
    return { data: { source: { ...publicSource(source), url: source.url } } };
  });

  app.post('/api/documents/from-text', { preHandler: app.requireAuth }, async (req) => {
    await guard(req);
    const { text } = parseBody(textSchema, req.body);
    const source = await app.documentService.ingestText({ userId: req.user.id, text });
    return { data: { source: publicSource(source) } };
  });
}
