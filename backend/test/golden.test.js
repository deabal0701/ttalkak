import 'dotenv/config';
import { describe, it, expect, beforeAll } from 'vitest';
import { loadTemplateRegistry } from '../src/templates/registry.js';
import { mockOutline, mockDeck } from '../src/generation/mock.js';
import { buildDeckOutputSchema, normalizeDeck } from '../src/generation/schema.js';

// 골든 테스트 (설계서 §6.6) — 대표 주제 5개 × 출시 템플릿 전체.
// ① 스키마 검증 ② 휴리스틱 채점(불릿 길이·슬라이드 수·언어) 를 자동화한다.
// 렌더 스냅샷 비교는 E2E 스모크(src/scripts/e2e-smoke.js)의 렌더 확인으로 갈음한다.
//
// 목적: 템플릿을 추가하거나 프롬프트를 바꿨을 때 **어느 조합이 깨지는지** CI가 알려주는 것.
// mock 생성기를 쓰므로 실 키 없이 돌고 결정적이다.

/** 대표 주제 고정 세트 (§6.6) — 용도 커버리지 기준 */
const TOPICS = [
  { topic: '2027년 신제품 출시 전략 보고', slideCount: 12 },
  { topic: '스마트 물류 플랫폼 사업 제안', slideCount: 16 },
  { topic: '시리즈 A 투자 유치 IR', slideCount: 12 },
  { topic: '신입 개발자 온보딩 교육 자료', slideCount: 8 },
  { topic: '3분기 마케팅 성과 및 개선 방향', slideCount: 20 },
];

/** 한글이 한 글자라도 있는지 — 한국어 산출물 확인 */
const hasKorean = (text) => /[가-힣]/.test(text);

/** 블록에서 사람이 읽는 텍스트만 모은다 */
function textsOf(block) {
  const out = [];
  if (typeof block.text === 'string') out.push(block.text);
  if (Array.isArray(block.items)) out.push(...block.items.map((i) => (typeof i === 'string' ? i : i?.text ?? '')));
  if (typeof block.caption === 'string') out.push(block.caption);
  return out.filter(Boolean);
}

describe('골든 테스트 (§6.6)', () => {
  let registry;
  let templates;

  beforeAll(() => {
    registry = loadTemplateRegistry();
    templates = registry.listAll().map((t) => t.id);
  });

  it('출시 템플릿이 10종 이상 로드된다 (§6.7)', () => {
    expect(templates.length).toBeGreaterThanOrEqual(10);
  });

  it('대표 주제 × 전 템플릿 조합이 스키마와 휴리스틱을 통과한다', () => {
    const failures = [];
    let combos = 0;

    for (const id of templates) {
      const template = registry.get(id);
      const layoutIds = Object.keys(template.layouts);
      const schema = buildDeckOutputSchema(template);

      for (const { topic, slideCount } of TOPICS) {
        combos += 1;
        const label = `${id} × "${topic}"`;
        const outline = mockOutline({ topic, slideCount });
        const raw = mockDeck({ outline, template, topic });
        const { slides } = normalizeDeck(raw, template);

        const fail = (reason) => failures.push(`${label}: ${reason}`);

        // ① 스키마 — 동적 출력 스키마의 layout enum·슬롯 계약을 지키는가
        if (!schema.properties.slides) fail('출력 스키마 생성 실패');
        if (slides.length !== outline.slides.length) {
          fail(`슬라이드 수 불일치 ${slides.length} ≠ ${outline.slides.length}`);
        }

        for (const [i, slide] of slides.entries()) {
          const at = `슬라이드 ${i + 1}`;
          if (!layoutIds.includes(slide.layout)) {
            fail(`${at}: 없는 레이아웃 ${slide.layout}`);
            continue;
          }
          const layout = template.layouts[slide.layout];

          // 슬롯 순서·개수가 곧 blocks 계약이다 (§6.2)
          if (slide.blocks.length !== layout.slots.length) {
            fail(`${at}: 블록 수 ${slide.blocks.length} ≠ 슬롯 ${layout.slots.length}`);
            continue;
          }
          for (const [j, slot] of layout.slots.entries()) {
            if (slide.blocks[j].type !== slot.type) {
              fail(`${at}: 슬롯 ${j} 타입 ${slide.blocks[j].type} ≠ ${slot.type}`);
            }
          }

          // ② 휴리스틱 — 빈 블록·글자수 초과·언어
          for (const block of slide.blocks) {
            if (block.type === 'image' || block.type === 'icon') continue;
            const texts = textsOf(block);
            if (texts.length === 0) {
              fail(`${at}: ${block.type} 블록이 비어 있음`);
              continue;
            }
            const constraint = layout.constraints?.[block.slot] ?? {};
            for (const text of texts) {
              if (constraint.maxChars && text.length > constraint.maxChars) {
                fail(`${at}: "${text.slice(0, 15)}…" ${text.length}자 > 상한 ${constraint.maxChars}`);
              }
            }
            if (!texts.some(hasKorean)) fail(`${at}: 한국어가 아닌 ${block.type} 블록`);
          }

          if (typeof slide.notes !== 'string') fail(`${at}: 발표자 노트 누락`);
        }

        // 첫 장은 표지, 마지막은 마무리 (§8.3 레이아웃 선택 규칙)
        if (slides[0]?.layout !== 'title-cover') fail(`첫 슬라이드가 title-cover가 아님(${slides[0]?.layout})`);
        if (slides.at(-1)?.layout !== 'closing') fail(`마지막이 closing이 아님(${slides.at(-1)?.layout})`);
      }
    }

    // 실패는 전부 모아서 보고한다 — 어느 조합이 깨졌는지 한 번에 보이게
    expect(combos).toBeGreaterThanOrEqual(50);
    expect(failures, `골든 실패 ${failures.length}건:\n  - ${failures.slice(0, 25).join('\n  - ')}`).toEqual([]);
  }, 60000);

  it('이미지 블록에는 검색 가능한 영문 태그가 붙는다 (§7.2 자산 매칭 재료)', () => {
    const problems = [];
    for (const id of registry.listAll().map((t) => t.id)) {
      const template = registry.get(id);
      const outline = mockOutline({ topic: '자산 매칭 점검', slideCount: 12 });
      const { slides } = normalizeDeck(mockDeck({ outline, template, topic: '자산 매칭 점검' }), template);

      for (const slide of slides) {
        for (const block of slide.blocks) {
          if (block.type !== 'image') continue;
          const tags = block.tags ?? [];
          if (tags.length === 0) problems.push(`${id}/${slide.layout}: 태그 없음`);
          if (tags.some((t) => /[가-힣]/.test(t))) problems.push(`${id}/${slide.layout}: 한국어 태그 ${tags}`);
          if (typeof block.alt !== 'string' || !block.alt) problems.push(`${id}/${slide.layout}: alt 없음`);
        }
      }
    }
    expect(problems, problems.slice(0, 10).join('\n')).toEqual([]);
  }, 30000);
});
