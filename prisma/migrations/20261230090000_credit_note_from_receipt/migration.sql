-- A Credit Note Penjualan is made from a posted return Receipt Note (P402, SR24).
-- Weak pairs into another module's document (§3.1): no foreign key. Notes made
-- before keep both empty.
ALTER TABLE "fin_ar_credit_note" ADD COLUMN "receipt_note_id" INTEGER;
ALTER TABLE "fin_ar_credit_note_line" ADD COLUMN "receipt_note_line_id" INTEGER;
CREATE INDEX "fin_ar_credit_note_line_receipt_note_line_id_idx" ON "fin_ar_credit_note_line"("receipt_note_line_id");
