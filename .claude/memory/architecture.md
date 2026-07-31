# 아키텍처 결정 (2026-07-31 확정)

## 단일 VM 구성

VM 1대에서 모두 처리한다. 복잡한 구조 지양, 꼭 필요하지 않은 구성요소는 제거.

```
VM 1대: Nginx → Node 앱(API + BullMQ 워커 내장) + PostgreSQL + Redis + 로컬 디스크
외부 의존: Claude API, 토스페이먼츠뿐
```

- Vercel/Railway/Upstash/Neon/R2 등 관리형 분산 구성은 사용하지 않음
- Railway 워커가 원래 설계에 있던 이유는 Vercel 서버리스가 상주 프로세스·Playwright를 못 돌리기 때문 → 단일 VM 전환으로 불필요
- Redis 용도: BullMQ 큐, 레이트리밋 카운터, (선택) 헬스체크. 진행률은 API·워커가 한 프로세스이므로 메모리 → SSE로 충분
- 크론(빌링 갱신 등): OS cron 또는 node-cron

## 개발 DB (2026-08-01 사용자 지정)

- **개발 단계 DB는 외부 서버 사용**: `115.68.223.220:5432` — 사용자의 toolbox365 서버, 컨테이너 `pgvector-db`(pgvector/pgvector:pg16). 사용자는 4321 포트를 언급했으나 확인 결과 5432만 열려 있음(docker 매핑 0.0.0.0:5432->5432 일치).
- 롤/DB명: `ttalkak` / `ttalkak` (DB 소유자 = ttalkak, pgvector 0.8.1 설치, 개발용 CREATEDB 부여). 초기화는 서버에서 단계별 SQL로 완료 — 스크립트 파일은 역할을 다해 삭제(이력: 커밋 326a3ad).
- **2026-08-01 구성·원격 접속 검증 완료** (PostgreSQL 16.11, DDL 권한 확인 — Prisma Migrate 동작 조건 충족). 비밀번호는 커밋되는 파일에 기재하지 않음 — `backend/.env`(git 제외)와 Claude 개인 메모리에 보관.
- 운영은 설계서대로 VM 내 PostgreSQL — 이 외부 DB는 개발 단계 한정.

## 기술 스택 (사용자 숙련 스택 기준)

| 계층 | 선택 | 이유 |
|---|---|---|
| 프론트 | Vue 3 (3.x 최신) + Vite — **JavaScript, TypeScript 미사용** | 사용자가 Vue 숙련, React/Next.js 아님. TS 미사용은 사용자 지시(2026-08-01) |
| 백엔드 | Node + Fastify (JavaScript) | pptxgenjs·Playwright가 Node 라이브러리 |
| DB | PostgreSQL | 사용자 숙련, 추후 pgvector 활용 가능 |
| 큐 | Redis + BullMQ | 사용자 Redis 숙련, API와 같은 프로세스에 워커 내장 가능 |
| 스토리지 | 로컬 디스크 + Nginx 정적 서빙 | 백업만 외부(R2/S3) 주기 업로드 권장 |

사용자 스택: Vue.js, Python, Node.js, Java / MySQL, PostgreSQL, Oracle / Redis — **TypeScript는 사용하지 않음**
