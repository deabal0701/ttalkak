// 자산 manifest 검증·정규화 (설계서 §7.1·§7.3) — Node 빌트인만 사용하는 순수 모듈.
// DB에 쓰는 실행기는 backend/src/scripts/import-assets.js (Prisma 의존성이 backend에 있어서).
import fs from 'node:fs';
import path from 'node:path';

export const ASSET_KINDS = ['image', 'icon', 'illustration'];

/** 항목 1건 검증 — 문제가 있으면 사람이 읽는 메시지, 없으면 null */
export function validateEntry(entry, index, libraryDir) {
  const errors = [];
  if (!entry.file) errors.push('file 누락');
  if (!ASSET_KINDS.includes(entry.kind)) errors.push(`kind는 ${ASSET_KINDS.join('|')} 중 하나여야 함 (받은 값: ${entry.kind})`);
  if (!entry.category) errors.push('category 누락');
  if (!Array.isArray(entry.tags) || entry.tags.length === 0) errors.push('tags 누락');
  // 라이선스는 분쟁 대응 근거 — 미기재 자산은 등록 불가 (§7.3)
  if (!entry.license) errors.push('license 누락 — 라이선스 미기재 자산은 등록할 수 없습니다');
  if (entry.file && libraryDir && !fs.existsSync(path.join(libraryDir, entry.file))) {
    errors.push(`파일 없음: ${entry.file}`);
  }
  return errors.length ? `manifest[${index}] (${entry.file ?? '?'}): ${errors.join(', ')}` : null;
}

export function validateManifest(entries, libraryDir) {
  return entries.map((e, i) => validateEntry(e, i, libraryDir)).filter(Boolean);
}

/** manifest 항목 → library_assets 행. 경로 규약은 운영 기준 /data/library/<file> */
export function toAssetRow(entry) {
  return {
    kind: entry.kind,
    filePath: `/data/library/${entry.file.replace(/\\/g, '/')}`,
    tags: entry.tags.map((t) => String(t).toLowerCase()),
    category: entry.category,
    license: entry.license,
    sourceUrl: entry.sourceUrl ?? null,
    enabled: entry.enabled ?? true,
  };
}

export function readManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`manifest를 찾을 수 없습니다: ${manifestPath}\n먼저 실행: node tools/build-asset-seed.js`);
  }
  return JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
}
