// 시드: 요금제 3종(계획서 §5.2) + admin 계정. 멱등(upsert) — 반복 실행 안전.
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const plans = [
  {
    code: 'free',
    price: 0,
    monthlyCredits: 0,
    features: {
      signupBonusCredits: 120,
      watermark: true,
      exportFormats: ['pdf'],
      maxDecks: 3,
      docUpload: false,
    },
  },
  {
    code: 'pro_monthly',
    price: 14900,
    monthlyCredits: 1200,
    features: {
      watermark: false,
      exportFormats: ['pdf', 'pptx'],
      maxDecks: null,
      docUpload: true,
    },
  },
  {
    code: 'pro_yearly',
    price: 142800, // 월 환산 11,900원 × 12
    monthlyCredits: 1200,
    features: {
      watermark: false,
      exportFormats: ['pdf', 'pptx'],
      maxDecks: null,
      docUpload: true,
      monthlyEquivalentPrice: 11900,
    },
  },
];

async function main() {
  for (const plan of plans) {
    await prisma.plan.upsert({
      where: { code: plan.code },
      update: { price: plan.price, monthlyCredits: plan.monthlyCredits, features: plan.features },
      create: plan,
    });
  }

  await prisma.user.upsert({
    where: { email: 'admin@ttalkak.local' },
    update: { role: 'admin' },
    create: {
      email: 'admin@ttalkak.local',
      name: '운영자',
      authProvider: 'email',
      role: 'admin',
    },
  });

  console.log(`시드 완료: plans ${plans.length}건 + admin 계정`);
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
