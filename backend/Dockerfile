# 백엔드 (설계서 §15.2) — 멀티스테이지.
#
# **빌드 컨텍스트는 저장소 루트다** (`docker build -f backend/Dockerfile .`).
# 템플릿 정의(`templates/`)가 backend/ 밖에 있고 이미지에 함께 필요하기 때문(§6.1).
#
# 베이스는 Playwright 공식 이미지 대신 node:22-slim + `playwright install --with-deps`를 쓴다.
# 공식 이미지는 태그가 Playwright 버전에 묶여 업그레이드마다 깨지고, 우리는 chromium 하나만
# 필요해 이 쪽이 예측 가능하다. PDF·썸네일 렌더에 필요하다(§13.2).

# ---- deps: 프로덕션 의존성만 설치 ----
FROM node:22-slim AS deps
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
# prisma가 postinstall에서 generate를 시도하므로 스키마를 먼저 넣는다
COPY backend/prisma ./prisma
RUN npm ci --omit=dev

# ---- runtime ----
FROM node:22-slim AS runtime
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# 한국어 렌더링용 폰트 — 없으면 PDF·썸네일의 한글이 두부(□)로 나온다
RUN apt-get update && apt-get install -y --no-install-recommends \
      fonts-noto-cjk \
      ca-certificates \
      curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY backend/package.json ./
COPY backend/prisma ./prisma
COPY backend/src ./src
# 레지스트리가 `<app>/../templates`를 읽는다 (backend/src/templates/registry.js 기준)
COPY templates /templates
COPY deploy/entrypoint.sh /usr/local/bin/entrypoint.sh

# chromium + 실행에 필요한 시스템 라이브러리 (root 권한 필요)
RUN npx playwright install --with-deps chromium \
    && chmod +x /usr/local/bin/entrypoint.sh \
    && rm -rf /root/.npm

# root로 돌지 않는다 — 업로드 디렉토리에 실행 권한이 생기지 않게 (§14)
RUN useradd --create-home --uid 10001 app \
    && mkdir -p /data \
    && chown -R app:app /data /app \
    && chmod -R a+rX /ms-playwright
USER app

# 런타임 데이터(자산·업로드·내보내기·썸네일)는 볼륨으로 마운트된다
VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/healthz || exit 1

# 마이그레이션은 entrypoint가 앱 기동 전에 실행한다 (§15.2)
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "src/server.js"]
