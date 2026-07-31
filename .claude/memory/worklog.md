# 작업 기록 (최신 날짜 위)

## 2026-08-01

- **개발 DB 구성 완료·접속 검증**: 사용자가 단계별 SQL 실행(롤·DB 생성, pgvector, CREATEDB) → Windows에서 pg 드라이버로 원격 접속 성공 확인(PG 16.11, pgvector 0.8.1, public 스키마 DDL 권한 OK). 실제 접속정보는 backend/.env(git 제외)에 기록. 비밀번호 강도 약함 — 향후 교체 권고 전달.
- **개발 DB 접속 준비**: 사용자 지정 외부 PostgreSQL(115.68.223.220, pgvector-db 컨테이너 pg16) 사용 결정. TCP 확인 결과 4321 닫힘·**5432 열림** → 5432 기준으로 작성. `deploy/db/init-ttalkak.sql`(롤 ttalkak 생성·DB ttalkak 소유자 지정·pgvector 확장·개발용 CREATEDB, 멱등) + `backend/.env.example`(DATABASE_URL 등) 생성. 비밀번호는 플레이스홀더 — 실행 전 교체 필요.

- **서비스명 확정**: (가칭) SlidePilot → **딸깍 슬라이드 (Ttalkak Slide)**, 줄임말 "딸깍". 후보 40여 개(브랜더블 영문·한국어 정서·아실식 두 글자 축약) 검토 후 사용자가 '딸깍' 선택, "딸깍 슬라이드" 조합 확정. 로마자는 사용자 표기 **ttalkak** 채택(국어의 로마자 표기법 기준은 ttalkkak이나 브랜드용으로 단순화, 'talk' 포함이라는 부수 효과). README·개발계획서·시스템설계서 프로젝트명 갱신 완료. **리스크 2건**: ① 포브로(FOURBRO)의 AI 콘텐츠 에이전트 '딸깍.net'(2026-05 베타, 카드뉴스·상세페이지·랜딩페이지 생성) 존재 — 카테고리 인접이므로 상표(KIPRIS, 9류·42류)·도메인 확인이 출시 전 필수 ② '딸깍' 밈의 자조적 뉘앙스("딸깍충") — 브랜드 톤은 정면 돌파형("딸깍하세요. 나머지는 저희가") 권장.
- **모노레포 디렉토리 골격 생성**: `frontend/`(Vue — public, src/{assets,components/slide,views,stores,router,composables,api}), `backend/`(Node — src/{api,services,generation,workers,scheduler,lib,config}, prisma, test), `templates/`, `tools/`, `deploy/` — 각 리프에 .gitkeep. 개발계획서 §6.1에 구조 트리·주석 추가, 설계서 §6.1·§15.2의 경로 표기(web/server → frontend/backend)도 일치시킴. package.json 생성은 M1 셋업에서.

- **서버 렌더 검증·웹 vs 앱·MCP 필요성 검토** (사용자 질의): 결론 3가지 — ① 생성 중 화면 검증은 3층 구조: 스키마 constraints(설계됨, §6.3) / **런타임 렌더 린트(신규 제안)** — 워커의 썸네일용 Playwright 세션에서 전 슬라이드 렌더 후 DOM 측정(scrollHeight 오버플로, 경계 이탈, 이미지 로드 실패)으로 검사, 검출 시 fontScale 축소 → 슬라이드 단위 재생성 1~2회. 런타임 픽셀 비교는 금지(LLM 출력 비결정적, 기준 이미지 없음 — 픽셀 비교는 CI 골든 테스트 전용 §6.6) / CI 골든 테스트(설계됨) ② 앱(Electron/Tauri) 전환 불채택 — 산출물 품질은 서버 생성이라 브라우저 무관, fidelity 한계는 PPTX 포맷 자체(폰트 임베드)라 앱도 동일. 앱은 비회원 퍼널·공유 링크·SEO·토스 웹 결제 약화 + 1인 개발 배포 부담. 웹 유지 확정 ③ 프로덕션 서버에 MCP 불필요 — MCP는 AI 클라이언트용 프로토콜, 런타임은 Claude API 구조화 출력 직접 호출(현 설계 그대로). 에이전트 프레임워크도 불필요, 검증→재생성은 워커 반복문으로 충분. Playwright MCP는 개발·템플릿 제작(§6.5) 용도로만 유지. "서버 처리 → 완료 후 다운로드" 흐름은 §8+§13 설계와 일치 확인.

- **개발계획서 v1.1 개정 + 설계서 v0.3 갱신**: 사용자 확정 — ① TypeScript 미사용(프론트·백 모두 JavaScript) ② Vue 3.x 최신 ③ 단일 VM ④ AI 이미지 대신 저장된 로컬 자산 ⑤ 템플릿 최초 10종 내외 후 추가. 계획서 6개 모순 영역 전부 수정(§6 기술 스택 표 전면 교체, §8 운영 원칙 단일 VM화, §9 비용 $1,700~2,600으로 갱신, §4.1 이미지→자산 라이브러리, §5 크레딧에서 AI 이미지 항목 제거·원가 ~$0.18, 테마→템플릿 용어 통일·M3에 제작 도구 반영). 설계서는 v0.3으로 버전 업(TS 제거, .ts→.js, 출시 10종 내외).
- **설계서 파일명 정식화**: `02.시스템설계서_v0.2.md` → `02.시스템설계서.md`로 git mv (문서 내 버전 표기는 v0.2 유지). README·01.개발계획서 참조 링크 갱신.
- **개발계획서 ↔ 설계서 일관성 검토**: 계획서 v1.0이 구 아키텍처 기준이라 6개 영역 모순 확인 — ① §6 기술 스택 표 전면 구버전(Next.js/Zustand/Auth.js/R2/Vercel+Railway) ② §8 운영 원칙 "Managed-first" 정면 모순 ③ §9 운영 비용(이미지 API $150, 인프라 $150~300 → 단일 VM $32~62로 갱신 필요) ④ §4.1 MVP 이미지 기능(스톡/AI 생성 → 로컬 자산 라이브러리) ⑤ §5.1/5.3 크레딧·원가(AI 이미지 4크레딧 항목 제거, 덱당 원가 ~$0.20 → ~$0.18) ⑥ 템플릿 수량 용어(테마 10~30종 → 템플릿 정의 10~15종 출시, 제작 파이프라인 일정 미반영). 개정은 사용자 지시 대기.
- **구버전 시스템설계서(v1.0) 폐기**: v0.2가 전 섹션을 대체 포함함을 확인 후 `git rm docs/02.시스템설계서.md`. 원본은 커밋 5ab4fc4 이력에 보존. README(문서 표·기술 스택 요약)와 01.개발계획서의 참조 링크를 v0.2로 갱신 — README 기술 스택도 확정 스택(Vue 3·Node·단일 VM)으로 수정.
- **시스템설계서 v0.2 개발 착수 가능성 검토**: 결론 — 1인 개발 기준 착수 가능 수준. 핵심 추상화(§5 덱 모델, §6 템플릿→동적 스키마)와 결제·크레딧 멱등 설계가 충분히 상세함. 보완 필요 사항: ① 개발계획서 v1.0이 v0.2와 모순(Next.js/Vercel/AI 이미지 생성 잔존) → 개정 필요 ② 표준 레이아웃 14종 전체 명세 미작성(오픈 이슈 #4 외주 발주의 선행 조건) ③ 프롬프트 설계서·API payload 스펙은 M2 구현과 병행 작성 ④ 에디터(§12)는 한국어 IME+contentEditable 리스크 — M4 초 프로토타입으로 검증 권장.

## 2026-07-31

- **Git 저장소 초기화 및 최초 커밋** (`5ab4fc4`, main 브랜치): 문서 전체 + .claude/memory 포함 10개 파일. .gitignore에 node_modules, .env, /data(런타임 자산), .claude/settings.local.json 제외 설정.
- **docs/02.시스템설계서_v0.2.md 작성 완료**: 검토·확정된 방향을 전면 반영한 개정판. 주요 변경 — ① 단일 VM 아키텍처(Nginx + Node 앱[API+워커 내장] + PostgreSQL + Redis + /data 디스크, Docker Compose 운영) ② 템플릿 시스템 신설(§6: 엔진 1 + template.json 정의, 동적 출력 스키마 합성, 빌드타임 제작 파이프라인, 골든 테스트, 출시 10~15종) ③ 로컬 자산 라이브러리 신설(§7: library_assets 테이블, 태그 매칭, 라이선스 원칙) ④ 프론트 Vue 3 + Vite + Pinia(프리렌더로 SEO) ⑤ 런타임 외부 이미지 API(스톡/FLUX) 제거 ⑥ 백업·복구 체계(§15.3) 신설. 결제 설계는 v1.0 유지(실행 주체만 node-cron으로). 원본 v1.0 문서는 그대로 보존.

- Playwright 로컬 사용 환경 검증 완료: Node v24.14.0 / npm 11.9.0 확인, 스크래치패드에서 `npm i -D playwright`(1.62.1) → Chromium 151 다운로드 → 헤드리스 실행 테스트 통과. 프로젝트에는 아직 package.json이 없어 사용하려면 `npm init -y && npm i -D playwright` 필요. 브라우저 캐시는 `%LOCALAPPDATA%\ms-playwright`(사용자 공유 캐시)에 준비됨.
- MCP 구성 확인: Playwright MCP 서버는 사용자 전역(`~\.claude.json` 최상위 `mcpServers`)에 `npx @playwright/mcp@latest --isolated`로 등록되어 있음. 프로젝트 범위로 옮기려면 루트에 `.mcp.json` 생성(파일명 앞에 점 필수).
- Redis 필요성 검토 및 Railway 워커 존재 이유 정리 → [architecture.md](architecture.md)에 반영.
- 템플릿×스킬 구조 검토 → "엔진 1 + 템플릿 정의 100" 방향 확정, [template-strategy.md](template-strategy.md)에 반영.
- 메모리 체계 구성: `.claude\memory\`에 인덱스(MEMORY.md) + 내용별 개별 파일 구조로 관리 시작.
