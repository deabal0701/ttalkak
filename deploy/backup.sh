#!/usr/bin/env bash
# 백업 (설계서 §15.3 — 단일 VM의 생명선).
#
# 크론 등록 예:
#   0 4 * * * /srv/ttalkak/deploy/backup.sh >> /var/log/ttalkak-backup.log 2>&1
#
# 필요 사전 작업 (docs/INTEGRATIONS.md §6):
#   - rclone 설치 + 원격지 설정 (`rclone config`, remote 이름을 BACKUP_REMOTE로)
#   - deploy/.env에 POSTGRES_USER/POSTGRES_DB/DATA_HOST_PATH 설정
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."

# shellcheck disable=SC1091
set -a; . deploy/.env; set +a

BACKUP_REMOTE="${BACKUP_REMOTE:-ttalkak-backup:ttalkak}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

echo "[backup] $STAMP 시작"

# ---- 1. PostgreSQL 덤프 ----
DUMP="$WORK_DIR/db-$STAMP.sql.gz"
docker compose -f deploy/docker-compose.yml --env-file deploy/.env exec -T postgres \
  pg_dump -U "${POSTGRES_USER:-ttalkak}" -d "${POSTGRES_DB:-ttalkak}" --clean --if-exists \
  | gzip > "$DUMP"

# 빈 덤프를 올려 정상 백업으로 착각하는 사고를 막는다
SIZE=$(stat -c%s "$DUMP")
if [ "$SIZE" -lt 1024 ]; then
  echo "[backup] 덤프가 비정상적으로 작습니다 (${SIZE}B) — 중단" >&2
  exit 1
fi
echo "[backup] DB 덤프 ${SIZE}B"

rclone copy "$DUMP" "$BACKUP_REMOTE/db/" --no-traverse

# ---- 2. /data 증분 동기화 ----
# exports는 7일이면 파기되므로 백업에서 제외한다(용량만 차지).
# **template-overrides.json·job-state.json은 반드시 포함** — 빠지면 복구 후
# 숨긴 템플릿이 되살아나고 잡이 중복 실행된다 (S14b·S15 결정 기록).
rclone sync "${DATA_HOST_PATH:-/srv/ttalkak/data}" "$BACKUP_REMOTE/data/" \
  --exclude "exports/**" \
  --exclude "*.tmp"

# ---- 3. 오래된 덤프 정리 ----
rclone delete "$BACKUP_REMOTE/db/" --min-age "${KEEP_DAYS}d"

echo "[backup] $STAMP 완료"
