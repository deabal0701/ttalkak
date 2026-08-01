import { RateLimiterMemory, RateLimiterRedis } from 'rate-limiter-flexible';
import { Redis } from 'ioredis';
import { AppError, ErrorCodes } from './errors.js';

// 레이트리밋 (설계서 §10.2) — QUEUE_MODE=redis면 Redis 카운터, inline이면 메모리.
// Nginx limit_req의 L7 이전 1차 방어는 S16에서 병행 구성한다.

let sharedRedis;

function getRedis(config) {
  if (!sharedRedis) {
    sharedRedis = new Redis(config.REDIS_URL, { connectTimeout: 3000, enableOfflineQueue: false });
  }
  return sharedRedis;
}

/**
 * @param {object} config 앱 config
 * @param {{keyPrefix: string, points: number, duration: number}} opts duration은 초
 * @returns preHandler로 쓸 수 있는 소비 함수: consume(key) — 초과 시 RATE_LIMITED
 */
export function createRateLimiter(config, { keyPrefix, points, duration }) {
  const limiter =
    config.QUEUE_MODE === 'redis'
      ? new RateLimiterRedis({ storeClient: getRedis(config), keyPrefix, points, duration })
      : new RateLimiterMemory({ keyPrefix, points, duration });

  return async function consume(key) {
    try {
      await limiter.consume(key);
    } catch (err) {
      if (err instanceof Error) throw err;
      throw new AppError(ErrorCodes.RATE_LIMITED, '요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요', 429);
    }
  };
}

export async function closeRateLimitRedis() {
  if (sharedRedis) {
    await sharedRedis.quit().catch(() => {});
    sharedRedis = undefined;
  }
}
