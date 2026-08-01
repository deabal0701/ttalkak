import 'dotenv/config';
import { z } from 'zod';

// 운영 모드 변수는 SSOT §2 고정 — 외부 의존은 전부 mock/폴백 모드로 개발·테스트 가능해야 한다.
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL이 필요합니다 (.env 참조)'),
    REDIS_URL: z.string().default('redis://localhost:6379'),
    APP_BASE_URL: z.string().default('http://localhost:5173'),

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

    // 소셜 로그인 (미설정 프로바이더는 비활성 — docs/INTEGRATIONS.md)
    OAUTH_GOOGLE_CLIENT_ID: z.string().default(''),
    OAUTH_GOOGLE_CLIENT_SECRET: z.string().default(''),
    OAUTH_KAKAO_CLIENT_ID: z.string().default(''),
    OAUTH_KAKAO_CLIENT_SECRET: z.string().default(''),
    OAUTH_NAVER_CLIENT_ID: z.string().default(''),
    OAUTH_NAVER_CLIENT_SECRET: z.string().default(''),
  })
  .superRefine((env, ctx) => {
    // 운영 환경에서는 보안 필수값을 강제한다 — 개발·테스트는 안전한 기본값으로 동작.
    if (env.NODE_ENV === 'production') {
      if (env.SESSION_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SESSION_SECRET'],
          message: 'production에서는 32자 이상의 SESSION_SECRET이 필요합니다',
        });
      }
      if (env.QUEUE_MODE !== 'redis') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['QUEUE_MODE'],
          message: 'production에서는 QUEUE_MODE=redis가 필요합니다 (inline은 개발·테스트 전용)',
        });
      }
    }
  })
  .transform((env) => ({
    ...env,
    // 개발·테스트 편의 기본값 (production은 위에서 강제)
    SESSION_SECRET: env.SESSION_SECRET || 'dev-session-secret-32chars-minimum!!',
  }));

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
