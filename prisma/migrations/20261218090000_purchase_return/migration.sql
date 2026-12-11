-- P383 step 1: the Purchase Return, goods of one Purchase Order sent back to its
-- supplier from its posted Receipt Notes. It posts nothing; the Delivery Note
-- purpose purchase_return sends them out (step 2).

-- CreateEnum
CREATE TYPE "PurchaseReturnStatus" AS ENUM ('Draft', 'Submitted', 'Open', 'Closed', 'Cancelled', 'Rejected');

-- CreateTable
CREATE TABLE "pur_return" (
    "id" SERIAL NOT NULL,
    "return_no" TEXT NOT NULL,
    "return_date" DATE NOT NULL,
    "status" "PurchaseReturnStatus" NOT NULL DEFAULT 'Draft',
    "purchase_order_id" INTEGER NOT NULL,
    "supplier_id" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "reason_note" TEXT,
    "supplier_return_no" TEXT,
    "note" TEXT,
    "status_reason" TEXT,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pur_return_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pur_return_line" (
    "id" SERIAL NOT NULL,
    "return_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "receipt_note_id" INTEGER NOT NULL,
    "receipt_note_line_id" INTEGER NOT NULL,
    "purchase_order_line_id" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "uom_id" INTEGER NOT NULL,
    "qty" DECIMAL(18,6) NOT NULL,
    "base_qty" DECIMAL(18,6) NOT NULL,
    "shipped_qty" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "shipped_base_qty" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "note" TEXT,

    CONSTRAINT "pur_return_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pur_return_return_no_key" ON "pur_return"("return_no");
CREATE INDEX "pur_return_purchase_order_id_idx" ON "pur_return"("purchase_order_id");
CREATE INDEX "pur_return_status_return_date_idx" ON "pur_return"("status", "return_date");
CREATE INDEX "pur_return_line_receipt_note_line_id_idx" ON "pur_return_line"("receipt_note_line_id");
CREATE INDEX "pur_return_line_item_id_idx" ON "pur_return_line"("item_id");
CREATE INDEX "pur_return_line_uom_id_idx" ON "pur_return_line"("uom_id");
CREATE UNIQUE INDEX "pur_return_line_return_id_line_no_key" ON "pur_return_line"("return_id", "line_no");
CREATE UNIQUE INDEX "pur_return_line_return_id_receipt_note_line_id_key" ON "pur_return_line"("return_id", "receipt_note_line_id");

-- AddForeignKey
ALTER TABLE "pur_return" ADD CONSTRAINT "pur_return_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "pur_order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pur_return" ADD CONSTRAINT "pur_return_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "m_partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pur_return_line" ADD CONSTRAINT "pur_return_line_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "pur_return"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pur_return_line" ADD CONSTRAINT "pur_return_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pur_return_line" ADD CONSTRAINT "pur_return_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "ref_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A line returns something, and what is sent out never exceeds it.
ALTER TABLE "pur_return_line" ADD CONSTRAINT "pur_return_line_qty_positive" CHECK ("qty" > 0 AND "base_qty" > 0);
ALTER TABLE "pur_return_line" ADD CONSTRAINT "pur_return_line_shipped_within" CHECK ("shipped_qty" >= 0 AND "shipped_qty" <= "qty" AND "shipped_base_qty" >= 0 AND "shipped_base_qty" <= "base_qty");

-- Its own menu entry and permissions, given to every role that may do the same
-- to a Purchase Order: a return is approved the way an order is.
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "description", "updated_at") VALUES
  ('PURCHASE_RETURN_VIEW', 'Lihat Purchase Return', 'purchasing', 'Termasuk yang masih Draft, ditolak dan dibatalkan.', now()),
  ('PURCHASE_RETURN_CREATE', 'Buat Purchase Return', 'purchasing', 'Membuat Draft dari Receipt Note yang sudah diposting.', now()),
  ('PURCHASE_RETURN_EDIT', 'Ubah Purchase Return', 'purchasing', 'Hanya selama masih Draft.', now()),
  ('PURCHASE_RETURN_SUBMIT', 'Ajukan Purchase Return', 'purchasing', 'Mengunci Draft untuk disetujui.', now()),
  ('PURCHASE_RETURN_APPROVE', 'Setujui / Tolak Purchase Return', 'purchasing', 'Purchase Return yang disetujui dapat dikirim gudang.', now()),
  ('PURCHASE_RETURN_CANCEL', 'Batalkan Purchase Return', 'purchasing', 'Hanya Draft, dengan alasan.', now()),
  ('PURCHASE_RETURN_CLOSE', 'Tutup Purchase Return', 'purchasing', 'Menutup Purchase Return Open, dengan alasan.', now())
ON CONFLICT ("permission_code") DO NOTHING;

INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", m."id"
FROM "sys_role_permission" rp
JOIN "sys_permission" p ON p."id" = rp."permission_id"
JOIN (VALUES
  ('PURCHASE_ORDER_VIEW', 'PURCHASE_RETURN_VIEW'),
  ('PURCHASE_ORDER_CREATE', 'PURCHASE_RETURN_CREATE'),
  ('PURCHASE_ORDER_EDIT', 'PURCHASE_RETURN_EDIT'),
  ('PURCHASE_ORDER_SUBMIT', 'PURCHASE_RETURN_SUBMIT'),
  ('PURCHASE_ORDER_APPROVE', 'PURCHASE_RETURN_APPROVE'),
  ('PURCHASE_ORDER_CANCEL', 'PURCHASE_RETURN_CANCEL'),
  ('PURCHASE_ORDER_CLOSE', 'PURCHASE_RETURN_CLOSE')
) AS g("held", "granted") ON g."held" = p."permission_code"
JOIN "sys_permission" m ON m."permission_code" = g."granted"
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
