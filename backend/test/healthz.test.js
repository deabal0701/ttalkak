import { describe, it, expect, afterEach } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config/index.js';

// DB 연결 불가 환경에서도 도는 테스트 — healthz가 스스로 죽지 않고 상태를 알려야 한다.
// DB가 죽으면 503으로 응답해 외형 감시(Better Uptime 등)가 경보를 울릴 수 있게 한다 (§15.4).
const testConfig = loadConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://nouser:nopass@127.0.0.1:1/nodb',
  QUEUE_MODE: 'inline',
});

let app;
afterEach(async () => {
  if (app) await app.close();
});

describe('/healthz', () => {
  it('DB가 죽으면 503 + down으로 알리고, 응답 자체는 정상 반환한다', async () => {
    app = await buildApp(testConfig);
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(503);
    const body = res.json();
    expect(body.status).toBe('down');
    expect(body.checks.db).toBe('down');
    expect(body.checks.redis).toBe('inline');
  });

  it('큐 깊이·디스크·잡 실행 이력을 함께 보고한다 (§15.4)', async () => {
    app = await buildApp(testConfig);
    const body = (await app.inject({ method: 'GET', url: '/healthz' })).json();
    expect(body.checks).toHaveProperty('queue');
    expect(body.checks.queueDepth).toHaveProperty('generation');
    expect(body.checks.queueDepth).toHaveProperty('export');
    expect(['ok', 'warn', 'unknown']).toContain(body.checks.disk);
    expect(body).toHaveProperty('jobs');
  });

  it('없는 경로는 에러 봉투로 404를 반환한다', async () => {
    app = await buildApp(testConfig);
    const res = await app.inject({ method: 'GET', url: '/no-such-route' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('NOT_FOUND');
  });
});
