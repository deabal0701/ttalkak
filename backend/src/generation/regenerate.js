import { MODELS } from '../lib/claude.js';
import { deckResponseSchema, normalizeDeck, blockJsonSchemaForSlots } from './schema.js';
import { COMPOSE_SYSTEM_COMMON } from './prompts.js';
import { fillSlot } from './mock.js';

// 슬라이드 1장 재생성 (설계서 §8.2) — Sonnet, 전후 슬라이드를 문맥으로 준다. 4크레딧.

function slideSummary(slide) {
  if (!slide) return null;
  const texts = slide.blocks
    .map((b) => (b.type === 'bullets' ? b.items.map((i) => i.text).join(' / ') : b.text))
    .filter(Boolean);
  return texts.join(' | ').slice(0, 200);
}

export function createSlideRegenerator({ claude, logger }) {
  /**
   * @param {object} input { doc, slideIndex, template, topic, instruction }
   * @returns {{ slide, usage }}
   */
  return async function regenerateSlide({ doc, slideIndex, template, topic, instruction }) {
    const target = doc.slides[slideIndex];
    const layout = template.layouts[target.layout];

    if (claude.mode === 'mock') {
      // 대상 레이아웃의 슬롯을 직접 채운다.
      // (mockDeck으로 만들고 layout만 덮어쓰면 슬롯이 어긋나 빈 블록이 생긴다 — 실제로 겪은 버그)
      const heading = target.blocks.find((b) => b.type === 'heading')?.text ?? topic;
      const ctx = {
        heading,
        subheading: instruction ?? '재생성된 슬라이드',
        summary: instruction ?? `${heading}에 대한 내용을 다시 정리했습니다.`,
      };
      const slide = {
        layout: target.layout,
        blocks: layout.slots.map((slot) => fillSlot(slot, layout.constraints?.[slot.name], ctx)),
        notes: target.notes ?? '',
      };
      const { slides } = normalizeDeck({ slides: [slide] }, template);
      return { slide: slides[0], usage: { input: 0, output: 0 } };
    }

    const schema = {
      type: 'object',
      properties: {
        slides: {
          type: 'array',
          description: '재생성한 슬라이드 1장',
          items: {
            type: 'object',
            properties: {
              layout: { type: 'string', enum: [target.layout] },
              blocks: { type: 'array', items: { anyOf: blockJsonSchemaForSlots(layout.slots) } },
              notes: { type: 'string' },
            },
            required: ['layout', 'blocks', 'notes'],
            additionalProperties: false,
          },
        },
      },
      required: ['slides'],
      additionalProperties: false,
    };

    const constraints = Object.entries(layout.constraints ?? {})
      .map(([name, rule]) => {
        const parts = [];
        if (rule.maxChars) parts.push(`최대 ${rule.maxChars}자`);
        if (rule.maxItems) parts.push(`최대 ${rule.maxItems}개`);
        if (rule.maxCharsPerItem) parts.push(`항목당 최대 ${rule.maxCharsPerItem}자`);
        return `- ${name}: ${parts.join(', ')}`;
      })
      .join('\n');

    const user = [
      `발표 주제: ${topic}`,
      `레이아웃: ${target.layout} (슬롯 순서: ${layout.slots.map((s) => s.name).join(' → ')})`,
      constraints ? `슬롯 제약:\n${constraints}` : '',
      '',
      `이전 슬라이드: ${slideSummary(doc.slides[slideIndex - 1]) ?? '(없음)'}`,
      `현재 슬라이드(교체 대상): ${slideSummary(target)}`,
      `다음 슬라이드: ${slideSummary(doc.slides[slideIndex + 1]) ?? '(없음)'}`,
      '',
      instruction
        ? `추가 요청: ${instruction}`
        : '현재 슬라이드를 같은 주제로 더 완성도 있게 다시 작성하라. 앞뒤 슬라이드와 내용이 겹치지 않게 하라.',
    ]
      .filter(Boolean)
      .join('\n');

    const { data, usage } = await claude.generate({
      model: MODELS.compose,
      system: [
        { type: 'text', text: COMPOSE_SYSTEM_COMMON },
        { type: 'text', text: `## 템플릿 지침\n${template.promptHints}` },
      ],
      user,
      schema,
      maxTokens: 4000,
    });

    const parsed = deckResponseSchema.safeParse(data);
    if (!parsed.success) {
      logger.warn({ issues: parsed.error.issues }, '슬라이드 재생성 응답 검증 실패');
      throw new Error('재생성 결과 형식이 올바르지 않습니다');
    }
    const { slides } = normalizeDeck({ slides: [parsed.data.slides[0]] }, template);
    return { slide: slides[0], usage };
  };
}
