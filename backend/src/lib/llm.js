import { createClaudeService } from './claude.js';
import { createOpenAiService } from './openai.js';

// LLM 제공자 선택 (LLM_PROVIDER=anthropic|openai).
//
// 두 어댑터는 같은 계약을 구현한다 — { mode, generate, generateStream, isLive }.
// 호출부(generation/*)는 역할 이름('outline'|'compose'|'composeHighQuality'|'edit'|'summarize')만
// 넘기고, 실제 모델 ID는 각 어댑터가 해석한다. AI_MODE=mock이면 호출부가 픽스처로
// 단락(短絡)하므로 어느 제공자를 골라도 외부 호출은 없다.
export function createLlmService(config, logger) {
  return config.LLM_PROVIDER === 'openai'
    ? createOpenAiService(config, logger)
    : createClaudeService(config, logger);
}
