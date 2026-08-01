import { describe, it, expect, afterEach } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config/index.js';

// DB 연결 불가 환경에서도 도는 테스트 — healthz는 200 + degraded로 응답해야 한다.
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
  it('DB가 죽어 있어도 200과 상태 정보를 반환한다', async () => {
    app = await buildApp(testConfig);
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('degraded');
    expect(body.checks.db).toBe('down');
    expect(body.checks.redis).toBe('inline');
  });

  it('없는 경로는 에러 봉투로 404를 반환한다', async () => {
    app = await buildApp(testConfig);
    const res = await app.inject({ method: 'GET', url: '/no-such-route' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('NOT_FOUND');
  });
});
