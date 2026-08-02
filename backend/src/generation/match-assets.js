// 자산 매칭 (설계서 §7.2) — 태그 교집합 가중치 + 덱 내 중복 페널티 + 카테고리/최종 폴백.
// 원칙: 이미지가 없어서 생성이 실패하는 일은 없다. 최후에는 템플릿 톤의 추상 그래픽을 붙인다.

const BLOCK_TAG_WEIGHT = 3; // LLM이 그 슬라이드에 붙인 태그가 가장 강한 신호
const TEMPLATE_TAG_WEIGHT = 1; // 템플릿 취향(assetTags)은 보조 신호
const REUSE_PENALTY = 6; // 같은 덱 안 중복은 강하게 회피
const CATEGORY_BONUS = 2;
// 관련도가 같으면 실사진 > 일러스트 — 슬라이드 완성도는 사진이 만든다 (Pexels 소스 §7).
// 단 태그 일치 1개 차이(BLOCK_TAG_WEIGHT)를 못 뒤집는 크기라, 더 맞는 일러스트는 여전히 이긴다.
const PHOTO_BONUS = 3;

/** 이미지 슬롯에는 사진·일러스트, 아이콘 슬롯에는 아이콘만 (§7.1 구성) */
const KINDS_FOR_BLOCK = {
  image: ['image', 'illustration'],
  icon: ['icon'],
};

export function scoreAsset(asset, { blockTags, templateTags, usedCount }) {
  const tags = new Set(asset.tags ?? []);
  let score = 0;
  for (const tag of blockTags) if (tags.has(tag)) score += BLOCK_TAG_WEIGHT;
  for (const tag of templateTags) if (tags.has(tag)) score += TEMPLATE_TAG_WEIGHT;
  if (templateTags.includes(asset.category)) score += CATEGORY_BONUS;
  if (asset.category === 'photo') score += PHOTO_BONUS;
  score -= usedCount * REUSE_PENALTY;
  return score;
}

/**
 * 자산 → 렌더러/내보내기가 쓰는 URL. 운영은 Nginx가 /library를 서빙(S16).
 * `/assets`가 아니라 `/library`인 이유: Vite 빌드 산출물이 /assets/를 쓰므로 경로가 충돌한다.
 */
export function assetUrl(asset) {
  return asset.filePath.replace(/^\/data\/library/, '/library');
}

// 한 덱 생성이 일으키는 외부 검색 상한 — 12장 덱이 API 예산을 통째로 태우지 않게 한다
const MAX_EXTERNAL_SEARCHES_PER_DECK = 4;

export function createAssetMatcher({ prisma, logger, pexels = null }) {
  /**
   * 덱 문서의 image/icon 블록을 자산으로 채운다.
   * @returns 같은 형태의 doc (블록에 assetId·src 주입)
   */
  return async function matchAssets(doc, template) {
    const templateTags = (template.assetTags ?? []).map((t) => t.toLowerCase());

    // 후보 풀을 1회만 조회한다 — 자산 수천 건 규모까지는 인메모리 스코어링이 단순하고 빠르다.
    // pgvector 임베딩 검색으로의 업그레이드 경로는 설계서 §7.2 참조.
    const pool = await prisma.libraryAsset.findMany({
      where: { enabled: true },
      select: { id: true, kind: true, filePath: true, tags: true, category: true },
    });

    // 외부 사진 확보 (Pexels) — 스코어링 전에 풀을 보강한다.
    // 태그에 맞는 '사진'이 이미 풀에 있으면 API를 부르지 않는다 → 같은 주제의 반복 생성은 공짜.
    if (pexels) {
      const wanted = new Map(); // 태그 조합 키 → tags[] (덱 내 중복 검색 제거)
      for (const slide of doc.slides) {
        for (const block of slide.blocks ?? []) {
          if (block.type !== 'image') continue;
          const tags = (block.tags ?? []).map((t) => String(t).toLowerCase());
          if (!tags.length) continue;
          const hasPhoto = pool.some(
            (a) => a.category === 'photo' && tags.some((t) => (a.tags ?? []).includes(t))
          );
          if (!hasPhoto) wanted.set(tags.join('|'), tags);
        }
      }
      for (const tags of [...wanted.values()].slice(0, MAX_EXTERNAL_SEARCHES_PER_DECK)) {
        pool.push(...(await pexels.fetchPhotos(tags)));
      }
    }

    if (pool.length === 0) {
      logger.warn('자산 라이브러리가 비어 있습니다 — 이미지 블록은 자리 표시로 렌더됩니다');
      return doc;
    }

    const used = new Map(); // assetId → 이 덱에서 쓴 횟수
    let unmatched = 0;

    const slides = doc.slides.map((slide) => ({
      ...slide,
      blocks: slide.blocks.map((block) => {
        const kinds = KINDS_FOR_BLOCK[block.type];
        if (!kinds) return block;

        const blockTags = (block.tags ?? []).map((t) => String(t).toLowerCase());
        const candidates = pool.filter((a) => kinds.includes(a.kind));
        if (candidates.length === 0) {
          unmatched += 1;
          return block;
        }

        let best = null;
        let bestScore = -Infinity;
        for (const asset of candidates) {
          const score = scoreAsset(asset, {
            blockTags,
            templateTags,
            usedCount: used.get(asset.id) ?? 0,
          });
          if (score > bestScore) {
            bestScore = score;
            best = asset;
          }
        }
        // 태그가 하나도 안 맞아도 best는 항상 존재한다 → 빈 슬롯이 생기지 않는다 (§7.2 ③)
        used.set(best.id, (used.get(best.id) ?? 0) + 1);
        // source는 출처 표기(Pexels 크레딧)와 분쟁 대응에 쓴다 — photo 카테고리 = 외부 스톡
        const source = best.category === 'photo' ? 'pexels' : 'library';
        return { ...block, assetId: best.id, src: assetUrl(best), source };
      }),
    }));

    if (unmatched > 0) logger.warn({ unmatched }, '자산 후보가 없는 블록');
    return { ...doc, slides };
  };
}
