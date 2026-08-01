# 프론트 + Nginx (설계서 §15.2) — 빌드된 SPA를 Nginx가 서빙하고 `/api`를 앱으로 프록시한다.
# 빌드 컨텍스트는 저장소 루트다 (`docker build -f frontend/Dockerfile .`) — deploy/nginx.conf를 함께 넣기 때문.

# ---- build ----
FROM node:22-slim AS build
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# ---- serve ----
FROM nginx:1.27-alpine AS runtime
RUN apk add --no-cache curl

COPY --from=build /app/dist /usr/share/nginx/html
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/ttalkak-app.inc /etc/nginx/conf.d/ttalkak-app.inc

EXPOSE 80 443
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1/nginx-health || exit 1
