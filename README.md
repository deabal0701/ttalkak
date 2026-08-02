# 딸깍 슬라이드 (Ttalkak Slide) — AI PPT 생성 서비스

주제 한 줄 또는 문서 하나로 3분 안에 편집 가능한 프레젠테이션을 만들어주는 상용 SaaS.

## 문서

| 문서 | 내용 |
|---|---|
| [docs/01.개발계획서.md](docs/01.개발계획서.md) | 시장 분석(Gamma·AiPPT·Genspark·Skywork), 기능 범위, 요금제·단위경제성, 8개월 일정, 위험 관리, KPI |
| [docs/02.시스템설계서.md](docs/02.시스템설계서.md) | 단일 VM 아키텍처, 화면 설계, 덱 JSON 모델, 템플릿 시스템(엔진 1 + 정의 100), 로컬 자산 라이브러리, AI 생성 파이프라인, DB(ERD)·API 명세, 토스페이먼츠 결제 설계, 에디터·내보내기 설계 |
| [docs/03.디자인시스템.md](docs/03.디자인시스템.md) | 앱 UI 디자인 시스템 — 토큰(Indigo/Slate·Radix Colors), 타이포(Pretendard), 컴포넌트 인벤토리(shadcn-vue), UX 패턴, 앱/템플릿 토큰 경계 규칙 |
| [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) | **개발주가 직접 해야 하는 외부 연동 작업** 체크리스트 (키 발급·심사·인프라·법무) |
| [docs/RELEASE.md](docs/RELEASE.md) | **릴리스 체크리스트** — 출시 전 훑을 항목과 현재 상태 |
| [deploy/RUNBOOK.md](deploy/RUNBOOK.md) | 배포·롤백·백업/복구·장애 대응 절차 |

## 확정된 전제

- 서비스명: **딸깍 슬라이드 (Ttalkak Slide)**, 줄임말 "딸깍" (2026-08-01 확정 — 상표 KIPRIS·도메인 확인 전. 인접 분야에 '딸깍.net'(포브로, AI 콘텐츠 에이전트) 존재 인지)
- 1차 타깃: **국내 시장** (한국어 UI, 국내 실무 문서에 맞춘 템플릿) (2026-07-30)
- 결제: **토스페이먼츠 단독** (빌링키 정기결제 + 크레딧 팩)
- 개발: **1인 개발** (디자인 외주 병행, MVP 5개월 / 상용 출시 8개월)
- AI: Claude API (기본 Sonnet 5 / 고품질 Opus 4.8 / 경량 Haiku 4.5)

## 기술 스택 요약

Vue 3 + Vite (JavaScript, TS 미사용) · Node(Fastify) · PostgreSQL(Prisma) · BullMQ + Redis · 로컬 자산 라이브러리 · pptxgenjs / Playwright · 단일 VM (Docker Compose)

## 로컬 개발 실행

요구사항: Node 22+ (권장 24), 개발 DB 접속 정보(`backend/.env` — `.env.example` 참조).

```bash
# 백엔드 (http://localhost:3000)
cd backend
npm install
cp .env.example .env   # DATABASE_URL 등 실제 값 기입
npm run dev            # 헬스체크: GET /healthz

# 프론트엔드 (http://localhost:5173 — /api는 백엔드로 프록시)
cd frontend
npm install
npm run dev

# (선택) Redis — 없으면 backend는 QUEUE_MODE=inline으로 동작
docker compose -f deploy/docker-compose.dev.yml up -d
```

### 검증

외부 키 없이 mock 모드로 전 기능이 개발·테스트된다 (`backend/.env.example`의 운영 모드 참조).

```bash
cd backend  && npm run lint && npm test      # 224건 (골든 50조합 포함)
cd frontend && npm run lint && npm test && npm run build
node tools/validate-deploy.js                # 배포 설정 51항목

# 서버 기동 후 — 전 여정 스모크와 UI 원칙 점검
cd backend && BACKEND_LOG=<백엔드 로그 경로> npm run e2e
cd backend && npm run check:primary
```

`main` push 시 GitHub Actions가 위 전부를 자동 실행한다(`.github/workflows/ci.yml`).

## 배포

단일 VM + Docker Compose (nginx / app / postgres / redis). 절차·롤백·백업·장애 대응은
**[deploy/RUNBOOK.md](deploy/RUNBOOK.md)** 가 기준이다.

```bash
cp deploy/.env.deploy.example deploy/.env && chmod 600 deploy/.env && vi deploy/.env
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
curl -s localhost/healthz
```

`main` push → GitHub Actions가 테스트 → 이미지 빌드·푸시 → VM 배포 → 헬스체크까지 수행한다.
배포 설정(compose·nginx·워크플로)은 `node tools/validate-deploy.js`로 검사하며 CI에 포함되어 있다.

## 구현 진행

구현 루프의 단계·진행 상태는 [.claude/loop/SSOT.md](.claude/loop/SSOT.md), 실행 절차는 [.claude/loop/LOOP.md](.claude/loop/LOOP.md) 참조. 개발주가 직접 해야 하는 외부 연동 작업은 `docs/INTEGRATIONS.md`에 누적 기록된다.
