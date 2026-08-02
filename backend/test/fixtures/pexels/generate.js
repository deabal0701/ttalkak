import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { FIXTURE_PHOTOS } from '../../../src/lib/pexels.js';

// PEXELS_MODE=mock이 쓰는 '사진' 픽스처 재생성 — `npm run fixtures:pexels`.
// 실 사진을 커밋할 수 없으므로(라이선스·용량) 사진처럼 읽히는 그라데이션+도형 합성 이미지를
// 결정적으로 만들어 커밋한다. docs 픽스처(generate.js)와 같은 선례.
//
// 목적은 미학이 아니라 파이프라인 검증이다 — 검색→다운로드→등록→매칭→렌더→PPTX 임베드가
// 실제 JPEG 바이트로 굴러가는지를 본다. 실 사진 품질 확인은 live 키 등록 후의 몫.

const here = path.dirname(fileURLToPath(import.meta.url));

// id 문자열에서 결정적으로 색·구도를 뽑는다 — 같은 id는 언제나 같은 그림
function seeded(id) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return () => {
    h = (h * 1103515245 + 12345) >>> 0;
    return (h >>> 8) / 0x1000000;
  };
}

function photoHtml(fixture) {
  const rand = seeded(fixture.id);
  const hue = Math.floor(rand() * 360);
  const hue2 = (hue + 40 + Math.floor(rand() * 60)) % 360;
  const circles = Array.from({ length: 4 }, () => {
    const size = 24 + rand() * 46;
    return `<div style="position:absolute;left:${rand() * 90 - 15}%;top:${rand() * 90 - 15}%;
      width:${size}vw;height:${size}vw;border-radius:9999px;
      background:hsl(${(hue + rand() * 80) % 360} ${45 + rand() * 25}% ${30 + rand() * 35}% / ${0.16 + rand() * 0.22});
      filter:blur(${rand() * 3}px)"></div>`;
  }).join('');
  return `<!doctype html><meta charset="utf-8"><body style="margin:0;width:1600px;height:900px;overflow:hidden;
    background:linear-gradient(${Math.floor(rand() * 360)}deg,
      hsl(${hue} 42% ${18 + rand() * 14}%) 0%,
      hsl(${hue2} 55% ${38 + rand() * 18}%) 100%)">${circles}
    <div style="position:absolute;inset:0;background:radial-gradient(ellipse at ${20 + rand() * 60}% ${rand() * 40}%,
      hsl(0 0% 100% / .14), transparent 55%)"></div></body>`;
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
for (const fixture of FIXTURE_PHOTOS) {
  await page.setContent(photoHtml(fixture));
  const file = path.join(here, `${fixture.id}.jpg`);
  await page.screenshot({ path: file, type: 'jpeg', quality: 82 });
  console.log(`생성: ${path.basename(file)} (${(fs.statSync(file).size / 1024).toFixed(0)}KB) — ${fixture.tags.join(', ')}`);
}
await browser.close();
