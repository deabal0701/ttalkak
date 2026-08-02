import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// 운영 모드 변수는 SSOT §2 고정 — 외부 의존은 전부 mock/폴백 모드로 개발·테스트 가능해야 한다.
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL이 필요합니다 (.env 참조)'),
    REDIS_URL: z.string().default('redis://localhost:6379'),
    APP_BASE_URL: z.string().default('http://localhost:5173'),
    // 런타임 데이터 루트 (자산 라이브러리·업로드·내보내기·썸네일) — 운영은 /data
    DATA_DIR: z.string().default(''),
    // 워커가 PDF·썸네일을 렌더할 때 여는 프론트 주소 (운영은 자기 자신 = Nginx)
    RENDER_BASE_URL: z.string().default(''),

    AI_MODE: z.enum(['mock', 'live']).default('mock'),
    // LLM 제공자 — 생성 품질의 기준은 anthropic(설계서 §8.2). openai는 결제·키 사정에 따른 대체 경로
    LLM_PROVIDER: z.enum(['anthropic', 'openai']).default('anthropic'),
    OPENAI_API_KEY: z.string().default(''),
    // 모델 개편이 잦아 env로 교체 가능하게 둔다 (기본값은 lib/openai.js)
    OPENAI_MODEL_FAST: z.string().default(''),
    OPENAI_MODEL_QUALITY: z.string().default(''),
    // Pexels 사진 소스 — off면 로컬 시드 자산만 사용 (src/lib/pexels.js)
    PEXELS_MODE: z.enum(['off', 'mock', 'live']).default('off'),
    PEXELS_API_KEY: z.string().default(''),
    TOSS_MODE: z.enum(['mock', 'live']).default('mock'),
    MAIL_MODE: z.enum(['console', 'smtp', 'live']).default('console'),
    // MAIL_MODE=smtp — Gmail(앱 비밀번호)·사내 SMTP 등 표준 SMTP 발송
    SMTP_HOST: z.string().default(''),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_USER: z.string().default(''),
    SMTP_PASS: z.string().default(''),
    MAIL_FROM: z.string().default(''), // 미지정 시 "딸깍 슬라이드 <SMTP_USER>"
    QUEUE_MODE: z.enum(['redis', 'inline']).default('inline'),
    TELEGRAM_MODE: z.enum(['console', 'live']).default('console'),

    ANTHROPIC_API_KEY: z.string().default(''),
    TOSS_SECRET_KEY: z.string().default(''),
    TOSS_CLIENT_KEY: z.string().default(''),
    TOSS_WEBHOOK_SECRET: z.string().default(''), // 미설정 시 서명 검증 생략 (개발 전용)

    // 관측성 (§15.4) — 전부 미설정 시 no-op 어댑터로 동작한다
    SENTRY_DSN: z.string().default(''),
    POSTHOG_KEY: z.string().default(''),
    POSTHOG_HOST: z.string().default(''),
    TELEGRAM_BOT_TOKEN: z.string().default(''),
    TELEGRAM_CHAT_ID: z.string().default(''),
    // 스케줄러 — 크론 등록을 끄고 싶을 때(테스트·일회성 스크립트) false
    SCHEDULER_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    SESSION_SECRET: z.string().default(''),
    BILLING_KEY_ENC_KEY: z.string().default(''),
    // 세션 쿠키의 Secure 플래그. 미지정이면 production에서만 켠다(기본 동작).
    // 도메인·TLS가 아직 없어 평문 HTTP(IP 직결)로 임시 운영할 때만 'false'로 내린다 —
    // Secure가 붙으면 브라우저가 HTTP로는 쿠키를 보내지 않아 로그인이 성립하지 않는다.
    // TLS를 붙이면 이 값을 지워 기본 동작으로 되돌린다.
    COOKIE_SECURE: z.enum(['true', 'false']).optional(),

    // 소셜 로그인 (미설정 프로바이더는 비활성 — docs/INTEGRATIONS.md)
    OAUTH_GOOGLE_CLIENT_ID: z.string().default(''),
    OAUTH_GOOGLE_CLIENT_SECRET: z.string().default(''),
    OAUTH_KAKAO_CLIENT_ID: z.string().default(''),
    OAUTH_KAKAO_CLIENT_SECRET: z.string().default(''),
    OAUTH_NAVER_CLIENT_ID: z.string().default(''),
    OAUTH_NAVER_CLIENT_SECRET: z.string().default(''),
  })
  .superRefine((env, ctx) => {
    // AI live인데 선택한 제공자의 키가 없으면 첫 생성에서야 터진다 — 기동 시점에 막는다
    if (env.AI_MODE === 'live') {
      if (env.LLM_PROVIDER === 'openai' && !env.OPENAI_API_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OPENAI_API_KEY'],
          message: 'AI_MODE=live + LLM_PROVIDER=openai에서는 OPENAI_API_KEY가 필요합니다',
        });
      }
      if (env.LLM_PROVIDER === 'anthropic' && !env.ANTHROPIC_API_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['ANTHROPIC_API_KEY'],
          message: 'AI_MODE=live + LLM_PROVIDER=anthropic에서는 ANTHROPIC_API_KEY가 필요합니다',
        });
      }
    }
    // SMTP 발송인데 접속 정보가 비면 첫 로그인 시도에서야 터진다 — 기동 시점에 막는다
    if (env.MAIL_MODE === 'smtp') {
      for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']) {
        if (!env[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `MAIL_MODE=smtp에서는 ${key}가 필요합니다`,
          });
        }
      }
    }
    // 모드가 live인데 키가 없으면 조용히 실패하는 대신 기동을 막는다
    if (env.PEXELS_MODE === 'live' && !env.PEXELS_API_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['PEXELS_API_KEY'],
        message: 'PEXELS_MODE=live에서는 PEXELS_API_KEY가 필요합니다 (docs/INTEGRATIONS.md)',
      });
    }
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
      // 결제를 켠 채로 운영하려면 빌링키 암호화 키와 웹훅 시크릿이 반드시 있어야 한다 (§11.7)
      if (env.TOSS_MODE === 'live') {
        if (env.BILLING_KEY_ENC_KEY.length < 32) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['BILLING_KEY_ENC_KEY'],
            message: 'TOSS_MODE=live에서는 32자 이상의 BILLING_KEY_ENC_KEY가 필요합니다',
          });
        }
        if (!env.TOSS_WEBHOOK_SECRET) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['TOSS_WEBHOOK_SECRET'],
            message: 'TOSS_MODE=live에서는 TOSS_WEBHOOK_SECRET이 필요합니다 (웹훅 위조 방지)',
          });
        }
      }
    }
  })
  .transform((env) => ({
    ...env,
    // 개발·테스트 편의 기본값 (production은 위에서 강제)
    SESSION_SECRET: env.SESSION_SECRET || 'dev-session-secret-32chars-minimum!!',
    // 미지정 시 production에서만 Secure — 명시값이 있으면 그것을 따른다
    COOKIE_SECURE:
      env.COOKIE_SECURE === undefined
        ? env.NODE_ENV === 'production'
        : env.COOKIE_SECURE === 'true',
    // 미지정 시 저장소 루트의 data/ (로컬 개발) — 운영은 .env에서 /data 지정
    DATA_DIR: env.DATA_DIR || defaultDataDir(),
    RENDER_BASE_URL: env.RENDER_BASE_URL || env.APP_BASE_URL || 'http://localhost:5173',
  }));

function defaultDataDir() {
  return path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../data');
}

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
