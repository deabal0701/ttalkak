-- =============================================================
-- 딸깍 슬라이드 (Ttalkak Slide) — 개발 DB 초기화 스크립트
-- 대상: 115.68.223.220 (컨테이너 pgvector-db, pgvector/pgvector:pg16)
-- 포트: 5432 (2026-08-01 확인 — 4321은 닫혀 있음. 포워딩 구성 시 접속 포트만 교체)
--
-- 실행 방법 (둘 중 하나):
--   [원격]  psql -h 115.68.223.220 -p 5432 -U postgres -f init-ttalkak.sql
--   [서버]  docker exec -i pgvector-db psql -U postgres < init-ttalkak.sql
--
-- 실행 전 반드시 아래 비밀번호(CHANGE_ME_STRONG_PW)를 바꿀 것.
-- 재실행해도 안전(멱등)하게 작성됨.
-- =============================================================

-- 1) 애플리케이션 롤(사용자) 생성
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ttalkak') THEN
    CREATE ROLE ttalkak LOGIN PASSWORD 'CHANGE_ME_STRONG_PW';
  END IF;
END $$;

-- 비밀번호를 나중에 바꾸려면:
-- ALTER ROLE ttalkak PASSWORD '새비밀번호';

-- 2) 데이터베이스 생성 (소유자 = ttalkak)
--    PG15+는 public 스키마 CREATE 권한이 DB 소유자에게만 있으므로,
--    ttalkak을 소유자로 두면 Prisma Migrate가 별도 권한 작업 없이 동작한다.
SELECT 'CREATE DATABASE ttalkak OWNER ttalkak ENCODING ''UTF8'' TEMPLATE template0'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'ttalkak') \gexec

-- 3) ttalkak DB로 이동하여 확장 설치 (superuser 권한 필요 → 이 스크립트에서 수행)
\connect ttalkak

CREATE EXTENSION IF NOT EXISTS vector;    -- pgvector: 자산 라이브러리 임베딩 검색(설계서 §7.2) 대비

-- 4) Prisma Migrate(개발)용 권한
--    prisma migrate dev는 섀도 DB를 만들었다 지우므로 CREATEDB 권한이 필요하다.
--    (개발 DB 전용. 운영 VM에서는 migrate deploy를 쓰므로 부여하지 않는다)
ALTER ROLE ttalkak CREATEDB;

-- 5) 생성 결과 확인
\echo '--- 확인: 롤 ---'
SELECT rolname, rolcreatedb FROM pg_roles WHERE rolname = 'ttalkak';
\echo '--- 확인: 데이터베이스/소유자 ---'
SELECT datname, pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = 'ttalkak';
\echo '--- 확인: 확장 ---'
SELECT extname, extversion FROM pg_extension WHERE extname = 'vector';
