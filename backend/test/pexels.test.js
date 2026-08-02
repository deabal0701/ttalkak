import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { createPexels } from '../src/lib/pexels.js';
import { createAssetMatcher } from '../src/generation/match-assets.js';

// Pexels 어댑터 — 검색→다운로드→library_assets 등록→매처 연동.
// 원칙(§7.2): 외부 소스의 어떤 실패도 생성을 막지 않는다.

const prisma = new PrismaClient();
const logger = { warn: vi.fn(), info: vi.fn() };
let dataDir;

const baseConfig = (mode, extra = {}) => ({
  PEXELS_MODE: mode,
  PEXELS_API_KEY: extra.key ?? '',
  DATA_DIR: dataDir,
});

async function cleanup() {
  await prisma.libraryAsset.deleteMany({ where: { filePath: { contains: '/library/pexels/' } } });
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pexels-test-'));
  await cleanup();
});

afterAll(async () => {
  await cleanup();
  fs.rmSync(dataDir, { recursive: true, force: true });
  await prisma.$disconnect();
});

describe('Pexels 어댑터', () => {
  it('off 모드는 null — 매처가 로컬 자산만 쓴다', () => {
    expect(createPexels({ config: baseConfig('off'), prisma, logger })).toBeNull();
  });

  it('mock: 태그에 맞는 픽스처를 내려받아 library_assets에 등록한다', async () => {
    const pexels = createPexels({ config: baseConfig('mock'), prisma, logger });
    const rows = await pexels.fetchPhotos(['business', 'chart']);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.category).toBe('photo');
      // 디스크에 실제 JPEG 바이트가 있어야 한다 — PPTX 임베드의 전제
      const abs = path.join(dataDir, row.filePath.replace('/data/', ''));
      expect(fs.existsSync(abs)).toBe(true);
      expect(fs.statSync(abs).size).toBeGreaterThan(1000);
    }
    const db = await prisma.libraryAsset.findFirst({ where: { id: rows[0].id } });
    expect(db.license).toBe('Pexels');
    expect(db.sourceUrl).toContain('pexels.com');
  });

  it('같은 태그 재호출은 파일을 다시 받지 않는다 (filePath 멱등)', async () => {
    const pexels = createPexels({ config: baseConfig('mock'), prisma, logger });
    const first = await pexels.fetchPhotos(['growth']);
    const before = await prisma.libraryAsset.count({
      where: { filePath: { contains: '/library/pexels/' } },
    });
    const second = await pexels.fetchPhotos(['growth']);
    const after = await prisma.libraryAsset.count({
      where: { filePath: { contains: '/library/pexels/' } },
    });
    expect(after).toBe(before);
    expect(second.map((r) => r.id).sort()).toEqual(first.map((r) => r.id).sort());
  });

  it('무관한 태그는 빈 결과 — 아무 사진이나 붙이지 않는다', async () => {
    const pexels = createPexels({ config: baseConfig('mock'), prisma, logger });
    expect(await pexels.fetchPhotos(['nonexistent-tag'])).toEqual([]);
  });

  it('live: Authorization 헤더로 검색하고 응답 사진을 내려받는다', async () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, ...Array(64).fill(0), 0xff, 0xd9]);
    const fetchImpl = vi.fn(async (url, opts) => {
      if (String(url).includes('/v1/search')) {
        expect(opts.headers.Authorization).toBe('test-key');
        return {
          ok: true,
          headers: new Map([['x-ratelimit-remaining', '180']]),
          json: async () => ({
            photos: [
              {
                id: 987654,
                url: 'https://www.pexels.com/photo/987654/',
                alt: 'city at night',
                src: { large2x: 'https://images.pexels.com/987654/large2x.jpg' },
              },
            ],
          }),
        };
      }
      return { ok: true, arrayBuffer: async () => jpeg };
    });

    const pexels = createPexels({
      config: baseConfig('live', { key: 'test-key' }),
      prisma,
      logger,
      fetchImpl,
    });
    const rows = await pexels.fetchPhotos(['city', 'night']);
    expect(rows).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2); // 검색 1 + 다운로드 1
    const abs = path.join(dataDir, rows[0].filePath.replace('/data/', ''));
    expect(fs.readFileSync(abs).subarray(0, 2)).toEqual(jpeg.subarray(0, 2));
  });

  it('시간당 한도가 바닥에 가까우면 이후 호출을 멈춘다', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      headers: new Map([['x-ratelimit-remaining', '10']]), // RATE_FLOOR 미만
      json: async () => ({ photos: [] }),
    }));
    const pexels = createPexels({
      config: baseConfig('live', { key: 'test-key' }),
      prisma,
      logger,
      fetchImpl,
    });
    await pexels.fetchPhotos(['business']); // remaining=10 학습
    await pexels.fetchPhotos(['growth']); // 여기서부터 중단
    await pexels.fetchPhotos(['city']);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('검색 실패는 빈 결과일 뿐 — 생성을 막지 않는다', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 500,
      headers: new Map(),
    }));
    const pexels = createPexels({
      config: baseConfig('live', { key: 'test-key' }),
      prisma,
      logger,
      fetchImpl,
    });
    await expect(pexels.fetchPhotos(['business'])).resolves.toEqual([]);
  });
});

describe('매처 연동', () => {
  it('로컬에 사진이 없으면 확보해서 image 블록에 붙인다', async () => {
    await cleanup();
    const pexels = createPexels({ config: baseConfig('mock'), prisma, logger });
    const matchAssets = createAssetMatcher({ prisma, logger, pexels });
    const doc = {
      slides: [
        {
          layout: 'bullets-image-right',
          blocks: [
            { type: 'heading', text: '시장 분석' },
            { type: 'bullets', items: [{ text: 'a' }] },
            { type: 'image', alt: '시장', tags: ['business', 'chart', 'growth'] },
          ],
        },
      ],
    };
    const out = await matchAssets(doc, { assetTags: ['business'] });
    const img = out.slides[0].blocks[2];
    expect(img.src).toMatch(/^\/library\/pexels\//);
    expect(img.source).toBe('pexels');
  });

  it('태그에 맞는 사진이 이미 풀에 있으면 외부를 부르지 않는다', async () => {
    const spy = { mode: 'mock', fetchPhotos: vi.fn(async () => []) };
    const matchAssets = createAssetMatcher({ prisma, logger, pexels: spy });
    const doc = {
      slides: [
        {
          layout: 'bullets-image-right',
          blocks: [{ type: 'image', alt: 'x', tags: ['business'] }],
        },
      ],
    };
    // 직전 테스트가 business 태그 사진을 등록해 뒀다 → 캐시 히트
    await matchAssets(doc, { assetTags: [] });
    expect(spy.fetchPhotos).not.toHaveBeenCalled();
  });
});
