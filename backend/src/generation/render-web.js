import { AppError, ErrorCodes } from '../lib/errors.js';

// PDF·썸네일 렌더 (설계서 §13.2·§13.3) — 프론트의 /print 라우트를 Playwright로 렌더한다.
// 웹 렌더러와 100% 동일한 결과를 얻기 위해 같은 Vue 컴포넌트를 재사용한다(렌더러 1벌 원칙).

const PAGE_W = 1280;
const PAGE_H = 720;
const CONCURRENCY = 2; // 워커 동시 렌더 2 (§13.2 메모리 보호)

/** 브라우저 1개를 공유하고 컨텍스트만 매번 새로 연다 — 기동 비용(수 초)을 상환한다 */
function createBrowserPool(logger) {
  let browserPromise = null;
  let active = 0;
  const queue = [];

  async function getBrowser() {
    if (!browserPromise) {
      browserPromise = (async () => {
        const { chromium } = await import('playwright');
        logger.info('Playwright chromium 기동');
        return chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
      })().catch((err) => {
        browserPromise = null; // 다음 호출에서 재시도할 수 있게
        throw err;
      });
    }
    return browserPromise;
  }

  async function acquire() {
    if (active >= CONCURRENCY) await new Promise((resolve) => queue.push(resolve));
    active += 1;
  }
  function release() {
    active -= 1;
    queue.shift()?.();
  }

  return {
    /** 렌더 작업 1건을 동시성 제한 아래 실행한다 */
    async run(fn) {
      await acquire();
      let context;
      try {
        const browser = await getBrowser();
        context = await browser.newContext({
          viewport: { width: PAGE_W, height: PAGE_H },
          deviceScaleFactor: 2, // 썸네일 선명도
        });
        return await fn(context);
      } finally {
        await context?.close().catch(() => {});
        release();
      }
    },
    async close() {
      if (!browserPromise) return;
      const browser = await browserPromise.catch(() => null);
      await browser?.close().catch(() => {});
      browserPromise = null;
    },
  };
}

export function createWebRenderer({ config, logger }) {
  const pool = createBrowserPool(logger);

  /** 인쇄 페이지를 열고 렌더 완료(전 슬라이드 그려짐)를 기다린다 */
  async function openPrintPage(context, { deckId, token }) {
    const page = await context.newPage();
    // 세션 쿠키 대신 1회용 렌더 토큰을 쿼리로 넘긴다(워커에는 사용자 세션이 없다)
    const url = `${config.RENDER_BASE_URL}/deck/${deckId}/print?token=${encodeURIComponent(token)}`;
    const response = await page.goto(url, { waitUntil: 'networkidle', timeout: 60_000 });
    if (!response?.ok()) {
      throw new AppError(ErrorCodes.INTERNAL_ERROR, '인쇄 페이지를 열 수 없습니다', 500);
    }
    // 렌더 완료 신호 — 프론트가 전 슬라이드를 그린 뒤 body[data-print-ready]를 세운다
    await page.waitForSelector('body[data-print-ready="true"]', { timeout: 60_000 });
    return page;
  }

  return {
    /** 덱 전체 → PDF 버퍼 */
    async renderPdf({ deckId, token }) {
      return pool.run(async (context) => {
        const page = await openPrintPage(context, { deckId, token });
        return page.pdf({
          width: `${PAGE_W}px`,
          height: `${PAGE_H}px`,
          printBackground: true,
          margin: { top: 0, right: 0, bottom: 0, left: 0 },
          pageRanges: '', // 전체
        });
      });
    },

    /** 첫 슬라이드 → 썸네일 PNG 버퍼 */
    async renderThumbnail({ deckId, token }) {
      return pool.run(async (context) => {
        const page = await openPrintPage(context, { deckId, token });
        const first = page.locator('[data-print-slide]').first();
        await first.waitFor({ timeout: 30_000 });
        return first.screenshot({ type: 'png' });
      });
    },

    close: () => pool.close(),
  };
}
