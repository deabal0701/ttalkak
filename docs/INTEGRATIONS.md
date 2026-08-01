# 외부 연동 체크리스트 (개발주 작업)

코드는 전부 mock/폴백 모드로 동작하도록 구현되어 있다 (SSOT §2·§3). 이 문서는 **실 서비스 전환 시 개발주가 직접 해야 하는 작업**의 누적 체크리스트다. 각 단계 구현이 끝날 때마다 루프가 항목을 추가한다.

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

## 2. 이메일 발송 (S02 — console 모드 동작 중)

현재 `MAIL_MODE=console`: 매직링크가 서버 로그로 출력된다. 실 발송 전환:

- [ ] Resend(권장) 또는 SES 계정 생성, 발신 도메인 인증(SPF/DKIM)
- [ ] `RESEND_API_KEY` 발급 → `.env` 기입, `MAIL_MODE=live`
- [ ] `backend/src/lib/mailer.js`의 live 구현 채우기(현재 안내 오류 발생) — 템플릿: 매직링크, (M6+) 결제 실패 안내
- [ ] 발송 테스트: 스팸함 미분류 확인

## 3. Claude API (S06 예정)

- [ ] [Anthropic Console](https://console.anthropic.com)에서 API 키 발급 → `ANTHROPIC_API_KEY` 기입
- [ ] 사용량 한도(hard limit) 설정 — 월 예산 기준 (계획서 §9: MAU 10K 기준 $1,600~2,500)
- [ ] `AI_MODE=live`로 실제 생성 1회 검증 (품질·지연 확인)

## 4. 토스페이먼츠 (S13 예정)

- [ ] 사업자등록·통신판매업 신고 (가맹 심사 요건 — 설계서 오픈 이슈 #7)
- [ ] 토스페이먼츠 가맹 신청 → 테스트 키 → 라이브 키
- [ ] 이용약관·개인정보처리방침 법률 검토 (결제 심사에 필요)
- (구현 완료 후 항목 추가 예정: 웹훅 URL 등록, 실 카드 사이클 검증)

## 5. 관측성 (S15 예정)

- [ ] Sentry 프로젝트 생성 → `SENTRY_DSN`
- [ ] PostHog 프로젝트 → `POSTHOG_KEY`
- [ ] 텔레그램 봇 생성 → `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`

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

## 6. 인프라 (S16 예정)

- [ ] VM 계약 (4vCPU/8GB, 서울 리전 — 설계서 §15.1, 오픈 이슈 #2)
- [ ] 도메인 구입·Cloudflare DNS·TLS(certbot)
- [ ] GitHub Secrets 등록 (배포 SSH 키 등)
- [ ] 백업 오브젝트 스토리지 (R2/S3)

## 7. 자산 라이브러리 (S07 — 시드 완료, 사진은 개발주 몫)

현재 등록된 시드(개발용): **Lucide 아이콘 70종**(ISC) + **자체 제작 추상 그래픽 10종**. 이미지 슬롯은 그래픽으로 폴백되므로 사진이 없어도 생성·렌더가 깨지지 않습니다. 품질 향상을 위한 사진 구축이 남은 작업입니다.

- [ ] 사진 자산 대량 구축 (Pexels/Unsplash 조항 검토 후 다운로드 사전 구축, 또는 유료 스톡 — 설계서 §7.3). 초기 목표 2,000장, 카테고리 균형(비즈니스/기술/교육/의료/추상)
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
