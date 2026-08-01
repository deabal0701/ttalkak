# 딸깍 슬라이드 (Ttalkak Slide) — AI PPT 생성 서비스

주제 한 줄 또는 문서 하나로 3분 안에 편집 가능한 프레젠테이션을 만들어주는 상용 SaaS.

## 문서

| 문서 | 내용 |
|---|---|
| [docs/01.개발계획서.md](docs/01.개발계획서.md) | 시장 분석(Gamma·AiPPT·Genspark·Skywork), 기능 범위, 요금제·단위경제성, 8개월 일정, 위험 관리, KPI |
| [docs/02.시스템설계서.md](docs/02.시스템설계서.md) | 단일 VM 아키텍처, 화면 설계, 덱 JSON 모델, 템플릿 시스템(엔진 1 + 정의 100), 로컬 자산 라이브러리, AI 생성 파이프라인, DB(ERD)·API 명세, 토스페이먼츠 결제 설계, 에디터·내보내기 설계 |
| [docs/03.디자인시스템.md](docs/03.디자인시스템.md) | 앱 UI 디자인 시스템 — 토큰(Indigo/Slate·Radix Colors), 타이포(Pretendard), 컴포넌트 인벤토리(shadcn-vue), UX 패턴, 앱/템플릿 토큰 경계 규칙 |

## 확정된 전제

- 서비스명: **딸깍 슬라이드 (Ttalkak Slide)**, 줄임말 "딸깍" (2026-08-01 확정 — 상표 KIPRIS·도메인 확인 전. 인접 분야에 '딸깍.net'(포브로, AI 콘텐츠 에이전트) 존재 인지)
- 1차 타깃: **국내 시장** (한국어 UI, 한국형 템플릿) (2026-07-30)
- 결제: **토스페이먼츠 단독** (빌링키 정기결제 + 크레딧 팩)
- 개발: **1인 개발** (디자인 외주 병행, MVP 5개월 / 상용 출시 8개월)
- AI: Claude API (기본 Sonnet 5 / 고품질 Opus 4.8 / 경량 Haiku 4.5)

## 기술 스택 요약

Vue 3 + Vite (JavaScript, TS 미사용) · Node(Fastify) · PostgreSQL(Prisma) · BullMQ + Redis · 로컬 자산 라이브러리 · pptxgenjs / Playwright · 단일 VM (Docker Compose)
