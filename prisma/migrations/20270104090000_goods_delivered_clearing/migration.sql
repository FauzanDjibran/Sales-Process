-- Sales clearing account (P413, Sales-Return-Decision-Plan.md step 15): a sales Delivery Note
-- posts against Barang Terkirim Belum Ditagih and the Invoice books HPP out of it.

-- What of a line's cost still waits on that account. 0 for every note posted before: those
-- wrote HPP themselves, so their Invoice moves nothing.
ALTER TABLE "log_delivery_note_line"
  ADD COLUMN "base_unbilled_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "billed_qty" DECIMAL(18,6) NOT NULL DEFAULT 0;

UPDATE "log_delivery_note_line" l SET "billed_qty" = b.q
FROM (SELECT il."delivery_note_line_id" AS id, SUM(il."qty") AS q
      FROM "fin_ar_invoice_line" il JOIN "fin_ar_invoice" v ON v."id" = il."invoice_id" AND v."status" = 'Posted'
      GROUP BY il."delivery_note_line_id") b
WHERE b.id = l."id";

ALTER TABLE "log_delivery_note_line"
  ADD CONSTRAINT "log_delivery_note_line_unbilled_check" CHECK ("base_unbilled_amount" >= 0 AND "base_unbilled_amount" <= "base_cost_amount"),
  ADD CONSTRAINT "log_delivery_note_line_billed_check" CHECK ("billed_qty" >= 0 AND "billed_qty" <= "base_qty");

-- Whether a returned line was billed when its receipt posted (SR35); null for a purchase.
ALTER TABLE "log_receipt_note_line" ADD COLUMN "is_invoiced" BOOLEAN;

-- A line billed after part of it came back AND returned again cannot be told apart here.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "log_delivery_note_line" l
    WHERE l."billed_qty" > 0 AND l."billed_qty" < l."base_qty" AND l."returned_qty" > l."base_qty" - l."billed_qty"
  ) THEN
    RAISE EXCEPTION 'A Delivery Note line was returned both before and after its Invoice: set is_invoiced of its Receipt Notes by hand first';
  END IF;
END $$;

UPDATE "log_receipt_note_line" rl SET "is_invoiced" = (l."billed_qty" > 0 AND l."billed_qty" = l."base_qty")
FROM "log_receipt_note" r, "sal_return_line" sl, "log_delivery_note_line" l
WHERE r."id" = rl."receipt_note_id" AND r."purpose" = 'sales_return' AND r."status" = 'Posted'
  AND sl."id" = rl."source_doc_line_id" AND l."id" = sl."delivery_note_line_id";
