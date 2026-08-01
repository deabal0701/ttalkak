// 자산 임포터 실행기 — 멱등(filePath upsert). 사용: cd backend && npm run assets:import
// 검증·정규화 로직은 tools/asset-manifest.js (순수 모듈), DB 쓰기만 여기서 한다.
import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { readManifest, validateManifest, toAssetRow } from '../../../tools/asset-manifest.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const LIBRARY = path.join(ROOT, 'data', 'library');

async function run() {
  const manifestPath = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(LIBRARY, 'manifest.json');

  const manifest = readManifest(manifestPath);
  const errors = validateManifest(manifest, LIBRARY);
  if (errors.length) {
    console.error(`자산 manifest 검증 실패 (${errors.length}건):`);
    errors.forEach((e) => console.error(`  - ${e}`));
    process.exit(1);
  }

  const prisma = new PrismaClient();
  let created = 0;
  let updated = 0;
  try {
    for (const entry of manifest) {
      const data = toAssetRow(entry);
      const existing = await prisma.libraryAsset.findUnique({ where: { filePath: data.filePath } });
      await prisma.libraryAsset.upsert({
        where: { filePath: data.filePath },
        update: data,
        create: data,
      });
      if (existing) updated += 1;
      else created += 1;
    }
    const total = await prisma.libraryAsset.count();
    console.log(`자산 등록 완료: 신규 ${created}, 갱신 ${updated} (전체 ${total}건)`);
  } finally {
    await prisma.$disconnect();
  }
}

run().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
