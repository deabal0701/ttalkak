import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { loadConfig } from '../src/config/index.js';
import { buildApp } from '../src/app.js';
import { loadTemplateRegistry } from '../src/templates/registry.js';
import {
  buildDeckOutputSchema,
  deckResponseSchema,
  normalizeDeck,
  describeLayouts,
} from '../src/generation/schema.js';
import { createSlideExtractor } from '../src/generation/outline.js';
import { mockDeck, mockOutline } from '../src/generation/mock.js';
import { creditCostFor } from '../src/services/generation.js';

const registry = loadTemplateRegistry();
const template = registry.get('biz-report-navy');

describe('동적 출력 스키마 합성 (§6.3)', () => {
  const schema = buildDeckOutputSchema(template);

  it('layout을 템플릿 구현 레이아웃 enum으로 제한한다', () => {
    const layoutEnum = schema.properties.slides.items.properties.layout.enum;
    expect(layoutEnum).toEqual(Object.keys(template.layouts));
    expect(layoutEnum).not.toContain('my-custom-layout');
  });

  it('구조화 출력이 지원하지 않는 제약(maxLength/maxItems)을 스키마에 넣지 않는다', () => {
    const json = JSON.stringify(schema);
    expect(json).not.toMatch(/"maxLength"|"maxItems"|"minimum"|"maxProperties"/);
  });

  it('모든 객체에 additionalProperties:false가 있다 (구조화 출력 요구사항)', () => {
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      if (node.type === 'object') expect(node.additionalProperties).toBe(false);
      Object.values(node).forEach((v) => (Array.isArray(v) ? v.forEach(walk) : walk(v)));
    };
    walk(schema);
  });

  it('레이아웃 설명에 슬롯 제약이 사람이 읽는 형태로 들어간다', () => {
    const text = describeLayouts(template);
    expect(text).toContain('title-cover');
    expect(text).toContain('최대 30자');
    expect(text).toContain('최대 4개 항목');
  });
});

describe('덱 정규화·리페어', () => {
  it('구조화 출력의 복구 가능한 하위 필드 누락은 덱 전체를 폐기하지 않는다', () => {
    const parsed = deckResponseSchema.parse({
      slides: [
        {
          layout: 'bullets-image-right',
          blocks: [
            { type: 'heading', text: 'AI 도입 우선순위' },
            { type: 'bullets', items: [{ text: '반복 문서 자동화' }] },
            { type: 'image', alt: '업무 자동화 이미지' },
          ],
          notes: '우선 적용 영역을 설명한다.',
        },
      ],
    });

    const { slides } = normalizeDeck(parsed, template);
    expect(slides[0].blocks[1].items).toEqual([{ text: '반복 문서 자동화', level: 0 }]);
    expect(slides[0].blocks[2].tags).toEqual([]);
  });

  it('블록 type과 슬라이드 필드 누락도 템플릿 슬롯 기준으로 복구한다', () => {
    const parsed = deckResponseSchema.parse({
      slides: [
        {
          blocks: [{ text: '타입이 누락된 응답' }],
        },
      ],
    });

    const { slides, repairs } = normalizeDeck(parsed, template);
    expect(slides[0].layout).toBe('bullets-full');
    expect(slides[0].blocks.map((block) => block.type)).toEqual(['heading', 'bullets']);
    expect(repairs.some((repair) => repair.includes('알 수 없는 레이아웃'))).toBe(true);
  });

  it('mock 덱은 리페어 없이 통과한다', () => {
    const outline = mockOutline({ topic: '2027 신제품 출시 전략', slideCount: 12 });
    const deck = mockDeck({ outline, template, topic: '2027 신제품 출시 전략' });
    const { slides, repairs } = normalizeDeck(deck, template);
    expect(slides).toHaveLength(12);
    expect(repairs).toEqual([]);
  });

  it('알 수 없는 레이아웃을 폴백으로 교체한다', () => {
    const { slides, repairs } = normalizeDeck(
      { slides: [{ layout: 'nope', blocks: [], notes: '' }] },
      template
    );
    expect(slides[0].layout).toBe('bullets-full');
    expect(repairs.some((r) => r.includes('알 수 없는 레이아웃'))).toBe(true);
  });

  it('글자수·항목수 초과를 절삭한다', () => {
    const { slides, repairs } = normalizeDeck(
      {
        slides: [
          {
            layout: 'bullets-image-right', // heading ≤26자, bullets ≤4개·≤40자
            blocks: [
              { type: 'heading', text: '가'.repeat(80) },
              {
                type: 'bullets',
                items: Array.from({ length: 9 }, () => ({ text: '나'.repeat(90), level: 0 })),
              },
              { type: 'image', alt: '이미지', tags: ['Growth', 'CHART'] },
            ],
            notes: '',
          },
        ],
      },
      template
    );
    const [heading, bullets, image] = slides[0].blocks;
    expect(heading.text.length).toBeLessThanOrEqual(26);
    expect(bullets.items).toHaveLength(4);
    expect(bullets.items[0].text.length).toBeLessThanOrEqual(40);
    expect(image.tags).toEqual(['growth', 'chart']); // 소문자 정규화
    expect(image.source).toBe('library');
    expect(repairs.length).toBeGreaterThan(0);
  });

  it('블록 누락·타입 불일치를 슬롯 기준으로 채운다', () => {
    const { slides, repairs } = normalizeDeck(
      { slides: [{ layout: 'title-cover', blocks: [{ type: 'bullets', items: [] }], notes: '' }] },
      template
    );
    expect(slides[0].blocks.map((b) => b.type)).toEqual(['heading', 'subheading']);
    expect(repairs.some((r) => r.includes('타입 불일치'))).toBe(true);
    expect(repairs.some((r) => r.includes('블록 누락'))).toBe(true);
  });

  it('전 템플릿에서 mock 덱이 슬롯 정합을 지킨다', () => {
    const outline = mockOutline({ topic: '테스트 주제', slideCount: 8 });
    for (const summary of registry.list()) {
      const tpl = registry.get(summary.id);
      const deck = mockDeck({ outline, template: tpl, topic: '테스트 주제' });
      const { repairs } = normalizeDeck(deck, tpl);
      expect(repairs, `${summary.id} 리페어 발생`).toEqual([]);
    }
  });
});

describe('아웃라인 스트리밍 추출기', () => {
  it('청크가 쪼개져 도착해도 완성된 슬라이드만 순서대로 방출한다', () => {
    const extract = createSlideExtractor();
    const full = JSON.stringify({
      slides: [
        { title: '표지', summary: '주제 소개' },
        { title: '현황', summary: '시장 분석' },
      ],
    });
    const emitted = [];
    for (let i = 0; i < full.length; i += 7) {
      emitted.push(...extract(full.slice(i, i + 7)));
    }
    expect(emitted.map((s) => s.title)).toEqual(['표지', '현황']);
  });

  it('문자열 안의 중괄호에 속지 않는다', () => {
    const extract = createSlideExtractor();
    const emitted = extract(
      JSON.stringify({ slides: [{ title: '중괄호 { 포함 }', summary: '이스케이프 "따옴표"' }] })
    );
    expect(emitted).toHaveLength(1);
    expect(emitted[0].title).toBe('중괄호 { 포함 }');
  });
});

describe('크레딧 단가', () => {
  it('기본 40, 고품질 60 (1.5배)', () => {
    expect(creditCostFor({ highQuality: false })).toBe(40);
    expect(creditCostFor({ highQuality: true })).toBe(60);
  });
});

describe('생성 API (mock 모드 E2E)', () => {
  let app;
  let user;
  let sid;

  const env = { ...process.env, NODE_ENV: 'test', QUEUE_MODE: 'inline', AI_MODE: 'mock' };
  const email = `test-gen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`;
  let lastLink = null;

  beforeAll(async () => {
    app = await buildApp(loadConfig(env), {
      mailer: { async sendMagicLink(_to, link) { lastLink = link; } },
    });
    await app.inject({ method: 'POST', url: '/api/auth/magic-link', payload: { email } });
    const token = new URL(lastLink).searchParams.get('token');
    const verify = await app.inject({ method: 'POST', url: '/api/auth/verify', payload: { token } });
    const cookie = [].concat(verify.headers['set-cookie']).find((c) => c.startsWith('ttalkak_sid='));
    sid = decodeURIComponent(cookie.split(';')[0].split('=').slice(1).join('='));
    user = await app.prisma.user.findUnique({ where: { email } });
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

  it('POST /api/outlines — 비회원도 SSE로 아웃라인을 받는다', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/outlines',
      payload: { topic: '2027년 신제품 출시 전략 보고', slideCount: 8 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    const events = res.body
      .split('\n\n')
      .filter((l) => l.startsWith('data: '))
      .map((l) => JSON.parse(l.slice(6)));
    expect(events.filter((e) => e.type === 'slide')).toHaveLength(8);
    const done = events.find((e) => e.type === 'done');
    expect(done.outline.slides[0].title).toContain('2027');
  });

  it('생성 잡 등록 → 크레딧 40 선차감 → 완료 시 덱 ready', async () => {
    const before = await app.credits.getBalance(user.id);

    const outlineRes = await app.inject({
      method: 'POST',
      url: '/api/outlines',
      payload: { topic: '테스트 발표 자료', slideCount: 6 },
      cookies: { ttalkak_sid: sid },
    });
    const outline = outlineRes.body
      .split('\n\n')
      .filter((l) => l.startsWith('data: '))
      .map((l) => JSON.parse(l.slice(6)))
      .find((e) => e.type === 'done').outline;

    const res = await app.inject({
      method: 'POST',
      url: '/api/generations',
      cookies: { ttalkak_sid: sid },
      payload: { topic: '테스트 발표 자료', templateId: 'biz-report-navy', outline },
    });
    expect(res.statusCode).toBe(202);
    const { jobId, deckId, creditsCharged } = res.json().data;
    expect(creditsCharged).toBe(40);
    expect(await app.credits.getBalance(user.id)).toBe(before - 40);

    // inline 큐는 즉시 실행 — 완료까지 폴링
    let job;
    for (let i = 0; i < 50; i++) {
      const status = await app.inject({
        method: 'GET',
        url: `/api/generations/${jobId}`,
        cookies: { ttalkak_sid: sid },
      });
      job = status.json().data;
      if (job.status === 'succeeded' || job.status === 'failed') break;
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(job.status).toBe('succeeded');

    const deckRes = await app.inject({
      method: 'GET',
      url: `/api/decks/${deckId}`,
      cookies: { ttalkak_sid: sid },
    });
    const deck = deckRes.json().data;
    expect(deck.status).toBe('ready');
    expect(deck.doc.slides).toHaveLength(6);
    expect(deck.doc.templateId).toBe('biz-report-navy');
    expect(deck.doc.slides[0].layout).toBe('title-cover');
  }, 20000);

  it('잔액 부족 시 402, 덱이 남지 않는다', async () => {
    const balance = await app.credits.getBalance(user.id);
    if (balance > 0) {
      await app.credits.charge(user.id, balance, { reason: 'admin' });
    }
    const decksBefore = await app.prisma.deck.count({ where: { userId: user.id } });

    const res = await app.inject({
      method: 'POST',
      url: '/api/generations',
      cookies: { ttalkak_sid: sid },
      payload: {
        topic: '잔액 부족 테스트',
        templateId: 'biz-report-navy',
        outline: { slides: [{ title: '표지', summary: '' }] },
      },
    });
    expect(res.statusCode).toBe(402);
    expect(res.json().error.code).toBe('INSUFFICIENT_CREDITS');
    expect(await app.prisma.deck.count({ where: { userId: user.id } })).toBe(decksBefore);
  });

  it('없는 템플릿은 404, 로그인 없이 생성 요청은 401', async () => {
    const notFound = await app.inject({
      method: 'POST',
      url: '/api/generations',
      cookies: { ttalkak_sid: sid },
      payload: {
        topic: '템플릿 없음',
        templateId: 'no-such-template',
        outline: { slides: [{ title: '표지', summary: '' }] },
      },
    });
    expect(notFound.statusCode).toBe(404);

    const unauth = await app.inject({
      method: 'POST',
      url: '/api/generations',
      payload: {
        topic: '비로그인',
        templateId: 'biz-report-navy',
        outline: { slides: [{ title: '표지', summary: '' }] },
      },
    });
    expect(unauth.statusCode).toBe(401);
  });
});
