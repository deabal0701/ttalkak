# SlidePilot (가칭) — AI PPT 생성 서비스

주제 한 줄 또는 문서 하나로 3분 안에 편집 가능한 프레젠테이션을 만들어주는 상용 SaaS.

## 문서

| 문서 | 내용 |
|---|---|
| [docs/01.개발계획서.md](docs/01.개발계획서.md) | 시장 분석(Gamma·AiPPT·Genspark·Skywork), 기능 범위, 요금제·단위경제성, 8개월 일정, 위험 관리, KPI |
| [docs/02.시스템설계서_v0.2.md](docs/02.시스템설계서_v0.2.md) | 단일 VM 아키텍처, 화면 설계, 덱 JSON 모델, 템플릿 시스템(엔진 1 + 정의 100), 로컬 자산 라이브러리, AI 생성 파이프라인, DB(ERD)·API 명세, 토스페이먼츠 결제 설계, 에디터·내보내기 설계 |

## 확정된 전제 (2026-07-30)

- 1차 타깃: **국내 시장** (한국어 UI, 한국형 템플릿)
- 결제: **토스페이먼츠 단독** (빌링키 정기결제 + 크레딧 팩)
- 개발: **1인 개발** (디자인 외주 병행, MVP 5개월 / 상용 출시 8개월)
- AI: Claude API (기본 Sonnet 5 / 고품질 Opus 4.8 / 경량 Haiku 4.5)

## 기술 스택 요약

Vue 3 + Vite + TypeScript · Node(Fastify) · PostgreSQL(Prisma) · BullMQ + Redis · 로컬 자산 라이브러리 · pptxgenjs / Playwright · 단일 VM (Docker Compose)
