// 일간 리포트 (설계서 §15.4) — 생성 수·성공률·AI 원가·매출을 알림 채널로 보낸다.
// 1인 운영이므로 "매일 아침 이 메시지 하나만 보면 어제 상태를 안다"가 목표다.

/** 계획서 §5.3 단위 경제성 — 모델별 1M 토큰당 달러 단가 */
const TOKEN_PRICE_USD = {
  'claude-haiku-4-5': { in: 1, out: 5 },
  'claude-sonnet-5': { in: 3, out: 15 },
  'claude-opus-4-8': { in: 5, out: 25 },
};
const DEFAULT_PRICE = TOKEN_PRICE_USD['claude-sonnet-5'];
const USD_TO_KRW = 1400; // 개산용 고정 환율 — 정확한 정산이 아니라 추세 파악이 목적

const DAY_MS = 24 * 60 * 60 * 1000;

/** 잡별 토큰 사용량 → 추정 원가(원) */
export function estimateCostKrw(jobs) {
  const usd = jobs.reduce((sum, job) => {
    const price = TOKEN_PRICE_USD[job.model] ?? DEFAULT_PRICE;
    return sum + (job.tokensIn * price.in + job.tokensOut * price.out) / 1_000_000;
  }, 0);
  return Math.round(usd * USD_TO_KRW);
}

const won = (v) => `${Number(v ?? 0).toLocaleString('ko-KR')}원`;
const num = (v) => Number(v ?? 0).toLocaleString('ko-KR');

export function createDailyReport({ prisma, notifier, logger }) {
  /**
   * @param {{now?: Date}} options 기준 시각. 직전 24시간을 집계한다.
   */
  return async function dailyReport({ now = new Date() } = {}) {
    const since = new Date(now.getTime() - DAY_MS);
    const range = { gte: since, lt: now };

    const [jobs, newUsers, payments, subs, failedJobs, pendingPayments] = await Promise.all([
      prisma.generationJob.findMany({
        where: { createdAt: range },
        select: { status: true, model: true, tokensIn: true, tokensOut: true },
      }),
      prisma.user.count({ where: { createdAt: range } }),
      prisma.payment.aggregate({
        where: { status: 'paid', paidAt: range },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      prisma.subscription.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.generationJob.findMany({
        where: { status: 'failed', createdAt: range },
        select: { error: true },
        take: 5,
      }),
      prisma.payment.count({ where: { status: 'ready', createdAt: { lt: since } } }),
    ]);

    const succeeded = jobs.filter((j) => j.status === 'succeeded').length;
    const failed = jobs.filter((j) => j.status === 'failed').length;
    const successRate = succeeded + failed === 0 ? null : (succeeded / (succeeded + failed)) * 100;
    const cost = estimateCostKrw(jobs);
    const revenue = payments._sum.amount ?? 0;
    const active = subs.find((s) => s.status === 'active')?._count?._all ?? 0;
    const pastDue = subs.find((s) => s.status === 'past_due')?._count?._all ?? 0;

    const lines = [
      `<b>딸깍 슬라이드 일간 리포트</b>`,
      `${since.toLocaleDateString('ko-KR')} ~ ${now.toLocaleDateString('ko-KR')}`,
      ``,
      `가입 ${num(newUsers)}명 · 구독 ${num(active)}건${pastDue ? ` (결제실패 ${num(pastDue)})` : ''}`,
      `생성 ${num(jobs.length)}건 · 성공률 ${successRate === null ? '-' : `${successRate.toFixed(1)}%`}`,
      `AI 원가 약 ${won(cost)} · 매출 ${won(revenue)} (${num(payments._count._all)}건)`,
      revenue > 0 ? `마진 약 ${won(revenue - cost)}` : null,
    ].filter(Boolean);

    // 조치가 필요한 신호만 아래에 모은다 — 평상시에는 짧게 유지
    const alerts = [];
    if (failed > 0) {
      const reasons = [...new Set(failedJobs.map((j) => j.error).filter(Boolean))].slice(0, 3);
      alerts.push(`⚠ 생성 실패 ${num(failed)}건${reasons.length ? `: ${reasons.join(' / ')}` : ''}`);
    }
    if (pastDue > 0) alerts.push(`⚠ 결제 실패 구독 ${num(pastDue)}건 — 더닝 진행 중`);
    if (pendingPayments > 0) alerts.push(`⚠ 미확정 결제 ${num(pendingPayments)}건 — 대사 확인 필요`);
    if (alerts.length) lines.push('', ...alerts);

    const text = lines.join('\n');
    await notifier.send(text);
    logger.info(
      { newUsers, jobs: jobs.length, successRate, cost, revenue },
      '일간 리포트 발송'
    );
    return { newUsers, jobs: jobs.length, successRate, cost, revenue, alerts: alerts.length };
  };
}
