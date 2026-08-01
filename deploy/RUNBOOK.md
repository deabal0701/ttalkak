# 운영 런북 — 딸깍 슬라이드

단일 VM + Docker Compose 기준 (설계서 §15). VM·도메인 준비 등 최초 1회 작업은
[docs/INTEGRATIONS.md §6](../docs/INTEGRATIONS.md)에 있다.

- **스택**: `nginx` / `app`(Node) / `postgres` / `redis`
- **데이터**: `${DATA_HOST_PATH}`(자산·업로드·내보내기·썸네일·운영 상태 파일) + `postgres-data` 볼륨
- **모든 명령은 배포 경로에서 실행한다**: `cd /srv/ttalkak`

```bash
# 이 문서에서 반복되는 별칭
alias dc='docker compose -f deploy/docker-compose.yml --env-file deploy/.env'
```

---

## 1. 최초 배포

```bash
# 0) 배포 계정 (root로 1회만)
#    docker 그룹은 사실상 root 동급 권한이다 — 권한 경계가 아니라
#    SSH 키 분리·감사를 위한 것이고, Actions의 DEPLOY_USER와 같은 계정이다.
adduser ttalkak
passwd ttalkak                       # 또는 ~ttalkak/.ssh/authorized_keys에 공개키 등록
usermod -aG docker ttalkak
usermod -aG wheel ttalkak            # RHEL·Rocky 계열. Debian·Ubuntu는 sudo 그룹
install -d -o ttalkak -g ttalkak /srv/ttalkak
#    이후 명령은 ttalkak 계정으로 실행한다

# 1) 저장소 클론
git clone <저장소> /srv/ttalkak && cd /srv/ttalkak

# 2) 환경변수 준비 — 실제 값은 여기에만 둔다
cp deploy/.env.deploy.example deploy/.env
chmod 600 deploy/.env
vi deploy/.env
#    SESSION_SECRET / BILLING_KEY_ENC_KEY: openssl rand -base64 48
#    POSTGRES_PASSWORD, APP_BASE_URL, DATA_HOST_PATH 필수
#    최초 1회만 SEED_ON_BOOT="true" (요금제·admin 시드)

# 3) 데이터 디렉토리
#    **소유자를 반드시 10001로 맞춘다.** 앱 컨테이너는 uid 10001(`app`)로 돌고
#    이 디렉토리를 바인드 마운트하는데, 호스트 디렉토리 소유권이 이미지의
#    chown을 덮어쓴다. root 소유로 두면 업로드·내보내기·썸네일·job-state.json
#    쓰기가 전부 실패한다 (backend/Dockerfile의 `useradd --uid 10001 app`).
mkdir -p /srv/ttalkak/data/{library,uploads,exports,thumbnails}
sudo chown -R 10001:10001 /srv/ttalkak/data

# 4) 기동 (이미지 빌드 포함)
dc up -d --build

# 5) 확인
dc ps
curl -s localhost/healthz | jq
#    쓰기 권한 확인 — 실패하면 3)의 chown을 다시 본다
dc exec app sh -c 'touch /data/.write-test && rm /data/.write-test && echo "data 쓰기 OK"'
```

기동 후 **`SEED_ON_BOOT`을 다시 `false`로 되돌린다.**

### 운영자 계정
시드가 만드는 `admin@ttalkak.local`은 수신 불가 도메인이라 로그인할 수 없다.
본인 이메일로 가입한 뒤 승격한다 (docs/INTEGRATIONS.md §11):

```bash
dc exec postgres psql -U ttalkak -d ttalkak \
  -c "UPDATE users SET role='admin' WHERE email='<본인 이메일>';"
```

### TLS
```bash
# 80이 열린 상태에서 인증서 발급
docker run --rm -v certbot-conf:/etc/letsencrypt -v certbot-www:/var/www/certbot \
  certbot/certbot certonly --webroot -w /var/www/certbot -d <도메인> -m <이메일> --agree-tos -n

# deploy/nginx.conf의 443 블록 주석 해제 + 80 블록의 return 301 활성화 후
dc restart nginx
```
갱신은 크론으로: `0 3 * * 1 docker run --rm -v certbot-conf:/etc/letsencrypt -v certbot-www:/var/www/certbot certbot/certbot renew --quiet && docker compose -f /srv/ttalkak/deploy/docker-compose.yml restart nginx`

---

## 2. 일상 배포

`main` push → GitHub Actions가 이미지 빌드 → VM에 SSH 배포 → 헬스체크까지 자동이다.
필요한 GitHub Secrets: `DEPLOY_HOST` `DEPLOY_USER` `DEPLOY_SSH_KEY` `DEPLOY_PATH` `HEALTHCHECK_URL`
(선택: `TELEGRAM_BOT_TOKEN` `TELEGRAM_CHAT_ID`).

수동 배포:
```bash
git pull && dc pull && dc up -d
curl -s localhost/healthz | jq -r .status
```

> DB 마이그레이션은 `app` 컨테이너 entrypoint가 기동 **전에** 실행한다(§15.2).
> 마이그레이션이 실패하면 앱이 뜨지 않는다 — 스키마가 어긋난 앱이 트래픽을 받는 것보다 낫다.

---

## 3. 롤백

배포 후 헬스체크가 실패하거나 장애가 확인되면 **이전 이미지 태그로 되돌린다.**

```bash
# 방법 A) 배포가 남긴 직전 태그로 복원 (가장 빠름)
cat deploy/.env.previous          # APP_IMAGE / WEB_IMAGE 확인
cp deploy/.env deploy/.env.failed
grep -v -E '^(APP_IMAGE|WEB_IMAGE)=' deploy/.env.failed > deploy/.env
cat deploy/.env.previous >> deploy/.env
dc pull && dc up -d

# 방법 B) GitHub Actions에서 재배포
#   Actions → Deploy → Run workflow → image_tag에 이전 커밋 SHA 입력
#   (image_tag가 있으면 빌드를 건너뛰고 기존 이미지를 그대로 배포한다)
```

**마이그레이션이 이미 적용된 경우**, 이미지만 되돌리면 구버전 앱이 새 스키마를 만난다.
우리 마이그레이션은 지금까지 전부 **추가형**(컬럼 추가·nullable 완화)이라 구버전도 동작하지만,
파괴적 변경(컬럼 삭제·타입 변경)을 넣을 때는 **2단계로 나눠 배포**해야 롤백 가능하다:
1차 배포에서 새 컬럼을 추가하고 양쪽을 쓰게, 2차 배포에서 구 컬럼을 지운다.

---

## 4. 백업·복구 (§15.3)

### 백업
```bash
chmod +x deploy/backup.sh
crontab -e
#  0 4 * * * /srv/ttalkak/deploy/backup.sh >> /var/log/ttalkak-backup.log 2>&1
```
- DB: `pg_dump` → 원격 `db/`, 14일 보관
- `/data`: rclone 증분 → 원격 `data/` (내보내기 파일은 7일이면 파기되므로 제외)
- VM 전체 스냅샷은 제공자 기능으로 주 1회

> `template-overrides.json`(운영자가 숨긴 템플릿)과 `job-state.json`(잡 마지막 실행)은
> `/data`에 있고 백업에 **포함된다**. 빠지면 복구 후 숨긴 템플릿이 되살아나고 잡이 중복 실행된다.

### 복구
```bash
# 1) 새 VM에 §1 최초 배포 절차를 수행하되 SEED_ON_BOOT=false로 둔다
# 2) DB 복원
rclone copy ttalkak-backup:ttalkak/db/db-<타임스탬프>.sql.gz .
gunzip -c db-<타임스탬프>.sql.gz | dc exec -T postgres psql -U ttalkak -d ttalkak
# 3) /data 복원
rclone sync ttalkak-backup:ttalkak/data/ /srv/ttalkak/data/
# 4) 재기동·확인
dc up -d && curl -s localhost/healthz | jq
```

### 복구 리허설 (분기 1회)
설계서 §15.3이 요구하는 절차다. **실제로 해보지 않은 백업은 백업이 아니다.**
1. 임시 VM 생성 → 위 복구 절차 수행
2. 확인: 로그인 · 문서 목록이 보이는가 · 덱 열람 · PDF 내보내기 · `/healthz` = ok
3. 소요 시간과 막힌 지점을 이 문서에 기록하고 임시 VM 삭제

---

## 5. 장애 대응

```bash
dc ps                                   # 컨테이너 상태
dc logs -f --tail=200 app               # 앱 로그
dc logs --tail=100 nginx
curl -s localhost/healthz | jq          # 어디가 죽었는지
docker stats --no-stream                # 메모리·CPU
df -h                                   # 디스크
```

| 증상 | 확인 | 조치 |
|---|---|---|
| `/healthz` 503, `db: down` | `dc logs postgres` | `dc restart postgres`. 디스크 가득이면 §5 디스크 항목 먼저 |
| `/healthz` `queue: backlogged` | `dc logs app`에서 잡 실패 | 워커 적체 — `dc restart app`. 반복되면 생성 실패 원인(Claude API 한도 등) 확인 |
| `/healthz` `disk: warn` | `du -sh /srv/ttalkak/data/*` | `exports/`가 대개 원인. 파기 잡 수동 실행(아래) 또는 디스크 증설 |
| 생성이 계속 실패 | `/admin/jobs`에서 `failed` 오류 메시지 | Claude API 키·한도 확인. 크레딧은 자동 환불된다(§8.2) |
| 결제가 안 됨 | `/admin` 지표 · `dc logs app | grep audit` | 토스 콘솔 상태 확인. 미확정 건은 대사 잡이 보정 |
| 502/504 | `dc logs nginx` | `app` 컨테이너 상태 확인 후 `dc restart app` |

### 잡 수동 실행
스케줄러는 앱 안에 있다. 특정 잡만 즉시 돌리려면:
```bash
dc exec app node -e "
  const { getConfig } = await import('./src/config/index.js');
  const { buildApp } = await import('./src/app.js');
  const app = await buildApp(getConfig());
  console.log(await app.scheduler.run('purgeExports', { trigger: 'manual' }));
  await app.close();
" --input-type=module
```
잡 이름: `renewSubscriptions` `reconcilePayments` `expireCredits` `purgeExports`
`purgeUploads` `purgeWithdrawnUsers` `dailyReport`

마지막 실행 시각은 `/healthz`의 `jobs` 또는 `cat $DATA_HOST_PATH/job-state.json`.

### 긴급 점검 모드
```bash
dc stop app          # API만 내린다 (정적 페이지는 계속 뜬다)
dc start app
```

---

## 6. 정기 점검

| 주기 | 항목 |
|---|---|
| 매일 | 텔레그램 일간 리포트 확인 (생성 성공률·실패 건수·미확정 결제) |
| 주 1회 | `df -h` 디스크, `docker stats` 메모리, VM 스냅샷 확인 |
| 월 1회 | `npm audit` 의존성 취약점, 백업 파일 실제 다운로드 확인 |
| 분기 1회 | **복구 리허설**(§4), TLS 인증서 만료일 확인 |
