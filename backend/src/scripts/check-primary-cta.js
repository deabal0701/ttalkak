/* eslint-disable no-undef -- page.evaluate 콜백은 브라우저에서 실행된다(document·window 등) */
// primary 1개 원칙 점검 (디자인시스템 §12.0) — `npm run check:primary`
//
// 라우트를 순회하며 **활성** primary 버튼 수를 센다. 규칙과 예외는 §12.0 표 참고:
// disabled는 세지 않고, hover로만 드러나는 액션과 모달 뒤 화면은 제외한다.
//
// 사전 조건: 프론트 dev 서버(5173)와 백엔드(3000)가 떠 있어야 한다.
// 로그인 세션이 필요한 라우트는 TTALKAK_SID 환경변수로 세션 쿠키를 넘긴다.

import { chromium } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const SID = process.env.TTALKAK_SID ?? '';

/** [경로, 설명, 로그인 필요] */
const ROUTES = [
  ['/', '랜딩(히어로 보임)', false],
  ['/pricing', '요금제', false],
  ['/templates', '템플릿 갤러리', false],
  ['/auth', '인증', false],
  ['/terms', '이용약관', false],
  ['/privacy', '개인정보처리방침', false],
  ['/dashboard', '문서함', true],
  ['/settings/profile', '설정·프로필', true],
  ['/settings/billing', '설정·구독결제', true],
  ['/settings/credits', '설정·크레딧', true],
  ['/new', '생성 위저드', true],
];

/** 화면에 실제로 보이는 활성 primary 버튼 — §12.0 예외 규칙 반영 */
async function countActivePrimary(page) {
  return page.evaluate(() => {
    const isVisible = (el) => {
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') return false;
      // hover로만 드러나는 오버레이(부모가 opacity:0)는 제외 — §12.0 예외
      for (let node = el; node && node !== document.body; node = node.parentElement) {
        if (Number(getComputedStyle(node).opacity) === 0) return false;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      // "뷰포트 동시 노출" 기준 — 스크롤해야 보이는 하단 CTA는 세지 않는다 (§12.0).
      // 랜딩의 최종 CTA는 히어로와 같은 컴포넌트를 재사용하므로 DOM에는 늘 있다.
      return rect.bottom > 0 && rect.top < window.innerHeight;
    };

    const found = [...document.querySelectorAll('button')]
      .filter((b) => b.className.includes('bg-primary') && !b.disabled && isVisible(b))
      .map((b) => b.textContent.trim().replace(/\s+/g, ' '));
    return found;
  });
}

const browser = await chromium.launch();
const context = await browser.newContext();
if (SID) {
  await context.addCookies([
    { name: 'ttalkak_sid', value: SID, url: BASE },
  ]);
}

const page = await context.newPage();
const failures = [];
const rows = [];

for (const [path, label, needsAuth] of ROUTES) {
  if (needsAuth && !SID) {
    rows.push([path, label, '건너뜀(세션 없음)', '']);
    continue;
  }
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
  // IntersectionObserver(랜딩 히어로 감지)와 스토어 로드가 끝나야 GNB CTA 변형이 확정된다.
  // 두 프레임을 넘긴 뒤 여유를 준다 — 짧으면 조율 전 상태를 읽어 오탐이 난다.
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  );
  await page.waitForTimeout(500);

  const landed = new URL(page.url()).pathname;
  const buttons = await countActivePrimary(page);
  const ok = buttons.length <= 1;
  if (!ok) failures.push(`${path} (${label}): ${buttons.length}개 — ${buttons.join(' / ')}`);
  rows.push([path, label, ok ? `OK (${buttons.length})` : `위반 ${buttons.length}`, buttons.join(' / ')]);

  if (landed !== path) rows[rows.length - 1][1] += ` → ${landed}`;
}

await browser.close();

const width = Math.max(...rows.map((r) => r[0].length));
for (const [path, label, verdict, detail] of rows) {
  console.log(`${path.padEnd(width)}  ${verdict.padEnd(10)} ${label}${detail ? ` — ${detail}` : ''}`);
}

if (failures.length) {
  console.error(`\nprimary 1개 원칙 위반 ${failures.length}건:\n  - ${failures.join('\n  - ')}`);
  process.exit(1);
}
console.log('\nprimary 1개 원칙 통과');
