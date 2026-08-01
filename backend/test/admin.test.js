import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { loadConfig } from '../src/config/index.js';
import { buildApp } from '../src/app.js';
import { loadTemplateRegistry } from '../src/templates/registry.js';

describe('템플릿 노출 오버라이드 (§12.9)', () => {
  const dataDir = path.join(process.cwd(), '.tmp-admin-test');

  afterAll(() => fs.rmSync(dataDir, { recursive: true, force: true }));

  it('토글이 /data에 남아 재기동 후에도 유지된다', () => {
    const registry = loadTemplateRegistry(undefined, { dataDir });
    const [first] = registry.listAll();
    expect(first.enabled).toBe(true);

    registry.setEnabled(first.id, false);
    expect(registry.has(first.id)).toBe(false);
    expect(registry.list().some((t) => t.id === first.id)).toBe(false);
    expect(() => registry.get(first.id)).toThrow();

    // 재기동 시뮬레이션 — 같은 dataDir로 새 레지스트리를 만든다
    const reloaded = loadTemplateRegistry(undefined, { dataDir });
    expect(reloaded.has(first.id)).toBe(false);
    expect(reloaded.listAll().find((t) => t.id === first.id).overridden).toBe(true);

    // 되돌리면 오버라이드가 사라진다(정의 파일 값과 같아지므로)
    reloaded.setEnabled(first.id, true);
    expect(loadTemplateRegistry(undefined, { dataDir }).listAll().find((t) => t.id === first.id).overridden).toBe(
      false
    );
  });

  it('없는 템플릿 토글은 404', () => {
    const registry = loadTemplateRegistry(undefined, { dataDir });
    expect(() => registry.setEnabled('no-such-template', false)).toThrow();
  });

  it('정의 파일은 건드리지 않는다', () => {
    const registry = loadTemplateRegistry(undefined, { dataDir });
    const [first] = registry.listAll();
    const file = path.join(process.cwd(), '../templates', first.id, 'template.json');
    const before = fs.readFileSync(file, 'utf8');
    registry.setEnabled(first.id, false);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    registry.setEnabled(first.id, true);
  });
});

describe('운영자 API', () => {
  let app;
  let admin;
  let normal;
  let adminSid;
  let userSid;
  let lastLink = null;

  const adminEmail = `test-admin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`;
  const userEmail = `test-normal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`;

  const asAdmin = () => ({ cookies: { ttalkak_sid: adminSid } });
  const asUser = () => ({ cookies: { ttalkak_sid: userSid } });

  async function loginAs(email) {
    await app.inject({ method: 'POST', url: '/api/auth/magic-link', payload: { email } });
    const token = new URL(lastLink).searchParams.get('token');
    const verify = await app.inject({ method: 'POST', url: '/api/auth/verify', payload: { token } });
    const cookie = [].concat(verify.headers['set-cookie']).find((c) => c?.startsWith('ttalkak_sid='));
    return decodeURIComponent(cookie.split(';')[0].split('=').slice(1).join('='));
  }

  beforeAll(async () => {
    app = await buildApp(
      loadConfig({
        ...process.env,
        NODE_ENV: 'test',
        QUEUE_MODE: 'inline',
        AI_MODE: 'mock',
        TOSS_MODE: 'mock',
        TOSS_SECRET_KEY: 'test_sk_mock',
        BILLING_KEY_ENC_KEY: 'test-billing-encryption-key-32chars!',
      }),
      {
        mailer: {
          async sendMagicLink(_to, link) {
            lastLink = link;
          },
        },
      }
    );

    adminSid = await loginAs(adminEmail);
    admin = await app.prisma.user.findUnique({ where: { email: adminEmail } });
    await app.prisma.user.update({ where: { id: admin.id }, data: { role: 'admin' } });

    userSid = await loginAs(userEmail);
    normal = await app.prisma.user.findUnique({ where: { email: userEmail } });
  });

  afterAll(async () => {
    for (const u of [admin, normal].filter(Boolean)) {
      await app.prisma.generationJob.deleteMany({ where: { userId: u.id } });
      await app.prisma.deck.deleteMany({ where: { userId: u.id } });
      await app.prisma.creditLedger.deleteMany({ where: { userId: u.id } });
      await app.prisma.user.delete({ where: { id: u.id } });
    }
    await app.close();
  });

  const ADMIN_ROUTES = [
    ['GET', '/api/admin/metrics'],
    ['GET', '/api/admin/users'],
    ['GET', '/api/admin/jobs'],
    ['GET', '/api/admin/templates'],
    ['GET', '/api/admin/assets'],
  ];

  it('일반 사용자는 모든 운영자 라우트에서 403', async () => {
    for (const [method, url] of ADMIN_ROUTES) {
      const res = await app.inject({ method, url, ...asUser() });
      expect(res.statusCode, url).toBe(403);
      expect(res.json().error.code).toBe('FORBIDDEN');
    }
  });

  it('비로그인은 401', async () => {
    for (const [method, url] of ADMIN_ROUTES) {
      expect((await app.inject({ method, url })).statusCode, url).toBe(401);
    }
  });

  it('일반 사용자는 크레딧 조정·토글도 막힌다 (쓰기 경로)', async () => {
    const adjust = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${normal.id}/credits`,
      ...asUser(),
      payload: { delta: 1000 },
    });
    expect(adjust.statusCode).toBe(403);

    const toggle = await app.inject({
      method: 'POST',
      url: '/api/admin/templates/biz-report-navy/enabled',
      ...asUser(),
      payload: { enabled: false },
    });
    expect(toggle.statusCode).toBe(403);
  });

  it('지표를 집계한다', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/admin/metrics', ...asAdmin() });
    expect(res.statusCode).toBe(200);
    const m = res.json().data;
    expect(m.users.total).toBeGreaterThan(0);
    expect(m.periodDays).toBe(30);
    expect(m.revenue).toHaveProperty('totalWon');
    expect(m.subscriptions).toHaveProperty('active');
    // 성공률은 잡이 없으면 null (0으로 나누지 않는다)
    expect(m.jobs.successRate === null || typeof m.jobs.successRate === 'number').toBe(true);
  });

  it('사용자를 이메일로 조회한다', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/admin/users?q=${encodeURIComponent(userEmail)}`,
      ...asAdmin(),
    });
    expect(res.statusCode).toBe(200);
    const { users, total } = res.json().data;
    expect(total).toBe(1);
    expect(users[0].email).toBe(userEmail);
    expect(users[0].credits).toBe(120); // 가입 보너스
    expect(users[0].planCode).toBe('free');
  });

  it('크레딧 수동 조정이 원장에 admin 사유로 남는다', async () => {
    const before = await app.credits.getBalance(normal.id);

    const grant = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${normal.id}/credits`,
      ...asAdmin(),
      payload: { delta: 500, note: '장애 보상' },
    });
    expect(grant.statusCode).toBe(200);
    expect(grant.json().data.balance).toBe(before + 500);

    const deduct = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${normal.id}/credits`,
      ...asAdmin(),
      payload: { delta: -200, note: '오지급 회수' },
    });
    expect(deduct.json().data.balance).toBe(before + 300);

    const entries = await app.prisma.creditLedger.findMany({
      where: { userId: normal.id, reason: 'admin' },
      orderBy: { id: 'desc' },
      take: 2,
    });
    expect(entries.map((e) => e.delta).sort((a, b) => a - b)).toEqual([-200, 500]);
    expect(entries.every((e) => e.refType === 'admin')).toBe(true);
  });

  it('0 조정과 없는 사용자는 거부된다', async () => {
    const zero = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${normal.id}/credits`,
      ...asAdmin(),
      payload: { delta: 0 },
    });
    expect(zero.statusCode).toBe(400);

    const missing = await app.inject({
      method: 'POST',
      url: '/api/admin/users/00000000-0000-0000-0000-000000000000/credits',
      ...asAdmin(),
      payload: { delta: 10 },
    });
    expect(missing.statusCode).toBe(404);
  });

  it('잔액보다 큰 차감은 막힌다 (원장 음수 방지)', async () => {
    const balance = await app.credits.getBalance(normal.id);
    const res = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${normal.id}/credits`,
      ...asAdmin(),
      payload: { delta: -(balance + 1) },
    });
    expect(res.statusCode).toBe(402);
    expect(await app.credits.getBalance(normal.id)).toBe(balance);
  });

  it('잡 로그를 상태로 거른다', async () => {
    await app.prisma.generationJob.create({
      data: { userId: normal.id, type: 'deck', status: 'failed', error: '테스트 실패' },
    });
    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/jobs?status=failed',
      ...asAdmin(),
    });
    expect(res.statusCode).toBe(200);
    const { jobs } = res.json().data;
    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs.every((j) => j.status === 'failed')).toBe(true);
    expect(jobs[0].email).toBeTruthy(); // 사용자 이메일이 함께 나온다
  });

  it('템플릿 토글이 갤러리에 즉시 반영되고 되돌릴 수 있다', async () => {
    const listed = await app.inject({ method: 'GET', url: '/api/templates' });
    const target = listed.json().data.templates[0].id;

    const off = await app.inject({
      method: 'POST',
      url: `/api/admin/templates/${target}/enabled`,
      ...asAdmin(),
      payload: { enabled: false },
    });
    expect(off.statusCode).toBe(200);
    expect(off.json().data.enabled).toBe(false);

    const after = await app.inject({ method: 'GET', url: '/api/templates' });
    expect(after.json().data.templates.some((t) => t.id === target)).toBe(false);

    await app.inject({
      method: 'POST',
      url: `/api/admin/templates/${target}/enabled`,
      ...asAdmin(),
      payload: { enabled: true },
    });
    const restored = await app.inject({ method: 'GET', url: '/api/templates' });
    expect(restored.json().data.templates.some((t) => t.id === target)).toBe(true);
  });

  it('자산 목록·상태 토글', async () => {
    const list = await app.inject({ method: 'GET', url: '/api/admin/assets?limit=1', ...asAdmin() });
    expect(list.statusCode).toBe(200);
    const asset = list.json().data.assets[0];
    if (!asset) return; // 시드가 없는 환경에서는 건너뛴다

    const off = await app.inject({
      method: 'POST',
      url: `/api/admin/assets/${asset.id}/enabled`,
      ...asAdmin(),
      payload: { enabled: false },
    });
    expect(off.json().data.enabled).toBe(false);
    await app.inject({
      method: 'POST',
      url: `/api/admin/assets/${asset.id}/enabled`,
      ...asAdmin(),
      payload: { enabled: true },
    });
  });
});
