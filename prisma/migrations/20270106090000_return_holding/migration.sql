-- Goods returned after billing wait on Penampung Retur Penjualan until their Keputusan Retur
-- is carried out (P413 SR37, SR41, SR42, SR44, SR47; Sales-Return-Decision-Plan.md step 17).

-- What of a billed return line's value still waits there. Null when nothing ever waited: a
-- purchase, goods not billed, or a return posted before this, which reversed HPP itself.
ALTER TABLE "log_receipt_note_line" ADD COLUMN "base_held_amount" DECIMAL(18,2);
ALTER TABLE "log_receipt_note_line"
  ADD CONSTRAINT "log_receipt_note_line_held_check"
  CHECK ("base_held_amount" IS NULL OR ("is_invoiced" IS TRUE AND "base_held_amount" >= 0 AND "base_held_amount" <= "base_cost_amount"));

-- The Keputusan Retur a Credit Note carries out, weak; empty on notes made before.
ALTER TABLE "fin_ar_credit_note" ADD COLUMN "return_decision_id" INTEGER;
ALTER TABLE "fin_ar_credit_note_line" ADD COLUMN "return_decision_line_id" INTEGER;
CREATE INDEX "fin_ar_credit_note_return_decision_id_idx" ON "fin_ar_credit_note"("return_decision_id");
CREATE INDEX "fin_ar_credit_note_line_return_decision_line_id_idx" ON "fin_ar_credit_note_line"("return_decision_line_id");
