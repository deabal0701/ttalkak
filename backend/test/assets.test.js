import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config/index.js';
import { buildApp } from '../src/app.js';
import { createAssetMatcher, scoreAsset, assetUrl } from '../src/generation/match-assets.js';
import { loadTemplateRegistry } from '../src/templates/registry.js';
import { validateEntry, toAssetRow } from '../../tools/asset-manifest.js';

const LIBRARY = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../data/library'
);

describe('manifest 검증 (§7.3 라이선스 원칙)', () => {
  const valid = {
    file: 'icons/target.svg',
    kind: 'icon',
    category: 'business',
    tags: ['goal'],
    license: 'ISC (Lucide)',
    sourceUrl: 'https://lucide.dev/icons/target',
  };

  it('정상 항목은 통과한다', () => {
    expect(validateEntry(valid, 0, LIBRARY)).toBeNull();
  });

  it('license 없는 자산은 거부한다', () => {
    const err = validateEntry({ ...valid, license: undefined }, 0, LIBRARY);
    expect(err).toContain('license 누락');
  });

  it('알 수 없는 kind와 없는 파일을 거부한다', () => {
    expect(validateEntry({ ...valid, kind: 'video' }, 0, LIBRARY)).toContain('kind는');
    expect(validateEntry({ ...valid, file: 'icons/no-such.svg' }, 0, LIBRARY)).toContain('파일 없음');
  });

  it('행 변환은 운영 경로 규약과 소문자 태그를 만든다', () => {
    const row = toAssetRow({ ...valid, tags: ['Goal', 'TARGET'] });
    expect(row.filePath).toBe('/data/library/icons/target.svg');
    expect(row.tags).toEqual(['goal', 'target']);
    expect(row.enabled).toBe(true);
  });
});

describe('매칭 점수 (§7.2)', () => {
  const base = { id: 'a', tags: ['growth', 'chart'], category: 'business' };

  it('블록 태그가 템플릿 태그보다 강하게 작용한다', () => {
    const byBlock = scoreAsset(base, { blockTags: ['growth'], templateTags: [], usedCount: 0 });
    const byTemplate = scoreAsset(base, { blockTags: [], templateTags: ['growth'], usedCount: 0 });
    expect(byBlock).toBeGreaterThan(byTemplate);
  });

  it('덱 내 재사용에 페널티를 준다', () => {
    const fresh = scoreAsset(base, { blockTags: ['growth'], templateTags: [], usedCount: 0 });
    const reused = scoreAsset(base, { blockTags: ['growth'], templateTags: [], usedCount: 1 });
    expect(reused).toBeLessThan(fresh);
  });

  it('자산 경로를 서빙 URL로 바꾼다', () => {
    expect(assetUrl({ filePath: '/data/library/icons/target.svg' })).toBe('/library/icons/target.svg');
  });
});

describe('자산 매칭·검색 (DB 연동)', () => {
  let app;
  let user;
  let sid;
  const email = `test-assets-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`;
  let lastLink = null;

  beforeAll(async () => {
    app = await buildApp(
      loadConfig({ ...process.env, NODE_ENV: 'test', QUEUE_MODE: 'inline', AI_MODE: 'mock' }),
      { mailer: { async sendMagicLink(_to, link) { lastLink = link; } } }
    );
    await app.inject({ method: 'POST', url: '/api/auth/magic-link', payload: { email } });
    const token = new URL(lastLink).searchParams.get('token');
    const verify = await app.inject({ method: 'POST', url: '/api/auth/verify', payload: { token } });
    const cookie = [].concat(verify.headers['set-cookie']).find((c) => c.startsWith('ttalkak_sid='));
    sid = decodeURIComponent(cookie.split(';')[0].split('=').slice(1).join('='));
    user = await app.prisma.user.findUnique({ where: { email } });
  });

  afterAll(async () => {
    if (user) {
      await app.prisma.creditLedger.deleteMany({ where: { userId: user.id } });
      await app.prisma.user.delete({ where: { id: user.id } });
    }
    await app.close();
  });

  it('시드 자산이 등록되어 있다 (아이콘·일러스트)', async () => {
    const icons = await app.prisma.libraryAsset.count({ where: { kind: 'icon', enabled: true } });
    const illus = await app.prisma.libraryAsset.count({ where: { kind: 'illustration' } });
    expect(icons).toBeGreaterThan(50);
    expect(illus).toBeGreaterThan(5);
  });

  it('모든 등록 자산에 라이선스가 기록되어 있다 (§7.3)', async () => {
    const missing = await app.prisma.libraryAsset.count({ where: { license: '' } });
    expect(missing).toBe(0);
  });

  it('image·icon 블록을 자산으로 채우고 덱 내 중복을 피한다', async () => {
    const template = loadTemplateRegistry().get('biz-report-navy');
    const matchAssets = createAssetMatcher({ prisma: app.prisma, logger: app.log });
    const doc = {
      version: 1,
      templateId: template.id,
      slides: [
        {
          layout: 'bullets-image-right',
          blocks: [
            { type: 'heading', text: '시장 환경' },
            { type: 'bullets', items: [] },
            { type: 'image', alt: '성장 그래프', tags: ['growth', 'chart'] },
          ],
        },
        {
          layout: 'bullets-image-left',
          blocks: [
            { type: 'heading', text: '고객 반응' },
            { type: 'bullets', items: [] },
            { type: 'image', alt: '팀', tags: ['team', 'people'] },
          ],
        },
      ],
    };

    const result = await matchAssets(doc, template);
    const images = result.slides.map((s) => s.blocks.find((b) => b.type === 'image'));
    for (const img of images) {
      expect(img.assetId).toBeTruthy();
      expect(img.src).toMatch(/^\/library\//);
      expect(img.source).toBe('library');
    }
    expect(images[0].assetId).not.toBe(images[1].assetId); // 중복 페널티 동작
    // 텍스트 블록은 건드리지 않는다
    expect(result.slides[0].blocks[0]).toEqual({ type: 'heading', text: '시장 환경' });
  });

  it('태그가 하나도 안 맞아도 자산을 배치한다 (이미지 없음으로 인한 실패 없음 §7.2③)', async () => {
    const template = loadTemplateRegistry().get('ir-deep-black');
    const matchAssets = createAssetMatcher({ prisma: app.prisma, logger: app.log });
    const result = await matchAssets(
      {
        version: 1,
        templateId: template.id,
        slides: [
          {
            layout: 'image-full-caption',
            blocks: [
              { type: 'image', alt: '무관한 이미지', tags: ['zzzz-nonexistent-tag'] },
              { type: 'paragraph', text: '캡션' },
            ],
          },
        ],
      },
      template
    );
    expect(result.slides[0].blocks[0].assetId).toBeTruthy();
  });

  it('POST /api/assets/search — 태그 검색', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/assets/search',
      cookies: { ttalkak_sid: sid },
      payload: { query: 'growth', kind: 'icon' },
    });
    expect(res.statusCode).toBe(200);
    const { assets } = res.json().data;
    expect(assets.length).toBeGreaterThan(0);
    expect(assets.every((a) => a.kind === 'icon')).toBe(true);
    expect(assets[0].src).toMatch(/^\/library\//);
  });

  it('검색은 로그인 필요', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/assets/search', payload: {} });
    expect(res.statusCode).toBe(401);
  });

  it('허용되지 않은 MIME 업로드는 거부한다', async () => {
    const boundary = '----ttalkaktest';
    const body = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="file"; filename="evil.svg"',
      'Content-Type: image/svg+xml',
      '',
      '<svg onload="alert(1)"/>',
      `--${boundary}--`,
      '',
    ].join('\r\n');

    const res = await app.inject({
      method: 'POST',
      url: '/api/assets/upload',
      cookies: { ttalkak_sid: sid },
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: body,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toContain('PNG');
  });
});
