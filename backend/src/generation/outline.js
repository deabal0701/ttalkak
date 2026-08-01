import { MODELS } from '../lib/claude.js';
import { buildOutlineSchema, outlineResponseSchema } from './schema.js';
import { OUTLINE_SYSTEM, buildOutlineUser } from './prompts.js';
import { mockOutline } from './mock.js';

// 아웃라인 생성 (설계서 §8.1) — Haiku, 비회원 허용. 부분 결과를 스트리밍으로 흘린다.

/**
 * 누적 JSON 텍스트에서 완성된 slides[] 원소를 추출한다.
 * 구조화 출력은 부분 JSON이라 파싱할 수 없으므로 중괄호 깊이를 세어 완성된 객체만 꺼낸다.
 */
export function createSlideExtractor() {
  let buffer = '';
  let cursor = 0;
  let emitted = 0;

  return function extract(chunk) {
    buffer += chunk;
    const found = [];
    // slides 배열 안의 객체만 대상: depth 2에서 열리고 닫히는 { }
    let depth = 0;
    let objectStart = -1;
    let inString = false;
    let escaped = false;

    for (let i = cursor; i < buffer.length; i++) {
      const ch = buffer[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;

      if (ch === '{') {
        depth += 1;
        if (depth === 2) objectStart = i;
      } else if (ch === '}') {
        if (depth === 2 && objectStart >= 0) {
          const text = buffer.slice(objectStart, i + 1);
          try {
            const parsed = JSON.parse(text);
            if (parsed.title) found.push(parsed);
          } catch {
            // 아직 불완전 — 다음 청크에서 재시도
          }
          objectStart = -1;
        }
        depth -= 1;
      }
    }
    // 완성된 객체까지만 소비 커서를 옮긴다(부분 객체는 다시 스캔)
    if (found.length > emitted) {
      const newOnes = found.slice(emitted);
      emitted = found.length;
      return newOnes;
    }
    return [];
  };
}

export function createOutlineGenerator({ claude, logger }) {
  /**
   * @param {object} input { topic, slideCount, tone, language, sourceText }
   * @param {(slide) => void} onSlide 부분 결과 콜백
   */
  return async function generateOutline(input, onSlide) {
    if (claude.mode === 'mock') {
      const data = mockOutline(input);
      for (const slide of data.slides) onSlide?.(slide);
      return { outline: data, usage: { input: 0, output: 0 }, model: 'mock' };
    }

    const extract = createSlideExtractor();
    const result = await claude.generateStream(
      {
        model: MODELS.outline,
        system: OUTLINE_SYSTEM,
        user: buildOutlineUser(input),
        schema: buildOutlineSchema(),
        maxTokens: 4000,
      },
      (delta) => {
        for (const slide of extract(delta)) onSlide?.(slide);
      }
    );

    const parsed = outlineResponseSchema.safeParse(result.data);
    if (!parsed.success) {
      logger.warn({ issues: parsed.error.issues }, '아웃라인 응답 검증 실패');
      throw new Error('아웃라인 형식이 올바르지 않습니다');
    }
    return { outline: parsed.data, usage: result.usage, model: result.model };
  };
}
