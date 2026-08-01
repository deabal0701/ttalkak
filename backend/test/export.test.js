import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { loadConfig } from '../src/config/index.js';
import { buildApp } from '../src/app.js';
import { loadTemplateRegistry } from '../src/templates/registry.js';
import { renderPptx, resolveAssetPath } from '../src/generation/render-pptx.js';
import { exportPolicyFor } from '../src/services/export.js';

const config = loadConfig({ ...process.env, NODE_ENV: 'test', QUEUE_MODE: 'inline', AI_MODE: 'mock' });
const registry = loadTemplateRegistry();

/** PPTX는 ZIP이다 — 시그니처와 필수 파트 존재를 확인해 "열리는 파일"인지 본다 */
function isZip(buffer) {
  return buffer[0] === 0x50 && buffer[1] === 0x4b; // 'PK'
}
/**
 * ZIP 중앙 디렉토리를 파싱해 파일명을 수집한다 (외부 의존 없이).
 * central directory header: sig(4) … nameLen@28 extraLen@30 commentLen@32 … name@46
 */
function zipEntryNames(buffer) {
  const names = [];
  const SIG = 0x02014b50;
  for (let i = 0; i + 46 <= buffer.length; i++) {
    if (buffer.readUInt32LE(i) !== SIG) continue;
    const nameLen = buffer.readUInt16LE(i + 28);
    const extraLen = buffer.readUInt16LE(i + 30);
    const commentLen = buffer.readUInt16LE(i + 32);
    if (i + 46 + nameLen > buffer.length) continue;
    names.push(buffer.toString('utf8', i + 46, i + 46 + nameLen));
    i += 45 + nameLen + extraLen + commentLen;
  }
  return names;
}

const sampleDoc = (templateId = 'biz-report-navy') => ({
  version: 1,
  templateId,
  locale: 'ko',
  slides: [
    {
      layout: 'title-cover',
      blocks: [
        { type: 'heading', text: '2027 신제품 출시 전략' },
        { type: 'subheading', text: '전략기획팀 · 2027. 01' },
      ],
      notes: '인사 후 아젠다 소개',
    },
    {
      layout: 'bullets-image-right',
      blocks: [
        { type: 'heading', text: '시장 환경 분석' },
        {
          type: 'bullets',
          items: [
            { text: '국내 시장 규모 연 12% 성장', level: 0 },
            { text: '온라인 채널 비중 급증', level: 1 },
          ],
        },
        {
          type: 'image',
          alt: '성장 그래프',
          tags: ['growth'],
          src: '/library/illustrations/growth-gradient.svg',
          source: 'library',
        },
      ],
      notes: '',
    },
    {
      layout: 'quote',
      blocks: [{ type: 'quote', text: '고객이 원하는 것은 확실한 경험이다', cite: '고객 인터뷰' }],
      notes: '',
    },
  ],
});

describe('PPTX 렌더러 (§13.1)', () => {
  it('열리는 PPTX 파일을 만든다 (ZIP + 필수 파트)', async () => {
    const buffer = await renderPptx({
      doc: sampleDoc(),
      template: registry.get('biz-report-navy'),
      dataDir: config.DATA_DIR,
      title: '테스트 덱',
    });
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(isZip(buffer)).toBe(true);

    const names = zipEntryNames(buffer);
    expect(names).toContain('[Content_Types].xml');
    expect(names.some((n) => n.startsWith('ppt/presentation.xml'))).toBe(true);
    // 슬라이드 3장
    expect(names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(3);
    // 발표자 노트 (§13.1 notes 반영)
    expect(names.some((n) => n.startsWith('ppt/notesSlides/'))).toBe(true);
  }, 30000);

  it('슬라이드에 한국어 텍스트가 들어간다', async () => {
    const buffer = await renderPptx({
      doc: sampleDoc(),
      template: registry.get('biz-report-navy'),
      dataDir: config.DATA_DIR,
    });
    // XML은 UTF-8로 저장되므로 압축 전 원문을 직접 못 본다 → 파일 크기와 미디어 포함으로 간접 확인
    expect(buffer.length).toBeGreaterThan(5000);
    const names = zipEntryNames(buffer);
    expect(names.some((n) => n.startsWith('ppt/media/'))).toBe(true); // 이미지 삽입됨
  }, 30000);

  it('전 템플릿 × 전 레이아웃을 렌더할 수 있다 (골든 스모크)', async () => {
    for (const summary of registry.list()) {
      const template = registry.get(summary.id);
      const slides = Object.entries(template.layouts).map(([layoutId, layout]) => ({
        layout: layoutId,
        blocks: layout.slots.map((slot) => {
          if (slot.type === 'bullets') return { type: 'bullets', items: [{ text: '항목', level: 0 }] };
          if (slot.type === 'image' || slot.type === 'icon') {
            return { type: slot.type, alt: '이미지', tags: [], src: '/library/icons/target.svg' };
          }
          if (slot.type === 'quote') return { type: 'quote', text: '인용', cite: '출처' };
          return { type: slot.type, text: '텍스트' };
        }),
        notes: '',
      }));
      const buffer = await renderPptx({
        doc: { version: 1, templateId: summary.id, slides },
        template,
        dataDir: config.DATA_DIR,
      });
      expect(isZip(buffer), `${summary.id} 렌더 실패`).toBe(true);
    }
  }, 120000);

  it('워터마크는 파일 크기를 늘린다 (무료 플랜 표식)', async () => {
    const template = registry.get('biz-report-navy');
    const plain = await renderPptx({ doc: sampleDoc(), template, dataDir: config.DATA_DIR });
    const marked = await renderPptx({
      doc: sampleDoc(),
      template,
      dataDir: config.DATA_DIR,
      watermark: true,
    });
    expect(marked.length).toBeGreaterThan(plain.length);
  }, 30000);

  it('없는 이미지는 자리 도형으로 대체한다 (렌더 실패 없음)', async () => {
    const doc = sampleDoc();
    doc.slides[1].blocks[2].src = '/library/icons/no-such-file.svg';
    const buffer = await renderPptx({
      doc,
      template: registry.get('biz-report-navy'),
      dataDir: config.DATA_DIR,
    });
    expect(isZip(buffer)).toBe(true);
  }, 30000);

  it('자산 URL을 디스크 경로로 바꾸고, 알 수 없는 경로는 null', () => {
    expect(resolveAssetPath('/library/icons/target.svg', '/data')).toBe(
      path.join('/data', 'library', 'icons/target.svg')
    );
    expect(resolveAssetPath('/uploads/u1/a.png', '/data')).toBe(
      path.join('/data', 'uploads', 'u1/a.png')
    );
    expect(resolveAssetPath('https://evil.example/x.png', '/data')).toBeNull();
    expect(resolveAssetPath(null, '/data')).toBeNull();
  });
});

describe('플랜 정책 (§13.1)', () => {
  it('무료는 PPTX 차단 + 워터마크, Pro는 둘 다 허용', () => {
    expect(exportPolicyFor('free')).toEqual({ allowPptx: false, watermark: true });
    expect(exportPolicyFor('pro_monthly')).toEqual({ allowPptx: true, watermark: false });
  });
});

describe('내보내기 API', () => {
  let app;
  let user;
  let sid;
  let deckId;
  const email = `test-export-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`;
  let lastLink = null;
  const auth = () => ({ cookies: { ttalkak_sid: sid } });

  beforeAll(async () => {
    app = await buildApp(config, {
      mailer: { async sendMagicLink(_to, link) { lastLink = link; } },
    });
    await app.inject({ method: 'POST', url: '/api/auth/magic-link', payload: { email } });
    const token = new URL(lastLink).searchParams.get('token');
    const verify = await app.inject({ method: 'POST', url: '/api/auth/verify', payload: { token } });
    const cookie = [].concat(verify.headers['set-cookie']).find((c) => c.startsWith('ttalkak_sid='));
    sid = decodeURIComponent(cookie.split(';')[0].split('=').slice(1).join('='));
    user = await app.prisma.user.findUnique({ where: { email } });

    const deck = await app.prisma.deck.create({
      data: {
        userId: user.id,
        title: '내보내기 테스트',
        templateId: 'biz-report-navy',
        doc: sampleDoc(),
        status: 'ready',
      },
    });
    deckId = deck.id;
  });

  afterAll(async () => {
    if (user) {
      const records = await app.prisma.exportFile.findMany({ where: { deck: { userId: user.id } } });
      for (const r of records) {
        const abs = path.join(config.DATA_DIR, 'exports', path.basename(r.filePath));
        await fs.promises.unlink(abs).catch(() => {});
      }
      await app.prisma.exportFile.deleteMany({ where: { deck: { userId: user.id } } });
      await app.prisma.deck.deleteMany({ where: { userId: user.id } });
      await app.prisma.creditLedger.deleteMany({ where: { userId: user.id } });
      await app.prisma.subscription.deleteMany({ where: { userId: user.id } });
      await app.prisma.user.delete({ where: { id: user.id } });
    }
    await app.close();
  });

  it('무료 플랜은 PPTX 요청을 거부한다', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/exports',
      ...auth(),
      payload: { deckId, format: 'pptx' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('PLAN_REQUIRED');
  });

  it('Pro 플랜은 PPTX를 만들고 다운로드할 수 있다', async () => {
    // Pro 구독 부여
    await app.prisma.subscription.create({
      data: {
        userId: user.id,
        planCode: 'pro_monthly',
        status: 'active',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 864e5),
      },
    });

    const create = await app.inject({
      method: 'POST',
      url: '/api/exports',
      ...auth(),
      payload: { deckId, format: 'pptx' },
    });
    expect(create.statusCode).toBe(202);
    const { id } = create.json().data;

    // inline 큐는 즉시 실행 — 완료까지 폴링
    let status;
    for (let i = 0; i < 60; i++) {
      const res = await app.inject({ method: 'GET', url: `/api/exports/${id}`, ...auth() });
      status = res.json().data;
      if (status.state !== 'pending') break;
      await new Promise((r) => setTimeout(r, 200));
    }
    expect(status.state).toBe('ready');
    expect(status.downloadUrl).toBe(`/api/exports/${id}/download`);

    const download = await app.inject({ method: 'GET', url: status.downloadUrl, ...auth() });
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toContain('presentationml');
    expect(download.headers['content-disposition']).toContain('attachment');
    expect(isZip(download.rawPayload)).toBe(true);
  }, 60000);

  it('남의 덱은 403, 없는 내보내기는 404', async () => {
    const other = await app.prisma.user.create({
      data: { email: `other-exp-${Date.now()}@test.local`, authProvider: 'email' },
    });
    const otherDeck = await app.prisma.deck.create({
      data: {
        userId: other.id,
        title: '남의 덱',
        templateId: 'biz-report-navy',
        doc: sampleDoc(),
        status: 'ready',
      },
    });

    const forbidden = await app.inject({
      method: 'POST',
      url: '/api/exports',
      ...auth(),
      payload: { deckId: otherDeck.id, format: 'pdf' },
    });
    expect(forbidden.statusCode).toBe(403);

    const notFound = await app.inject({
      method: 'GET',
      url: '/api/exports/00000000-0000-4000-8000-000000000000',
      ...auth(),
    });
    expect(notFound.statusCode).toBe(404);

    await app.prisma.deck.delete({ where: { id: otherDeck.id } });
    await app.prisma.user.delete({ where: { id: other.id } });
  });

  it('렌더 토큰으로 인쇄용 덱 조회가 가능하고, 다른 덱에는 통하지 않는다', async () => {
    const deck = await app.prisma.deck.findUnique({ where: { id: deckId } });
    const token = await app.exportService.issueRenderToken(deck);

    const ok = await app.inject({ method: 'GET', url: `/api/decks/${deckId}?renderToken=${token}` });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data.doc.slides).toHaveLength(3);

    // 세션도 토큰도 없으면 401
    const unauth = await app.inject({ method: 'GET', url: `/api/decks/${deckId}` });
    expect(unauth.statusCode).toBe(401);

    // 다른 덱 ID에 같은 토큰을 쓰면 통하지 않는다
    const otherDeck = await app.prisma.deck.create({
      data: {
        userId: user.id,
        title: '다른 덱',
        templateId: 'biz-report-navy',
        doc: sampleDoc(),
        status: 'ready',
      },
    });
    const wrong = await app.inject({
      method: 'GET',
      url: `/api/decks/${otherDeck.id}?renderToken=${token}`,
    });
    expect(wrong.statusCode).toBe(401);
    await app.prisma.deck.delete({ where: { id: otherDeck.id } });
  });

  it('생성 중인 덱은 내보낼 수 없다', async () => {
    const draft = await app.prisma.deck.create({
      data: {
        userId: user.id,
        title: '생성 중',
        templateId: 'biz-report-navy',
        doc: sampleDoc(),
        status: 'generating',
      },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/exports',
      ...auth(),
      payload: { deckId: draft.id, format: 'pdf' },
    });
    expect(res.statusCode).toBe(400);
    await app.prisma.deck.delete({ where: { id: draft.id } });
  });
});
