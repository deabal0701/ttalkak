import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Pexels 사진 어댑터 (설계서 §7 자산 라이브러리의 외부 소스 확장).
//
// 원칙 — 사진은 **다운로드해서 라이브러리에 등록**한다. 핫링크하지 않는 이유:
//   ① PPTX·PDF는 파일 안에 바이트를 박아야 한다(링크는 공유하는 순간 깨진다)
//   ② 열람할 때마다 외부 요청이 나가면 사용자 정보가 흐르고 오프라인에서 깨진다
//   ③ 한 번 받은 사진은 library_assets 풀에 남아 같은 주제의 다음 덱이 API 호출 없이 재사용한다
//   (Pexels는 Unsplash와 달리 핫링크 강제·다운로드 추적 요구가 없다 — docs/INTEGRATIONS.md)
//
// 모드:
//   off  — 어댑터 비활성 (기본). 로컬 시드 자산만으로 동작한다.
//   mock — test/fixtures/pexels/의 생성 이미지를 '검색 결과'로 쓴다. API 키·네트워크 불필요.
//   live — 실 API. PEXELS_API_KEY 필수 (등록 절차는 docs/INTEGRATIONS.md).
//
// 실패는 언제나 '빈 결과'다 — 사진을 못 가져와도 생성은 계속되고 폴백 그래픽이 붙는다(§7.2).

const API_BASE = 'https://api.pexels.com/v1';
const LIBRARY_SUBDIR = 'library/pexels';
// 시간당 200회 한도(무료 티어)에서 여유를 남긴다 — 소진 직전까지 쓰면 에디터 검색까지 굶는다
const RATE_FLOOR = 40;

const FIXTURE_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../test/fixtures/pexels'
);

/** 픽스처 목록 — generate.js가 같은 목록으로 jpg를 만든다 (키워드는 mock 덱 태그와 맞춘다) */
export const FIXTURE_PHOTOS = [
  { id: 'fx-business-1', tags: ['business', 'office', 'meeting'] },
  { id: 'fx-business-2', tags: ['business', 'team', 'people'] },
  { id: 'fx-chart-1', tags: ['chart', 'data', 'finance'] },
  { id: 'fx-growth-1', tags: ['growth', 'market', 'strategy'] },
  { id: 'fx-tech-1', tags: ['technology', 'abstract', 'network'] },
  { id: 'fx-city-1', tags: ['city', 'building', 'night'] },
  { id: 'fx-product-1', tags: ['product', 'minimal', 'desk'] },
  { id: 'fx-education-1', tags: ['education', 'book', 'study'] },
];

/**
 * @param {object} deps { config, prisma, logger, fetchImpl? }
 * @returns 어댑터 또는 null(off) — null이면 매처가 로컬 자산만 쓴다
 */
export function createPexels({ config, prisma, logger, fetchImpl = fetch }) {
  if (config.PEXELS_MODE === 'off') return null;

  const mode = config.PEXELS_MODE;
  const dataDir = config.DATA_DIR;
  let remaining = Infinity; // live: 응답 헤더로 갱신
  let disabledReason = null; // 레이트리밋·연속 실패 시 프로세스 수명 동안 멈춘다

  async function searchLive(query, perPage) {
    const url = `${API_BASE}/search?query=${encodeURIComponent(query)}&per_page=${perPage}&orientation=landscape`;
    const res = await fetchImpl(url, { headers: { Authorization: config.PEXELS_API_KEY } });
    const left = Number(res.headers.get('x-ratelimit-remaining'));
    if (Number.isFinite(left)) remaining = left;
    if (!res.ok) throw new Error(`Pexels 검색 ${res.status}`);
    const body = await res.json();
    return (body.photos ?? []).map((p) => ({
      id: `pexels-${p.id}`,
      downloadUrl: p.src?.large2x ?? p.src?.large ?? p.src?.original,
      sourceUrl: p.url, // 사진 페이지 — 작가 표기 포함, 분쟁 대응 근거(§7.3)
      alt: p.alt ?? '',
    }));
  }

  function searchMock(queryTags, perPage) {
    // 태그 교집합이 있는 픽스처만 — 실제 검색처럼 '무관한 결과는 없음'을 흉내낸다
    return FIXTURE_PHOTOS.filter((f) => f.tags.some((t) => queryTags.includes(t)))
      .slice(0, perPage)
      .map((f) => ({
        id: f.id,
        downloadUrl: path.join(FIXTURE_DIR, `${f.id}.jpg`),
        sourceUrl: `https://www.pexels.com/photo/${f.id}/`,
        alt: f.tags.join(' '),
        fixture: true,
      }));
  }

  async function download(photo, destFile) {
    if (photo.fixture) {
      if (!fs.existsSync(photo.downloadUrl)) {
        throw new Error(`픽스처 없음: ${photo.downloadUrl} — npm run fixtures:pexels 를 먼저 실행`);
      }
      fs.copyFileSync(photo.downloadUrl, destFile);
      return;
    }
    const res = await fetchImpl(photo.downloadUrl);
    if (!res.ok) throw new Error(`Pexels 다운로드 ${res.status}`);
    fs.writeFileSync(destFile, Buffer.from(await res.arrayBuffer()));
  }

  /**
   * 태그에 맞는 사진을 확보해 library_assets 행으로 돌려준다 (이미 있으면 API 호출 없이 재사용).
   * @param {string[]} tags 블록 태그 (영문 소문자)
   * @param {object} opts { perTag=2 }
   * @returns {Promise<Array>} 매처 풀과 같은 select 형태의 자산 행 (실패 시 [])
   */
  async function fetchPhotos(tags, { perTag = 2 } = {}) {
    if (disabledReason) return [];
    if (!tags.length) return [];
    if (mode === 'live' && remaining <= RATE_FLOOR) {
      disabledReason = 'rate-limit';
      logger.warn({ remaining }, 'Pexels 시간당 한도 임박 — 이 프로세스에서는 더 호출하지 않는다');
      return [];
    }

    try {
      const photos =
        mode === 'live'
          ? await searchLive(tags.slice(0, 2).join(' '), perTag)
          : searchMock(tags, perTag);
      if (!photos.length) return [];

      const dir = path.join(dataDir, LIBRARY_SUBDIR);
      fs.mkdirSync(dir, { recursive: true });

      const rows = [];
      for (const photo of photos) {
        // filePath는 UNIQUE(임포터와 같은 멱등 키) — 같은 사진을 두 번 받지 않는다
        const filePath = `/data/${LIBRARY_SUBDIR}/${photo.id}.jpg`;
        const dest = path.join(dir, `${photo.id}.jpg`);
        if (!fs.existsSync(dest)) await download(photo, dest);
        const row = await prisma.libraryAsset.upsert({
          where: { filePath },
          update: { enabled: true },
          create: {
            kind: 'image',
            filePath,
            tags: [...new Set([...tags, 'photo'])],
            category: 'photo',
            license: 'Pexels', // 상업적 사용 무료 — 단독 재배포 금지 (docs/INTEGRATIONS.md)
            sourceUrl: photo.sourceUrl,
          },
          select: { id: true, kind: true, filePath: true, tags: true, category: true },
        });
        rows.push(row);
      }
      return rows;
    } catch (error) {
      // 외부 소스는 항상 실패할 수 있다 — 생성을 막지 않고 폴백에 맡긴다
      logger.warn({ err: error.message }, 'Pexels 사진 확보 실패 — 로컬 자산으로 폴백');
      return [];
    }
  }

  return { mode, fetchPhotos };
}
