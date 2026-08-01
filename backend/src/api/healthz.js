import { Redis } from 'ioredis';

// S15에서 큐 지연·디스크 사용률 검사로 확장한다 (설계서 §15.4).

async function withTimeout(promise, ms) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function checkDb(prisma) {
  try {
    await withTimeout(prisma.$queryRaw`SELECT 1`, 3000);
    return 'ok';
  } catch {
    return 'down';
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
    const { config, prisma } = app;
    const [db, redis] = await Promise.all([
      checkDb(prisma),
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
