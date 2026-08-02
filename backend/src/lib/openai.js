import { AppError, ErrorCodes } from './errors.js';

// OpenAI API 클라이언트 — claude.js와 같은 계약({ mode, generate, generateStream, isLive }).
// LLM_PROVIDER=openai일 때 lib/llm.js가 이쪽을 선택한다. 호출부는 역할 이름('outline' 등)만 안다.
//
// SDK 대신 fetch를 직접 쓰는 이유: 필요한 표면이 Chat Completions 하나뿐이고,
// 재시도·타임아웃을 우리 규칙으로 통제하며, 테스트에서 fetchImpl 주입이 쉽다(pexels.js 선례).
//
// 구조화 출력은 json_schema(strict:false)로 보낸다 — strict:true는 모든 필드 required +
// 전 노드 additionalProperties:false를 요구하는데 우리 동적 스키마(§6.3)는 선택 필드(level 등)가
// 있다. 어차피 응답은 zod 재검증 + normalizeDeck 리페어의 2층을 통과하므로(§6.3 결정)
// 소프트 강제로 충분하다.

const API_URL = 'https://api.openai.com/v1/chat/completions';
const MAX_RETRIES = 2; // 429/5xx — claude.js의 SDK maxRetries와 동일한 정책

/** 역할 → 모델. env로 덮어쓸 수 있다(모델 개편이 잦아 코드 수정 없이 교체 가능해야 한다). */
export function resolveModels(config) {
  const fast = config.OPENAI_MODEL_FAST || 'gpt-5-mini';
  const quality = config.OPENAI_MODEL_QUALITY || 'gpt-5.1';
  return {
    outline: fast,
    compose: quality,
    composeHighQuality: quality,
    edit: fast,
    summarize: quality,
  };
}

function assertKey(config) {
  if (!config.OPENAI_API_KEY) {
    throw new AppError(
      ErrorCodes.INTERNAL_ERROR,
      'OPENAI_API_KEY가 설정되지 않았습니다 (docs/INTEGRATIONS.md 참조)',
      500
    );
  }
}

function buildBody({ model, system, user, schema, maxTokens, stream }) {
  return {
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    max_completion_tokens: maxTokens ?? 16000,
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'output', schema, strict: false },
    },
    ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
  };
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(ErrorCodes.GENERATION_FAILED, '모델 응답을 해석할 수 없습니다', 502);
  }
}

function throwIfRefused(choice) {
  if (choice?.message?.refusal || choice?.finish_reason === 'content_filter') {
    throw new AppError(ErrorCodes.GENERATION_FAILED, '요청이 정책상 거절되었습니다', 400);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createOpenAiService(config, logger, { fetchImpl = fetch } = {}) {
  const live = config.AI_MODE === 'live';
  const models = resolveModels(config);
  // 폴백 체인(§8.2와 같은 정책). fast/quality가 같은 모델이면 체인이 저절로 1개로 줄어든다.
  const fallback = { [models.compose]: models.composeHighQuality };

  async function request(body) {
    assertKey(config);
    let lastError;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const res = await fetchImpl(API_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.OPENAI_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });
        if (res.ok) return res;
        const retryable = res.status === 429 || res.status >= 500;
        const detail = (await res.text().catch(() => '')).slice(0, 500);
        lastError = new AppError(
          ErrorCodes.GENERATION_FAILED,
          `OpenAI ${res.status}: ${detail}`,
          502
        );
        if (!retryable) throw lastError;
      } catch (err) {
        if (err instanceof AppError && !String(err.message).match(/OpenAI (429|5\d\d)/)) throw err;
        lastError = err;
      }
      if (attempt < MAX_RETRIES) await sleep(500 * 2 ** attempt);
    }
    throw lastError;
  }

  async function structuredCall(opts) {
    const res = await request(buildBody(opts));
    const payload = await res.json();
    const choice = payload.choices?.[0];
    throwIfRefused(choice);
    const text = choice?.message?.content;
    if (!text) {
      throw new AppError(ErrorCodes.GENERATION_FAILED, '모델이 빈 응답을 반환했습니다', 502);
    }
    return {
      data: parseJson(text),
      usage: {
        input: payload.usage?.prompt_tokens ?? 0,
        output: payload.usage?.completion_tokens ?? 0,
      },
      model: payload.model,
    };
  }

  /** SSE 본문에서 "data: {...}" 청크를 순서대로 파싱한다 */
  async function* sseEvents(body) {
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of body) {
      buffer += decoder.decode(chunk, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        yield JSON.parse(data);
      }
    }
  }

  return {
    mode: config.AI_MODE,

    /** 구조화 출력 + 모델 폴백 — claude.js와 동일 계약 */
    async generate({ model, system, user, schema, maxTokens }) {
      const resolved = models[model] ?? model;
      const chain = [...new Set([resolved, fallback[resolved]].filter(Boolean))];
      let lastError;
      for (const candidate of chain) {
        try {
          return await structuredCall({ model: candidate, system, user, schema, maxTokens });
        } catch (err) {
          lastError = err;
          logger.warn({ err, model: candidate }, 'OpenAI 호출 실패 — 폴백 시도');
        }
      }
      throw lastError instanceof AppError
        ? lastError
        : new AppError(ErrorCodes.GENERATION_FAILED, '생성에 실패했습니다', 502);
    },

    /** 스트리밍 구조화 출력 — 텍스트 델타를 흘리고 최종 파싱 결과를 반환 */
    async generateStream({ model, system, user, schema, maxTokens }, onDelta) {
      const res = await request(
        buildBody({ model: models[model] ?? model, system, user, schema, maxTokens, stream: true })
      );
      let text = '';
      let usage = { input: 0, output: 0 };
      let modelId = model;
      let finish = null;
      for await (const event of sseEvents(res.body)) {
        const choice = event.choices?.[0];
        if (choice?.delta?.refusal) {
          throw new AppError(ErrorCodes.GENERATION_FAILED, '요청이 정책상 거절되었습니다', 400);
        }
        if (choice?.delta?.content) {
          text += choice.delta.content;
          onDelta?.(choice.delta.content);
        }
        if (choice?.finish_reason) finish = choice.finish_reason;
        if (event.model) modelId = event.model;
        if (event.usage) {
          usage = {
            input: event.usage.prompt_tokens ?? 0,
            output: event.usage.completion_tokens ?? 0,
          };
        }
      }
      if (finish === 'content_filter') {
        throw new AppError(ErrorCodes.GENERATION_FAILED, '요청이 정책상 거절되었습니다', 400);
      }
      if (!text) {
        throw new AppError(ErrorCodes.GENERATION_FAILED, '모델이 빈 응답을 반환했습니다', 502);
      }
      return { data: parseJson(text), usage, model: modelId };
    },

    isLive: () => live,
  };
}
