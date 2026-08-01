import { z } from 'zod';
import { MODELS } from '../lib/claude.js';

// 블록 AI 수정 (설계서 §8.2 "블록 AI 수정") — Haiku, 동기 호출. 1크레딧.

export const EDIT_ACTIONS = {
  shorten: {
    label: '더 짧게',
    instruction: '핵심만 남기고 더 짧게 줄여라. 의미가 달라지면 안 된다.',
  },
  expand: {
    label: '더 길게',
    instruction: '근거나 구체성을 더해 조금 더 자세히 써라. 사실을 지어내지 마라.',
  },
  formal: {
    label: '격식 있게',
    instruction: '격식 있는 보고서 문체로 다듬어라.',
  },
  casual: {
    label: '부드럽게',
    instruction: '딱딱함을 덜고 자연스럽고 친근한 어조로 다듬어라.',
  },
};

const EDIT_SYSTEM = `당신은 한국 비즈니스 프레젠테이션 문구를 다듬는 편집자입니다.

규칙:
- 주어진 텍스트만 고쳐서 반환한다. 설명·인사말·따옴표를 덧붙이지 않는다.
- 개조식 문구는 개조식으로, 문장은 문장으로 유지한다. 마침표 사용 여부도 원문을 따른다.
- 슬라이드에 들어갈 문구이므로 지정된 최대 길이를 반드시 지킨다.
- 사실을 새로 만들어내지 않는다. 수치·고유명사는 원문 그대로 둔다.`;

const textResultSchema = {
  type: 'object',
  properties: { text: { type: 'string', description: '수정된 텍스트' } },
  required: ['text'],
  additionalProperties: false,
};

const bulletsResultSchema = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      description: '수정된 불릿 항목 (원래 개수를 유지)',
      items: {
        type: 'object',
        properties: { text: { type: 'string' }, level: { type: 'integer', enum: [0, 1, 2] } },
        required: ['text', 'level'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
};

export const editResponseSchema = z.union([
  z.object({ text: z.string() }),
  z.object({ items: z.array(z.object({ text: z.string(), level: z.number().int() })) }),
]);

/** mock 모드 결정적 변환 — 실제 모델 없이도 UI·크레딧 흐름을 검증할 수 있게 */
function mockEdit(action, block) {
  const transform = (text) => {
    switch (action) {
      case 'shorten':
        return text.length > 12 ? `${text.slice(0, Math.ceil(text.length * 0.6)).trim()}` : text;
      case 'expand':
        return `${text} (상세 근거 포함)`;
      case 'formal':
        return `${text.replace(/요$/, '음')}`;
      case 'casual':
        return `${text} 😊`.replace(' 😊', '');
      default:
        return text;
    }
  };
  if (block.type === 'bullets') {
    return { items: block.items.map((item) => ({ ...item, text: transform(item.text) })) };
  }
  return { text: transform(block.text ?? '') };
}

export function createBlockEditor({ claude, logger }) {
  /**
   * @param {object} input { action, block, constraint, context }
   * @returns {{ result, usage }} result는 { text } 또는 { items }
   */
  return async function editBlock({ action, block, constraint, context }) {
    const spec = EDIT_ACTIONS[action];
    if (claude.mode === 'mock') {
      return { result: mockEdit(action, block), usage: { input: 0, output: 0 } };
    }

    const isBullets = block.type === 'bullets';
    const limit = isBullets
      ? `항목당 최대 ${constraint?.maxCharsPerItem ?? 40}자, 항목 수는 ${block.items.length}개 유지`
      : `최대 ${constraint?.maxChars ?? 60}자`;

    const user = [
      context ? `슬라이드 맥락: ${context}` : '',
      `요청: ${spec.instruction}`,
      `제약: ${limit}`,
      '',
      '원문:',
      isBullets ? block.items.map((i) => `- ${i.text}`).join('\n') : block.text,
    ]
      .filter(Boolean)
      .join('\n');

    const { data, usage } = await claude.generate({
      model: MODELS.edit,
      system: EDIT_SYSTEM,
      user,
      schema: isBullets ? bulletsResultSchema : textResultSchema,
      maxTokens: 2000,
    });

    const parsed = editResponseSchema.safeParse(data);
    if (!parsed.success) {
      logger.warn({ issues: parsed.error.issues }, 'AI 수정 응답 검증 실패');
      throw new Error('수정 결과 형식이 올바르지 않습니다');
    }
    return { result: parsed.data, usage };
  };
}

/** 응답을 슬롯 제약에 맞춰 절삭 (구조화 출력이 길이를 강제하지 못하므로 — S06과 같은 이유) */
export function clampEditResult(result, block, constraint) {
  const cut = (text, max) =>
    !max || text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`;

  if ('items' in result) {
    const maxItems = constraint?.maxItems ?? block.items.length;
    return {
      items: result.items.slice(0, maxItems).map((item) => ({
        text: cut(item.text, constraint?.maxCharsPerItem),
        level: Math.min(2, Math.max(0, item.level ?? 0)),
      })),
    };
  }
  return { text: cut(result.text, constraint?.maxChars) };
}
