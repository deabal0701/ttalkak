import { describe, it, expect, vi } from 'vitest';
import { createOpenAiService, resolveModels } from '../src/lib/openai.js';
import { createLlmService } from '../src/lib/llm.js';
import { AppError } from '../src/lib/errors.js';

// OpenAI 어댑터 — claude.js와 같은 계약을 fetch 스텁으로 검증한다. 실제 API 호출 없음.

const logger = { warn: vi.fn(), info: vi.fn() };
const baseConfig = {
  AI_MODE: 'live',
  LLM_PROVIDER: 'openai',
  OPENAI_API_KEY: 'sk-test',
  OPENAI_MODEL_FAST: '',
  OPENAI_MODEL_QUALITY: '',
};

const okJson = (payload) => ({ ok: true, json: async () => payload, text: async () => '' });

function completion(content, { model = 'gpt-5.1', usage = { prompt_tokens: 10, completion_tokens: 20 } } = {}) {
  return okJson({
    model,
    usage,
    choices: [{ message: { content }, finish_reason: 'stop' }],
  });
}

/** SSE 본문 흉내 — data: 라인 배열을 async iterable 바이트 스트림으로 */
function sseBody(events) {
  const enc = new TextEncoder();
  const lines = [...events.map((e) => `data: ${JSON.stringify(e)}\n\n`), 'data: [DONE]\n\n'];
  return {
    ok: true,
    body: (async function* () {
      for (const line of lines) yield enc.encode(line);
    })(),
  };
}

describe('OpenAI 어댑터', () => {
  it('역할 이름을 모델로 해석하고 Authorization을 붙인다', async () => {
    const fetchImpl = vi.fn(async (url, opts) => {
      expect(url).toContain('/v1/chat/completions');
      expect(opts.headers.Authorization).toBe('Bearer sk-test');
      const body = JSON.parse(opts.body);
      expect(body.model).toBe('gpt-5-mini'); // outline → fast
      expect(body.response_format.type).toBe('json_schema');
      return completion('{"ok":true}');
    });
    const svc = createOpenAiService(baseConfig, logger, { fetchImpl });
    const out = await svc.generate({ model: 'outline', system: 's', user: 'u', schema: {} });
    expect(out.data).toEqual({ ok: true });
    expect(out.usage).toEqual({ input: 10, output: 20 });
  });

  it('env로 모델을 덮어쓸 수 있다', () => {
    const models = resolveModels({ ...baseConfig, OPENAI_MODEL_QUALITY: 'gpt-6-preview' });
    expect(models.compose).toBe('gpt-6-preview');
    expect(models.outline).toBe('gpt-5-mini');
  });

  it('거절(refusal)은 400 AppError', async () => {
    const fetchImpl = vi.fn(async () =>
      okJson({ choices: [{ message: { refusal: '안 됨' }, finish_reason: 'stop' }] })
    );
    const svc = createOpenAiService(baseConfig, logger, { fetchImpl });
    await expect(svc.generate({ model: 'edit', system: 's', user: 'u', schema: {} })).rejects.toThrow(
      AppError
    );
  });

  it('429는 재시도 후 성공한다', async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      if (calls === 1) return { ok: false, status: 429, text: async () => 'rate' };
      return completion('{"ok":1}');
    });
    const svc = createOpenAiService(baseConfig, logger, { fetchImpl });
    const out = await svc.generate({ model: 'edit', system: 's', user: 'u', schema: {} });
    expect(out.data).toEqual({ ok: 1 });
    expect(calls).toBe(2);
  });

  it('스트리밍: 델타를 흘리고 최종 JSON·usage를 반환한다', async () => {
    const fetchImpl = vi.fn(async () =>
      sseBody([
        { model: 'gpt-5-mini', choices: [{ delta: { content: '{"slides":' } }] },
        { choices: [{ delta: { content: '[1,2]}' }, finish_reason: 'stop' }] },
        { choices: [], usage: { prompt_tokens: 5, completion_tokens: 7 } },
      ])
    );
    const svc = createOpenAiService(baseConfig, logger, { fetchImpl });
    const deltas = [];
    const out = await svc.generateStream(
      { model: 'outline', system: 's', user: 'u', schema: {} },
      (d) => deltas.push(d)
    );
    expect(deltas.join('')).toBe('{"slides":[1,2]}');
    expect(out.data).toEqual({ slides: [1, 2] });
    expect(out.usage).toEqual({ input: 5, output: 7 });
  });

  it('키가 없으면 호출 시점에 500 AppError', async () => {
    const svc = createOpenAiService({ ...baseConfig, OPENAI_API_KEY: '' }, logger, {
      fetchImpl: vi.fn(),
    });
    await expect(svc.generate({ model: 'edit', system: 's', user: 'u', schema: {} })).rejects.toThrow(
      /OPENAI_API_KEY/
    );
  });
});

describe('llm 팩토리', () => {
  it('LLM_PROVIDER에 따라 어댑터를 고른다', () => {
    const openai = createLlmService({ ...baseConfig }, logger);
    const anthropic = createLlmService({ ...baseConfig, LLM_PROVIDER: 'anthropic' }, logger);
    // 두 서비스 모두 같은 계약을 노출한다
    for (const svc of [openai, anthropic]) {
      expect(typeof svc.generate).toBe('function');
      expect(typeof svc.generateStream).toBe('function');
      expect(svc.mode).toBe('live');
    }
  });
});
