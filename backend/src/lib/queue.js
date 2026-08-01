import { EventEmitter } from 'node:events';

// 잡 큐 어댑터 (SSOT §2) — QUEUE_MODE=redis면 BullMQ, inline이면 동일 프로세스 실행.
// 진행률은 어느 모드에서든 프로세스 내 EventEmitter로 흐른다 (설계서 §2 프로세스 구성 노트).

const DEFAULT_CONCURRENCY = 5; // 설계서 §16 동시 생성 5

/** 인메모리 큐 — 단일 프로세스 개발·테스트 전용 */
function createInlineQueue({ name, handler, concurrency, logger }) {
  const pending = [];
  let running = 0;

  function pump() {
    while (running < concurrency && pending.length > 0) {
      const job = pending.shift();
      running += 1;
      Promise.resolve()
        .then(() => handler(job))
        .catch((err) => logger.error({ err, queue: name, jobId: job.id }, '잡 처리 실패'))
        .finally(() => {
          running -= 1;
          pump();
        });
    }
  }

  return {
    mode: 'inline',
    async add(id, data) {
      pending.push({ id, data });
      setImmediate(pump);
    },
    async close() {
      pending.length = 0;
    },
    stats: () => ({ waiting: pending.length, active: running }),
  };
}

function createRedisQueue({ name, handler, concurrency, redisUrl, logger }) {
  // 동적 import — inline 모드에서는 BullMQ/ioredis 연결을 만들지 않는다.
  let queue;
  let worker;
  const ready = (async () => {
    const { Queue, Worker } = await import('bullmq');
    const connection = { url: redisUrl };
    queue = new Queue(name, { connection });
    worker = new Worker(name, async (job) => handler({ id: job.data.id, data: job.data.data }), {
      connection,
      concurrency,
    });
    worker.on('failed', (job, err) => logger.error({ err, jobId: job?.data?.id }, '잡 처리 실패'));
  })();

  return {
    mode: 'redis',
    async add(id, data) {
      await ready;
      await queue.add(name, { id, data }, { removeOnComplete: 100, removeOnFail: 500 });
    },
    async close() {
      await ready;
      await worker.close();
      await queue.close();
    },
    stats: async () => {
      await ready;
      return { waiting: await queue.getWaitingCount(), active: await queue.getActiveCount() };
    },
  };
}

/**
 * @param {object} opts { name, handler, concurrency?, config, logger }
 */
export function createQueue({ name, handler, concurrency = DEFAULT_CONCURRENCY, config, logger }) {
  return config.QUEUE_MODE === 'redis'
    ? createRedisQueue({ name, handler, concurrency, redisUrl: config.REDIS_URL, logger })
    : createInlineQueue({ name, handler, concurrency, logger });
}

/** 잡 진행률 버스 — 워커가 emit, SSE 라우트가 subscribe */
export function createProgressBus() {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(200);
  const lastEvent = new Map(); // jobId → 최근 이벤트 (구독 지연 대비 리플레이)

  return {
    publish(jobId, event) {
      lastEvent.set(jobId, event);
      if (event.type === 'done' || event.type === 'error') {
        // 종료 이벤트는 잠시 보관 후 정리 (늦은 구독자도 결과를 받도록)
        setTimeout(() => lastEvent.delete(jobId), 60_000).unref?.();
      }
      emitter.emit(jobId, event);
    },
    subscribe(jobId, listener) {
      const last = lastEvent.get(jobId);
      if (last) listener(last);
      emitter.on(jobId, listener);
      return () => emitter.off(jobId, listener);
    },
  };
}
