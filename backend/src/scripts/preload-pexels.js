// Pexels 사전 적재 — 템플릿 assetTags 기준으로 실사진을 미리 라이브러리에 채운다.
// 생성 시점 폴백(색면)이 '예외'가 되도록 카테고리당 수십 장을 확보하는 것이 목적 (§7.2).
//
// 사용: cd backend && npm run assets:preload-pexels [-- --per-tag 8]
// 요구: .env에 PEXELS_MODE=live + PEXELS_API_KEY (무료 키 — docs/INTEGRATIONS.md).
//       PEXELS_MODE=mock이면 test/fixtures/pexels의 픽스처로 동작을 확인할 수 있다.
//
// 호출량: 템플릿마다 태그 페어 1회 + 단일 태그 n회 검색. 무료 티어(시간당 200회)를 넘지 않도록
// 어댑터의 RATE_FLOOR가 걸리면 그 시점에서 스스로 멈춘다 — 다음 시간에 다시 실행하면 이어서 채운다.
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { loadConfig } from '../config/index.js';
import { createPexels } from '../lib/pexels.js';
import { loadTemplateRegistry } from '../templates/registry.js';

const perTagArg = process.argv.indexOf('--per-tag');
const PER_TAG = perTagArg > -1 ? Number(process.argv[perTagArg + 1]) || 8 : 8;

const config = loadConfig();
if (config.PEXELS_MODE === 'off') {
  console.log(
    [
      'PEXELS_MODE=off — 사전 적재를 건너뜁니다.',
      '실사진을 채우려면 .env에 다음을 추가하세요 (무료 키: https://www.pexels.com/api/):',
      '  PEXELS_MODE="live"',
      '  PEXELS_API_KEY="<발급 키>"',
      '그 후 다시 실행: npm run assets:preload-pexels',
    ].join('\n')
  );
  process.exit(0);
}

const prisma = new PrismaClient();
const logger = {
  warn: (ctx, msg) => console.warn(`[warn] ${msg}`, ctx ?? ''),
  info: (ctx, msg) => console.log(`[info] ${msg}`, ctx ?? ''),
};
const pexels = createPexels({ config, prisma, logger });
const registry = loadTemplateRegistry(undefined, { dataDir: config.DATA_DIR });

// 템플릿 태그 → 검색 쿼리 목록: 페어 1개(맥락) + 단일 태그(다양성). 중복 쿼리는 한 번만.
const queries = new Map(); // key(정렬 태그 문자열) → tags[]
for (const tpl of registry.list()) {
  const def = registry.get(tpl.id);
  const tags = def.assetTags.map((t) => t.toLowerCase());
  const pair = tags.slice(0, 2);
  for (const q of [pair, ...tags.map((t) => [t])]) {
    queries.set(q.join(' '), q);
  }
}

console.log(
  `Pexels 사전 적재 시작 — mode=${pexels.mode}, 쿼리 ${queries.size}건, 쿼리당 최대 ${PER_TAG}장`
);

let total = 0;
try {
  for (const [label, tags] of queries) {
    const rows = await pexels.fetchPhotos(tags, { perTag: PER_TAG });
    total += rows.length;
    console.log(`  "${label}" → ${rows.length}장 (누적 ${total})`);
  }
  const count = await prisma.libraryAsset.count({ where: { category: 'photo', enabled: true } });
  console.log(`완료: 이번 실행 ${total}장 확보, 라이브러리 photo 자산 총 ${count}건`);
} finally {
  await prisma.$disconnect();
}
