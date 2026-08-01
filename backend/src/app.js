import Fastify from 'fastify';
import { healthzRoutes } from './api/healthz.js';
import { authRoutes } from './api/auth.js';
import { templateRoutes } from './api/templates.js';
import { authPlugin } from './plugins/auth.js';
import { loadTemplateRegistry } from './templates/registry.js';
import { createPrisma } from './lib/prisma.js';
import { createKv } from './lib/kv.js';
import { createMailer } from './lib/mailer.js';
import { createRateLimiter, closeRateLimitRedis } from './lib/rate-limit.js';
import { createCreditService } from './services/credits.js';
import { createAuthService } from './services/auth.js';
import { createOauthService } from './services/oauth.js';
import { createUserService } from './services/users.js';

export async function buildApp(config, { prisma, mailer } = {}) {
  const app = Fastify({
    logger:
      config.NODE_ENV === 'development'
        ? { transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss' } } }
        : config.NODE_ENV === 'production',
    trustProxy: true, // Nginx 뒤에서 클라이언트 IP 보존 (rate limit 키)
  });

  // ---- 인프라 ----
  app.decorate('config', config);
  app.decorate('prisma', prisma ?? createPrisma(config.DATABASE_URL));
  app.decorate('kv', createKv(config));
  app.decorate('templates', loadTemplateRegistry()); // 잘못된 정의는 여기서 기동 실패
  app.decorate('rateLimiters', {
    magicLink: createRateLimiter(config, { keyPrefix: 'rl:ml', points: 5, duration: 60 * 15 }),
  });

  // ---- 서비스 ----
  const credits = createCreditService(app.prisma);
  app.decorate('credits', credits);
  app.decorate(
    'authService',
    createAuthService({
      prisma: app.prisma,
      kv: app.kv,
      mailer: mailer ?? createMailer(config, app.log),
      credits,
      config,
      logger: app.log,
    })
  );
  app.decorate('oauthService', createOauthService(config));
  app.decorate('userService', createUserService({ prisma: app.prisma, credits }));

  app.addHook('onClose', async () => {
    await app.kv.close();
    await closeRateLimitRedis();
    await app.prisma.$disconnect();
  });

  // ---- 플러그인·라우트 ----
  await app.register(authPlugin);
  app.register(healthzRoutes);
  app.register(authRoutes);
  app.register(templateRoutes);

  // 공통 에러 봉투 (설계서 §10) — code는 클라이언트 분기용 상수
  app.setErrorHandler((err, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    else req.log.info({ code: err.code, msg: err.message });
    reply.status(status).send({
      error: {
        code: err.code && typeof err.code === 'string' ? err.code : 'INTERNAL_ERROR',
        message: status >= 500 ? '서버 오류가 발생했습니다' : err.message,
      },
    });
  });

  app.setNotFoundHandler((req, reply) => {
    reply.status(404).send({ error: { code: 'NOT_FOUND', message: '리소스를 찾을 수 없습니다' } });
  });

  return app;
}
