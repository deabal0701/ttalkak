// 개발용 자산 시드 빌더 (설계서 §7) — 라이선스가 명확한 자산만 /data/library 에 배치하고 manifest를 쓴다.
// 사용: node tools/build-asset-seed.js
//
// 포함:
//   icons/         Lucide (ISC) — 한국 비즈니스 문서에 자주 쓰이는 아이콘 선별
//   illustrations/ 자체 생성 추상 그래픽 (자체 저작, 재배포 자유) — 사진이 없어도 이미지 슬롯이 비지 않게
// 사진(photo)은 대량 구축이 개발주 작업 — docs/INTEGRATIONS.md §7.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIBRARY = path.join(ROOT, 'data', 'library');
const LUCIDE = path.join(ROOT, 'backend', 'node_modules', 'lucide-static', 'icons');

// ---- 아이콘 선별: [lucide 파일명, 카테고리, 태그] ----
const ICONS = [
  ['trending-up', 'business', ['growth', 'increase', 'trend', 'chart']],
  ['trending-down', 'business', ['decline', 'decrease', 'trend']],
  ['chart-column', 'business', ['chart', 'bar', 'statistics', 'data']],
  ['chart-pie', 'business', ['chart', 'pie', 'share', 'ratio']],
  ['chart-line', 'business', ['chart', 'line', 'trend', 'analytics']],
  ['target', 'business', ['goal', 'target', 'objective', 'strategy']],
  ['briefcase', 'business', ['business', 'work', 'office', 'corporate']],
  ['building-2', 'business', ['company', 'building', 'corporate', 'office']],
  ['handshake', 'business', ['partnership', 'deal', 'agreement', 'cooperation']],
  ['dollar-sign', 'business', ['revenue', 'money', 'cost', 'finance']],
  ['wallet', 'business', ['budget', 'finance', 'money']],
  ['calculator', 'business', ['calculation', 'finance', 'budget']],
  ['presentation', 'business', ['presentation', 'report', 'meeting']],
  ['clipboard-list', 'business', ['plan', 'checklist', 'task', 'agenda']],
  ['file-text', 'business', ['document', 'report', 'file']],
  ['folder-open', 'business', ['archive', 'folder', 'document']],
  ['calendar', 'business', ['schedule', 'calendar', 'timeline', 'date']],
  ['clock', 'business', ['time', 'schedule', 'deadline']],
  ['users', 'business', ['team', 'people', 'organization', 'members']],
  ['user-check', 'business', ['customer', 'approval', 'member']],
  ['megaphone', 'marketing', ['marketing', 'campaign', 'announcement', 'promotion']],
  ['share-2', 'marketing', ['share', 'social', 'network', 'distribution']],
  ['heart', 'marketing', ['satisfaction', 'loyalty', 'favorite']],
  ['star', 'marketing', ['rating', 'quality', 'review', 'premium']],
  ['shopping-cart', 'marketing', ['sales', 'commerce', 'purchase', 'retail']],
  ['package', 'marketing', ['product', 'shipping', 'logistics', 'delivery']],
  ['truck', 'marketing', ['logistics', 'delivery', 'supply']],
  ['globe', 'business', ['global', 'international', 'world', 'market']],
  ['map-pin', 'business', ['location', 'region', 'place']],
  ['cpu', 'tech', ['technology', 'hardware', 'computing', 'chip']],
  ['server', 'tech', ['server', 'infrastructure', 'cloud', 'hosting']],
  ['database', 'tech', ['data', 'database', 'storage']],
  ['cloud', 'tech', ['cloud', 'saas', 'infrastructure']],
  ['smartphone', 'tech', ['mobile', 'app', 'device', 'phone']],
  ['monitor', 'tech', ['desktop', 'screen', 'web', 'display']],
  ['code', 'tech', ['development', 'code', 'engineering', 'software']],
  ['git-branch', 'tech', ['workflow', 'branch', 'process', 'version']],
  ['shield-check', 'tech', ['security', 'safety', 'protection', 'compliance']],
  ['lock', 'tech', ['security', 'privacy', 'lock', 'protection']],
  ['zap', 'tech', ['speed', 'fast', 'performance', 'energy']],
  ['settings', 'tech', ['settings', 'configuration', 'system', 'operation']],
  ['workflow', 'tech', ['process', 'workflow', 'automation', 'pipeline']],
  ['bot', 'tech', ['ai', 'automation', 'robot', 'assistant']],
  ['sparkles', 'tech', ['ai', 'innovation', 'new', 'magic']],
  ['graduation-cap', 'education', ['education', 'learning', 'training', 'school']],
  ['book-open', 'education', ['study', 'book', 'guide', 'knowledge']],
  ['lightbulb', 'education', ['idea', 'insight', 'innovation', 'concept']],
  ['search', 'education', ['research', 'search', 'analysis', 'find']],
  ['microscope', 'education', ['research', 'science', 'analysis', 'lab']],
  ['flask-conical', 'education', ['experiment', 'test', 'research', 'lab']],
  ['stethoscope', 'medical', ['medical', 'health', 'healthcare', 'doctor']],
  ['heart-pulse', 'medical', ['health', 'vitals', 'medical', 'care']],
  ['pill', 'medical', ['medicine', 'pharmacy', 'treatment']],
  ['leaf', 'abstract', ['environment', 'sustainability', 'green', 'eco']],
  ['recycle', 'abstract', ['sustainability', 'recycle', 'circular', 'eco']],
  ['scale', 'abstract', ['balance', 'compare', 'law', 'fairness']],
  ['award', 'abstract', ['achievement', 'award', 'quality', 'winner']],
  ['flag', 'abstract', ['milestone', 'goal', 'checkpoint']],
  ['rocket', 'abstract', ['launch', 'startup', 'growth', 'speed']],
  ['puzzle', 'abstract', ['solution', 'fit', 'integration', 'piece']],
  ['layers', 'abstract', ['structure', 'layers', 'architecture', 'stack']],
  ['network', 'abstract', ['network', 'connection', 'system', 'relation']],
  ['refresh-cw', 'abstract', ['cycle', 'update', 'iteration', 'repeat']],
  ['alert-triangle', 'abstract', ['risk', 'warning', 'caution', 'issue']],
  ['circle-check', 'abstract', ['complete', 'success', 'done', 'approved']],
  ['thumbs-up', 'abstract', ['approval', 'positive', 'good', 'like']],
  ['message-circle', 'abstract', ['communication', 'feedback', 'chat', 'comment']],
  ['mail', 'abstract', ['email', 'contact', 'message']],
  ['phone', 'abstract', ['contact', 'call', 'support']],
  ['link', 'abstract', ['connection', 'link', 'integration']],
];

// ---- 추상 그래픽 (이미지 슬롯 폴백) ----
const GRAPHIC_THEMES = [
  { slug: 'growth-gradient', category: 'business', tags: ['growth', 'chart', 'business', 'abstract'], colors: ['#1B2A52', '#3E63DD'], kind: 'wave' },
  { slug: 'data-grid', category: 'business', tags: ['data', 'analytics', 'business', 'abstract'], colors: ['#0F3460', '#2E86DE'], kind: 'grid' },
  { slug: 'market-blocks', category: 'business', tags: ['market', 'share', 'business', 'abstract'], colors: ['#334155', '#64748B'], kind: 'blocks' },
  { slug: 'tech-network', category: 'tech', tags: ['technology', 'network', 'system', 'abstract'], colors: ['#111113', '#8DA4EF'], kind: 'network' },
  { slug: 'tech-flow', category: 'tech', tags: ['process', 'workflow', 'technology', 'abstract'], colors: ['#1E1B4B', '#6366F1'], kind: 'wave' },
  { slug: 'education-rings', category: 'education', tags: ['education', 'learning', 'concept', 'abstract'], colors: ['#14532D', '#16A34A'], kind: 'rings' },
  { slug: 'warm-blocks', category: 'abstract', tags: ['people', 'lifestyle', 'warm', 'abstract'], colors: ['#7C2D12', '#EA580C'], kind: 'blocks' },
  { slug: 'marketing-burst', category: 'marketing', tags: ['marketing', 'campaign', 'social', 'abstract'], colors: ['#701A75', '#C026D3'], kind: 'rings' },
  { slug: 'medical-calm', category: 'medical', tags: ['health', 'medical', 'care', 'abstract'], colors: ['#0C4A6E', '#0284C7'], kind: 'wave' },
  { slug: 'neutral-mesh', category: 'abstract', tags: ['abstract', 'minimal', 'background', 'neutral'], colors: ['#1C2024', '#8B8D98'], kind: 'network' },
];

function graphicSvg({ colors: [dark, accent], kind, slug }) {
  const W = 1200;
  const H = 800;
  // 결정적 의사난수 — 같은 slug는 항상 같은 그래픽
  let seed = [...slug].reduce((a, c) => a + c.charCodeAt(0), 0);
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };

  let body = '';
  if (kind === 'wave') {
    for (let i = 0; i < 5; i++) {
      const y = 300 + i * 90;
      body += `<path d="M0 ${y} Q ${W * 0.25} ${y - 120 - i * 12} ${W * 0.5} ${y} T ${W} ${y} V ${H} H 0 Z" fill="${accent}" opacity="${0.10 + i * 0.05}"/>`;
    }
  } else if (kind === 'grid') {
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 9; c++) {
        const h = 30 + rand() * 90;
        body += `<rect x="${70 + c * 120}" y="${H - 120 - h - r * 8}" width="72" height="${h}" rx="8" fill="${accent}" opacity="${0.15 + rand() * 0.55}"/>`;
      }
    }
  } else if (kind === 'blocks') {
    for (let i = 0; i < 14; i++) {
      const size = 90 + rand() * 190;
      body += `<rect x="${rand() * (W - size)}" y="${rand() * (H - size)}" width="${size}" height="${size}" rx="18" fill="${accent}" opacity="${0.10 + rand() * 0.4}"/>`;
    }
  } else if (kind === 'rings') {
    for (let i = 0; i < 9; i++) {
      body += `<circle cx="${rand() * W}" cy="${rand() * H}" r="${70 + rand() * 200}" fill="none" stroke="${accent}" stroke-width="${3 + rand() * 12}" opacity="${0.15 + rand() * 0.45}"/>`;
    }
  } else {
    const nodes = Array.from({ length: 16 }, () => ({ x: rand() * W, y: rand() * H }));
    nodes.forEach((a, i) =>
      nodes.slice(i + 1).forEach((b) => {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < 320) body += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${accent}" stroke-width="2" opacity="0.35"/>`;
      })
    );
    nodes.forEach((n) => {
      body += `<circle cx="${n.x}" cy="${n.y}" r="${7 + rand() * 16}" fill="${accent}" opacity="0.85"/>`;
    });
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
<stop offset="0%" stop-color="${dark}"/><stop offset="100%" stop-color="${dark}" stop-opacity="0.82"/>
</linearGradient></defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
${body}
</svg>`;
}

function run() {
  const manifest = [];
  fs.mkdirSync(path.join(LIBRARY, 'icons'), { recursive: true });
  fs.mkdirSync(path.join(LIBRARY, 'illustrations'), { recursive: true });

  let missing = 0;
  for (const [name, category, tags] of ICONS) {
    const src = path.join(LUCIDE, `${name}.svg`);
    if (!fs.existsSync(src)) {
      console.warn(`  누락(건너뜀): lucide/${name}.svg`);
      missing += 1;
      continue;
    }
    const rel = `icons/${name}.svg`;
    fs.copyFileSync(src, path.join(LIBRARY, rel));
    manifest.push({
      file: rel,
      kind: 'icon',
      category,
      tags,
      license: 'ISC (Lucide)',
      sourceUrl: `https://lucide.dev/icons/${name}`,
    });
  }

  for (const theme of GRAPHIC_THEMES) {
    const rel = `illustrations/${theme.slug}.svg`;
    fs.writeFileSync(path.join(LIBRARY, rel), graphicSvg(theme));
    manifest.push({
      file: rel,
      kind: 'illustration',
      category: theme.category,
      tags: theme.tags,
      license: 'ttalkak-own (자체 제작, 재배포 허용)',
      sourceUrl: null,
    });
  }

  const manifestPath = path.join(LIBRARY, 'manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(
    `자산 시드 완료: 아이콘 ${manifest.filter((m) => m.kind === 'icon').length}개, 그래픽 ${GRAPHIC_THEMES.length}개${missing ? ` (lucide 누락 ${missing})` : ''}`
  );
  console.log(`manifest: ${path.relative(ROOT, manifestPath)}`);
  console.log('다음: cd backend && node ../tools/import-assets.js');
}

run();
