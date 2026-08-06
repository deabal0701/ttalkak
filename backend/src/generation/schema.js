import { z } from 'zod';

// 동적 출력 스키마 합성 (설계서 §6.3) — 템플릿 정의 → LLM 구조화 출력 JSON Schema + zod 검증기.
//
// 중요(2026-08-01 확인): Claude 구조화 출력은 maxLength/maxItems/minimum 같은 제약을 지원하지 않는다.
// enum·required·additionalProperties:false 만 하드 제약으로 걸 수 있다. 따라서 글자수·항목수 제약은
//   ① description에 명시해 모델이 지키도록 유도
//   ② 응답 후 zod로 검증하고 초과분은 리페어(절삭)
// 두 층으로 강제한다. layout enum은 스키마 차원에서 차단되므로 없는 레이아웃 생성은 불가능하다.

const BLOCK_TEXT_TYPES = ['heading', 'subheading', 'paragraph', 'divider-title'];

/** 슬롯 제약을 사람이 읽는 한 줄로 — 프롬프트·description에 삽입 */
function describeConstraint(slot, rule) {
  if (!rule) return `${slot.name} (${slot.type})`;
  const parts = [];
  if (rule.maxChars) parts.push(`최대 ${rule.maxChars}자`);
  if (rule.maxItems) parts.push(`최대 ${rule.maxItems}개 항목`);
  if (rule.maxCharsPerItem) parts.push(`항목당 최대 ${rule.maxCharsPerItem}자`);
  if (rule.maxCiteChars) parts.push(`출처 최대 ${rule.maxCiteChars}자`);
  return `${slot.name} (${slot.type})${parts.length ? ` — ${parts.join(', ')}` : ''}`;
}

/** 레이아웃별 슬롯 구성을 프롬프트용 텍스트로 (모델이 슬롯 순서·제약을 알아야 한다) */
export function describeLayouts(template) {
  return Object.entries(template.layouts)
    .map(([id, layout]) => {
      const slots = layout.slots
        .map((slot) => describeConstraint(slot, layout.constraints?.[slot.name]))
        .join(' / ');
      return `- ${id}: ${slots}`;
    })
    .join('\n');
}

function blockJsonSchema(type) {
  if (BLOCK_TEXT_TYPES.includes(type)) {
    return {
      type: 'object',
      properties: {
        type: { type: 'string', enum: [type] },
        text: { type: 'string', description: '슬롯 제약 길이를 넘지 않는 한국어 텍스트' },
      },
      required: ['type', 'text'],
      additionalProperties: false,
    };
  }
  if (type === 'bullets') {
    return {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['bullets'] },
        items: {
          type: 'array',
          description: '개조식 항목. 슬롯 제약의 개수·글자수를 넘지 않을 것',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              level: { type: 'integer', enum: [0, 1, 2] },
            },
            required: ['text', 'level'],
            additionalProperties: false,
          },
        },
      },
      required: ['type', 'items'],
      additionalProperties: false,
    };
  }
  if (type === 'image' || type === 'icon') {
    return {
      type: 'object',
      properties: {
        type: { type: 'string', enum: [type] },
        alt: { type: 'string', description: '이미지 설명(한국어, 접근성 대체 텍스트)' },
        tags: {
          type: 'array',
          description: '자산 라이브러리 검색용 영문 소문자 키워드 2~4개 (예: growth, chart, business)',
          items: { type: 'string' },
        },
      },
      required: ['type', 'alt', 'tags'],
      additionalProperties: false,
    };
  }
  if (type === 'quote') {
    return {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['quote'] },
        text: { type: 'string' },
        cite: { type: 'string', description: '인용 출처. 없으면 빈 문자열' },
      },
      required: ['type', 'text', 'cite'],
      additionalProperties: false,
    };
  }
  throw new Error(`알 수 없는 블록 타입: ${type}`);
}

/** 슬롯 목록 → 그 슬롯들이 쓰는 블록 타입의 스키마 배열 (anyOf 재료) */
export function blockJsonSchemaForSlots(slots) {
  return [...new Set(slots.map((s) => s.type))].map(blockJsonSchema);
}

/**
 * 템플릿 정의 → 덱 생성용 JSON Schema (설계서 §6.3 ②)
 * layout은 enum으로 제한되고, blocks는 anyOf(구현 레이아웃들의 블록 시퀀스)로 제약된다.
 */
export function buildDeckOutputSchema(template) {
  const layoutIds = Object.keys(template.layouts);
  const blockUnion = blockJsonSchemaForSlots(
    Object.values(template.layouts).flatMap((l) => l.slots)
  );

  return {
    type: 'object',
    properties: {
      slides: {
        type: 'array',
        description: '슬라이드 배열. 각 슬라이드의 blocks는 layout이 정의한 슬롯 순서와 정확히 일치해야 한다.',
        items: {
          type: 'object',
          properties: {
            layout: { type: 'string', enum: layoutIds },
            blocks: { type: 'array', items: { anyOf: blockUnion } },
            notes: { type: 'string', description: '발표자 노트 1~2문장. 없으면 빈 문자열' },
          },
          required: ['layout', 'blocks', 'notes'],
          additionalProperties: false,
        },
      },
    },
    required: ['slides'],
    additionalProperties: false,
  };
}

/** 아웃라인 생성용 JSON Schema */
export function buildOutlineSchema() {
  return {
    type: 'object',
    properties: {
      slides: {
        type: 'array',
        description: '슬라이드 목차',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: '슬라이드 제목 (한국어, 26자 이내)' },
            summary: { type: 'string', description: '해당 슬라이드에서 다룰 내용 한 줄 요약' },
          },
          required: ['title', 'summary'],
          additionalProperties: false,
        },
      },
    },
    required: ['slides'],
    additionalProperties: false,
  };
}

// ---- 응답 검증·리페어 (스키마가 막지 못하는 길이 제약을 여기서 강제) ----

// OpenAI 구조화 출력은 strict:false다. 따라서 모델이 불릿 level이나 이미지 tags처럼
// 복구 가능한 하위 필드를 간헐적으로 생략할 수 있다. 여기서 블록 전체를 엄격 검증하면
// normalizeDeck의 리페어 단계에 도달하기도 전에 덱 전체가 폐기된다.
// 외부 입력의 안전한 골격(객체)만 확인하고, type을 포함한 슬롯별 필드 검증·기본값·절삭은
// 아래 normalizeDeck에서 템플릿 정의를 기준으로 수행한다. type이 없는 블록도 해당 슬롯의
// 빈 블록으로 복구할 수 있으므로 덱 전체 실패 사유로 삼지 않는다.
const blockSchema = z.record(z.string(), z.unknown());

export const deckResponseSchema = z.object({
  slides: z
    .array(
      z.object({
        layout: z.string().catch(''),
        blocks: z.array(blockSchema).catch([]),
        notes: z.string().catch(''),
      })
    )
    .min(1),
});

export const outlineResponseSchema = z.object({
  slides: z
    .array(z.object({ title: z.string().min(1), summary: z.string().default('') }))
    .min(1),
});

function clamp(text, max) {
  const value = typeof text === 'string' ? text : '';
  if (!max || value.length <= max) return value;
  return `${value.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

/**
 * LLM 응답을 템플릿 슬롯에 맞춰 정규화한다 (설계서 §5 "슬롯 순서대로 채운다").
 * - 알 수 없는 레이아웃 → 폴백
 * - 블록 수/타입 불일치 → 슬롯 기준으로 맞춤(부족분은 빈 블록, 초과분은 절삭)
 * - 길이 제약 초과 → 절삭
 * 반환: { slides, repairs } — repairs는 품질 로깅용
 */
export function normalizeDeck(raw, template) {
  const repairs = [];
  const layoutIds = Object.keys(template.layouts);
  const fallbackLayout = layoutIds.includes('bullets-full') ? 'bullets-full' : layoutIds[0];

  const slides = raw.slides.map((slide, si) => {
    let layoutId = slide.layout;
    if (!template.layouts[layoutId]) {
      repairs.push(`slide[${si}]: 알 수 없는 레이아웃 ${layoutId} → ${fallbackLayout}`);
      layoutId = fallbackLayout;
    }
    const layout = template.layouts[layoutId];
    const constraints = layout.constraints ?? {};

    const blocks = layout.slots.map((slot, bi) => {
      const rule = constraints[slot.name];
      const candidate = slide.blocks[bi];
      const matched = candidate?.type === slot.type ? candidate : null;
      if (!matched && candidate) {
        repairs.push(`slide[${si}].${slot.name}: 타입 불일치(${candidate.type}→${slot.type})`);
      } else if (!matched) {
        repairs.push(`slide[${si}].${slot.name}: 블록 누락`);
      }

      if (BLOCK_TEXT_TYPES.includes(slot.type)) {
        const text = clamp(matched?.text ?? '', rule?.maxChars);
        if (matched && text !== matched.text) repairs.push(`slide[${si}].${slot.name}: 글자수 절삭`);
        return { type: slot.type, text };
      }
      if (slot.type === 'bullets') {
        let items = Array.isArray(matched?.items) ? matched.items : [];
        if (rule?.maxItems && items.length > rule.maxItems) {
          repairs.push(`slide[${si}].${slot.name}: 항목 ${items.length}→${rule.maxItems}`);
          items = items.slice(0, rule.maxItems);
        }
        items = items
          .filter((item) => item && typeof item === 'object')
          .map((item) => ({
            text: clamp(item.text, rule?.maxCharsPerItem),
            level: Number.isInteger(item.level) ? Math.min(2, Math.max(0, item.level)) : 0,
          }));
        return { type: 'bullets', items };
      }
      if (slot.type === 'image' || slot.type === 'icon') {
        return {
          type: slot.type,
          alt: typeof matched?.alt === 'string' ? matched.alt : '',
          tags: (Array.isArray(matched?.tags) ? matched.tags : [])
            .slice(0, 6)
            .map((t) => String(t).toLowerCase()),
          source: 'library',
        };
      }
      if (slot.type === 'quote') {
        return {
          type: 'quote',
          text: clamp(matched?.text ?? '', rule?.maxChars),
          cite: clamp(matched?.cite ?? '', rule?.maxCiteChars),
        };
      }
      return { type: slot.type, text: '' };
    });

    return { layout: layoutId, blocks, notes: slide.notes ?? '' };
  });

  return { slides, repairs };
}
