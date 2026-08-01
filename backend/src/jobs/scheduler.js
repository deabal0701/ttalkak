import fs from 'node:fs';
import path from 'node:path';

// 스케줄러 (설계서 §11.3 · §15.4) — 앱 내 node-cron. 별도 워커 프로세스를 두지 않는다(단일 VM).
//
// VM 재부팅 등으로 크론이 통째로 유실될 수 있으므로, **기동 시 마지막 실행 시각을 보고
// 하루가 지났으면 즉시 보충 실행**한다. 모든 잡이 멱등이라 중복 실행은 안전하다(§11.3).
// 마지막 실행 시각은 `<DATA_DIR>/job-state.json`에 둔다 — 재기동 후에도 남아야 하므로
// 인메모리 KV로는 부족하고, 히스토리가 필요할 만큼 복잡하지도 않아 파일로 충분하다.

const DAY_MS = 24 * 60 * 60 * 1000;
const STATE_FILE = 'job-state.json';

function readState(dataDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, STATE_FILE), 'utf8'));
  } catch {
    return {};
  }
}

function writeState(dataDir, state) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, STATE_FILE), JSON.stringify(state, null, 2));
}

/** 마지막 실행 이후 하루가 지났는가 — 기동 시 보충 실행 판정 */
export function isDue(lastRunAt, now = new Date(), intervalMs = DAY_MS) {
  if (!lastRunAt) return true;
  return now.getTime() - new Date(lastRunAt).getTime() >= intervalMs;
}

/**
 * @param {object} deps
 * @param {object} deps.jobs 이름 → 실행 함수 맵
 */
export function createScheduler({ jobs, config, logger }) {
  const dataDir = config.DATA_DIR;
  let state = readState(dataDir);
  const tasks = [];

  /** 잡 1건 실행 — 실패해도 다른 잡과 프로세스에 영향을 주지 않는다 */
  async function run(name, { trigger = 'cron' } = {}) {
    const job = jobs[name];
    if (!job) throw new Error(`알 수 없는 잡: ${name}`);

    const startedAt = Date.now();
    try {
      const result = await job({ now: new Date() });
      state = { ...state, [name]: { lastRunAt: new Date().toISOString(), status: 'ok' } };
      writeState(dataDir, state);
      logger.info({ job: name, trigger, ms: Date.now() - startedAt, result }, '스케줄 잡 완료');
      return { ok: true, result };
    } catch (err) {
      // 실패해도 lastRunAt을 남기지 않는다 — 다음 기동 때 보충 실행되게
      logger.error({ err, job: name, trigger, ms: Date.now() - startedAt }, '스케줄 잡 실패');
      return { ok: false, error: err.message };
    }
  }

  /**
   * 기동 시 보충 실행 (§11.3) — 마지막 실행이 하루 넘게 지난 잡만 즉시 돌린다.
   * 서버 기동을 막지 않도록 await하지 않고 백그라운드로 흘린다.
   */
  async function catchUp({ now = new Date() } = {}) {
    const due = Object.keys(jobs).filter((name) => isDue(state[name]?.lastRunAt, now));
    if (due.length === 0) return { ran: [] };

    logger.info({ jobs: due }, '기동 시 보충 실행');
    for (const name of due) await run(name, { trigger: 'catchup' });
    return { ran: due };
  }

  /** 크론 등록 — node-cron은 여기서만 동적 import한다(테스트는 크론 없이 잡만 검증) */
  async function start() {
    if (!config.SCHEDULER_ENABLED) {
      logger.info('SCHEDULER_ENABLED=false — 크론을 등록하지 않습니다');
      return { registered: [] };
    }
    const cron = (await import('node-cron')).default;
    const timezone = 'Asia/Seoul';

    // 갱신 결제는 02:00, 정리 잡은 03:00, 리포트는 09:00 (§11.3 · §15.4)
    const schedule = [
      ['renewSubscriptions', '0 2 * * *'],
      ['reconcilePayments', '30 2 * * *'],
      ['expireCredits', '0 3 * * *'],
      ['purgeExports', '10 3 * * *'],
      ['purgeUploads', '20 3 * * *'],
      ['purgeWithdrawnUsers', '30 3 * * *'],
      ['dailyReport', '0 9 * * *'],
    ];

    for (const [name, expression] of schedule) {
      if (!jobs[name]) continue;
      tasks.push(cron.schedule(expression, () => run(name), { timezone }));
    }
    logger.info({ count: tasks.length, timezone }, '스케줄러 등록 완료');

    // 등록 직후 보충 실행 — 기동을 막지 않도록 백그라운드
    catchUp().catch((err) => logger.error({ err }, '보충 실행 실패'));
    return { registered: schedule.map(([name]) => name) };
  }

  function stop() {
    for (const task of tasks) task.stop();
    tasks.length = 0;
  }

  return { run, catchUp, start, stop, state: () => state, jobNames: () => Object.keys(jobs) };
}
