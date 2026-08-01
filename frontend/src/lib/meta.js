// 라우트별 메타 태그 (설계서 §4.3 SEO).
//
// 프리렌더 대신 이 방식을 택한 근거는 SSOT §6 결정 기록 참고 — 요약하면
// 검색 엔진은 CSR을 렌더해 색인하고, 링크 공유(카카오톡·슬랙) 미리보기는
// 모든 라우트가 같은 index.html을 받으므로 그쪽의 기본 OG 태그가 쓰인다.

const SITE = '딸깍 슬라이드';
const DEFAULT_DESCRIPTION = '주제 한 줄로 3분 안에 편집 가능한 프레젠테이션을 만듭니다.';

/** 라우트 name → { title, description } */
export const ROUTE_META = {
  landing: {
    title: `${SITE} — 주제 한 줄로 3분 만에 AI 프레젠테이션`,
    description:
      '주제만 입력하면 아웃라인부터 슬라이드까지 자동으로. 한국어 템플릿 10종, PPTX·PDF 내보내기. 가입 없이 아웃라인까지 무료.',
  },
  pricing: {
    title: `요금제 — ${SITE}`,
    description:
      '무료로 시작하고 필요할 때 Pro로. 월 14,900원(연간 결제 시 월 11,900원), 매월 1,200크레딧과 PPTX 내보내기.',
  },
  templates: {
    title: `템플릿 — ${SITE}`,
    description: '보고서·제안서·IR·강의자료 등 한국 비즈니스 문서에 맞춘 템플릿 10종.',
  },
  auth: { title: `로그인 — ${SITE}`, description: DEFAULT_DESCRIPTION },
  terms: { title: `이용약관 — ${SITE}`, description: `${SITE} 서비스 이용약관입니다.` },
  privacy: {
    title: `개인정보처리방침 — ${SITE}`,
    description: `${SITE}가 수집하는 개인정보와 이용·보관 기준입니다.`,
  },
};

/** 색인에서 제외할 라우트 — 개인 문서·공유 링크·운영 화면 */
const NOINDEX_PREFIXES = ['/deck/', '/s/', '/admin', '/settings', '/dashboard', '/new', '/billing'];

function setMeta(selector, attr, value) {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = document.createElement('meta');
    const [, key, name] = selector.match(/\[(\w+)="([^"]+)"\]/) ?? [];
    if (key && name) el.setAttribute(key, name);
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
}

/** 라우트 진입 시 title·description·OG·robots를 갱신한다 */
export function applyRouteMeta(route) {
  const meta = ROUTE_META[route.name] ?? {
    title: SITE,
    description: DEFAULT_DESCRIPTION,
  };

  document.title = meta.title;
  setMeta('meta[name="description"]', 'content', meta.description);
  setMeta('meta[property="og:title"]', 'content', meta.title);
  setMeta('meta[property="og:description"]', 'content', meta.description);
  setMeta('meta[property="og:url"]', 'content', window.location.href);

  // 개인 문서·공유 링크·운영 화면은 색인하지 않는다
  const noindex = NOINDEX_PREFIXES.some((prefix) => route.path.startsWith(prefix));
  setMeta('meta[name="robots"]', 'content', noindex ? 'noindex, nofollow' : 'index, follow');

  // 정규 URL — 쿼리스트링이 붙은 중복 색인 방지
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', `${window.location.origin}${route.path}`);
}
