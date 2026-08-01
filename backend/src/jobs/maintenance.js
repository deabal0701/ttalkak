import fs from 'node:fs';
import path from 'node:path';
import { EXPORT_TTL_DAYS } from '../services/export.js';
import { DOC_RETENTION_DAYS, UPLOAD_DOC_KIND } from '../services/documents.js';
import { WITHDRAWAL_GRACE_DAYS } from '../services/users.js';

// 정리 잡 (설계서 §15.4 · §14 보관 기간). 전부 **멱등**이어야 한다 —
// 크론이 유실돼 기동 시 보충 실행되거나, 두 번 돌아도 결과가 같아야 한다.

const DAY_MS = 24 * 60 * 60 * 1000;
const before = (now, days) => new Date(now.getTime() - days * DAY_MS);

/** DB 경로(`/data/...`)를 실제 파일 경로로 — DATA_DIR이 어디든 동작하게 */
function toAbsolute(dataDir, filePath) {
  return path.join(dataDir, String(filePath).replace(/^\/data\/?/, ''));
}

async function removeFile(dataDir, filePath, logger) {
  if (!filePath) return;
  try {
    await fs.promises.rm(toAbsolute(dataDir, filePath), { force: true });
  } catch (err) {
    // 파일이 이미 없어도 레코드 정리는 진행한다 — 잡이 여기서 멈추면 안 된다
    logger.warn({ err, filePath }, '파일 삭제 실패 — 레코드 정리는 계속');
  }
}

export function createMaintenanceJobs({ prisma, credits, config, toss, logger }) {
  const dataDir = config.DATA_DIR;

  /** 내보내기 파일 7일 파기 (§13.1) */
  async function purgeExports({ now = new Date() } = {}) {
    const stale = await prisma.exportFile.findMany({
      where: { createdAt: { lt: before(now, EXPORT_TTL_DAYS) } },
    });
    for (const row of stale) await removeFile(dataDir, row.filePath, logger);
    if (stale.length) {
      await prisma.exportFile.deleteMany({ where: { id: { in: stale.map((r) => r.id) } } });
    }
    return { removed: stale.length };
  }

  /** 업로드 원문 30일 파기 (§14 개인정보) */
  async function purgeUploads({ now = new Date() } = {}) {
    const stale = await prisma.userAsset.findMany({
      where: { kind: UPLOAD_DOC_KIND, createdAt: { lt: before(now, DOC_RETENTION_DAYS) } },
    });
    for (const row of stale) await removeFile(dataDir, row.filePath, logger);
    if (stale.length) {
      await prisma.userAsset.deleteMany({ where: { id: { in: stale.map((r) => r.id) } } });
    }
    return { removed: stale.length };
  }

  /**
   * 탈퇴 30일 경과 계정 완전 삭제 (§14).
   * FK 때문에 삭제 순서가 중요하다 — 자식 → 부모. 사용자별 트랜잭션으로 묶어
   * 중간에 실패해도 반쯤 지워진 계정이 남지 않게 한다.
   */
  async function purgeWithdrawnUsers({ now = new Date() } = {}) {
    const due = await prisma.user.findMany({
      where: { deletedAt: { not: null, lt: before(now, WITHDRAWAL_GRACE_DAYS) } },
      select: { id: true, email: true },
    });

    let purged = 0;
    for (const user of due) {
      const [assets, exports] = await Promise.all([
        prisma.userAsset.findMany({ where: { userId: user.id }, select: { filePath: true } }),
        prisma.exportFile.findMany({
          where: { deck: { userId: user.id } },
          select: { filePath: true },
        }),
      ]);

      try {
        await prisma.$transaction(async (tx) => {
          await tx.shareLink.deleteMany({ where: { deck: { userId: user.id } } });
          await tx.exportFile.deleteMany({ where: { deck: { userId: user.id } } });
          await tx.userAsset.deleteMany({ where: { userId: user.id } });
          await tx.generationJob.deleteMany({ where: { userId: user.id } });
          await tx.deck.deleteMany({ where: { userId: user.id } });
          await tx.creditLedger.deleteMany({ where: { userId: user.id } });
          await tx.billingKey.deleteMany({ where: { userId: user.id } });
          // 결제 기록은 **지우지 않는다** — 전자상거래법상 5년 보관 대상(개인정보처리방침 3항).
          // 개인 식별 연결(userId·subscriptionId)만 끊고 금액·일자·주문번호는 남긴다.
          await tx.payment.updateMany({
            where: { userId: user.id },
            data: { userId: null, subscriptionId: null },
          });
          await tx.subscription.deleteMany({ where: { userId: user.id } });
          await tx.user.delete({ where: { id: user.id } });
        });

        for (const row of [...assets, ...exports]) await removeFile(dataDir, row.filePath, logger);
        await fs.promises
          .rm(path.join(dataDir, 'uploads', user.id), { recursive: true, force: true })
          .catch(() => {});
        purged += 1;
        logger.info({ userId: user.id }, '탈퇴 유예 만료 — 계정 완전 삭제');
      } catch (err) {
        logger.error({ err, userId: user.id }, '계정 삭제 실패 — 다음 실행에서 재시도');
      }
    }
    return { purged };
  }

  /**
   * 유효기간이 지난 크레딧 지급분 소멸 (계획서 §5.2 팩 6개월).
   * `expiredAt` 표식으로 같은 lot을 두 번 세지 않는다(S13a에서 이월된 설계).
   * 소멸액은 잔액을 넘지 않는다 — 이미 쓴 크레딧을 다시 빼면 원장이 음수가 된다.
   */
  async function expireCredits({ now = new Date() } = {}) {
    const lots = await prisma.creditLedger.findMany({
      where: { expiresAt: { not: null, lte: now }, expiredAt: null, delta: { gt: 0 } },
      select: { id: true, userId: true, delta: true },
    });
    if (lots.length === 0) return { users: 0, credits: 0 };

    const byUser = new Map();
    for (const lot of lots) {
      const entry = byUser.get(lot.userId) ?? { amount: 0, ids: [] };
      entry.amount += lot.delta;
      entry.ids.push(lot.id);
      byUser.set(lot.userId, entry);
    }

    let users = 0;
    let expired = 0;
    for (const [userId, { amount, ids }] of byUser) {
      const balance = await credits.getBalance(userId);
      const take = Math.min(balance, amount);
      if (take > 0) {
        await credits.charge(userId, take, { reason: 'expire', refType: 'admin' });
        expired += take;
      }
      // 잔액이 0이라 실제로 뺄 게 없어도 lot은 처리 완료로 표시한다(재실행 시 다시 세지 않도록)
      await prisma.creditLedger.updateMany({ where: { id: { in: ids } }, data: { expiredAt: now } });
      users += 1;
    }
    logger.info({ users, credits: expired }, '크레딧 유효기간 만료 처리');
    return { users, credits: expired };
  }

  /**
   * 미확정 결제 대사 (§11.5) — 웹훅 유실 대비.
   * `ready`로 남아 있는 주문을 결제사에 직접 물어 최종 상태로 맞춘다.
   */
  async function reconcilePayments({ now = new Date(), lookbackDays = 3 } = {}) {
    const pending = await prisma.payment.findMany({
      where: {
        status: 'ready',
        createdAt: { gte: before(now, lookbackDays), lt: new Date(now.getTime() - 10 * 60 * 1000) },
      },
      take: 200,
    });

    let fixed = 0;
    for (const payment of pending) {
      try {
        const remote = await toss.getPaymentByOrderId(payment.orderId);
        const status = { DONE: 'paid', CANCELED: 'canceled', ABORTED: 'failed', EXPIRED: 'failed' }[
          String(remote?.status ?? '').toUpperCase()
        ];
        if (!status || status === payment.status) continue;

        await prisma.payment.update({
          where: { id: payment.id },
          data: {
            status,
            ...(status === 'paid' ? { paidAt: new Date(), tossPaymentKey: remote.paymentKey } : {}),
          },
        });
        fixed += 1;
        logger.warn({ orderId: payment.orderId, status }, '미확정 결제 대사로 상태 보정');
      } catch (err) {
        logger.warn({ err, orderId: payment.orderId }, '결제 대사 조회 실패');
      }
    }
    return { checked: pending.length, fixed };
  }

  return {
    purgeExports,
    purgeUploads,
    purgeWithdrawnUsers,
    expireCredits,
    reconcilePayments,
  };
}
