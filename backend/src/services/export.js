import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppError, ErrorCodes } from '../lib/errors.js';
import { renderPptx } from '../generation/render-pptx.js';

// 내보내기 오케스트레이션 (설계서 §13) — PPTX/PDF 생성 → /data/exports 저장 → export_files 기록.
// 7일 후 파기(§13.1)는 S15 스케줄러가 담당한다.

const RENDER_TOKEN_TTL = 60 * 10; // 워커가 인쇄 페이지를 열 때 쓰는 1회용 토큰
export const EXPORT_TTL_DAYS = 7;

/** 무료 플랜 제약 (§13.1): PPTX 차단 + PDF 워터마크 */
export function exportPolicyFor(plan) {
  const free = plan === 'free';
  return { allowPptx: !free, watermark: free };
}

export function createExportService({ prisma, kv, config, webRenderer, templates, logger }) {
  const exportsDir = path.join(config.DATA_DIR, 'exports');
  const thumbsDir = path.join(config.DATA_DIR, 'thumbnails');

  async function issueRenderToken(deck) {
    const token = crypto.randomBytes(24).toString('base64url');
    await kv.set(`render:${token}`, { deckId: deck.id, userId: deck.userId }, RENDER_TOKEN_TTL);
    return token;
  }

  /** 워커가 넘긴 렌더 토큰 검증 — 덱 ID가 일치해야 통과 */
  async function verifyRenderToken(token, deckId) {
    if (!token) return null;
    const entry = await kv.get(`render:${token}`);
    return entry && entry.deckId === deckId ? entry : null;
  }

  async function writeFileSafely(dir, name, buffer) {
    await fs.promises.mkdir(dir, { recursive: true });
    const absolute = path.join(dir, name);
    await fs.promises.writeFile(absolute, buffer);
    return absolute;
  }

  /** 잡 실행 본체 — export 큐 핸들러 */
  async function runExportJob({ id: exportId }) {
    const record = await prisma.exportFile.findUnique({ where: { id: exportId } });
    if (!record) {
      logger.error({ exportId }, '내보내기 레코드를 찾을 수 없습니다');
      return;
    }
    const deck = await prisma.deck.findUnique({ where: { id: record.deckId } });
    if (!deck) return;

    try {
      const template = templates.get(deck.templateId);
      const plan = record.filePath.includes('watermark') ? 'free' : 'pro'; // 정책은 등록 시 경로에 반영
      const { watermark } = exportPolicyFor(plan);
      const name = `${record.id}.${record.format}`;

      let buffer;
      if (record.format === 'pptx') {
        buffer = await renderPptx({
          doc: deck.doc,
          template,
          dataDir: config.DATA_DIR,
          watermark,
          title: deck.title,
          logger,
        });
      } else {
        const token = await issueRenderToken(deck);
        buffer = await webRenderer.renderPdf({ deckId: deck.id, token });
      }

      await writeFileSafely(exportsDir, name, buffer);
      await prisma.exportFile.update({
        where: { id: record.id },
        data: { filePath: `/data/exports/${name}` },
      });
      logger.info({ exportId, format: record.format, bytes: buffer.length }, '내보내기 완료');
    } catch (err) {
      logger.error({ err, exportId }, '내보내기 실패');
      // 실패는 파일 부재로 드러난다 — 조회 API가 pending/failed를 구분한다
      await prisma.exportFile
        .update({ where: { id: record.id }, data: { filePath: '' } })
        .catch(() => {});
    }
  }

  /** 썸네일 생성 (§13.3) — 문서함 카드용. 실패해도 조용히 넘어간다(장식 요소) */
  async function generateThumbnail(deck) {
    try {
      const token = await issueRenderToken(deck);
      const buffer = await webRenderer.renderThumbnail({ deckId: deck.id, token });
      const name = `${deck.id}.png`;
      await writeFileSafely(thumbsDir, name, buffer);
      await prisma.deck.update({
        where: { id: deck.id },
        data: { thumbnailPath: `/data/thumbnails/${name}` },
      });
      return `/thumbnails/${name}`;
    } catch (err) {
      logger.warn({ err, deckId: deck.id }, '썸네일 생성 실패 — 렌더러 폴백 사용');
      return null;
    }
  }

  return {
    exportsDir,
    thumbsDir,
    issueRenderToken,
    verifyRenderToken,
    runExportJob,
    generateThumbnail,

    /** API 진입점 — 레코드 생성 후 큐 등록 */
    async enqueueExport({ deck, format, plan, queue }) {
      const { allowPptx } = exportPolicyFor(plan);
      if (format === 'pptx' && !allowPptx) {
        throw new AppError(
          ErrorCodes.PLAN_REQUIRED,
          'PPTX 내보내기는 Pro 플랜에서 사용할 수 있어요',
          403
        );
      }
      const record = await prisma.exportFile.create({
        data: {
          deckId: deck.id,
          format,
          // 정책을 경로에 남겨 잡 실행 시 재조회 없이 워터마크 여부를 알 수 있게 한다
          filePath: plan === 'free' ? 'pending:watermark' : 'pending',
        },
      });
      await queue.add(record.id, {});
      return { id: record.id, format };
    },

    /** 완료 여부 조회 — 파일이 있으면 다운로드 가능 */
    async statusOf(exportId) {
      const record = await prisma.exportFile.findUnique({ where: { id: exportId } });
      if (!record) return null;
      if (record.filePath.startsWith('pending')) return { ...record, state: 'pending' };
      if (!record.filePath) return { ...record, state: 'failed' };
      return { ...record, state: 'ready' };
    },
  };
}
