-- 크레딧 지급분(lot)의 소멸 처리 표식 (설계서 §11.3 · 계획서 §5.2 팩 6개월).
-- 원장 금액은 보존하고 처리 여부만 남겨, 만료 잡이 같은 lot을 두 번 세지 않게 한다.
ALTER TABLE "credit_ledger" ADD COLUMN     "expired_at" TIMESTAMPTZ;

CREATE INDEX "credit_ledger_expires_at_expired_at_idx" ON "credit_ledger"("expires_at", "expired_at");
