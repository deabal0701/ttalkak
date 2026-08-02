// 영상 파이프라인 공용 유틸 — 외부 프로세스 실행, 미디어 길이 측정, 환경 탐색.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const AD_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const OUT_DIR = path.join(AD_DIR, 'out');

// 프로젝트 루트는 깊이를 가정하지 않고 위로 올라가며 찾는다 — 이 파이프라인은 어느 저장소의
// 어느 하위 경로에 놓이든 동작해야 한다.
function findRoot(from) {
  let dir = from;
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(dir, '.git')) || fs.existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return from;
}

export const ROOT = findRoot(path.dirname(AD_DIR));

// Playwright 설치 위치는 저장소마다 다르다(루트·backend·frontend·apps/* …). 순서대로 찾는다.
let cachedPlaywright = null;
export function resolvePlaywright() {
  if (cachedPlaywright) return cachedPlaywright;
  const anchors = [AD_DIR, ROOT];
  for (const entry of ['backend', 'server', 'api', 'frontend', 'web', 'app', 'apps', 'packages']) {
    const dir = path.join(ROOT, entry);
    if (!fs.existsSync(dir)) continue;
    anchors.push(dir);
    for (const child of fs.readdirSync(dir, { withFileTypes: true })) {
      if (child.isDirectory()) anchors.push(path.join(dir, child.name));
    }
  }
  for (const anchor of anchors) {
    for (const name of ['playwright', 'playwright-core']) {
      try {
        cachedPlaywright = createRequire(path.join(anchor, 'noop.js'))(name);
        return cachedPlaywright;
      } catch {
        /* 다음 후보 */
      }
    }
  }
  throw new Error(
    'Playwright를 찾지 못했습니다. 프로젝트 어딘가에 설치하세요:\n' +
      '  npm i -D playwright && npx playwright install chromium'
  );
}

// 자막 글꼴은 시스템에 설치된 것만 쓸 수 있다 — OS별 한글 기본값.
export function defaultSubtitleFont() {
  if (process.platform === 'win32') return 'Malgun Gothic';
  if (process.platform === 'darwin') return 'Apple SD Gothic Neo';
  return 'Noto Sans CJK KR';
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// 셸을 거치지 않고(인자 배열 그대로) 실행한다 — 한글·따옴표가 든 대본을 그대로 넘기기 위함.
export function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, ...opts });
    let out = '';
    let err = '';
    child.stdout?.on('data', (d) => {
      out += d;
    });
    child.stderr?.on('data', (d) => {
      err += d;
    });
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0
        ? resolve({ out, err })
        : reject(new Error(`${cmd} ${args.join(' ')}\n→ exit ${code}\n${err.slice(-3000)}`))
    );
  });
}

export async function tryRun(cmd, args, opts) {
  try {
    return await run(cmd, args, opts);
  } catch {
    return null;
  }
}

export async function mediaDuration(file) {
  const { out } = await run('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'csv=p=0',
    file,
  ]);
  const seconds = Number.parseFloat(out.trim());
  if (!Number.isFinite(seconds)) throw new Error(`길이를 읽지 못했습니다: ${file}`);
  return seconds;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const secs = (n) => `${n.toFixed(2)}s`;

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function writeJson(file, value) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

// --flag value / --flag 형태만 받는 최소 파서 (tools/ 다른 스크립트와 같은 수준으로 단순하게).
export function parseArgs(argv = process.argv.slice(2)) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      i += 1;
    } else {
      args[key] = true;
    }
  }
  return args;
}
