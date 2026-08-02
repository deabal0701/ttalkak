# 외부 연동 체크리스트 (개발주 작업)

코드는 전부 mock/폴백 모드로 동작하도록 구현되어 있다 (SSOT §2·§3). 이 문서는 **실 서비스 전환 시 개발주가 직접 해야 하는 작업**의 누적 체크리스트다.

> **구현 루프 완료 (2026-08-01)** — S00~S17 전 단계가 끝났고 이 문서는 최종본이다.
> 출시 순서와 우선순위는 [RELEASE.md](RELEASE.md)를 먼저 보라. 이 문서는 항목별 상세 절차다.
>
> **가장 먼저 할 일 3가지**
> 1. **법무** (§10) — 통신판매업 신고와 약관 검토는 토스 가맹 심사의 선행 조건이라 리드타임이 가장 길다
> 2. **`docker compose up` 실기동 스모크** (§6) — 개발 환경에 Docker가 없어 유일하게 검증하지 못한 항목
> 3. **Claude API 키** (§3) — 이것만 넣으면 실제 생성 품질을 바로 확인할 수 있다

## 1. 소셜 로그인 (S02 — 구현 완료, 키만 필요)

각 플랫폼에 OAuth 앱을 등록하고 `backend/.env`에 키를 넣으면 해당 로그인 버튼이 자동 활성화된다 (`GET /api/auth/providers`로 확인).

**Redirect URI (3사 공통 패턴)**: `{APP_BASE_URL}/api/auth/oauth/{provider}/callback`
- 개발: `http://localhost:5173/api/auth/oauth/google/callback` 등
- 운영: `https://<도메인>/api/auth/oauth/google/callback` 등

| 플랫폼 | 등록 위치 | env 변수 | 비고 |
|---|---|---|---|
| Google | [Google Cloud Console](https://console.cloud.google.com/apis/credentials) → OAuth 클라이언트 ID(웹) | `OAUTH_GOOGLE_CLIENT_ID/SECRET` | 동의 화면에 email·profile 범위 |
| 카카오 | [Kakao Developers](https://developers.kakao.com) → 앱 → 카카오 로그인 활성화 | `OAUTH_KAKAO_CLIENT_ID/SECRET` | **동의 항목에 카카오계정(이메일) 필수** — 미동의 시 가입 불가 처리됨. Client Secret은 보안 탭에서 활성화 |
| 네이버 | [Naver Developers](https://developers.naver.com) → 애플리케이션 등록 | `OAUTH_NAVER_CLIENT_ID/SECRET` | 제공 정보에 이메일 필수 선택 |

- [ ] Google OAuth 앱 등록 + 키 기입
- [ ] 카카오 OAuth 앱 등록(이메일 동의 항목 필수) + 키 기입
- [ ] 네이버 OAuth 앱 등록 + 키 기입
- [ ] 운영 도메인 확정 후 3사 Redirect URI에 운영 URL 추가
- [ ] 실 계정으로 3사 로그인 → 가입 → `/api/me` 확인

## 2. 이메일 발송 (S02 — console·smtp 동작, live(Resend)는 자리만)

`MAIL_MODE`: `console`(로그 출력) | `smtp`(표준 SMTP — **구현 완료**) | `live`(Resend — 스텁).

**SMTP (Gmail 등 — 개발·소규모 운영)**
- [ ] Gmail: 2단계 인증 켜기 → [앱 비밀번호](https://myaccount.google.com/apppasswords) 발급 (일반 비밀번호 아님)
- [ ] `.env`: `MAIL_MODE="smtp"` + `SMTP_HOST/PORT/USER/PASS` (`587`=STARTTLS·`465`=TLS 자동 판별)
- [ ] 발송 테스트 + 스팸함 미분류 확인
- 한계: Gmail 일 ~500통, 발신 주소는 계정으로 고정, 대량 발송 시 계정 제재 위험 — 운영 규모가 되면 아래로 전환

**Resend/SES (운영 대량 발송)**
- [ ] Resend(권장) 또는 SES 계정 생성, 발신 도메인 인증(SPF/DKIM)
- [ ] `RESEND_API_KEY` 발급 → `.env` 기입, `MAIL_MODE=live`
- [ ] `backend/src/lib/mailer.js`의 live 구현 채우기(현재 안내 오류 발생) — 템플릿: 매직링크, (M6+) 결제 실패 안내

## 3. LLM API (Claude 기본 · OpenAI 대체)

`LLM_PROVIDER=anthropic|openai`로 선택합니다(기본 anthropic — 설계서 §8.2의 품질 기준). `AI_MODE=live`면 선택한 제공자의 키가 없을 때 **기동이 실패**합니다(의도된 안전장치).

**Anthropic (기본)**
- [ ] [Anthropic Console](https://console.anthropic.com)에서 API 키 발급 → `ANTHROPIC_API_KEY` 기입
- [ ] 사용량 한도(hard limit) 설정 — 월 예산 기준 (계획서 §9: MAU 10K 기준 $1,600~2,500)
- [ ] `AI_MODE=live`로 실제 생성 1회 검증 (품질·지연 확인)
- 참고: 키가 유효해도 **콘솔 크레딧 잔액이 없으면 400**(`credit balance is too low`)이 난다 — 2026-08-02 실검증

**OpenAI (대체 — 국내 카드 결제 이슈 등으로 Anthropic 크레딧을 못 살 때)**
- [ ] [platform.openai.com](https://platform.openai.com/api-keys)에서 키 발급 → `OPENAI_API_KEY` 기입 + `LLM_PROVIDER="openai"`
- [ ] 사용량 한도 설정 (Settings → Limits)
- [ ] 모델 기본값은 gpt-5-mini(빠름)/gpt-5.1(품질) — 개편 시 `OPENAI_MODEL_FAST`/`OPENAI_MODEL_QUALITY`로 코드 수정 없이 교체
- 주의: 프롬프트는 Claude 기준으로 다듬어져 있어(§8.3) 제공자를 바꾸면 **골든 테스트로 품질 확인** 권장 (`npm test -- golden`)

## 4. 토스페이먼츠 (S13a — 서버 구현 완료, 실 키·심사만 남음)

`TOSS_MODE=mock`으로 **전 사이클이 이미 동작합니다**: 카드 등록 → 구독 → 크레딧 지급 → 갱신 → 실패·더닝(D+1/3/5) → D+7 만료 강등 → 해지 예약·철회 → 월↔연 전환 → 크레딧 팩 → 환불 → 웹훅 멱등. 실 키를 넣고 `TOSS_MODE=live`로 바꾸면 같은 코드 경로가 실 API를 호출합니다.

**심사·발급**
- [ ] 사업자등록·통신판매업 신고 (가맹 심사 요건 — 설계서 오픈 이슈 #7)
- [ ] 토스페이먼츠 가맹 신청 → 테스트 키 → 라이브 키 (`TOSS_SECRET_KEY`, `TOSS_CLIENT_KEY`)
- [ ] 이용약관·개인정보처리방침 법률 검토 (결제 심사에 필요). 환불 정책은 설계서 §11.6 문안을 약관에 반영

**설정**
- [ ] `BILLING_KEY_ENC_KEY` 32자 이상 랜덤 생성 (`openssl rand -base64 48`). **토스 시크릿과 다른 값**이어야 하고, 분실하면 저장된 빌링키를 못 읽어 전 사용자 카드 재등록이 필요합니다 — 백업 필수
- [ ] `TOSS_WEBHOOK_SECRET` 설정 + 토스 콘솔에 웹훅 URL 등록: `https://<도메인>/api/webhooks/toss`
  - 미설정이면 서명 검증을 건너뜁니다. `TOSS_MODE=live`에서는 config가 기동을 막습니다(의도된 안전장치)
- [ ] 결제위젯/빌링 SDK 클라이언트 키를 프론트에 주입 (`GET /api/billing/config`가 내려줍니다)

**출시 전 실 카드 검증 (계획서 M6 기준: 실 카드 사이클·웹훅 유실 0)**
- [ ] 실 카드로 구독 1회 → 승인·영수증 URL 확인
- [ ] 갱신 배치를 하루 앞당겨 실행해 실제 재청구 확인 (S15 스케줄러 등록 후)
- [ ] 카드 한도 초과/정지 카드로 실패 → `past_due` 전환·더닝 재시도 확인
- [ ] 결제 취소 → 웹훅 수신 → `payments.status` 보정 확인. **같은 이벤트를 재전송해도 1건만 기록**되는지 확인
- [ ] 환불 1건 실행 → 토스 콘솔 취소 내역과 우리 원장(크레딧 회수) 대조

> 주의: 카드 정보는 우리 서버를 경유하지 않습니다(토스 SDK 직접 입력) — PCI-DSS 부담 없음(§11.7). billingKey만 AES-256-GCM으로 암호화 저장하며, 어떤 API 응답에도 실리지 않습니다(테스트로 고정).

## 5. 관측성 (S15 — 어댑터 완성, 키만 필요)

키가 없으면 전부 no-op이라 지금도 앱은 정상 동작합니다. 감사 로그(결제·크레딧·인증)는 키 없이도 항상 남으며, 이메일·UUID는 마스킹됩니다(`audit: true` 필드로 걸러 볼 수 있습니다).

- [ ] **Sentry**: 프로젝트 생성 → `SENTRY_DSN`. **패키지도 함께 설치해야 합니다**: `cd backend && npm i @sentry/node`. DSN만 넣고 패키지가 없으면 경고만 남기고 no-op으로 동작합니다(앱은 죽지 않음). 5xx만 보고합니다 — 4xx는 사용자 입력 문제라 노이즈가 됩니다.
- [ ] **PostHog**: 프로젝트 → `POSTHOG_KEY` (+ 셀프호스트면 `POSTHOG_HOST`). SDK 없이 HTTP로 직접 보냅니다.
- [ ] **텔레그램**: [@BotFather](https://t.me/BotFather)로 봇 생성 → `TELEGRAM_BOT_TOKEN`, 봇과 대화 시작 후 chat id 확인 → `TELEGRAM_CHAT_ID`, `TELEGRAM_MODE=live`. 일간 리포트와 운영 알림이 여기로 갑니다.
- [ ] **외형 감시**: Better Uptime 등에서 `https://<도메인>/healthz` 감시. **DB/Redis가 죽으면 503**을 반환하므로 그대로 경보 조건이 됩니다. 응답의 `status`는 `ok` / `degraded`(큐 적체·디스크 80% 초과) / `down` 3종입니다.

**스케줄러 동작 확인** (설계서 §11.3 — 크론 유실 대비 보충 실행)
```bash
# 기동 로그에서 등록·보충 실행 확인
grep -E "스케줄러 등록|기동 시 보충 실행|스케줄 잡" <로그>
# 마지막 실행 시각은 여기에 남는다 (재기동해도 같은 날 중복 실행하지 않는다)
cat /data/job-state.json
```
- [ ] 배포 후 `/healthz`의 `jobs` 항목에 7개 잡이 모두 기록되는지 확인
- [ ] **`/data` 백업에 `job-state.json`을 포함**하세요 — 빠지면 복구 직후 잡이 한 번 더 돕니다(멱등이라 안전하지만 리포트가 중복 발송됩니다)

## 8. 내보내기 호환성 확인 (S10 — 자동 검증 완료, 실제 열람은 개발주 몫)

PPTX는 파일 구조·텍스트·이미지 삽입까지 자동 검증되지만, **실제 PowerPoint/한쇼에서 여는 것은 사람이 확인해야 합니다**(설계서 §13.1 릴리스 체크리스트). 릴리스 전 1회, 이후 템플릿 추가 시 확인하세요.

- [ ] 생성한 PPTX를 **Microsoft PowerPoint**에서 열어 레이아웃 깨짐·글꼴 대체 확인
- [ ] **한글 한쇼**에서 동일 확인 (국내 사용자 비중 고려)
- [ ] Pretendard 미설치 PC에서 폴백 글꼴(맑은 고딕)로 열었을 때 가독성 확인
- [ ] Google Slides 업로드 시 깨짐 정도 확인 (수요 검증용 — 설계서 오픈 이슈 #10)

```bash
# 로컬에서 샘플 PPTX 만들기: 서버 기동 후
# POST /api/exports {deckId, format:"pptx"} → GET /api/exports/:id/download
```

## 6. 인프라·배포 (S16 — 구성 완성, 실기동 검증은 개발주 몫)

배포 파일이 전부 준비되어 있습니다: `deploy/docker-compose.yml`(nginx/app/postgres/redis), `backend/Dockerfile`, `frontend/Dockerfile`, `deploy/nginx.conf`, `deploy/entrypoint.sh`(마이그레이션 선행), `deploy/backup.sh`, `.github/workflows/{ci,deploy}.yml`. 절차는 **[deploy/RUNBOOK.md](../deploy/RUNBOOK.md)** 가 기준입니다.

> ⚠ **실제 `docker compose up`은 아직 한 번도 수행되지 않았습니다.** 개발 환경에 Docker가 없어 정적 검증(`node tools/validate-deploy.js` 51항목 + YAML 파싱)까지만 했습니다. 아래 스모크를 **한 번은 반드시** 돌려 보세요.

**첫 실기동 스모크** (Docker가 있는 아무 환경에서나)
```bash
cp deploy/.env.deploy.example deploy/.env && chmod 600 deploy/.env
# SESSION_SECRET / BILLING_KEY_ENC_KEY / POSTGRES_PASSWORD / APP_BASE_URL 채우고 SEED_ON_BOOT=true
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
curl -s localhost/healthz | jq          # status: ok
```
- [ ] 이미지 빌드 성공 — 특히 `npx playwright install --with-deps chromium`이 node:22-slim에서 통과하는지
- [ ] 4개 컨테이너가 healthy, `/healthz`가 `db: ok` · `redis: ok`
- [ ] 가입(매직링크는 `docker compose logs app`에 출력) → mock 생성 → **PDF 내보내기에서 한글이 깨지지 않는지**(fonts-noto-cjk 확인)
- [ ] 다운로드가 동작하는지 — 운영은 X-Accel-Redirect 경로를 타므로 개발 모드에서 드러나지 않던 문제가 여기서 나옵니다
- [ ] 문제가 있으면 `deploy/` 파일을 고치고 `node tools/validate-deploy.js`로 재검사

**인프라 준비**
- [ ] VM 계약 (4vCPU/8GB, 서울 리전 — 설계서 §15.1, 오픈 이슈 #2)
- [ ] 도메인 구입·Cloudflare DNS
- [ ] TLS: certbot 발급 후 `deploy/nginx.conf`의 443 블록 주석 해제 (RUNBOOK §1)
- [ ] 백업 오브젝트 스토리지(R2/S3) + `rclone config` + `deploy/backup.sh` 크론 등록 (RUNBOOK §4)
- [ ] **복구 리허설 1회** — 실제로 해보지 않은 백업은 백업이 아닙니다 (RUNBOOK §4, 분기 1회)

**GitHub Secrets** (자동 배포에 필요)
- [ ] `DEPLOY_HOST` `DEPLOY_USER` `DEPLOY_SSH_KEY` `DEPLOY_PATH` `HEALTHCHECK_URL`
- [ ] (선택) `TELEGRAM_BOT_TOKEN` `TELEGRAM_CHAT_ID` — 배포 결과 알림

## 7. 자산 라이브러리 (S07 — 시드 완료 · Pexels 어댑터 구현 완료, 키만 필요)

현재 등록된 시드(개발용): **Lucide 아이콘 70종**(ISC) + **자체 제작 추상 그래픽 10종**. 이미지 슬롯은 그래픽으로 폴백되므로 사진이 없어도 생성·렌더가 깨지지 않습니다.

### 7-1. Pexels 사진 소스 (`backend/src/lib/pexels.js`)

생성 시 image 블록 태그로 Pexels를 검색해 **사진을 다운로드·라이브러리에 등록**하고 매칭에 씁니다. 한 번 받은 사진은 `library_assets`에 남아 같은 주제의 다음 덱이 **API 호출 없이 재사용**합니다. 대량 사전 구축(아래 7-2)이 없어도 실사진 덱이 나옵니다.

- [ ] **API 키 발급** — https://www.pexels.com/api/ 가입 → 키 즉시 발급(무료, 심사 없음). `PEXELS_API_KEY` + `PEXELS_MODE=live` 설정
- [ ] **크레딧 표기 확인** — API 가이드라인상 "Photos provided by Pexels" **눈에 띄는 링크가 필수**입니다. 에디터 이미지 패널·랜딩 등 노출 위치를 정하고 적용 여부를 확인하세요
- [ ] **한도 정책** — 기본 200회/시간·20,000회/월. 어댑터가 시간당 잔여 40회 아래로는 호출을 멈추고(로그 경고) 덱당 검색 4회로 제한합니다. 부족해지면 Pexels에 **무제한 요청을 무료로 신청**할 수 있습니다(자격 심사)
- [ ] **약관 주의 2가지** — ① 사진 **단독 재배포 금지**(덱 안 배치는 창작적 결합이라 통상 문제없음. 자산 검색 UI가 스톡 브라우저처럼 독립 기능이 되지 않게 유지) ② **ML 학습 목적 수집 금지**(우리는 배치만 하고 학습에 쓰지 않음 — 방침 문서에 명시 권장)
- 동작 확인(키 없이): `PEXELS_MODE=mock` + `cd backend && npm run fixtures:pexels` → 생성 시 픽스처 사진이 붙습니다

### 7-2. 사진 대량 사전 구축 (선택 — 어댑터 도입으로 우선순위 하락)

- [ ] 사진 자산 대량 구축 (유료 스톡 또는 사전 다운로드 — 설계서 §7.3). Pexels 어댑터가 주제별로 채워 주므로, 오프라인 요구·특정 산업 커버리지가 필요할 때만
- [ ] 각 자산의 `license`·`sourceUrl`을 manifest에 기록 — **미기재 시 임포트가 실패합니다**(의도된 안전장치)
- [ ] unDraw 일러스트 추가 검토 (자체 오픈 라이선스, 템플릿 accent 색 재채색 가능)

**등록 절차**
```bash
# 1) data/library/ 아래에 파일 배치 + manifest.json 항목 추가
#    { "file": "images/growth-01.webp", "kind": "image", "category": "business",
#      "tags": ["growth","chart"], "license": "Pexels License", "sourceUrl": "https://..." }
# 2) 등록 (멱등 — 반복 실행 안전)
cd backend && npm run assets:import
```
개발용 시드 재생성은 `node tools/build-asset-seed.js`.

## 9. 참고자료 변환 (S12 — 구현 완료, 확인 항목만 남음)

PDF·DOCX·TXT 업로드와 URL 붙여넣기가 동작합니다. 파서는 전부 순수 JS(`pdfjs-dist`·`mammoth`·`cheerio`)라 서버에 추가 시스템 패키지가 필요 없습니다.

**동작 방식**: 업로드 → 매직바이트 검증 → 텍스트 추출 → `claude-sonnet-5` 요약 → 그 요약만 아웃라인 프롬프트에 `<자료>` 블록으로 격리 주입. 원문은 `/data/uploads/<userId>/docs/`에만 남고 클라이언트로 나가지 않습니다.

- [ ] **스캔본 PDF는 지원하지 않습니다**(텍스트 레이어가 없어 OCR이 필요). 사용자에게 안내 문구가 나가지만, OCR 도입 여부는 출시 후 수요를 보고 결정하세요.
- [ ] **URL 가져오기는 서버가 외부로 나가는 요청**입니다. 방화벽에서 앱 컨테이너의 아웃바운드 80/443을 허용해야 합니다. 내부망·클라우드 메타데이터(169.254.169.254) 주소는 코드에서 차단되어 있습니다(§14 SSRF).
- [ ] 업로드 원문 **30일 자동 파기** 잡은 S15에서 붙습니다. 그 전까지는 `/data/uploads`가 계속 쌓입니다.
- [ ] Nginx `client_max_body_size 20m`이 코드의 20MB 제한과 일치해야 합니다(S16 배포 구성에서 설정).
- [ ] 문서 업로드 변환은 **Pro 전용**(계획서 §5.2)입니다. 결제가 붙기 전(S13)에는 구독 레코드를 직접 넣어야 테스트할 수 있습니다.

## 10. 법무 (S14a — 초안 게시 완료, 검토는 개발주 몫)

`/terms`(이용약관)·`/privacy`(개인정보처리방침)에 **초안 문안**이 게시되어 있습니다. 문안은 `frontend/src/content/legal.js` 한 파일에 모여 있어 검토본으로 교체하기 쉽습니다.

초안은 **서비스 실제 동작과 일치**하도록 작성했습니다 — 환불 조건(7일·미사용), 크레딧 이월 없음, 팩 6개월, 더닝 D+1/3/5·D+7 만료, 업로드 30일·내보내기 7일·탈퇴 30일 파기. **조항을 바꾸면 코드도 함께 바꿔야 합니다**(설계서 §11.6·§14).

- [ ] 변호사 검토 → 확정본으로 `legal.js` 교체 + `EFFECTIVE_DATE` 갱신 + 페이지 상단 "검토 전 초안" 경고 박스 제거
- [ ] 사업자 정보(상호·대표자·사업자등록번호·주소·통신판매업 신고번호) 푸터·약관에 기재 — **전자상거래법상 필수**
- [ ] 통신판매업 신고 (토스페이먼츠 가맹 심사 요건과 연결 — §4)
- [ ] 개인정보 보호책임자 지정·연락처 기재
- [ ] 문의 이메일을 실제 주소로 교체 (현재 `hello@ttalkak.local` 플레이스홀더)
- [ ] 결제대행사·AI 제공사 위탁 고지가 실제 계약과 일치하는지 확인

## 11. 운영자 계정 (S14b — 화면 완성, 계정 보안은 개발주 몫)

`/admin`은 `users.role = 'admin'`인 계정만 들어갑니다(라우터 + 서버 `requireAdmin` 이중 차단, 테스트로 고정).

- [ ] **시드 admin 계정 이메일을 실제 주소로 바꾸세요.** 시드는 `admin@ttalkak.local`을 만드는데, 이 도메인은 존재하지 않아 매직링크를 받을 수 없습니다 — 운영에서는 로그인 자체가 불가능합니다. 본인 이메일로 계정을 만든 뒤 role을 승격하는 방식을 권장합니다:
  ```sql
  UPDATE users SET role = 'admin' WHERE email = '<본인 이메일>';
  ```
- [ ] 승격 후 시드 계정은 삭제하세요: `DELETE FROM users WHERE email = 'admin@ttalkak.local';`
- [ ] `MAIL_MODE=console`인 동안에는 매직링크가 서버 로그에 찍힙니다 — **운영 로그 접근 권한이 곧 계정 접근 권한**입니다. 실 발송(§2) 전환 전까지 운영 로그를 아무나 보지 못하게 하세요.

**운영자가 할 수 있는 변경 3가지** (전부 감사 로그가 남습니다)
- 크레딧 수동 조정 — 원장에 `admin` 사유로 기록되고, 로그에 `actorEmail`·`note`가 함께 남습니다
- 템플릿 노출 토글 — `template.json`은 바뀌지 않고 `<DATA_DIR>/template-overrides.json`에만 기록됩니다. **`/data` 백업에 이 파일을 포함하세요**(빠지면 배포 후 숨긴 템플릿이 되살아납니다)
- 자산 사용 토글 — `library_assets.enabled`
