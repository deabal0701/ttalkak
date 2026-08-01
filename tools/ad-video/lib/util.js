// 광고 영상 파이프라인 공용 유틸 — 외부 프로세스 실행과 미디어 길이 측정.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const AD_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const ROOT = path.join(AD_DIR, '..', '..');
export const OUT_DIR = path.join(AD_DIR, 'out');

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
