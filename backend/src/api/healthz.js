import pg from 'pg';
import { Redis } from 'ioredis';

// S00: 헬스체크는 pg 드라이버로 SELECT 1 (S01에서 Prisma 도입 후 교체 — SSOT §6 결정 기록).
// S15에서 큐 지연·디스크 사용률 검사로 확장한다 (설계서 §15.4).

async function checkDb(databaseUrl) {
  const pool = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 3000, max: 1 });
  try {
    await pool.query('SELECT 1');
    return 'ok';
  } catch {
    return 'down';
  } finally {
    await pool.end().catch(() => {});
  }
}

async function checkRedis(redisUrl) {
  const redis = new Redis(redisUrl, {
    connectTimeout: 3000,
    lazyConnect: true,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
  });
  try {
    await redis.connect();
    await redis.ping();
    return 'ok';
  } catch {
    return 'down';
  } finally {
    redis.disconnect();
  }
}

export async function healthzRoutes(app) {
  app.get('/healthz', async () => {
    const { config } = app;
    const [db, redis] = await Promise.all([
      checkDb(config.DATABASE_URL),
      config.QUEUE_MODE === 'inline' ? Promise.resolve('inline') : checkRedis(config.REDIS_URL),
    ]);
    const ok = db === 'ok' && redis !== 'down';
    return {
      status: ok ? 'ok' : 'degraded',
      uptime: Math.round(process.uptime()),
      queueMode: config.QUEUE_MODE,
      checks: { db, redis },
    };
  });
}
