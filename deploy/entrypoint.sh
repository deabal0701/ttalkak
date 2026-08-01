#!/bin/sh
# 앱 기동 전 DB 마이그레이션 (설계서 §15.2).
# 실패하면 기동하지 않는다 — 스키마가 맞지 않는 앱이 트래픽을 받으면 더 큰 사고가 된다.
set -e

echo "[entrypoint] prisma migrate deploy"
npx prisma migrate deploy

# 시드는 멱등(upsert)이지만 배포마다 돌릴 필요는 없다. 최초 1회만 SEED_ON_BOOT=true로.
if [ "${SEED_ON_BOOT}" = "true" ]; then
  echo "[entrypoint] prisma db seed"
  node prisma/seed.js
fi

echo "[entrypoint] start: $*"
exec "$@"
