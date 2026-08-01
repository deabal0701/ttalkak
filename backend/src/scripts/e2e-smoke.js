/* eslint-disable no-undef -- page.evaluate 콜백은 브라우저에서 실행된다 */
// E2E 스모크 (SSOT S17b) — 가입 → 생성 → 편집 → 내보내기 → 공유 → 결제.
//
// 사용:
//   BACKEND_LOG=<백엔드 로그 경로> npm run e2e
//
// 전제: 백엔드(3000, MAIL_MODE=console·AI_MODE=mock·TOSS_MODE=mock)와 프론트(5173)가 떠 있고,
// 매직링크가 백엔드 stdout으로 나가 로그 파일에 쌓인다. CI 워크플로가 이 조건을 만든다.
//
// 목적은 "각 기능이 붙어서 하나의 여정으로 돌아가는가"다. 단위 동작은 vitest가 본다.

import fs from 'node:fs';
import { chromium } from 'playwright';
import { PrismaClient } from '@prisma/client';

const APP = process.env.APP_URL ?? 'http://localhost:5173';
const API = process.env.API_URL ?? 'http://localhost:3000';
const LOG = process.env.BACKEND_LOG ?? '';
const EMAIL = `e2e-${Date.now()}@test.local`;

const steps = [];
let failed = 0;

function step(name, ok, detail = '') {
  steps.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failed += 1;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 백엔드 로그에서 가장 최근 매직링크 토큰을 꺼낸다 (MAIL_MODE=console) */
async function magicLinkToken() {
  if (!LOG) throw new Error('BACKEND_LOG 환경변수가 필요합니다 (매직링크를 읽을 로그 경로)');
  const before = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').length : 0;

  const res = await fetch(`${API}/api/auth/magic-link`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL }),
  });
  if (!res.ok) throw new Error(`매직링크 요청 실패: ${res.status}`);

  for (let i = 0; i < 40; i++) {
    await sleep(150);
    const text = fs.readFileSync(LOG, 'utf8').slice(before);
    const match = [...text.matchAll(/token=([A-Za-z0-9_-]+)/g)].pop();
    if (match) return match[1];
  }
  throw new Error('로그에서 매직링크 토큰을 찾지 못했습니다');
}

const prisma = new PrismaClient();
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await context.newPage();

const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});

let userId = null;
let deckId = null;
let shareUrl = null;

try {
  // ---- 1. 가입 ----
  const token = await magicLinkToken();
  await page.goto(`${APP}/auth/verify?token=${token}`, { waitUntil: 'networkidle' });
  await page.waitForURL(/\/dashboard/, { timeout: 15000 }).catch(() => {});
  const me = await page.evaluate(async () => (await (await fetch('/api/me')).json()).data);
  userId = me?.user?.id ?? null;
  step('가입·로그인', Boolean(userId) && me.credits === 120, `크레딧 ${me?.credits}`);

  // ---- 2. 생성 (mock) ----
  await page.goto(`${APP}/new`, { waitUntil: 'networkidle' });
  await page.fill('textarea', '2027년 신제품 출시 전략 보고');
  await page.click('button:has-text("아웃라인 만들기")');
  await page.waitForSelector('text=아웃라인을 확인해 주세요', { timeout: 20000 });
  const outlineRows = await page.locator('ul > li').count();
  step('아웃라인 스트리밍', outlineRows >= 8, `${outlineRows}행`);

  await page.click('button:has-text("다음")');
  await page.waitForSelector('button:has-text("이대로 생성")', { timeout: 10000 });
  await page.click('button:has-text("이대로 생성")');
  await page.waitForSelector('text=완성됐어요', { timeout: 60000 });
  await page.click('text=문서 열기');
  await page.waitForURL(/\/deck\//, { timeout: 15000 });
  deckId = page.url().split('/deck/')[1];

  const deck = await prisma.deck.findUnique({ where: { id: deckId } });
  step('덱 생성', deck?.status === 'ready' && deck.doc.slides.length >= 8, `${deck?.doc?.slides?.length}장`);

  const balance = await page.evaluate(async () => (await (await fetch('/api/me')).json()).data.credits);
  step('크레딧 선차감', balance === 80, `120 → ${balance}`);

  // ---- 3. 편집 → 자동 저장 ----
  await page.waitForSelector('[contenteditable="true"]', { timeout: 10000 });
  const versionBefore = deck.version;
  await page.evaluate(() => {
    const el = document.querySelector('[contenteditable="true"]');
    el.focus();
    el.textContent = 'E2E 스모크 편집 확인';
    el.dispatchEvent(new InputEvent('input', { bubbles: true }));
    el.blur();
  });
  // 자동 저장은 2초 디바운스(§12.4) — "저장됨"은 편집 전에도 떠 있으므로
  // 라벨만 기다리면 안 되고 서버 version이 오를 때까지 폴링해야 한다.
  let saved = deck;
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    saved = await prisma.deck.findUnique({ where: { id: deckId } });
    if (saved.version > versionBefore) break;
  }
  step(
    '편집·자동 저장',
    saved.version > versionBefore && JSON.stringify(saved.doc).includes('E2E 스모크 편집 확인'),
    `version ${versionBefore} → ${saved.version}`
  );

  // ---- 4. 내보내기 (Free는 PDF만) ----
  const exportResult = await page.evaluate(async (id) => {
    const create = await fetch('/api/exports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deckId: id, format: 'pdf' }),
    });
    if (!create.ok) return { error: create.status };
    const { id: exportId } = (await create.json()).data;
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const res = await fetch(`/api/exports/${exportId}`);
      const data = (await res.json()).data;
      if (data.state === 'ready' || data.state === 'failed') return data;
    }
    return { state: 'timeout' };
  }, deckId);
  step('PDF 내보내기', exportResult.state === 'ready', JSON.stringify(exportResult).slice(0, 80));

  const pptx = await page.evaluate(async (id) => {
    const res = await fetch('/api/exports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deckId: id, format: 'pptx' }),
    });
    return { status: res.status, code: (await res.json())?.error?.code };
  }, deckId);
  step('Free는 PPTX 차단', pptx.status === 403 && pptx.code === 'PLAN_REQUIRED');

  // ---- 5. 공유 → 익명 열람 ----
  const share = await page.evaluate(async (id) => {
    const res = await fetch(`/api/decks/${id}/share`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'public' }),
    });
    return (await res.json()).data;
  }, deckId);
  shareUrl = share?.url;

  const anon = await browser.newContext();
  const anonPage = await anon.newPage();
  await anonPage.goto(`${APP}/s/${share.token}`, { waitUntil: 'networkidle' });
  await anonPage.waitForSelector('text=나도 딸깍으로 만들기', { timeout: 15000 });
  const anonBlocked = await anonPage.evaluate(async (id) => {
    const res = await fetch(`/api/decks/${id}`, { method: 'DELETE' });
    return res.status;
  }, deckId);
  step('공유 익명 열람 + 편집 차단', anonBlocked === 401, `DELETE → ${anonBlocked}`);
  await anon.close();

  // ---- 6. 결제 (mock) ----
  await page.goto(`${APP}/pricing`, { waitUntil: 'networkidle' });
  await page.click('button:has-text("Pro 시작하기")');
  await page.waitForSelector('button:has-text("결제하기")', { timeout: 10000 });
  await page.click('button:has-text("결제하기")');
  await page.waitForSelector('text=결제가 완료됐어요', { timeout: 30000 });

  const afterPay = await page.evaluate(async () => (await (await fetch('/api/me')).json()).data);
  step('구독 결제', afterPay.plan === 'pro_monthly' && afterPay.credits >= 1200, `${afterPay.plan} · ✦${afterPay.credits}`);

  const proPptx = await page.evaluate(async (id) => {
    const res = await fetch('/api/exports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deckId: id, format: 'pptx' }),
    });
    return res.status;
  }, deckId);
  step('Pro는 PPTX 허용', proPptx === 202, `→ ${proPptx}`);

  // ---- 콘솔 오류 ----
  const realErrors = consoleErrors.filter((e) => !/401|Failed to load resource/.test(e));
  step('콘솔 오류 없음', realErrors.length === 0, realErrors.slice(0, 2).join(' | '));
} catch (err) {
  step('예외 없이 완주', false, err.message);
} finally {
  await browser.close();

  // 테스트 데이터 정리 — 실패해도 남기지 않는다
  if (userId) {
    await prisma.payment.deleteMany({ where: { userId } });
    await prisma.subscription.deleteMany({ where: { userId } });
    await prisma.billingKey.deleteMany({ where: { userId } });
    await prisma.generationJob.deleteMany({ where: { userId } });
    await prisma.shareLink.deleteMany({ where: { deck: { userId } } });
    await prisma.exportFile.deleteMany({ where: { deck: { userId } } });
    await prisma.userAsset.deleteMany({ where: { userId } });
    await prisma.deck.deleteMany({ where: { userId } });
    await prisma.creditLedger.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
  }
  await prisma.$disconnect();
}

console.log(`\n${steps.length - failed}/${steps.length} 통과${shareUrl ? ` (공유 ${shareUrl})` : ''}`);
process.exit(failed > 0 ? 1 : 0);
