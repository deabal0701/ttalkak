// 프로필 + 플랜 + 크레딧 잔액 (설계서 §10 /api/me)

const ACTIVE_SUB_STATUSES = new Set(['active', 'past_due', 'canceled']);

export function createUserService({ prisma, credits }) {
  async function getMe(user) {
    const [subscription, creditBalance] = await Promise.all([
      prisma.subscription.findUnique({ where: { userId: user.id } }),
      credits.getBalance(user.id),
    ]);

    const now = new Date();
    const hasPaidPlan =
      subscription &&
      ACTIVE_SUB_STATUSES.has(subscription.status) &&
      subscription.currentPeriodEnd > now;

    return {
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
      plan: hasPaidPlan ? subscription.planCode : 'free',
      subscriptionStatus: hasPaidPlan ? subscription.status : null,
      credits: creditBalance,
    };
  }

  return { getMe };
}
