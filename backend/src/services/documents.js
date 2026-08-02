import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AppError, ErrorCodes } from '../lib/errors.js';
import {
  validateDocument,
  extractText,
  extractFromHtml,
  CANONICAL_MIME,
} from '../lib/documents.js';
import { fetchPublicPage } from '../lib/fetch-url.js';

// 참고자료 수집 (계획서 §4.2) — 업로드/URL → 텍스트 추출 → 요약 → 위저드 프리필.
// 원문은 디스크에만 두고, 다음 단계로는 압축된 요약만 넘긴다(토큰·주입 표면 축소).

export const DOC_RETENTION_DAYS = 30; // 업로드 원문 30일 자동 파기 (설계서 §9 주석·§14) — 잡은 S15
export const UPLOAD_DOC_KIND = 'upload_doc';

/** 문서 업로드 변환은 Pro 전용 기능 (계획서 §5.2 요금제 표) */
export function assertDocumentPlan(plan) {
  if (plan === 'free') {
    throw new AppError(
      ErrorCodes.PLAN_REQUIRED,
      '문서·URL 참고자료는 Pro 플랜에서 사용할 수 있어요',
      403
    );
  }
}

export function createDocumentService({ prisma, config, summarizeSource, logger }) {
  const docsRoot = path.join(config.DATA_DIR, 'uploads');

  /** 업로드 원문을 사용자별 디렉토리에 저장하고 user_assets에 기록한다 */
  async function persist({ userId, buffer, ext, mime }) {
    const dir = path.join(docsRoot, userId, 'docs');
    await fs.promises.mkdir(dir, { recursive: true });
    const name = `${crypto.randomBytes(12).toString('hex')}${ext}`;
    await fs.promises.writeFile(path.join(dir, name), buffer);

    return prisma.userAsset.create({
      data: {
        userId,
        kind: UPLOAD_DOC_KIND, // S15 파기 잡이 이 kind + createdAt으로 대상을 고른다

        filePath: `/data/uploads/${userId}/docs/${name}`,
        mime,
        sizeBytes: buffer.length,
      },
    });
  }

  /**
   * 업로드 파일 → 요약된 참고자료.
   * @param {{userId: string, buffer: Buffer, mime: string, filename: string}} input
   */
  async function ingestFile({ userId, buffer, mime, filename }) {
    const { kind, ext } = validateDocument({ buffer, mime, filename });
    const { text, pageCount } = await extractText({ buffer, kind });

    // 검증·추출을 통과한 뒤에 저장한다 — 거부될 파일을 디스크에 남기지 않는다.
    const asset = await persist({ userId, buffer, ext, mime: CANONICAL_MIME[kind] });

    const label = path.basename(filename);
    const summary = await summarizeSource({ text, label });
    logger.info({ userId, kind, chars: text.length, pageCount }, '참고자료 업로드 처리 완료');

    return {
      id: asset.id,
      origin: 'file',
      label,
      kind,
      chars: text.length,
      pageCount,
      ...summary,
    };
  }

  /**
   * URL → 요약된 참고자료. 업로드와 달리 원문 파일이 없으므로 user_assets 기록은 남기지 않는다.
   */
  async function ingestUrl({ userId, url }) {
    const page = await fetchPublicPage(url);
    const { title, text } = await extractFromHtml(page.body);
    if (text.length < 200) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        '이 주소에서 본문을 찾지 못했습니다. 다른 주소를 시도해 주세요',
        400
      );
    }

    const label = title || new URL(page.url).hostname;
    const summary = await summarizeSource({ text, label });
    logger.info({ userId, url: page.url, chars: text.length }, '참고자료 URL 처리 완료');

    return {
      id: null,
      origin: 'url',
      label,
      kind: 'url',
      url: page.url,
      chars: text.length,
      pageCount: null,
      ...summary,
    };
  }

  /**
   * 붙여넣은 텍스트 → 요약된 참고자료. 파일이 없으므로 user_assets 기록은 남기지 않는다(URL과 동일).
   * 요약을 거치는 이유: ① 아웃라인 프리필 형태(topic/summary/keyPoints)를 다른 출처와 통일
   * ② wrapSource 격리가 항상 적용된다 — 붙여넣은 텍스트도 주입 방어 대상이다(§14).
   */
  async function ingestText({ userId, text }) {
    const cleaned = text.trim();
    const label = '붙여넣은 텍스트';
    const summary = await summarizeSource({ text: cleaned, label });
    logger.info({ userId, chars: cleaned.length }, '참고자료 텍스트 처리 완료');

    return {
      id: null,
      origin: 'text',
      label,
      kind: 'text',
      chars: cleaned.length,
      pageCount: null,
      ...summary,
    };
  }

  return { ingestFile, ingestUrl, ingestText };
}
