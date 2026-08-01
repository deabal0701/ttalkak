import { MODELS } from '../lib/claude.js';
import { buildDeckOutputSchema, deckResponseSchema, describeLayouts, normalizeDeck } from './schema.js';
import { buildComposeSystem, buildComposeUser } from './prompts.js';
import { mockDeck } from './mock.js';

// 덱 본문 생성 (설계서 §6.3 / §8.1) — 템플릿 정의로 동적 스키마를 합성해 구조화 출력을 강제한다.

export function createComposer({ claude, logger }) {
  /**
   * @param {object} input { outline, template, topic, tone, language, highQuality }
   * @returns {{ doc, usage, model, repairs }}
   */
  return async function composeDeck(input) {
    const { outline, template, topic, tone, language, highQuality } = input;

    let raw;
    let usage = { input: 0, output: 0 };
    let model = 'mock';

    if (claude.mode === 'mock') {
      raw = mockDeck({ outline, template, topic });
    } else {
      const result = await claude.generate({
        model: highQuality ? MODELS.composeHighQuality : MODELS.compose,
        system: buildComposeSystem(template, describeLayouts(template)),
        user: buildComposeUser({ outline, topic, tone, language }),
        schema: buildDeckOutputSchema(template),
        maxTokens: 16000,
        effort: highQuality ? 'high' : 'medium',
      });
      const parsed = deckResponseSchema.safeParse(result.data);
      if (!parsed.success) {
        logger.warn({ issues: parsed.error.issues }, '덱 응답 검증 실패');
        throw new Error('생성 결과 형식이 올바르지 않습니다');
      }
      raw = parsed.data;
      usage = result.usage;
      model = result.model;
    }

    // 슬롯 정합·길이 제약은 스키마가 막지 못하므로 여기서 강제한다 (schema.js 주석 참조)
    const { slides, repairs } = normalizeDeck(raw, template);
    if (repairs.length) logger.info({ repairs: repairs.slice(0, 20) }, '덱 리페어 적용');

    return {
      doc: { version: 1, templateId: template.id, locale: language === 'en' ? 'en' : 'ko', slides },
      usage,
      model,
      repairs,
    };
  };
}
