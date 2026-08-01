import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { SAMPLE_PARAGRAPHS } from '../../helpers/make-docs.js';

// sample.pdf 재생성 — `npm run fixtures:docs`.
// PDF는 손으로 만들 수 없어 결과물을 커밋한다. 이 스크립트가 그 재현 절차다.
// (TXT·DOCX는 test/helpers/make-docs.js가 테스트 실행 중에 만들므로 커밋하지 않는다.)

const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.join(here, 'sample.pdf');

const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<style>body{font-family:'Malgun Gothic',sans-serif;font-size:14px;line-height:1.8;padding:40px}
h1{font-size:22px;margin-bottom:24px}p{margin:0 0 14px}</style></head><body>
<h1>${SAMPLE_PARAGRAPHS[0]}</h1>
${SAMPLE_PARAGRAPHS.slice(1)
  .map((p) => `<p>${p}</p>`)
  .join('\n')}
</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({ format: 'A4', printBackground: true });
  await fs.promises.writeFile(target, pdf);
  console.log(`생성 완료: ${target} (${pdf.length} bytes)`);
} finally {
  await browser.close();
}
