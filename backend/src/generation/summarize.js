import { MODELS } from '../lib/claude.js';
import { normalizeText } from '../lib/documents.js';
import { SUMMARIZE_SYSTEM, buildSummarizeUser } from './prompts.js';
import { mockSummary } from './mock.js';

// 참고자료 요약 (설계서 §8.2 모델 표 "문서 업로드 요약" — Sonnet, 장문 입력 처리).
// 원문을 그대로 아웃라인 프롬프트에 넣으면 토큰이 폭발하고 주입 표면도 넓어진다.
// 여기서 한 번 압축해 "주제 + 요약 + 핵심 항목"만 다음 단계로 넘긴다.

/** 구조화 출력 스키마 — 길이 제약은 스키마로 강제 불가(§6.3 보정), 프롬프트로 지시한다 */
export const summarySchema = {
  type: 'object',
  properties: {
    topic: { type: 'string', description: '이 자료로 만들 발표의 주제 한 줄 (40자 이내)' },
    summary: { type: 'string', description: '자료 전체 요약 (400자 이내, 개조식 아님)' },
    keyPoints: {
      type: 'array',
      description: '발표에 쓸 핵심 항목 5~10개. 각 항목은 60자 이내 개조식.',
      items: { type: 'string' },
    },
  },
  required: ['topic', 'summary', 'keyPoints'],
  additionalProperties: false,
};

/** 요약 결과 → 아웃라인 프롬프트에 넣을 참고자료 텍스트 */
export function toSourceText({ summary, keyPoints }) {
  return [summary, ...keyPoints.map((p) => `- ${p}`)].join('\n').slice(0, 4000);
}

export function createSourceSummarizer({ claude, logger }) {
  /**
   * @param {{text: string, label: string}} input 추출된 원문과 출처 표시명
   * @returns {Promise<{topic, summary, keyPoints, sourceText, model}>}
   */
  return async function summarizeSource({ text, label }) {
    // 격리(태그 흉내 제거)는 프롬프트에 넣는 시점에 wrapSource가 일괄 수행한다.
    const clean = normalizeText(text);

    let data;
    let model = 'mock';
    if (claude.mode === 'mock') {
      data = mockSummary({ text: clean, label });
    } else {
      const result = await claude.generate({
        model: MODELS.summarize,
        system: SUMMARIZE_SYSTEM,
        user: buildSummarizeUser({ text: clean, label }),
        schema: summarySchema,
        maxTokens: 2000,
      });
      data = result.data;
      model = result.model;
      logger.info({ label, usage: result.usage, model }, '참고자료 요약 완료');
    }

    const keyPoints = (data.keyPoints ?? []).map((p) => String(p).trim()).filter(Boolean);
    const normalized = {
      topic: String(data.topic ?? '').trim().slice(0, 80),
      summary: String(data.summary ?? '').trim().slice(0, 1200),
      keyPoints: keyPoints.slice(0, 12),
    };
    return { ...normalized, sourceText: toSourceText(normalized), model };
  };
}
