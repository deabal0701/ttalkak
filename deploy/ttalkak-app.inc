# 공통 서버 본문 (80/443 블록이 함께 include). 한 곳만 고치면 양쪽에 반영된다.

# 업로드 상한은 코드(20MB)와 반드시 일치해야 한다 (§14) — 어긋나면 Nginx가 먼저 잘라
# 애플리케이션 검증 메시지가 사용자에게 닿지 않는다.
client_max_body_size 20m;

# 보안 헤더 (§14)
add_header X-Content-Type-Options nosniff always;
add_header X-Frame-Options SAMEORIGIN always;
add_header Referrer-Policy strict-origin-when-cross-origin always;

# 외형 감시가 Nginx 자체 생존을 확인하는 경로 (앱 상태는 /healthz)
location = /nginx-health {
    access_log off;
    return 200 "ok\n";
}

# ---- API ----
location /api/ {
    limit_req zone=api burst=40 nodelay;
    proxy_pass http://ttalkak_app;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Connection "";

    # 생성은 수 분이 걸릴 수 있다 (§8.2 폴백 체인 포함)
    proxy_read_timeout 600s;
    proxy_send_timeout 600s;
}

# SSE(생성 진행률)는 버퍼링을 끄지 않으면 진행 상황이 한 번에 몰려서 온다 (§10.2)
location ~ ^/api/generations/[^/]+/events$ {
    proxy_pass http://ttalkak_app;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 3600s;
}

# 매직링크·소셜 로그인은 더 빡빡하게 (무차별 대입 방지 §14)
location ~ ^/api/auth/(magic-link|verify) {
    limit_req zone=auth burst=5 nodelay;
    proxy_pass http://ttalkak_app;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}

# 웹훅은 결제사가 호출한다 — 레이트리밋에서 제외(재전송이 막히면 결제 상태가 어긋난다)
location = /api/webhooks/toss {
    proxy_pass http://ttalkak_app;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}

location = /healthz {
    access_log off;
    proxy_pass http://ttalkak_app;
    proxy_set_header Host $host;
}

# ---- 내부 전용: X-Accel-Redirect 대상 (§13.2) ----
# 앱이 권한 검사 후 `X-Accel-Redirect: /internal-exports/<파일>`을 내려주면
# Nginx가 파일을 직접 서빙한다. Node가 대용량 스트리밍을 하지 않게 하는 것이 목적.
#
# **경로는 backend/src/api/exports.js가 보내는 값과 정확히 같아야 한다.**
# 어긋나면 다운로드가 조용히 404가 된다(개발 모드는 Node가 직접 스트리밍해서 안 드러난다).
location /internal-exports/ {
    internal;
    alias /data/exports/;
}

# ---- 정적 자산 ----
# 자산 라이브러리 — 내용이 바뀌면 파일명이 바뀌므로 길게 캐시한다
location /library/ {
    alias /data/library/;
    expires 30d;
    add_header Cache-Control "public, immutable";
    access_log off;
}

# 사용자 업로드 이미지 (에디터에서 교체한 이미지)
location /uploads/ {
    alias /data/uploads/;
    expires 7d;
    add_header Cache-Control "public";
    # 업로드물은 절대 실행·렌더되지 않게 한다 (§14)
    add_header X-Content-Type-Options nosniff always;
    add_header Content-Security-Policy "default-src 'none'; img-src 'self'; sandbox" always;
}

location /thumbnails/ {
    alias /data/thumbnails/;
    expires 7d;
    add_header Cache-Control "public";
    access_log off;
}

# 빌드 산출물 — 해시 파일명이라 영구 캐시
location /assets/ {
    root /usr/share/nginx/html;
    expires 1y;
    add_header Cache-Control "public, immutable";
    access_log off;
}

location /fonts/ {
    root /usr/share/nginx/html;
    expires 1y;
    add_header Cache-Control "public, immutable";
    access_log off;
}

# ---- SPA ----
location / {
    root /usr/share/nginx/html;
    try_files $uri $uri/ /index.html;
    # index.html은 캐시하지 않는다 — 배포 직후 구버전이 잡히면 흰 화면이 된다
    add_header Cache-Control "no-cache";
}

gzip on;
gzip_types text/plain text/css application/javascript application/json image/svg+xml;
gzip_min_length 1024;
