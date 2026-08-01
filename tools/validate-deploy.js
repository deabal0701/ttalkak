// 배포 설정 검증 (S16) — `node tools/validate-deploy.js`.
//
// Docker 없이도 배포 파일이 깨진 채 머지되는 걸 막는 게 목적이다.
// 실제 기동 검증은 Docker가 있는 환경에서 `docker compose up`으로 한 번 해야 한다
// (deploy/RUNBOOK.md · docs/INTEGRATIONS.md §6).
//
// 의존성 없이 돌아야 하므로(tools/는 자체 node_modules가 없다) YAML은 최소 파서로 훑는다.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const problems = [];
const checks = [];

const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const exists = (relative) => fs.existsSync(path.join(root, relative));

function check(label, condition, detail = '') {
  checks.push(label);
  if (!condition) problems.push(`${label}${detail ? ` — ${detail}` : ''}`);
}

/**
 * 최소 YAML 구조 검사 — 탭 들여쓰기, 매핑 중복 키, 열린 따옴표처럼
 * "파일이 아예 안 읽히는" 부류만 잡는다. 스키마 검증은 하지 않는다.
 */
function lintYaml(relative) {
  const text = read(relative);
  // 들여쓰기별 스코프 스택 — 같은 **부모** 아래의 중복 키만 잡는다.
  // (들여쓰기 깊이만 보면 서로 다른 서비스·스텝의 같은 키를 중복으로 오판한다)
  const scopes = [];

  text.split('\n').forEach((rawLine, i) => {
    const at = `${relative}:${i + 1}`;
    const line = rawLine.replace(/\s+$/, '');
    if (!line || line.trim().startsWith('#')) return;

    if (/^\t/.test(rawLine)) problems.push(`${at} YAML에 탭 들여쓰기 사용 (스페이스만 허용)`);

    // 블록 스칼라(|, >)와 GitHub Actions 표현식 안의 따옴표는 짝이 안 맞을 수 있다
    const inExpression = line.includes('${{');
    const quotes = (line.match(/(?<!\\)"/g) ?? []).length;
    if (quotes % 2 !== 0 && !inExpression && !/[|>]-?\s*$/.test(line)) {
      problems.push(`${at} 따옴표가 닫히지 않음: ${line.trim().slice(0, 60)}`);
    }

    const dash = line.match(/^(\s*)-\s/);
    if (dash) {
      // 리스트 항목마다 그 아래 매핑은 새 스코프다
      const inner = dash[1].length + 2;
      while (scopes.length && scopes[scopes.length - 1].indent >= inner) scopes.pop();
    }

    const keyMatch = line.match(/^(\s*)(?:-\s+)?([A-Za-z0-9_.-]+):(?:\s|$)/);
    if (!keyMatch) return;
    const indent = keyMatch[1].length + (line.match(/^\s*-\s/) ? 2 : 0);
    const key = keyMatch[2];

    while (scopes.length && scopes[scopes.length - 1].indent > indent) scopes.pop();
    const top = scopes[scopes.length - 1];
    if (top && top.indent === indent) {
      // 같은 부모 아래 중복 키는 뒤엣것이 조용히 이긴다 — 배포 설정에서는 사고
      if (top.keys.has(key)) problems.push(`${at} 같은 매핑에서 키 중복: ${key}`);
      top.keys.add(key);
    } else {
      scopes.push({ indent, keys: new Set([key]) });
    }
  });
  checks.push(`${relative} YAML 기본 문법`);
}

// ---- 파일 존재 ----
for (const file of [
  'deploy/docker-compose.yml',
  'deploy/docker-compose.dev.yml',
  'deploy/nginx.conf',
  'deploy/ttalkak-app.inc',
  'deploy/entrypoint.sh',
  'deploy/.env.deploy.example',
  'deploy/RUNBOOK.md',
  'deploy/backup.sh',
  'backend/Dockerfile',
  'frontend/Dockerfile',
  '.github/workflows/ci.yml',
  '.github/workflows/deploy.yml',
]) {
  check(`${file} 존재`, exists(file));
}
if (problems.length) {
  console.error('배포 설정 검증 실패:\n  - ' + problems.join('\n  - '));
  process.exit(1);
}

// ---- YAML 문법 ----
for (const file of [
  'deploy/docker-compose.yml',
  'deploy/docker-compose.dev.yml',
  '.github/workflows/ci.yml',
  '.github/workflows/deploy.yml',
]) {
  lintYaml(file);
}

// ---- compose ↔ Dockerfile 정합 ----
const compose = read('deploy/docker-compose.yml');
for (const service of ['postgres', 'redis', 'app', 'nginx']) {
  check(`compose에 ${service} 서비스 정의`, new RegExp(`^  ${service}:`, 'm').test(compose));
}
check(
  'compose 빌드 컨텍스트가 저장소 루트',
  (compose.match(/context: \.\./g) ?? []).length >= 2,
  'templates/·deploy/를 이미지에 넣으려면 루트여야 한다'
);
check('app이 postgres 헬시 이후 기동', /postgres:\s*\n\s*condition: service_healthy/.test(compose));
check('DB 포트를 외부에 열지 않음', !/^\s*-\s*"5432:5432"/m.test(compose), '§14');
check('필수 시크릿을 미설정 시 기동 실패로 강제', /SESSION_SECRET:\?|SESSION_SECRET:\$\{SESSION_SECRET:\?/.test(compose));

// ---- Dockerfile ----
const backendDockerfile = read('backend/Dockerfile');
check('백엔드가 templates/를 이미지에 포함', /COPY templates \/templates/.test(backendDockerfile), '§6.1');
check('백엔드가 한국어 폰트 설치', /fonts-noto-cjk/.test(backendDockerfile), 'PDF 한글 깨짐 방지');
check('백엔드가 chromium 설치', /playwright install .*chromium/.test(backendDockerfile), '§13.2');
check('백엔드가 non-root로 실행', /^USER app$/m.test(backendDockerfile), '§14');
check('백엔드 entrypoint가 마이그레이션 수행', /migrate deploy/.test(read('deploy/entrypoint.sh')));

const frontendDockerfile = read('frontend/Dockerfile');
check('웹 이미지가 nginx 설정을 포함', /COPY deploy\/nginx\.conf/.test(frontendDockerfile));
check('웹 이미지가 include 조각을 포함', /COPY deploy\/ttalkak-app\.inc/.test(frontendDockerfile));

// ---- nginx ----
const nginxConf = read('deploy/nginx.conf');
const appInc = read('deploy/ttalkak-app.inc');
check('업로드 상한이 코드와 일치(20m)', /client_max_body_size\s+20m;/.test(appInc), '§14');
// 앱이 실제로 보내는 X-Accel-Redirect 경로와 Nginx internal location이 일치해야 한다.
// 어긋나면 운영에서만 다운로드가 404가 된다(개발은 Node가 직접 스트리밍한다).
const accelPath = read('backend/src/api/exports.js').match(/X-Accel-Redirect['"],\s*`([^$]*)\$/);
check('X-Accel-Redirect 경로를 앱에서 추출', Boolean(accelPath), 'exports.js 형태가 바뀌었다면 이 검사를 갱신할 것');
if (accelPath) {
  const prefix = accelPath[1];
  check(
    `Nginx가 앱의 X-Accel 경로(${prefix})를 internal로 정의`,
    new RegExp(`location ${prefix.replace(/[/]/g, '\\/')}\\s*\\{[\\s\\S]{0,120}?internal;`).test(appInc),
    '§13.2 — 어긋나면 운영 다운로드가 404'
  );
}
check('API 레이트리밋 존 정의·사용', /limit_req_zone/.test(nginxConf) && /limit_req zone=api/.test(appInc));
check('SSE 경로에서 버퍼링 해제', /proxy_buffering off;/.test(appInc), '§10.2 진행률');
check('웹훅 경로가 정의됨', /location = \/api\/webhooks\/toss/.test(appInc));
check('SPA 폴백 존재', /try_files \$uri \$uri\/ \/index\.html;/.test(appInc));
check('certbot 챌린지 경로 개방', /\.well-known\/acme-challenge/.test(nginxConf));
check(
  'include 조각이 nginx conf.d 자동 로드 대상이 아님',
  !fs.existsSync(path.join(root, 'deploy/ttalkak-app.conf')),
  '.inc 확장자여야 server 블록 없이도 안전하다'
);

// ---- 워크플로 ----
const ci = read('.github/workflows/ci.yml');
check('CI가 mock 모드로 돈다', /AI_MODE: mock/.test(ci) && /TOSS_MODE: mock/.test(ci), '실 키 없이 CI 가능');
check('CI가 마이그레이션 후 테스트', /prisma migrate deploy/.test(ci));
check('CI가 배포 설정을 검증', /validate-deploy\.js/.test(ci));

const deployWf = read('.github/workflows/deploy.yml');
check('배포가 헬스체크로 끝난다', /healthz|HEALTHCHECK_URL/i.test(deployWf), '§15.2');
check('배포 동시 실행 방지', /concurrency:[\s\S]*deploy-production/.test(deployWf));
check('롤백용 이미지 태그 입력 지원', /workflow_dispatch[\s\S]*image_tag/.test(deployWf));
check('이전 태그를 롤백용으로 보존', /\.env\.previous/.test(deployWf));

// ---- 시크릿이 커밋되지 않는지 ----
const gitignore = read('.gitignore');
check('.env가 무시 대상', /^\.env$/m.test(gitignore));
check('/data가 무시 대상', /^\/data\/$/m.test(gitignore));
// `.env.*` 패턴이 `.env.deploy.example`까지 삼켜 예시 파일이 저장소에서 빠지는 사고를 막는다
check(
  'env 예시 파일이 무시에서 제외됨',
  /^!\.env\.\*\.example$/m.test(gitignore),
  '.env.* 패턴이 *.example까지 무시해 배포 예시가 커밋되지 않는다'
);
const envExample = read('deploy/.env.deploy.example');
check(
  '배포 env 예시에 실제 값이 없다',
  !/=\s*"[A-Za-z0-9+/_-]{24,}"/.test(envExample.replace(/^#.*$/gm, '')),
  '예시 파일에는 빈 값만 둔다'
);

// ---- 컨테이너로 들어가는 파일의 줄바꿈 (2026-08-01 실배포에서 겪은 사고) ----
// Windows 체크아웃/`git archive`가 CRLF를 만들면 셰뱅이 `#!/bin/sh\r`가 되어
// 커널이 인터프리터를 못 찾고, 컨테이너가 "no such file or directory"로 재시작 루프에 빠진다.
check('.gitattributes 존재', exists('.gitattributes'), '없으면 Windows에서 CRLF가 섞인다');
if (exists('.gitattributes')) {
  const attrs = read('.gitattributes');
  check('.gitattributes가 LF를 강제한다', /eol=lf/.test(attrs));
  check('셸 스크립트에 LF가 명시돼 있다', /\*\.sh\s+text\s+eol=lf/.test(attrs));
}
for (const script of ['deploy/entrypoint.sh', 'deploy/backup.sh']) {
  check(`${script}에 CRLF가 없다`, !read(script).includes('\r'), '셰뱅이 깨져 컨테이너가 기동하지 않는다');
}

// ---- Prisma 엔진 바이너리 타깃 (2026-08-01 실배포에서 겪은 사고) ----
// deps 스테이지(bare node:22-slim)는 libssl이 없어 openssl 1.1.x로 오탐하는데
// runtime 스테이지는 chromium 의존성으로 libssl3가 깔려 3.0.x를 요구한다.
const schema = read('backend/prisma/schema.prisma');
check(
  'Prisma가 컨테이너용 엔진(debian-openssl-3.0.x)을 포함한다',
  /binaryTargets\s*=\s*\[[^\]]*debian-openssl-3\.0\.x/.test(schema),
  '없으면 기동 시 PrismaClientInitializationError로 죽는다'
);

// ---- 결과 ----
if (problems.length) {
  console.error(`배포 설정 검증 실패 (${problems.length}건):\n  - ${problems.join('\n  - ')}`);
  process.exit(1);
}
console.log(`배포 설정 검증 통과 — ${checks.length}개 항목`);
