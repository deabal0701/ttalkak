import { PrismaClient } from '@prisma/client';

export function createPrisma(databaseUrl) {
  return new PrismaClient({
    datasources: { db: { url: databaseUrl } },
  });
}

let cached;

/** 앱 전역 싱글턴 — buildApp이 decorate하고 onClose에서 disconnect한다. */
export function getPrisma(config) {
  if (!cached) cached = createPrisma(config.DATABASE_URL);
  return cached;
}
