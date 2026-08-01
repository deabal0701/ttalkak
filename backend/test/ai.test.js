import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { loadConfig } from '../src/config/index.js';
import { buildApp } from '../src/app.js';
import { clampEditResult, EDIT_ACTIONS } from '../src/generation/edit.js';
import { EDIT_BLOCK_COST, REGENERATE_SLIDE_COST } from '../src/api/ai.js';

describe('AI 수정 결과 절삭', () => {
  it('텍스트를 maxChars로 자른다', () => {
    const out = clampEditResult({ text: '가'.repeat(50) }, { type: 'heading' }, { maxChars: 26 });
    expect(out.text.length).toBeLessThanOrEqual(26);
  });

  it('불릿 개수·항목 길이를 제약에 맞춘다', () => {
    const block = { type: 'bullets', items: Array.from({ length: 3 }, () => ({ text: '', level: 0 })) };
    const out = clampEditResult(
      { items: Array.from({ length: 9 }, () => ({ text: '나'.repeat(80), level: 5 })) },
      block,
      { maxItems: 4, maxCharsPerItem: 40 }
    );
    expect(out.items).toHaveLength(4);
    expect(out.items[0].text.length).toBeLessThanOrEqual(40);
    expect(out.items[0].level).toBe(2); // 0~2로 클램프
  });

  it('제약이 없으면 원문을 보존한다', () => {
    const text = '가'.repeat(200);
    expect(clampEditResult({ text }, { type: 'heading' }, null).text).toBe(text);
  });
});

describe('AI 편집 API (mock 모드)', () => {
  let app;
  let user;
  let sid;
  let deckId;
  const email = `test-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`;
  let lastLink = null;

  const auth = () => ({ cookies: { ttalkak_sid: sid } });

  const baseDoc = () => ({
    version: 1,
    templateId: 'biz-report-navy',
    locale: 'ko',
    slides: [
      {
        layout: 'bullets-image-right',
        blocks: [
          { type: 'heading', text: '시장 환경 분석 결과와 향후 전망 정리' },
          {
            type: 'bullets',
            items: [
              { text: '국내 시장 규모 연 12% 성장', level: 0 },
              { text: '경쟁사 3사 점유율 합계 61%', level: 0 },
            ],
          },
          { type: 'image', alt: '성장 그래프', tags: ['growth', 'chart'], source: 'library' },
        ],
        notes: '',
      },
      {
        layout: 'bullets-full',
        blocks: [
          { type: 'heading', text: '추진 전략' },
          { type: 'bullets', items: [{ text: '채널 확대', level: 0 }] },
        ],
        notes: '',
      },
    ],
  });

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

  beforeEach(async () => {
    await app.prisma.deck.deleteMany({ where: { userId: user.id } });
    const deck = await app.prisma.deck.create({
      data: {
        userId: user.id,
        title: 'AI 테스트 덱',
        templateId: 'biz-report-navy',
        doc: baseDoc(),
        status: 'ready',
      },
    });
    deckId = deck.id;
  });

  afterAll(async () => {
    if (user) {
      await app.prisma.generationJob.deleteMany({ where: { userId: user.id } });
      await app.prisma.deck.deleteMany({ where: { userId: user.id } });
      await app.prisma.creditLedger.deleteMany({ where: { userId: user.id } });
      await app.prisma.user.delete({ where: { id: user.id } });
    }
    await app.close();
  });

  it('액션 목록과 단가를 제공한다', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/ai/actions' });
    expect(res.statusCode).toBe(200);
    const { actions, costs } = res.json().data;
    expect(actions.map((a) => a.id).sort()).toEqual(Object.keys(EDIT_ACTIONS).sort());
    expect(costs).toEqual({ editBlock: 1, regenerateSlide: 4 });
  });

  it('블록 수정은 1크레딧을 차감하고 결과 블록을 돌려준다', async () => {
    const before = await app.credits.getBalance(user.id);
    const res = await app.inject({
      method: 'POST',
      url: '/api/ai/edit-block',
      ...auth(),
      payload: { deckId, slideIndex: 0, blockIndex: 0, action: 'shorten' },
    });
    expect(res.statusCode).toBe(200);
    const { block, creditsCharged, balance } = res.json().data;
    expect(creditsCharged).toBe(EDIT_BLOCK_COST);
    expect(balance).toBe(before - 1);
    expect(block.type).toBe('heading');
    expect(block.text.length).toBeLessThanOrEqual(26); // 슬롯 제약까지 적용
    expect(await app.credits.getBalance(user.id)).toBe(before - 1);
  });

  it('불릿 블록도 수정할 수 있다', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/ai/edit-block',
      ...auth(),
      payload: { deckId, slideIndex: 0, blockIndex: 1, action: 'expand' },
    });
    expect(res.statusCode).toBe(200);
    const { block } = res.json().data;
    expect(block.type).toBe('bullets');
    expect(block.items).toHaveLength(2);
    expect(block.items[0].text.length).toBeLessThanOrEqual(40);
  });

  it('이미지 블록은 거부한다', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/ai/edit-block',
      ...auth(),
      payload: { deckId, slideIndex: 0, blockIndex: 2, action: 'shorten' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toContain('텍스트 블록');
  });

  it('없는 블록·잘못된 액션은 거부한다', async () => {
    const noBlock = await app.inject({
      method: 'POST',
      url: '/api/ai/edit-block',
      ...auth(),
      payload: { deckId, slideIndex: 0, blockIndex: 99, action: 'shorten' },
    });
    expect(noBlock.statusCode).toBe(400);

    const badAction = await app.inject({
      method: 'POST',
      url: '/api/ai/edit-block',
      ...auth(),
      payload: { deckId, slideIndex: 0, blockIndex: 0, action: 'translate' },
    });
    expect(badAction.statusCode).toBe(400);
    expect(badAction.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('슬라이드 재생성은 4크레딧을 차감하고 같은 레이아웃을 유지한다', async () => {
    const before = await app.credits.getBalance(user.id);
    const res = await app.inject({
      method: 'POST',
      url: `/api/decks/${deckId}/slides/0/regenerate`,
      ...auth(),
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    const { slide, creditsCharged, balance } = res.json().data;
    expect(creditsCharged).toBe(REGENERATE_SLIDE_COST);
    expect(balance).toBe(before - 4);
    expect(slide.layout).toBe('bullets-image-right');
    expect(slide.blocks.map((b) => b.type)).toEqual(['heading', 'bullets', 'image']);
    // 모든 슬롯이 실제 내용으로 채워져야 한다 (레이아웃만 덮어써 빈 블록이 생기던 버그 회귀 방지)
    expect(slide.blocks[0].text.length).toBeGreaterThan(0);
    expect(slide.blocks[1].items.length).toBeGreaterThan(0);
    expect(slide.blocks[1].items.every((i) => i.text.length > 0)).toBe(true);
    // 이미지 블록에 자산이 붙는다 (§7.2)
    expect(slide.blocks[2].assetId).toBeTruthy();
  });

  it('재생성은 다른 레이아웃에서도 슬롯을 빠짐없이 채운다', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/decks/${deckId}/slides/1/regenerate`, // bullets-full
      ...auth(),
      payload: { instruction: '더 구체적으로' },
    });
    expect(res.statusCode).toBe(200);
    const { slide } = res.json().data;
    expect(slide.layout).toBe('bullets-full');
    expect(slide.blocks.map((b) => b.type)).toEqual(['heading', 'bullets']);
    expect(slide.blocks[0].text.length).toBeGreaterThan(0);
    expect(slide.blocks[1].items.every((i) => i.text.length > 0)).toBe(true);
  });

  it('없는 슬라이드 번호는 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/decks/${deckId}/slides/99/regenerate`,
      ...auth(),
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it('잔액 부족 시 402이고 크레딧은 차감되지 않는다', async () => {
    const balance = await app.credits.getBalance(user.id);
    if (balance > 0) await app.credits.charge(user.id, balance, { reason: 'admin' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/ai/edit-block',
      ...auth(),
      payload: { deckId, slideIndex: 0, blockIndex: 0, action: 'shorten' },
    });
    expect(res.statusCode).toBe(402);
    expect(res.json().error.code).toBe('INSUFFICIENT_CREDITS');
    expect(await app.credits.getBalance(user.id)).toBe(0);

    await app.credits.grant(user.id, 200, { reason: 'admin' }); // 이후 테스트용 복구
  });

  it('남의 덱은 403, 비로그인은 401', async () => {
    const other = await app.prisma.user.create({
      data: { email: `other-ai-${Date.now()}@test.local`, authProvider: 'email' },
    });
    const otherDeck = await app.prisma.deck.create({
      data: {
        userId: other.id,
        title: '남의 덱',
        templateId: 'biz-report-navy',
        doc: baseDoc(),
        status: 'ready',
      },
    });

    const forbidden = await app.inject({
      method: 'POST',
      url: '/api/ai/edit-block',
      ...auth(),
      payload: { deckId: otherDeck.id, slideIndex: 0, blockIndex: 0, action: 'shorten' },
    });
    expect(forbidden.statusCode).toBe(403);

    const unauth = await app.inject({
      method: 'POST',
      url: '/api/ai/edit-block',
      payload: { deckId, slideIndex: 0, blockIndex: 0, action: 'shorten' },
    });
    expect(unauth.statusCode).toBe(401);

    await app.prisma.deck.delete({ where: { id: otherDeck.id } });
    await app.prisma.user.delete({ where: { id: other.id } });
  });

  it('사용 내역이 generation_jobs에 남는다 (원가 추적)', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/ai/edit-block',
      ...auth(),
      payload: { deckId, slideIndex: 1, blockIndex: 0, action: 'formal' },
    });
    const jobs = await app.prisma.generationJob.findMany({
      where: { userId: user.id, type: 'edit' },
    });
    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs[0].status).toBe('succeeded');
    expect(jobs[0].creditsCharged).toBe(EDIT_BLOCK_COST);
  });
});
