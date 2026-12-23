-- Keputusan Retur (P413 SR38-SR40, P418 SR45, Sales-Return-Decision-Plan.md step 16): what
-- becomes of goods returned after they were billed. It posts nothing.
CREATE TYPE "ReturnDecisionStatus" AS ENUM ('Draft', 'Submitted', 'Open', 'Closed', 'Cancelled', 'Rejected');
CREATE TYPE "ReturnOutcome" AS ENUM ('Refund', 'Replacement', 'SentBack');

CREATE TABLE "sal_return_decision" (
    "id" SERIAL NOT NULL,
    "decision_no" TEXT NOT NULL,
    "decision_date" DATE NOT NULL,
    "status" "ReturnDecisionStatus" NOT NULL DEFAULT 'Draft',
    "receipt_note_id" INTEGER NOT NULL,
    "customer_order_id" INTEGER NOT NULL,
    "customer_id" INTEGER NOT NULL,
    "address_id" INTEGER,
    "note" TEXT,
    "status_reason" TEXT,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sal_return_decision_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sal_return_decision_line" (
    "id" SERIAL NOT NULL,
    "decision_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "receipt_note_line_id" INTEGER NOT NULL,
    "outcome" "ReturnOutcome" NOT NULL,
    "item_id" INTEGER NOT NULL,
    "base_qty" DECIMAL(18,4) NOT NULL,
    "settled_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "sal_return_decision_line_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sal_return_decision_decision_no_key" ON "sal_return_decision"("decision_no");
CREATE INDEX "sal_return_decision_receipt_note_id_idx" ON "sal_return_decision"("receipt_note_id");
CREATE INDEX "sal_return_decision_customer_order_id_idx" ON "sal_return_decision"("customer_order_id");
CREATE INDEX "sal_return_decision_customer_id_idx" ON "sal_return_decision"("customer_id");
CREATE INDEX "sal_return_decision_status_decision_date_idx" ON "sal_return_decision"("status", "decision_date");
CREATE INDEX "sal_return_decision_line_receipt_note_line_id_idx" ON "sal_return_decision_line"("receipt_note_line_id");
CREATE INDEX "sal_return_decision_line_item_id_idx" ON "sal_return_decision_line"("item_id");
CREATE UNIQUE INDEX "sal_return_decision_line_decision_id_line_no_key" ON "sal_return_decision_line"("decision_id", "line_no");
CREATE UNIQUE INDEX "sal_return_decision_line_decision_id_receipt_note_line_id_o_key" ON "sal_return_decision_line"("decision_id", "receipt_note_line_id", "outcome");

ALTER TABLE "sal_return_decision" ADD CONSTRAINT "sal_return_decision_customer_order_id_fkey" FOREIGN KEY ("customer_order_id") REFERENCES "sal_customer_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sal_return_decision" ADD CONSTRAINT "sal_return_decision_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "m_partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sal_return_decision" ADD CONSTRAINT "sal_return_decision_address_id_fkey" FOREIGN KEY ("address_id") REFERENCES "m_partner_address"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sal_return_decision_line" ADD CONSTRAINT "sal_return_decision_line_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "sal_return_decision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sal_return_decision_line" ADD CONSTRAINT "sal_return_decision_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sal_return_decision_line"
  ADD CONSTRAINT "sal_return_decision_line_qty_positive" CHECK ("base_qty" > 0),
  ADD CONSTRAINT "sal_return_decision_line_settled_within" CHECK ("settled_qty" >= 0 AND "settled_qty" <= "base_qty");

-- Credit Notes made before P405 name no Receipt Note, so what they credited would read as
-- undecided. Each one is given the return Receipt Note that brought its goods back, when
-- there is exactly one; a live one with none or several is stopped here to be looked at.
CREATE TEMP TABLE "_cn_receipt" ON COMMIT DROP AS
SELECT cl."id" AS line_id, cl."credit_note_id" AS note_id, MIN(rl."id") AS receipt_line_id, MIN(rl."receipt_note_id") AS receipt_id, COUNT(rl."id") AS n
FROM "fin_ar_credit_note_line" cl
JOIN "fin_ar_credit_note" c ON c."id" = cl."credit_note_id" AND c."receipt_note_id" IS NULL AND c."status" <> 'Cancelled'
JOIN "fin_ar_invoice_line" il ON il."id" = cl."invoice_line_id"
LEFT JOIN "sal_return_line" sl ON sl."delivery_note_line_id" = il."delivery_note_line_id"
LEFT JOIN ("log_receipt_note_line" rl JOIN "log_receipt_note" r ON r."id" = rl."receipt_note_id" AND r."purpose" = 'sales_return' AND r."status" = 'Posted')
  ON rl."source_doc_line_id" = sl."id"
GROUP BY cl."id", cl."credit_note_id";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "_cn_receipt" GROUP BY note_id HAVING MAX(n) <> 1 OR MIN(n) <> 1 OR COUNT(DISTINCT receipt_id) <> 1) THEN
    RAISE EXCEPTION 'A Credit Note without a Receipt Note answers none or several: set receipt_note_id and receipt_note_line_id by hand first';
  END IF;
END $$;

UPDATE "fin_ar_credit_note_line" cl SET "receipt_note_line_id" = m.receipt_line_id FROM "_cn_receipt" m WHERE m.line_id = cl."id";
UPDATE "fin_ar_credit_note" c SET "receipt_note_id" = m.receipt_id FROM "_cn_receipt" m WHERE m.note_id = c."id";

-- Its own permissions, given to every role that may do the same to a Sales Return.
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "description", "updated_at") VALUES
  ('SALES_RETURN_DECISION_VIEW', 'Lihat Keputusan Retur', 'sales', 'Termasuk yang masih Draft, ditolak dan dibatalkan.', now()),
  ('SALES_RETURN_DECISION_CREATE', 'Buat Keputusan Retur', 'sales', 'Menentukan hasil barang retur yang diterima setelah ditagih.', now()),
  ('SALES_RETURN_DECISION_EDIT', 'Ubah Keputusan Retur', 'sales', 'Hanya selama masih Draft.', now()),
  ('SALES_RETURN_DECISION_SUBMIT', 'Ajukan Keputusan Retur', 'sales', 'Mengunci Draft untuk disetujui.', now()),
  ('SALES_RETURN_DECISION_APPROVE', 'Setujui / Tolak Keputusan Retur', 'sales', 'Yang disetujui menjadi dasar Credit Note dan pengiriman ke customer.', now()),
  ('SALES_RETURN_DECISION_CANCEL', 'Batalkan Keputusan Retur', 'sales', 'Hanya Draft, dengan alasan.', now()),
  ('SALES_RETURN_DECISION_CLOSE', 'Tutup Keputusan Retur', 'sales', 'Menutup yang Open, dengan alasan.', now())
ON CONFLICT ("permission_code") DO NOTHING;

INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", m."id"
FROM "sys_role_permission" rp
JOIN "sys_permission" p ON p."id" = rp."permission_id"
JOIN (VALUES
  ('SALES_RETURN_VIEW', 'SALES_RETURN_DECISION_VIEW'),
  ('SALES_RETURN_CREATE', 'SALES_RETURN_DECISION_CREATE'),
  ('SALES_RETURN_EDIT', 'SALES_RETURN_DECISION_EDIT'),
  ('SALES_RETURN_SUBMIT', 'SALES_RETURN_DECISION_SUBMIT'),
  ('SALES_RETURN_APPROVE', 'SALES_RETURN_DECISION_APPROVE'),
  ('SALES_RETURN_CANCEL', 'SALES_RETURN_DECISION_CANCEL'),
  ('SALES_RETURN_CLOSE', 'SALES_RETURN_DECISION_CLOSE')
) AS g("held", "granted") ON g."held" = p."permission_code"
JOIN "sys_permission" m ON m."permission_code" = g."granted"
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
