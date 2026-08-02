import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { loadTemplateRegistry } from '../src/templates/registry.js';
import { templateSchema, STANDARD_LAYOUT_IDS } from '../src/templates/schema.js';
import { loadConfig } from '../src/config/index.js';
import { buildApp } from '../src/app.js';

describe('템플릿 레지스트리', () => {
  const registry = loadTemplateRegistry();

  // 템플릿은 계속 늘어난다(장기 100종) — 출시 기준 10종을 하한으로 본다
  it('출시 기준 10종 이상이 전부 로드·검증된다', () => {
    expect(registry.size).toBeGreaterThanOrEqual(10);
    expect(registry.has('biz-report-navy')).toBe(true);
  });

  it('전 템플릿의 레이아웃 ID가 표준 14종의 부분집합이고 10종 이상 구현', () => {
    for (const summary of registry.list()) {
      expect(summary.layoutIds.length).toBeGreaterThanOrEqual(10);
      for (const layoutId of summary.layoutIds) {
        expect(STANDARD_LAYOUT_IDS).toContain(layoutId);
      }
    }
  });

  it('biz-report-navy accent는 브랜드 Indigo(#3E63DD)와 일치 (디자인시스템 §3.1 근거)', () => {
    expect(registry.get('biz-report-navy').tokens.colors.accent).toBe('#3E63DD');
  });

  it('카테고리 필터가 동작한다', () => {
    const reports = registry.list({ category: '보고서' });
    expect(reports.length).toBe(2);
    expect(reports.every((t) => t.category === '보고서')).toBe(true);
  });

  it('없는 템플릿은 TEMPLATE_NOT_FOUND', () => {
    expect(() => registry.get('no-such')).toThrow(
      expect.objectContaining({ code: 'TEMPLATE_NOT_FOUND' })
    );
  });
});

describe('템플릿 스키마 검증', () => {
  const valid = loadTemplateRegistry().get('biz-report-navy');

  it('box 없는 슬롯을 거부한다', () => {
    const broken = structuredClone(valid);
    delete broken.layouts['title-cover'].boxes.heading;
    expect(templateSchema.safeParse(broken).success).toBe(false);
  });

  it('표준 세트 밖 레이아웃 ID를 거부한다', () => {
    const broken = structuredClone(valid);
    broken.layouts['my-custom-layout'] = broken.layouts['title-cover'];
    expect(templateSchema.safeParse(broken).success).toBe(false);
  });

  it('10종 미만 구현을 거부한다', () => {
    const broken = structuredClone(valid);
    broken.layouts = { 'title-cover': broken.layouts['title-cover'] };
    expect(templateSchema.safeParse(broken).success).toBe(false);
  });

  it('잘못된 색상 형식을 거부한다', () => {
    const broken = structuredClone(valid);
    broken.tokens.colors.accent = 'blue';
    expect(templateSchema.safeParse(broken).success).toBe(false);
  });
});

describe('템플릿 API', () => {
  let app;
  beforeAll(async () => {
    app = await buildApp(
      loadConfig({ ...process.env, NODE_ENV: 'test', QUEUE_MODE: 'inline' })
    );
  });
  afterAll(async () => {
    await app.close();
  });

  it('GET /api/templates — 10건 이상 + 카테고리 목록 + 캐시 헤더', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/templates' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toContain('max-age');
    const { data } = res.json();
    expect(data.templates.length).toBeGreaterThanOrEqual(10);
    expect(data.categories).toContain('보고서');
  });

  it('GET /api/templates?category=IR — 필터', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/templates?category=IR' });
    expect(res.json().data.templates).toHaveLength(2);
  });

  it('GET /api/templates/:id — 전체 정의(layouts 포함)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/templates/biz-report-navy' });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.layouts['bullets-image-right'].slots).toHaveLength(3);
  });

  it('없는 ID는 404 TEMPLATE_NOT_FOUND', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/templates/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('TEMPLATE_NOT_FOUND');
  });
});
