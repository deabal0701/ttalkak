import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { loadConfig } from '../src/config/index.js';
import { buildApp } from '../src/app.js';
import { isDue, createScheduler } from '../src/jobs/scheduler.js';
import { estimateCostKrw } from '../src/jobs/report.js';
import { maskEmail, maskId, createNotifier } from '../src/lib/observability.js';
import { checkDisk, checkQueues, QUEUE_WARN_DEPTH } from '../src/api/healthz.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (n) => new Date(Date.now() - n * DAY_MS);

describe('PII 마스킹 (§14 감사 로그)', () => {
  it('이메일 로컬파트를 가린다', () => {
    expect(maskEmail('hong@example.com')).toBe('ho**@example.com');
    expect(maskEmail('a@b.com')).toBe('a*@b.com');
    expect(maskEmail('')).toBe('');
    expect(maskEmail('notanemail')).toBe('***');
  });

  it('UUID는 앞 8자만 남긴다', () => {
    expect(maskId('c1d9d67d-891a-476b-9f35-a024f50ade18')).toBe('c1d9d67d…');
    expect(maskId('short')).toBe('short');
  });
});

describe('감사 로그 (§14 · §11.7)', () => {
  it('event·audit 표식과 마스킹된 식별자만 남긴다', async () => {
    const { createAuditLog } = await import('../src/lib/observability.js');
    const captured = [];
    const audit = createAuditLog({
      child: () => ({ info: (fields, msg) => captured.push({ fields, msg }) }),
    });

    audit('payment.approved', {
      userId: 'c1d9d67d-891a-476b-9f35-a024f50ade18',
      email: 'hong@example.com',
      amount: 14900,
    });

    const [entry] = captured;
    expect(entry.msg).toBe('audit:payment.approved');
    expect(entry.fields.userId).toBe('c1d9d67d…');
    expect(entry.fields.email).toBe('ho**@example.com');
    expect(entry.fields.amount).toBe(14900); // 금액 등 비-PII는 그대로
    // 원문 PII가 남으면 안 된다
    expect(JSON.stringify(entry.fields)).not.toContain('hong@example.com');
    expect(JSON.stringify(entry.fields)).not.toContain('891a-476b');
  });
});

describe('보충 실행 판정 (§11.3)', () => {
  it('한 번도 안 돌았거나 하루가 지났으면 대상', () => {
    const now = new Date('2026-08-02T02:00:00Z');
    expect(isDue(null, now)).toBe(true);
    expect(isDue('2026-08-01T01:00:00Z', now)).toBe(true); // 25시간 전
    expect(isDue('2026-08-01T03:00:00Z', now)).toBe(false); // 23시간 전
  });
});

describe('원가 추정 (계획서 §5.3)', () => {
  it('모델별 단가로 계산하고 모르는 모델은 Sonnet 기준', () => {
    // Sonnet: in 6K × $3 + out 10K × $15 = $0.168 → 약 235원
    const cost = estimateCostKrw([
      { model: 'claude-sonnet-5', tokensIn: 6000, tokensOut: 10000 },
    ]);
    expect(cost).toBeGreaterThan(200);
    expect(cost).toBeLessThan(280);

    expect(estimateCostKrw([])).toBe(0);
    expect(estimateCostKrw([{ model: null, tokensIn: 6000, tokensOut: 10000 }])).toBe(cost);
    // Haiku는 훨씬 싸야 한다
    expect(
      estimateCostKrw([{ model: 'claude-haiku-4-5', tokensIn: 6000, tokensOut: 10000 }])
    ).toBeLessThan(cost);
  });
});

describe('헬스체크 확장 (§15.4)', () => {
  it('디스크 사용률을 읽고, 없는 경로는 unknown', () => {
    const ok = checkDisk(process.cwd());
    expect(['ok', 'warn']).toContain(ok.status);
    expect(ok.usedPercent).toBeGreaterThanOrEqual(0);
    expect(checkDisk('/no/such/path/for/sure').status).toBe('unknown');
  });

  it('큐 적체를 임계치로 판정하고, 조회 실패는 unknown', async () => {
    const idle = await checkQueues({ q: { stats: () => ({ waiting: 1, active: 0 }) } });
    expect(idle.status).toBe('ok');
    expect(idle.depth.q).toBe(1);

    const busy = await checkQueues({
      q: { stats: () => ({ waiting: QUEUE_WARN_DEPTH, active: 0 }) },
    });
    expect(busy.status).toBe('backlogged');

    const broken = await checkQueues({
      q: {
        stats: () => {
          throw new Error('boom');
        },
      },
    });
    expect(broken.status).toBe('unknown');
    expect(broken.depth.q).toBe(null);
  });
});

describe('스케줄러', () => {
  const dataDir = path.join(process.cwd(), '.tmp-scheduler-test');
  const logger = { info() {}, warn() {}, error() {}, debug() {} };

  beforeEach(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  afterAll(() => fs.rmSync(dataDir, { recursive: true, force: true }));

  it('실행 시각을 파일에 남겨 재기동 후에도 보충 실행을 판단한다', async () => {
    let runs = 0;
    const make = () =>
      createScheduler({
        jobs: {
          sample: async () => {
            runs += 1;
            return { ok: true };
          },
        },
        config: { DATA_DIR: dataDir, SCHEDULER_ENABLED: false },
        logger,
      });

    const first = make();
    expect((await first.catchUp()).ran).toEqual(['sample']); // 기록이 없으니 실행
    expect(runs).toBe(1);

    // 같은 프로세스에서 다시 → 하루가 안 지났으므로 실행 안 함
    expect((await first.catchUp()).ran).toEqual([]);

    // 재기동 시뮬레이션 — 파일에서 상태를 읽어 여전히 실행하지 않는다
    expect((await make().catchUp()).ran).toEqual([]);
    expect(runs).toBe(1);

    // 하루 뒤로 시각을 옮기면 보충 실행된다
    expect((await make().catchUp({ now: new Date(Date.now() + DAY_MS + 1000) })).ran).toEqual([
      'sample',
    ]);
    expect(runs).toBe(2);
  });

  it('잡이 실패하면 실행 시각을 남기지 않아 다음 기동에 재시도한다', async () => {
    const scheduler = createScheduler({
      jobs: {
        broken: async () => {
          throw new Error('의도된 실패');
        },
      },
      config: { DATA_DIR: dataDir, SCHEDULER_ENABLED: false },
      logger,
    });

    const result = await scheduler.run('broken');
    expect(result.ok).toBe(false);
    expect(scheduler.state().broken).toBeUndefined();
    expect((await scheduler.catchUp()).ran).toEqual(['broken']); // 여전히 대상
  });

  it('SCHEDULER_ENABLED=false면 크론을 등록하지 않는다', async () => {
    const scheduler = createScheduler({
      jobs: { sample: async () => ({}) },
      config: { DATA_DIR: dataDir, SCHEDULER_ENABLED: false },
      logger,
    });
    expect((await scheduler.start()).registered).toEqual([]);
  });
});

describe('정리 잡 (§14 보관 기간)', () => {
  let app;
  let user;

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
        SCHEDULER_ENABLED: 'false',
      })
    );
    user = await app.prisma.user.create({
      data: { email: `test-jobs-${Date.now()}@test.local`, authProvider: 'email' },
    });
  });

  afterAll(async () => {
    if (user) {
      await app.prisma.exportFile.deleteMany({ where: { deck: { userId: user.id } } });
      await app.prisma.userAsset.deleteMany({ where: { userId: user.id } });
      await app.prisma.deck.deleteMany({ where: { userId: user.id } });
      await app.prisma.creditLedger.deleteMany({ where: { userId: user.id } });
      await app.prisma.payment.deleteMany({ where: { userId: user.id } });
      await app.prisma.user.deleteMany({ where: { id: user.id } });
    }
    await app.close();
  });

  async function makeDeck() {
    return app.prisma.deck.create({
      data: {
        userId: user.id,
        title: '정리 잡 테스트',
        templateId: 'biz-report-navy',
        doc: { version: 1, templateId: 'biz-report-navy', locale: 'ko', slides: [] },
        status: 'ready',
      },
    });
  }

  it('내보내기 7일·업로드 30일 파기 (파일까지 삭제)', async () => {
    const deck = await makeDeck();
    const dataDir = app.config.DATA_DIR;
    const exportPath = path.join(dataDir, 'exports', 'job-test.pdf');
    const uploadPath = path.join(dataDir, 'uploads', 'job-test.txt');
    fs.mkdirSync(path.dirname(exportPath), { recursive: true });
    fs.mkdirSync(path.dirname(uploadPath), { recursive: true });
    fs.writeFileSync(exportPath, 'x');
    fs.writeFileSync(uploadPath, 'y');

    await app.prisma.exportFile.create({
      data: {
        deckId: deck.id,
        format: 'pdf',
        filePath: '/data/exports/job-test.pdf',
        createdAt: daysAgo(8),
      },
    });
    await app.prisma.userAsset.create({
      data: {
        userId: user.id,
        kind: 'upload_doc',
        filePath: '/data/uploads/job-test.txt',
        mime: 'text/plain',
        sizeBytes: 1,
        createdAt: daysAgo(31),
      },
    });
    // 기간이 안 된 건은 남아야 한다
    const fresh = await app.prisma.userAsset.create({
      data: {
        userId: user.id,
        kind: 'upload_doc',
        filePath: '/data/uploads/fresh.txt',
        mime: 'text/plain',
        sizeBytes: 1,
      },
    });

    expect((await app.maintenance.purgeExports()).removed).toBe(1);
    expect(fs.existsSync(exportPath)).toBe(false);

    expect((await app.maintenance.purgeUploads()).removed).toBe(1);
    expect(fs.existsSync(uploadPath)).toBe(false);
    expect(await app.prisma.userAsset.findUnique({ where: { id: fresh.id } })).toBeTruthy();

    // 재실행해도 대상이 없다 (멱등)
    expect((await app.maintenance.purgeExports()).removed).toBe(0);
    expect((await app.maintenance.purgeUploads()).removed).toBe(0);
  });

  it('이미 없는 파일이어도 레코드는 정리된다', async () => {
    const deck = await makeDeck();
    await app.prisma.exportFile.create({
      data: {
        deckId: deck.id,
        format: 'pdf',
        filePath: '/data/exports/does-not-exist.pdf',
        createdAt: daysAgo(9),
      },
    });
    expect((await app.maintenance.purgeExports()).removed).toBe(1);
  });

  it('크레딧 유효기간 만료 — 잔액 이상 빼지 않고 두 번 세지 않는다', async () => {
    await app.prisma.creditLedger.deleteMany({ where: { userId: user.id } });
    await app.credits.grant(user.id, 400, {
      reason: 'purchase',
      expiresAt: daysAgo(1), // 이미 만료된 팩
    });
    await app.credits.grant(user.id, 100, { reason: 'sub_grant' });
    expect(await app.credits.getBalance(user.id)).toBe(500);

    const first = await app.maintenance.expireCredits();
    expect(first.credits).toBe(400);
    expect(await app.credits.getBalance(user.id)).toBe(100);

    // 재실행 — 같은 lot을 다시 세지 않는다 (expiredAt 표식)
    const second = await app.maintenance.expireCredits();
    expect(second.users).toBe(0);
    expect(await app.credits.getBalance(user.id)).toBe(100);
  });

  it('잔액이 지급액보다 적으면 잔액까지만 소멸한다', async () => {
    await app.prisma.creditLedger.deleteMany({ where: { userId: user.id } });
    await app.credits.grant(user.id, 400, { reason: 'purchase', expiresAt: daysAgo(1) });
    await app.credits.charge(user.id, 350, { reason: 'generation', refType: 'job' });
    expect(await app.credits.getBalance(user.id)).toBe(50);

    await app.maintenance.expireCredits();
    expect(await app.credits.getBalance(user.id)).toBe(0); // 음수가 되지 않는다
  });

  it('탈퇴 30일 경과 계정 완전 삭제 — 결제 기록은 남기고 연결만 끊는다', async () => {
    const victim = await app.prisma.user.create({
      data: {
        email: `test-purge-${Date.now()}@test.local`,
        authProvider: 'email',
        deletedAt: daysAgo(31),
      },
    });
    const deck = await app.prisma.deck.create({
      data: {
        userId: victim.id,
        title: '삭제 대상',
        templateId: 'biz-report-navy',
        doc: { version: 1, templateId: 'biz-report-navy', locale: 'ko', slides: [] },
        status: 'ready',
      },
    });
    await app.prisma.generationJob.create({
      data: { userId: victim.id, deckId: deck.id, type: 'deck', status: 'succeeded' },
    });
    const payment = await app.prisma.payment.create({
      data: {
        userId: victim.id,
        type: 'subscription',
        orderId: `purge-test-${Date.now()}`,
        amount: 14900,
        status: 'paid',
        paidAt: new Date(),
      },
    });

    const result = await app.maintenance.purgeWithdrawnUsers();
    expect(result.purged).toBeGreaterThanOrEqual(1);

    expect(await app.prisma.user.findUnique({ where: { id: victim.id } })).toBe(null);
    expect(await app.prisma.deck.count({ where: { userId: victim.id } })).toBe(0);

    // 결제 기록은 5년 보관 대상 — 남되 개인 연결은 끊긴다 (개인정보처리방침 3항)
    const kept = await app.prisma.payment.findUnique({ where: { id: payment.id } });
    expect(kept).toBeTruthy();
    expect(kept.userId).toBe(null);
    expect(kept.amount).toBe(14900);

    await app.prisma.payment.delete({ where: { id: payment.id } });
  });

  it('유예가 남은 계정은 건드리지 않는다', async () => {
    const safe = await app.prisma.user.create({
      data: {
        email: `test-safe-${Date.now()}@test.local`,
        authProvider: 'email',
        deletedAt: daysAgo(5),
      },
    });
    await app.maintenance.purgeWithdrawnUsers();
    expect(await app.prisma.user.findUnique({ where: { id: safe.id } })).toBeTruthy();
    await app.prisma.user.delete({ where: { id: safe.id } });
  });

  it('미확정 결제를 결제사 조회로 보정한다 (§11.5 웹훅 유실 대비)', async () => {
    const stale = new Date(Date.now() - 60 * 60 * 1000); // 1시간 전
    const done = await app.prisma.payment.create({
      data: {
        userId: user.id,
        type: 'credit_pack',
        orderId: `recon-ok-${Date.now()}`,
        amount: 5500,
        status: 'ready',
        createdAt: stale,
      },
    });
    const aborted = await app.prisma.payment.create({
      data: {
        userId: user.id,
        type: 'credit_pack',
        orderId: `recon-fail-${Date.now()}`, // mock 어댑터는 'fail-'이 들어가면 ABORTED
        amount: 5500,
        status: 'ready',
        createdAt: stale,
      },
    });

    const result = await app.maintenance.reconcilePayments();
    expect(result.checked).toBeGreaterThanOrEqual(2);
    expect((await app.prisma.payment.findUnique({ where: { id: done.id } })).status).toBe('paid');
    expect((await app.prisma.payment.findUnique({ where: { id: aborted.id } })).status).toBe(
      'failed'
    );

    await app.prisma.payment.deleteMany({ where: { id: { in: [done.id, aborted.id] } } });
  });

  it('방금 만든 결제는 대사 대상이 아니다 (승인 진행 중일 수 있다)', async () => {
    const fresh = await app.prisma.payment.create({
      data: {
        userId: user.id,
        type: 'credit_pack',
        orderId: `recon-fresh-${Date.now()}`,
        amount: 5500,
        status: 'ready',
      },
    });
    const result = await app.maintenance.reconcilePayments();
    expect((await app.prisma.payment.findUnique({ where: { id: fresh.id } })).status).toBe('ready');
    expect(result.checked).toBe(0);
    await app.prisma.payment.delete({ where: { id: fresh.id } });
  });

  it('일간 리포트가 지표를 모아 알림으로 보낸다', async () => {
    const sent = [];
    const report = (await import('../src/jobs/report.js')).createDailyReport({
      prisma: app.prisma,
      notifier: { async send(text) { sent.push(text); return { sent: true }; } },
      logger: { info() {} },
    });

    const result = await report();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('일간 리포트');
    expect(sent[0]).toContain('가입');
    expect(result).toHaveProperty('cost');
    expect(result).toHaveProperty('revenue');
  });

  it('알림은 console 모드에서 전송하지 않고 로그로 남긴다', async () => {
    const logs = [];
    const notifier = createNotifier(
      { TELEGRAM_MODE: 'console' },
      { info: (_, msg) => logs.push(msg), error() {} }
    );
    expect(notifier.mode).toBe('console');
    expect((await notifier.send('테스트')).sent).toBe(false);
    expect(logs[0]).toContain('테스트');
  });
});
