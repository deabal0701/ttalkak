-- 탈퇴 완전 삭제 시 결제 기록은 남기고 개인 식별 연결만 끊는다.
-- 결제 기록은 전자상거래법상 5년 보관 대상이라 함께 지울 수 없다 (설계서 §14 · 개인정보처리방침 3항).
ALTER TABLE "payments" DROP CONSTRAINT "payments_user_id_fkey";

ALTER TABLE "payments" ALTER COLUMN "user_id" DROP NOT NULL;

ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
