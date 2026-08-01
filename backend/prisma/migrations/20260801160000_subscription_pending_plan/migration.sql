-- 연→월 플랜 전환은 기간 만료 후 적용된다 (설계서 §11.6) — 예약된 플랜 코드를 보관한다.
ALTER TABLE "subscriptions" ADD COLUMN     "pending_plan_code" TEXT;
