// 운영 지표·관리 (디자인시스템 §12.9). 집계는 전부 DB에서 — 별도 분석 인프라를 두지 않는다.

const DAY_MS = 24 * 60 * 60 * 1000;

export function createAdminService({ prisma, credits, logger, audit }) {
  /**
   * 대시보드 지표 (§12.9 — 가입·생성 수·성공률·매출).
   * 기간은 "최근 N일"과 "전체"를 함께 보여 추세를 알 수 있게 한다.
   */
  async function metrics({ days = 30, now = new Date() } = {}) {
    const since = new Date(now.getTime() - days * DAY_MS);
    const sinceYesterday = new Date(now.getTime() - DAY_MS);

    const [
      totalUsers,
      newUsers,
      withdrawing,
      jobsByStatus,
      recentJobsByStatus,
      paidTotal,
      paidRecent,
      subsByStatus,
      decks,
      tokenSums,
    ] = await Promise.all([
      prisma.user.count({ where: { deletedAt: null } }),
      prisma.user.count({ where: { createdAt: { gte: since }, deletedAt: null } }),
      prisma.user.count({ where: { deletedAt: { not: null } } }),
      prisma.generationJob.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.generationJob.groupBy({
        by: ['status'],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
      prisma.payment.aggregate({ where: { status: 'paid' }, _sum: { amount: true } }),
      prisma.payment.aggregate({
        where: { status: 'paid', paidAt: { gte: since } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      prisma.subscription.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.deck.count({ where: { deletedAt: null } }),
      prisma.generationJob.aggregate({
        where: { createdAt: { gte: since } },
        _sum: { tokensIn: true, tokensOut: true },
      }),
    ]);

    const count = (rows, status) => rows.find((r) => r.status === status)?._count?._all ?? 0;
    const successRate = (rows) => {
      const ok = count(rows, 'succeeded');
      const failed = count(rows, 'failed');
      return ok + failed === 0 ? null : Math.round((ok / (ok + failed)) * 1000) / 10;
    };

    // 최근 24시간 실패는 장애 신호 — 별도로 뽑아 눈에 띄게 둔다
    const failedToday = await prisma.generationJob.count({
      where: { status: 'failed', createdAt: { gte: sinceYesterday } },
    });

    return {
      periodDays: days,
      users: { total: totalUsers, new: newUsers, withdrawing },
      decks,
      jobs: {
        total: jobsByStatus.reduce((sum, r) => sum + r._count._all, 0),
        recent: recentJobsByStatus.reduce((sum, r) => sum + r._count._all, 0),
        running: count(jobsByStatus, 'running') + count(jobsByStatus, 'queued'),
        failedToday,
        successRate: successRate(jobsByStatus),
        recentSuccessRate: successRate(recentJobsByStatus),
      },
      revenue: {
        totalWon: paidTotal._sum.amount ?? 0,
        recentWon: paidRecent._sum.amount ?? 0,
        recentCount: paidRecent._count._all,
      },
      subscriptions: {
        active: count(subsByStatus, 'active'),
        pastDue: count(subsByStatus, 'past_due'),
        canceled: count(subsByStatus, 'canceled'),
        expired: count(subsByStatus, 'expired'),
      },
      tokens: { in: tokenSums._sum.tokensIn ?? 0, out: tokenSums._sum.tokensOut ?? 0 },
    };
  }

  /** 사용자 조회 — 이메일 부분 일치. 커서 대신 단순 페이지(운영 화면이라 규모가 작다) */
  async function listUsers({ q = '', limit = 30, offset = 0 } = {}) {
    const where = q ? { email: { contains: q, mode: 'insensitive' } } : {};
    const [rows, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
        include: { subscription: true, _count: { select: { decks: true } } },
      }),
      prisma.user.count({ where }),
    ]);

    const balances = await Promise.all(rows.map((u) => credits.getBalance(u.id)));
    return {
      total,
      users: rows.map((u, i) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role,
        authProvider: u.authProvider,
        createdAt: u.createdAt,
        deletedAt: u.deletedAt,
        deckCount: u._count.decks,
        credits: balances[i],
        planCode: u.subscription?.planCode ?? 'free',
        subscriptionStatus: u.subscription?.status ?? null,
      })),
    };
  }

  /**
   * 크레딧 수동 조정 (§12.9). 원장 사유는 `admin`으로 고정 — 누가 왜 조정했는지
   * 추적할 수 있도록 감사 로그에 운영자와 사유를 함께 남긴다.
   */
  async function adjustCredits({ actor, userId, delta, note }) {
    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) {
      return { ok: false, reason: 'USER_NOT_FOUND' };
    }
    if (delta > 0) await credits.grant(userId, delta, { reason: 'admin', refType: 'admin' });
    else await credits.charge(userId, Math.abs(delta), { reason: 'admin', refType: 'admin' });

    const balance = await credits.getBalance(userId);
    logger.warn(
      { actorId: actor.id, actorEmail: actor.email, userId, delta, note, balance },
      '운영자 크레딧 수동 조정'
    );
    // 감사 로그는 PII를 마스킹해 별도 채널로 남긴다 (§14) — 위 운영 로그와 목적이 다르다
    audit('credits.adjusted', {
      actorId: actor.id,
      actorEmail: actor.email,
      userId,
      delta,
      note,
      balance,
    });
    return { ok: true, balance };
  }

  /** 잡 로그 — 실패 원인 추적용 */
  async function listJobs({ status, limit = 50, offset = 0 } = {}) {
    const where = status ? { status } : {};
    const [rows, total] = await Promise.all([
      prisma.generationJob.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
        include: { user: { select: { email: true } } },
      }),
      prisma.generationJob.count({ where }),
    ]);
    return {
      total,
      jobs: rows.map((j) => ({
        id: j.id,
        type: j.type,
        status: j.status,
        email: j.user?.email ?? null,
        deckId: j.deckId,
        model: j.model,
        tokensIn: j.tokensIn,
        tokensOut: j.tokensOut,
        creditsCharged: j.creditsCharged,
        error: j.error,
        createdAt: j.createdAt,
        finishedAt: j.finishedAt,
      })),
    };
  }

  /** 자산 관리 — 목록 + enabled 토글 (§7 자산 라이브러리) */
  async function listAssets({ kind, enabled, limit = 60, offset = 0 } = {}) {
    const where = {
      ...(kind ? { kind } : {}),
      ...(enabled === undefined ? {} : { enabled }),
    };
    const [rows, total] = await Promise.all([
      prisma.libraryAsset.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      prisma.libraryAsset.count({ where }),
    ]);
    return { total, assets: rows };
  }

  async function setAssetEnabled({ actor, id, enabled }) {
    const asset = await prisma.libraryAsset.findUnique({ where: { id } });
    if (!asset) return { ok: false };
    await prisma.libraryAsset.update({ where: { id }, data: { enabled } });
    logger.info({ actorId: actor.id, assetId: id, enabled }, '운영자 자산 상태 변경');
    return { ok: true, enabled };
  }

  return { metrics, listUsers, adjustCredits, listJobs, listAssets, setAssetEnabled };
}
