import fs from 'node:fs';
import { Redis } from 'ioredis';

// 헬스체크 (설계서 §15.4) — DB·Redis·큐 지연·디스크 사용률.
// 외형 감시(Better Uptime 등)가 이 응답 하나로 상태를 판단할 수 있어야 한다.

/** 디스크 사용률 경보 임계치 (§15.4) */
export const DISK_WARN_RATIO = 0.8;
/** 큐 대기가 이보다 길면 워커가 밀리고 있다고 본다 */
export const QUEUE_WARN_DEPTH = 50;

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

/** 큐 적체 — 어댑터가 카운트를 못 주면 unknown(장애로 보지 않는다) */
export async function checkQueues(queues) {
  const depth = {};
  let worst = 'ok';
  for (const [name, queue] of Object.entries(queues)) {
    try {
      const counts = await withTimeout(Promise.resolve(queue.stats()), 2000);
      const total = (counts?.waiting ?? 0) + (counts?.active ?? 0);
      depth[name] = total;
      if (total >= QUEUE_WARN_DEPTH) worst = 'backlogged';
    } catch {
      depth[name] = null;
      if (worst === 'ok') worst = 'unknown';
    }
  }
  return { status: worst, depth };
}

/** 디스크 사용률 — /data가 차면 내보내기·업로드가 전부 실패한다 (§15.4 80% 경보) */
export function checkDisk(dataDir) {
  try {
    const stats = fs.statfsSync(dataDir);
    const total = stats.blocks * stats.bsize;
    const free = stats.bavail * stats.bsize;
    if (!total) return { status: 'unknown' };
    const usedRatio = 1 - free / total;
    return {
      status: usedRatio >= DISK_WARN_RATIO ? 'warn' : 'ok',
      usedPercent: Math.round(usedRatio * 1000) / 10,
    };
  } catch {
    // statfs 미지원 플랫폼이거나 경로가 없을 때 — 장애로 취급하지 않는다
    return { status: 'unknown' };
  }
}

export async function healthzRoutes(app) {
  app.get('/healthz', async (req, reply) => {
    const { config, prisma } = app;
    const [db, redis, queues] = await Promise.all([
      checkDb(prisma),
      config.QUEUE_MODE === 'inline' ? Promise.resolve('inline') : checkRedis(config.REDIS_URL),
      checkQueues({ generation: app.generationQueue, export: app.exportQueue }),
    ]);
    const disk = checkDisk(config.DATA_DIR);

    // db·redis가 죽으면 장애(503). 큐 적체·디스크 경고는 degraded로 알리되 200을 유지한다.
    const down = db === 'down' || redis === 'down';
    const degraded = queues.status === 'backlogged' || disk.status === 'warn';
    if (down) reply.status(503);

    return {
      status: down ? 'down' : degraded ? 'degraded' : 'ok',
      uptime: Math.round(process.uptime()),
      queueMode: config.QUEUE_MODE,
      checks: {
        db,
        redis,
        queue: queues.status,
        queueDepth: queues.depth,
        disk: disk.status,
        ...(disk.usedPercent === undefined ? {} : { diskUsedPercent: disk.usedPercent }),
      },
      jobs: app.scheduler?.state() ?? {},
    };
  });
}
