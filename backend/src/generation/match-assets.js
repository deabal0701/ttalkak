// 자산 매칭 (설계서 §7.2) — 태그 교집합 가중치 + 덱 내 중복 페널티 + 카테고리/최종 폴백.
// 원칙: 이미지가 없어서 생성이 실패하는 일은 없다. 최후에는 템플릿 톤의 추상 그래픽을 붙인다.

const BLOCK_TAG_WEIGHT = 3; // LLM이 그 슬라이드에 붙인 태그가 가장 강한 신호
const TEMPLATE_TAG_WEIGHT = 1; // 템플릿 취향(assetTags)은 보조 신호
const REUSE_PENALTY = 6; // 같은 덱 안 중복은 강하게 회피
const CATEGORY_BONUS = 2;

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

export function createAssetMatcher({ prisma, logger }) {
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
        return { ...block, assetId: best.id, src: assetUrl(best), source: 'library' };
      }),
    }));

    if (unmatched > 0) logger.warn({ unmatched }, '자산 후보가 없는 블록');
    return { ...doc, slides };
  };
}
