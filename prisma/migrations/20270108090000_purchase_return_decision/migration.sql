-- Keputusan Retur Pembelian and its holding account (P423, Purchase-Return-Decision-Plan.md
-- steps 7 and 8), the twin of 20270105090000_return_decision and 20270106090000_return_holding.

-- A purchase return posted the old way booked its Credit Note at once, so it has nothing held
-- to decide on and its journals cannot be redone here.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "log_delivery_note" WHERE "purpose" = 'purchase_return' AND "status" = 'Posted')
     OR EXISTS (SELECT 1 FROM "fin_ap_credit_note") THEN
    RAISE EXCEPTION 'This database already holds a posted purchase return or a Credit Note Pembelian: decide what becomes of it first';
  END IF;
END $$;

CREATE TABLE "pur_return_decision" (
    "id" SERIAL NOT NULL,
    "decision_no" TEXT NOT NULL,
    "decision_date" DATE NOT NULL,
    "status" "ReturnDecisionStatus" NOT NULL DEFAULT 'Draft',
    "delivery_note_id" INTEGER NOT NULL,
    "purchase_order_id" INTEGER NOT NULL,
    "supplier_id" INTEGER NOT NULL,
    "note" TEXT,
    "status_reason" TEXT,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pur_return_decision_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pur_return_decision_line" (
    "id" SERIAL NOT NULL,
    "decision_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "delivery_note_line_id" INTEGER NOT NULL,
    "outcome" "ReturnOutcome" NOT NULL,
    "item_id" INTEGER NOT NULL,
    "base_qty" DECIMAL(18,4) NOT NULL,
    "settled_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "pur_return_decision_line_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "pur_return_decision_decision_no_key" ON "pur_return_decision"("decision_no");
CREATE INDEX "pur_return_decision_delivery_note_id_idx" ON "pur_return_decision"("delivery_note_id");
CREATE INDEX "pur_return_decision_purchase_order_id_idx" ON "pur_return_decision"("purchase_order_id");
CREATE INDEX "pur_return_decision_supplier_id_idx" ON "pur_return_decision"("supplier_id");
CREATE INDEX "pur_return_decision_status_decision_date_idx" ON "pur_return_decision"("status", "decision_date");
CREATE INDEX "pur_return_decision_line_delivery_note_line_id_idx" ON "pur_return_decision_line"("delivery_note_line_id");
CREATE INDEX "pur_return_decision_line_item_id_idx" ON "pur_return_decision_line"("item_id");
CREATE UNIQUE INDEX "pur_return_decision_line_decision_id_line_no_key" ON "pur_return_decision_line"("decision_id", "line_no");
CREATE UNIQUE INDEX "pur_return_decision_line_decision_id_delivery_note_line_id__key" ON "pur_return_decision_line"("decision_id", "delivery_note_line_id", "outcome");

ALTER TABLE "pur_return_decision" ADD CONSTRAINT "pur_return_decision_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "pur_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pur_return_decision" ADD CONSTRAINT "pur_return_decision_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "m_partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pur_return_decision_line" ADD CONSTRAINT "pur_return_decision_line_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "pur_return_decision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pur_return_decision_line" ADD CONSTRAINT "pur_return_decision_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pur_return_decision_line"
  ADD CONSTRAINT "pur_return_decision_line_qty_positive" CHECK ("base_qty" > 0),
  ADD CONSTRAINT "pur_return_decision_line_settled_within" CHECK ("settled_qty" >= 0 AND "settled_qty" <= "base_qty");

-- What of a billed purchase return's value still waits on Penampung Retur Pembelian.
ALTER TABLE "log_delivery_note_line" ADD COLUMN "is_invoiced" BOOLEAN, ADD COLUMN "base_held_amount" DECIMAL(18,2);
ALTER TABLE "log_delivery_note_line"
  ADD CONSTRAINT "log_delivery_note_line_held_check"
  CHECK ("base_held_amount" IS NULL OR ("is_invoiced" IS TRUE AND "base_held_amount" >= 0));

-- What a posted Invoice Pembelian billed of a Receipt Note line, so Persediaan need not read Finance.
ALTER TABLE "log_receipt_note_line" ADD COLUMN "billed_qty" DECIMAL(18,6) NOT NULL DEFAULT 0;
UPDATE "log_receipt_note_line" l SET "billed_qty" = b.qty
FROM (SELECT il."receipt_note_line_id" AS id, SUM(il."qty") AS qty
      FROM "fin_ap_invoice_line" il JOIN "fin_ap_invoice" i ON i."id" = il."invoice_id" AND i."status" = 'Posted'
      GROUP BY il."receipt_note_line_id") b
WHERE b.id = l."id";

ALTER TABLE "fin_ap_credit_note" ADD COLUMN "return_decision_id" INTEGER;
ALTER TABLE "fin_ap_credit_note_line" ADD COLUMN "return_decision_line_id" INTEGER;
CREATE INDEX "fin_ap_credit_note_return_decision_id_idx" ON "fin_ap_credit_note"("return_decision_id");
CREATE INDEX "fin_ap_credit_note_line_return_decision_line_id_idx" ON "fin_ap_credit_note_line"("return_decision_line_id");

-- Its own permissions, given to every role that may do the same to a Purchase Return.
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "description", "updated_at") VALUES
  ('PURCHASE_RETURN_DECISION_VIEW', 'Lihat Keputusan Retur Pembelian', 'purchasing', 'Termasuk yang masih Draft, ditolak dan dibatalkan.', now()),
  ('PURCHASE_RETURN_DECISION_CREATE', 'Buat Keputusan Retur Pembelian', 'purchasing', 'Menentukan hasil barang yang diretur ke supplier setelah ditagih.', now()),
  ('PURCHASE_RETURN_DECISION_EDIT', 'Ubah Keputusan Retur Pembelian', 'purchasing', 'Hanya selama masih Draft.', now()),
  ('PURCHASE_RETURN_DECISION_SUBMIT', 'Ajukan Keputusan Retur Pembelian', 'purchasing', 'Mengunci Draft untuk disetujui.', now()),
  ('PURCHASE_RETURN_DECISION_APPROVE', 'Setujui / Tolak Keputusan Retur Pembelian', 'purchasing', 'Yang disetujui menjadi dasar Credit Note Pembelian dan penerimaan dari supplier.', now()),
  ('PURCHASE_RETURN_DECISION_CANCEL', 'Batalkan Keputusan Retur Pembelian', 'purchasing', 'Hanya Draft, dengan alasan.', now()),
  ('PURCHASE_RETURN_DECISION_CLOSE', 'Tutup Keputusan Retur Pembelian', 'purchasing', 'Menutup yang Open, dengan alasan.', now())
ON CONFLICT ("permission_code") DO NOTHING;

INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", m."id"
FROM "sys_role_permission" rp
JOIN "sys_permission" p ON p."id" = rp."permission_id"
JOIN (VALUES
  ('PURCHASE_RETURN_VIEW', 'PURCHASE_RETURN_DECISION_VIEW'),
  ('PURCHASE_RETURN_CREATE', 'PURCHASE_RETURN_DECISION_CREATE'),
  ('PURCHASE_RETURN_EDIT', 'PURCHASE_RETURN_DECISION_EDIT'),
  ('PURCHASE_RETURN_SUBMIT', 'PURCHASE_RETURN_DECISION_SUBMIT'),
  ('PURCHASE_RETURN_APPROVE', 'PURCHASE_RETURN_DECISION_APPROVE'),
  ('PURCHASE_RETURN_CANCEL', 'PURCHASE_RETURN_DECISION_CANCEL'),
  ('PURCHASE_RETURN_CLOSE', 'PURCHASE_RETURN_DECISION_CLOSE')
) AS g("held", "granted") ON g."held" = p."permission_code"
JOIN "sys_permission" m ON m."permission_code" = g."granted"
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
