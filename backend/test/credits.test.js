// 크레딧 원장 서비스 통합 테스트 — 실제 개발 DB 사용 (.env DATABASE_URL).
// 테스트 데이터는 고유 이메일 유저로 격리하고 종료 시 정리한다.
import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { createCreditService } from '../src/services/credits.js';

const prisma = new PrismaClient();
const credits = createCreditService(prisma);

let user;

beforeAll(async () => {
  user = await prisma.user.create({
    data: {
      email: `test-credits-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.local`,
      authProvider: 'email',
    },
  });
});

afterAll(async () => {
  if (user) {
    await prisma.creditLedger.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
  }
  await prisma.$disconnect();
});

describe('크레딧 원장', () => {
  it('신규 유저 잔액은 0', async () => {
    expect(await credits.getBalance(user.id)).toBe(0);
  });

  it('가입 보너스 지급 → 잔액 120, 원장 기록', async () => {
    const row = await credits.grant(user.id, 120, { reason: 'signup_bonus' });
    expect(row.delta).toBe(120);
    expect(row.balanceAfter).toBe(120);
    expect(await credits.getBalance(user.id)).toBe(120);
  });

  it('덱 생성 차감 40 → 잔액 80', async () => {
    const row = await credits.charge(user.id, 40, { reason: 'generation', refType: 'job' });
    expect(row.delta).toBe(-40);
    expect(row.balanceAfter).toBe(80);
  });

  it('잔액 초과 차감은 INSUFFICIENT_CREDITS로 거부, 잔액 불변', async () => {
    await expect(
      credits.charge(user.id, 100, { reason: 'generation' })
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_CREDITS', statusCode: 402 });
    expect(await credits.getBalance(user.id)).toBe(80);
  });

  it('생성 실패 환불 → 잔액 복구', async () => {
    await credits.refund(user.id, 40, { refType: 'job' });
    expect(await credits.getBalance(user.id)).toBe(120);
  });

  it('없는 유저는 USER_NOT_FOUND', async () => {
    await expect(
      credits.grant('00000000-0000-4000-8000-000000000000', 10, { reason: 'admin' })
    ).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });
  });

  it('알 수 없는 reason은 거부', async () => {
    await expect(credits.grant(user.id, 10, { reason: 'hack' })).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
    });
  });

  it('동시 차감 경합: 잔액 120에서 30씩 5건 병렬 → 정확히 4건 성공, 잔액 0', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        credits.charge(user.id, 30, { reason: 'generation' })
      )
    );
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');
    expect(ok).toHaveLength(4);
    expect(failed).toHaveLength(1);
    expect(failed[0].reason.code).toBe('INSUFFICIENT_CREDITS');
    expect(await credits.getBalance(user.id)).toBe(0);

    // balance_after 체인이 단조 일관인지 검증 (경합 중 유실·중복 없음)
    const ledger = await prisma.creditLedger.findMany({
      where: { userId: user.id },
      orderBy: { id: 'asc' },
    });
    let running = 0;
    for (const row of ledger) {
      running += row.delta;
      expect(row.balanceAfter).toBe(running);
    }
  }, 30000);
});
