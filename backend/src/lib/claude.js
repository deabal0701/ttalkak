import Anthropic from '@anthropic-ai/sdk';
import { AppError, ErrorCodes } from './errors.js';

// Claude API 클라이언트 (설계서 §8.2) — AI_MODE=mock이면 결정적 픽스처, live면 실제 호출.
// SDK가 429/5xx를 지수 백오프로 자동 재시도(maxRetries)하므로, 여기서는 모델 폴백만 담당한다.
//
// 호출부는 실제 모델 ID가 아니라 **역할 이름**('outline'|'compose'|...)을 넘긴다 —
// LLM_PROVIDER로 제공자를 갈아끼울 때(lib/llm.js) 각 어댑터가 자기 모델로 해석하기 위함이다.

export const MODELS = {
  outline: 'claude-haiku-4-5',
  compose: 'claude-sonnet-5',
  composeHighQuality: 'claude-opus-4-8',
  edit: 'claude-haiku-4-5',
  summarize: 'claude-sonnet-5', // 문서 업로드 요약 — 장문 입력 (§8.2)
};

/** 폴백 체인: 기본 모델 실패 시 고품질 모델로 1회 (설계서 §8.2) */
const FALLBACK = { [MODELS.compose]: MODELS.composeHighQuality };

function createClient(config) {
  if (!config.ANTHROPIC_API_KEY) {
    throw new AppError(
      ErrorCodes.INTERNAL_ERROR,
      'ANTHROPIC_API_KEY가 설정되지 않았습니다 (docs/INTEGRATIONS.md 참조)',
      500
    );
  }
  return new Anthropic({
    apiKey: config.ANTHROPIC_API_KEY,
    maxRetries: 2,
    timeout: 10 * 60 * 1000, // ms — 긴 덱 생성 대비
  });
}

function firstTextBlock(message) {
  const block = message.content.find((b) => b.type === 'text');
  if (!block) {
    throw new AppError(ErrorCodes.GENERATION_FAILED, '모델이 빈 응답을 반환했습니다', 502);
  }
  return block.text;
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(ErrorCodes.GENERATION_FAILED, '모델 응답을 해석할 수 없습니다', 502);
  }
}

/**
 * 구조화 출력 1회 호출. { data, usage, model } 반환.
 * @param {object} opts { model, system, user, schema, maxTokens, effort }
 */
async function structuredCall(client, opts) {
  const message = await client.messages.create({
    model: opts.model,
    max_tokens: opts.maxTokens ?? 16000,
    system: opts.system,
    messages: [{ role: 'user', content: opts.user }],
    output_config: {
      format: { type: 'json_schema', schema: opts.schema },
      ...(opts.effort ? { effort: opts.effort } : {}),
    },
  });
  if (message.stop_reason === 'refusal') {
    throw new AppError(ErrorCodes.GENERATION_FAILED, '요청이 정책상 거절되었습니다', 400);
  }
  return {
    data: parseJson(firstTextBlock(message)),
    usage: { input: message.usage.input_tokens, output: message.usage.output_tokens },
    model: message.model,
  };
}

export function createClaudeService(config, logger) {
  const live = config.AI_MODE === 'live';
  let client;
  const getClient = () => (client ??= createClient(config));

  return {
    mode: config.AI_MODE,

    /**
     * 구조화 출력 + 모델 폴백. 기본 모델이 실패하면 폴백 모델로 1회 재시도한다.
     * (429/5xx 재시도는 SDK가 이미 수행 — 여기 도달하면 이미 소진된 상태)
     */
    async generate({ model, system, user, schema, maxTokens, effort }) {
      const resolved = MODELS[model] ?? model; // 역할 이름 또는 모델 ID 직접 지정 모두 허용
      const chain = [resolved, FALLBACK[resolved]].filter(Boolean);
      let lastError;
      for (const candidate of chain) {
        try {
          return await structuredCall(getClient(), {
            model: candidate,
            system,
            user,
            schema,
            maxTokens,
            effort,
          });
        } catch (err) {
          lastError = err;
          logger.warn({ err, model: candidate }, 'Claude 호출 실패 — 폴백 시도');
        }
      }
      throw lastError instanceof AppError
        ? lastError
        : new AppError(ErrorCodes.GENERATION_FAILED, '생성에 실패했습니다', 502);
    },

    /**
     * 스트리밍 구조화 출력. 텍스트 델타를 콜백으로 흘리고 최종 파싱 결과를 반환한다.
     * 아웃라인처럼 부분 결과를 즉시 보여줘야 하는 경로에서 사용.
     */
    async generateStream({ model, system, user, schema, maxTokens }, onDelta) {
      const stream = getClient().messages.stream({
        model: MODELS[model] ?? model,
        max_tokens: maxTokens ?? 4000,
        system,
        messages: [{ role: 'user', content: user }],
        output_config: { format: { type: 'json_schema', schema } },
      });
      stream.on('text', (delta) => onDelta?.(delta));
      const message = await stream.finalMessage();
      if (message.stop_reason === 'refusal') {
        throw new AppError(ErrorCodes.GENERATION_FAILED, '요청이 정책상 거절되었습니다', 400);
      }
      return {
        data: parseJson(firstTextBlock(message)),
        usage: { input: message.usage.input_tokens, output: message.usage.output_tokens },
        model: message.model,
      };
    },

    isLive: () => live,
  };
}
