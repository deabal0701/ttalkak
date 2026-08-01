import Fastify from 'fastify';
import { healthzRoutes } from './api/healthz.js';
import { createPrisma } from './lib/prisma.js';

export function buildApp(config, { prisma } = {}) {
  const app = Fastify({
    logger:
      config.NODE_ENV === 'development'
        ? { transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss' } } }
        : config.NODE_ENV === 'production',
  });

  app.decorate('config', config);
  app.decorate('prisma', prisma ?? createPrisma(config.DATABASE_URL));
  app.addHook('onClose', async () => {
    await app.prisma.$disconnect();
  });

  app.register(healthzRoutes);

  // 공통 에러 봉투 (설계서 §10) — 이후 단계에서 에러 코드 체계와 함께 확장
  app.setErrorHandler((err, req, reply) => {
    req.log.error(err);
    const status = err.statusCode ?? 500;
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
