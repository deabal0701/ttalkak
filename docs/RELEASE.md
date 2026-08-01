# 릴리스 체크리스트 — 딸깍 슬라이드

출시 전에 이 문서를 위에서 아래로 훑는다. **코드는 준비돼 있고, 남은 것은 대부분 실 키 발급과 실제 검증이다.**
각 항목의 상세 절차는 [docs/INTEGRATIONS.md](INTEGRATIONS.md)와 [deploy/RUNBOOK.md](../deploy/RUNBOOK.md)에 있다.

---

## 0. 지금 상태

| 항목 | 상태 |
|---|---|
| 기능 구현 | S00~S17 완료 — 생성·에디터·내보내기·공유·문서 변환·결제·설정·관리자·스케줄러 |
| 자동 테스트 | 백엔드 224건 + 프론트 8건, 골든(50조합), E2E 스모크 11단계, 배포 설정 51항목 |
| 외부 연동 | **전부 mock 모드로 동작** — 실 키를 넣고 모드만 바꾸면 같은 코드 경로가 실 API를 호출한다 |
| 미검증 | `docker compose up` 실기동(개발 환경에 Docker 부재 — §2 첫 항목) |

```bash
# 전 검증 한 번에
cd backend  && npm run lint && npm test
cd frontend && npm run lint && npm test && npm run build
node tools/validate-deploy.js
# 서버 기동 후
cd backend && BACKEND_LOG=<로그경로> npm run e2e && npm run check:primary
```

---

## 1. 법무·사업자 (가장 먼저 — 결제 심사의 선행 조건)

- [ ] 사업자등록 · **통신판매업 신고**
- [ ] 이용약관·개인정보처리방침 **변호사 검토** → `frontend/src/content/legal.js` 교체, `EFFECTIVE_DATE` 갱신, 페이지의 "검토 전 초안" 경고 박스 제거
- [ ] 사업자 정보(상호·대표자·사업자등록번호·주소·통신판매업 신고번호) 푸터·약관에 기재 — 전자상거래법상 필수
- [ ] 개인정보 보호책임자 지정·연락처 기재
- [ ] 문의 이메일을 실제 주소로 교체 (현재 `hello@ttalkak.local`)
- [ ] 상표(KIPRIS)·도메인 최종 확인 — 인접 분야에 '딸깍.net' 존재 인지됨

## 2. 인프라

- [ ] VM 계약(4vCPU/8GB, 서울 리전) · 도메인 · DNS
- [ ] **`docker compose up` 실기동 스모크 1회** — 이미지 빌드·4서비스 healthy·PDF 한글·다운로드(X-Accel) 확인 (INTEGRATIONS §6)
- [ ] TLS 발급(certbot) → `deploy/nginx.conf` 443 블록 활성화 → 갱신 크론
- [ ] SSH 키 인증만 허용 · ufw(80/443/SSH) · fail2ban · unattended-upgrades
- [ ] `deploy/.env` 작성(권한 600) — `SESSION_SECRET`·`BILLING_KEY_ENC_KEY`는 각각 `openssl rand -base64 48`
- [ ] **`BILLING_KEY_ENC_KEY` 백업** — 분실 시 저장된 빌링키를 복호화할 수 없어 전 사용자 카드 재등록
- [ ] GitHub Secrets 등록(`DEPLOY_HOST/USER/SSH_KEY/PATH`, `HEALTHCHECK_URL`)
- [ ] 백업 스토리지 + `rclone config` + `deploy/backup.sh` 크론
- [ ] **복구 리허설 1회** — 실제로 해보지 않은 백업은 백업이 아니다 (RUNBOOK §4)

## 3. 외부 연동 (mock → live)

| 연동 | 전환 조건 | 모드 변수 |
|---|---|---|
| Claude API | 키 발급 + 사용량 한도 설정 + 실 생성 품질 1회 확인 | `AI_MODE=live` |
| 토스페이먼츠 | 가맹 심사 통과 + 라이브 키 + 웹훅 URL 등록 | `TOSS_MODE=live` |
| 이메일 | Resend/SES 계정 + 발신 도메인 인증(SPF/DKIM) + `mailer.js` live 구현 | `MAIL_MODE=live` |
| 텔레그램 | 봇 생성 + chat id | `TELEGRAM_MODE=live` |
| 소셜 로그인 | 3사 OAuth 앱 등록 + redirect URI | 키만 넣으면 자동 활성 |

- [ ] **실 카드 결제 사이클 검증** — 구독 → 갱신 → 실패·더닝 → 취소·웹훅 → 환불 (INTEGRATIONS §4)
- [ ] 매직링크 실제 수신 확인(스팸함 미분류)

## 4. 콘텐츠·품질

- [ ] 자산 라이브러리 사진 구축 — 현재는 아이콘 70종 + 자체 그래픽 10종(생성은 폴백으로 정상 동작)
- [ ] **PPTX를 PowerPoint·한쇼에서 실제로 열어 확인** (INTEGRATIONS §8)
- [ ] `AI_MODE=live`로 대표 주제 5개 생성 → 한국어 품질 검수
- [ ] 운영자 계정: 본인 이메일로 가입 후 role 승격, 시드 계정 삭제 (INTEGRATIONS §11)
- [ ] 요금제·환불 문구가 약관과 코드에서 일치하는지 대조

## 5. 관측·운영

- [ ] Sentry(`npm i @sentry/node` 함께) · PostHog · 외형 감시(`/healthz`)
- [ ] 배포 후 `/healthz`의 `jobs`에 7개 잡 기록 확인
- [ ] 첫 일간 리포트 수신 확인

## 6. 출시 직후

- [ ] 첫 유료 결제 발생 시 원장·토스 콘솔 대조
- [ ] 생성 실패율 모니터(`/admin` 지표) — 실패 시 크레딧 자동 환불되는지 확인
- [ ] 디스크 사용률 추이(`/healthz` `diskUsedPercent`)

---

## 이월·비타깃 (출시 범위 아님)

- 자유 캔버스 편집, 실시간 동시 편집, 슬라이드 외 포맷 (계획서 §3.3 비타깃)
- 차트·표 블록, 팀 플랜 (M9+)
- 스캔 PDF OCR, Google Slides 내보내기 (수요 확인 후)
- 마케팅 페이지 프리렌더 — 현재는 라우트별 메타+robots+sitemap. 색인이 부족하면 재검토 (SSOT §6)
- 다크 모드 (MVP 라이트 고정 — 디자인시스템 §10)
