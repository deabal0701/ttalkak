import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { SAMPLE_SLIDES, PREVIEW_LAYOUTS, sampleSlide } from './fixtures.js';

// 픽스처는 렌더 랩·갤러리·위저드 프리뷰의 입력이다.
// 템플릿 정의와 어긋나면 빈 슬롯이 렌더되므로 정의를 기준으로 검증한다.
const templatePath = path.resolve(
  process.cwd(),
  '../templates/biz-report-navy/template.json'
);
const template = JSON.parse(fs.readFileSync(templatePath, 'utf8'));
const layoutIds = Object.keys(template.layouts);

describe('슬라이드 픽스처', () => {
  it('표준 레이아웃 전부에 샘플이 있다', () => {
    for (const id of layoutIds) {
      expect(SAMPLE_SLIDES[id], `${id} 샘플 누락`).toBeDefined();
    }
  });

  it('샘플의 블록 수·타입이 레이아웃 슬롯과 일치한다', () => {
    for (const id of layoutIds) {
      const sample = SAMPLE_SLIDES[id];
      const slots = template.layouts[id].slots;
      expect(sample.layout, `${id}: layout 필드 불일치`).toBe(id);
      expect(sample.blocks, `${id}: 블록 수 불일치`).toHaveLength(slots.length);
      slots.forEach((slot, i) => {
        expect(sample.blocks[i].type, `${id}: 슬롯 ${slot.name} 타입 불일치`).toBe(slot.type);
      });
    }
  });

  it('샘플이 슬롯 제약(글자수·항목 수)을 지킨다', () => {
    for (const id of layoutIds) {
      const { slots, constraints = {} } = template.layouts[id];
      SAMPLE_SLIDES[id].blocks.forEach((block, i) => {
        const rule = constraints[slots[i].name];
        if (!rule) return;
        if (rule.maxChars && block.text) {
          expect(block.text.length, `${id}.${slots[i].name} 글자수 초과`).toBeLessThanOrEqual(
            rule.maxChars
          );
        }
        if (rule.maxItems && block.items) {
          expect(block.items.length, `${id}.${slots[i].name} 항목 수 초과`).toBeLessThanOrEqual(
            rule.maxItems
          );
        }
        if (rule.maxCharsPerItem && block.items) {
          for (const item of block.items) {
            expect(item.text.length, `${id}.${slots[i].name} 항목 글자수 초과`).toBeLessThanOrEqual(
              rule.maxCharsPerItem
            );
          }
        }
      });
    }
  });

  it('프리뷰 레이아웃 3종은 전부 샘플이 있다', () => {
    expect(PREVIEW_LAYOUTS).toHaveLength(3);
    for (const id of PREVIEW_LAYOUTS) {
      expect(SAMPLE_SLIDES[id]).toBeDefined();
    }
  });

  it('알 수 없는 레이아웃은 표지로 폴백한다', () => {
    expect(sampleSlide('no-such-layout')).toBe(SAMPLE_SLIDES['title-cover']);
  });
});
