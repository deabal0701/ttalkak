import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import { parseBody } from '../lib/validate.js';
import { AppError, ErrorCodes } from '../lib/errors.js';
import { assetUrl } from '../generation/match-assets.js';

// 자산 API (설계서 §10.1) — 에디터 교체용 검색 + 사용자 업로드.

const UPLOAD_MAX_BYTES = 20 * 1024 * 1024; // 20MB (§14 파일 업로드)
const ALLOWED_UPLOAD_MIME = new Map([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
]);

const searchSchema = z.object({
  query: z.string().trim().max(120).default(''),
  kind: z.enum(['image', 'icon', 'illustration']).optional(),
  category: z.string().max(40).optional(),
  limit: z.number().int().min(1).max(60).default(24),
});

export async function assetRoutes(app) {
  const { prisma, config } = app;

  app.post('/api/assets/search', { preHandler: app.requireAuth }, async (req) => {
    const { query, kind, category, limit } = parseBody(searchSchema, req.body);
    const terms = query
      .toLowerCase()
      .split(/[\s,]+/)
      .filter(Boolean);

    const assets = await prisma.libraryAsset.findMany({
      where: {
        enabled: true,
        ...(kind ? { kind } : {}),
        ...(category ? { category } : {}),
      },
      select: { id: true, kind: true, filePath: true, tags: true, category: true },
      take: 500,
    });

    // 태그 부분일치 점수 — 검색어가 없으면 카테고리 순 노출
    const ranked = assets
      .map((a) => {
        const tags = a.tags ?? [];
        const score = terms.reduce(
          (sum, term) => sum + tags.filter((t) => t.includes(term)).length,
          0
        );
        return { asset: a, score };
      })
      .filter((r) => terms.length === 0 || r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ asset }) => ({
        id: asset.id,
        kind: asset.kind,
        category: asset.category,
        tags: asset.tags,
        src: assetUrl(asset),
      }));

    return { data: { assets: ranked } };
  });

  app.post('/api/assets/upload', { preHandler: app.requireAuth }, async (req) => {
    const file = await req.file({ limits: { fileSize: UPLOAD_MAX_BYTES, files: 1 } });
    if (!file) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '업로드할 파일이 없습니다', 400);
    }
    const ext = ALLOWED_UPLOAD_MIME.get(file.mimetype);
    if (!ext) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'PNG·JPG·WebP·GIF 이미지만 업로드할 수 있습니다',
        400
      );
    }

    const dir = path.join(config.DATA_DIR, 'uploads', req.user.id);
    await fs.promises.mkdir(dir, { recursive: true });
    const name = `${crypto.randomBytes(12).toString('hex')}${ext}`;
    const absolute = path.join(dir, name);

    await pipeline(file.file, fs.createWriteStream(absolute));
    if (file.file.truncated) {
      await fs.promises.unlink(absolute).catch(() => {});
      throw new AppError(ErrorCodes.VALIDATION_ERROR, '파일이 20MB를 넘습니다', 413);
    }

    const { size } = await fs.promises.stat(absolute);
    const relative = `/data/uploads/${req.user.id}/${name}`;
    const asset = await prisma.userAsset.create({
      data: {
        userId: req.user.id,
        kind: 'image',
        filePath: relative,
        mime: file.mimetype,
        sizeBytes: size,
      },
    });

    return {
      data: { id: asset.id, src: `/uploads/${req.user.id}/${name}`, mime: asset.mime, sizeBytes: size },
    };
  });
}
