import { Redis } from 'ioredis';

// TTL 키-값 저장 추상화 — 세션·매직링크 토큰·OAuth state가 공유한다.
// QUEUE_MODE=redis → Redis, inline → 인메모리(단일 프로세스 개발·테스트 전용, SSOT §2).

function createMemoryKv() {
  const store = new Map(); // key → { value, expiresAt }

  function sweep() {
    const now = Date.now();
    for (const [key, entry] of store) {
      if (entry.expiresAt <= now) store.delete(key);
    }
  }

  return {
    async get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt <= Date.now()) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    async set(key, value, ttlSeconds) {
      if (store.size > 10_000) sweep(); // 폭주 방지 — 개발용 상한
      store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    },
    async del(key) {
      store.delete(key);
    },
    async close() {
      store.clear();
    },
  };
}

function createRedisKv(redisUrl) {
  const redis = new Redis(redisUrl, { connectTimeout: 3000 });
  return {
    async get(key) {
      const raw = await redis.get(key);
      return raw === null ? null : JSON.parse(raw);
    },
    async set(key, value, ttlSeconds) {
      await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    },
    async del(key) {
      await redis.del(key);
    },
    async close() {
      await redis.quit();
    },
  };
}

export function createKv(config) {
  return config.QUEUE_MODE === 'redis' ? createRedisKv(config.REDIS_URL) : createMemoryKv();
}
