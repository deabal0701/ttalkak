// 프로필 + 플랜 + 크레딧 잔액 (설계서 §10 /api/me)

export function createUserService({ prisma, credits, plans }) {
  async function getMe(user) {
    // 플랜 판정은 planService 한 곳에서만 한다 — 화면마다 기준이 갈리면 게이트가 새 나간다.
    const [plan, subscription, creditBalance] = await Promise.all([
      plans.resolve(user.id),
      prisma.subscription.findUnique({ where: { userId: user.id } }),
      credits.getBalance(user.id),
    ]);

    return {
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
      plan: plan.code,
      planFeatures: plan.features,
      subscriptionStatus: plan.status,
      // 결제 실패 배너·해지 예약 안내에 필요한 최소 정보 (§11.4)
      subscription: plan.isPaid
        ? {
            cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
            currentPeriodEnd: subscription.currentPeriodEnd,
            pendingPlanCode: subscription.pendingPlanCode,
          }
        : null,
      credits: creditBalance,
    };
  }

  return { getMe };
}
