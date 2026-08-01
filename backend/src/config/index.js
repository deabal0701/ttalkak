import 'dotenv/config';
import { z } from 'zod';

// 운영 모드 변수는 SSOT §2 고정 — 외부 의존은 전부 mock/폴백 모드로 개발·테스트 가능해야 한다.
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL이 필요합니다 (.env 참조)'),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  AI_MODE: z.enum(['mock', 'live']).default('mock'),
  TOSS_MODE: z.enum(['mock', 'live']).default('mock'),
  MAIL_MODE: z.enum(['console', 'live']).default('console'),
  QUEUE_MODE: z.enum(['redis', 'inline']).default('inline'),
  TELEGRAM_MODE: z.enum(['console', 'live']).default('console'),

  ANTHROPIC_API_KEY: z.string().default(''),
  TOSS_SECRET_KEY: z.string().default(''),
  TOSS_CLIENT_KEY: z.string().default(''),
  SESSION_SECRET: z.string().default(''),
  BILLING_KEY_ENC_KEY: z.string().default(''),
});

export function loadConfig(env = process.env) {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`환경변수 검증 실패:\n${issues}`);
  }
  return parsed.data;
}

let cached;

export function getConfig() {
  if (!cached) cached = loadConfig();
  return cached;
}
