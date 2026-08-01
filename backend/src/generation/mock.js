// mock 생성기 (AI_MODE=mock) — 결정적 출력. 골든 테스트·오프라인 개발·E2E의 재료.
// 실제 모델과 같은 계약(스키마)을 지키되, 내용은 주제에서 파생한 고정 문구를 쓴다.

const SECTION_TITLES = [
  '배경과 목적',
  '현황 분석',
  '핵심 이슈',
  '추진 전략',
  '실행 계획',
  '기대 효과',
  '리스크와 대응',
  '주요 지표',
  '조직과 역할',
  '일정 로드맵',
  '예산 계획',
  '경쟁 환경',
  '고객 관점',
  '사례 검토',
  '향후 과제',
  '요약',
];

/** 아웃라인: 표지 + 목차 + 본문 N + 마무리 */
export function mockOutline({ topic, slideCount = 12 }) {
  const body = Math.max(1, slideCount - 3);
  const slides = [
    { title: topic.slice(0, 26), summary: '발표 주제와 목적을 소개합니다.' },
    { title: '목차', summary: '전체 구성을 안내합니다.' },
    ...Array.from({ length: body }, (_, i) => ({
      title: SECTION_TITLES[i % SECTION_TITLES.length],
      summary: `${SECTION_TITLES[i % SECTION_TITLES.length]}에 대한 핵심 내용을 정리합니다.`,
    })),
    { title: '감사합니다', summary: '마무리 인사와 문의처를 안내합니다.' },
  ];
  return { slides: slides.slice(0, slideCount) };
}

// 본문 레이아웃 회전 — 다양한 레이아웃이 골고루 쓰이도록
const BODY_ROTATION = [
  'bullets-image-right',
  'bullets-full',
  'big-number',
  'two-column-bullets',
  'timeline',
  'bullets-image-left',
  'comparison',
  'quote',
  'team-grid',
  'image-full-caption',
];

/** 슬롯 1개를 채운다 — 덱 생성과 슬라이드 재생성이 공유한다 */
export function fillSlot(slot, rule, ctx) {
  const max = (s, n) => (n && s.length > n ? `${s.slice(0, n - 1)}…` : s);
  switch (slot.type) {
    case 'heading':
      return { type: 'heading', text: max(ctx.heading, rule?.maxChars) };
    case 'subheading':
      return { type: 'subheading', text: max(ctx.subheading, rule?.maxChars) };
    case 'divider-title':
      return { type: 'divider-title', text: max(ctx.heading, rule?.maxChars) };
    case 'paragraph':
      return { type: 'paragraph', text: max(ctx.summary, rule?.maxChars) };
    case 'bullets': {
      const n = rule?.maxItems ?? 4;
      return {
        type: 'bullets',
        items: Array.from({ length: n }, (_, i) => ({
          text: max(`${ctx.heading} 관련 핵심 포인트 ${i + 1}`, rule?.maxCharsPerItem),
          level: 0,
        })),
      };
    }
    case 'image':
    case 'icon':
      return {
        type: slot.type,
        alt: `${ctx.heading} 관련 이미지`,
        tags: ['business', 'chart', 'growth'],
        source: 'library',
      };
    case 'quote':
      return {
        type: 'quote',
        text: max(`${ctx.heading}은(는) 우리가 가장 먼저 해결해야 할 과제입니다.`, rule?.maxChars),
        cite: max('내부 검토 회의', rule?.maxCiteChars),
      };
    default:
      return { type: slot.type, text: '' };
  }
}

/** 덱 본문: 아웃라인 + 템플릿 정의 → 슬롯을 정확히 채운 덱 JSON */
export function mockDeck({ outline, template, topic }) {
  const layoutIds = Object.keys(template.layouts);
  const pick = (preferred, fallback = 'bullets-full') =>
    layoutIds.includes(preferred) ? preferred : layoutIds.includes(fallback) ? fallback : layoutIds[0];

  let bodyIndex = 0;
  const slides = outline.slides.map((item, i) => {
    const isFirst = i === 0;
    const isLast = i === outline.slides.length - 1;
    const isAgenda = i === 1 && item.title === '목차';

    let layoutId;
    if (isFirst) layoutId = pick('title-cover');
    else if (isAgenda) layoutId = pick('agenda');
    else if (isLast) layoutId = pick('closing');
    else {
      const rotation = BODY_ROTATION.filter((id) => layoutIds.includes(id));
      layoutId = rotation.length ? rotation[bodyIndex++ % rotation.length] : pick('bullets-full');
    }

    const layout = template.layouts[layoutId];
    const ctx = {
      heading: isFirst ? topic : item.title,
      subheading: isFirst ? '전략기획팀 · 2027' : isLast ? '문의: contact@example.com' : item.summary,
      summary: item.summary,
    };
    return {
      layout: layoutId,
      blocks: layout.slots.map((slot) => fillSlot(slot, layout.constraints?.[slot.name], ctx)),
      notes: `${item.title} 슬라이드에서 강조할 내용: ${item.summary}`,
    };
  });

  return { slides };
}
