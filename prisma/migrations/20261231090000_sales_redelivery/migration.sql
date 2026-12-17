-- P402 step 13 (SR27, SR28): the Pengajuan Pengiriman Kembali, goods sent again in
-- place of returned ones. It names no return and posts nothing.
-- CreateEnum
CREATE TYPE "RedeliveryStatus" AS ENUM ('Draft', 'Submitted', 'Open', 'Closed', 'Cancelled', 'Rejected');

-- CreateTable
CREATE TABLE "sal_return_redelivery" (
    "id" SERIAL NOT NULL,
    "redelivery_no" TEXT NOT NULL,
    "redelivery_date" DATE NOT NULL,
    "status" "RedeliveryStatus" NOT NULL DEFAULT 'Draft',
    "customer_id" INTEGER NOT NULL,
    "address_id" INTEGER NOT NULL,
    "ship_date" DATE NOT NULL,
    "return_ref" TEXT,
    "note" TEXT,
    "status_reason" TEXT,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sal_return_redelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sal_return_redelivery_line" (
    "id" SERIAL NOT NULL,
    "redelivery_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "uom_id" INTEGER NOT NULL,
    "base_qty" DECIMAL(18,4) NOT NULL,
    "delivered_qty" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "note" TEXT,

    CONSTRAINT "sal_return_redelivery_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sal_return_redelivery_redelivery_no_key" ON "sal_return_redelivery"("redelivery_no");

-- CreateIndex
CREATE INDEX "sal_return_redelivery_customer_id_idx" ON "sal_return_redelivery"("customer_id");

-- CreateIndex
CREATE INDEX "sal_return_redelivery_status_redelivery_date_idx" ON "sal_return_redelivery"("status", "redelivery_date");

-- CreateIndex
CREATE INDEX "sal_return_redelivery_line_item_id_idx" ON "sal_return_redelivery_line"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "sal_return_redelivery_line_redelivery_id_line_no_key" ON "sal_return_redelivery_line"("redelivery_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "sal_return_redelivery_line_redelivery_id_item_id_key" ON "sal_return_redelivery_line"("redelivery_id", "item_id");

-- AddForeignKey
ALTER TABLE "sal_return_redelivery" ADD CONSTRAINT "sal_return_redelivery_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "m_partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_return_redelivery" ADD CONSTRAINT "sal_return_redelivery_address_id_fkey" FOREIGN KEY ("address_id") REFERENCES "m_partner_address"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_return_redelivery_line" ADD CONSTRAINT "sal_return_redelivery_line_redelivery_id_fkey" FOREIGN KEY ("redelivery_id") REFERENCES "sal_return_redelivery"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_return_redelivery_line" ADD CONSTRAINT "sal_return_redelivery_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sal_return_redelivery_line" ADD CONSTRAINT "sal_return_redelivery_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "ref_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A line sends something, and its deliveries never exceed it.
ALTER TABLE "sal_return_redelivery_line" ADD CONSTRAINT "sal_return_redelivery_line_qty_positive" CHECK ("base_qty" > 0);
ALTER TABLE "sal_return_redelivery_line" ADD CONSTRAINT "sal_return_redelivery_line_delivered_within" CHECK ("delivered_qty" >= 0 AND "delivered_qty" <= "base_qty");

-- Its own permissions, given to every role that may do the same to a Sales Return.
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "description", "updated_at") VALUES
  ('SALES_REDELIVERY_VIEW', 'Lihat Pengajuan Pengiriman Kembali', 'sales', 'Termasuk yang masih Draft, ditolak dan dibatalkan.', now()),
  ('SALES_REDELIVERY_CREATE', 'Buat Pengajuan Pengiriman Kembali', 'sales', 'Barang yang dikirim lagi sebagai pengganti barang retur.', now()),
  ('SALES_REDELIVERY_EDIT', 'Ubah Pengajuan Pengiriman Kembali', 'sales', 'Hanya selama masih Draft.', now()),
  ('SALES_REDELIVERY_SUBMIT', 'Ajukan Pengajuan Pengiriman Kembali', 'sales', 'Mengunci Draft untuk disetujui.', now()),
  ('SALES_REDELIVERY_APPROVE', 'Setujui / Tolak Pengajuan Pengiriman Kembali', 'sales', 'Yang disetujui dapat dikirim gudang dengan Delivery Note.', now()),
  ('SALES_REDELIVERY_CANCEL', 'Batalkan Pengajuan Pengiriman Kembali', 'sales', 'Hanya Draft, dengan alasan.', now()),
  ('SALES_REDELIVERY_CLOSE', 'Tutup Pengajuan Pengiriman Kembali', 'sales', 'Menutup yang Open, dengan alasan.', now())
ON CONFLICT ("permission_code") DO NOTHING;

INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", m."id"
FROM "sys_role_permission" rp
JOIN "sys_permission" p ON p."id" = rp."permission_id"
JOIN (VALUES
  ('SALES_RETURN_VIEW', 'SALES_REDELIVERY_VIEW'),
  ('SALES_RETURN_CREATE', 'SALES_REDELIVERY_CREATE'),
  ('SALES_RETURN_EDIT', 'SALES_REDELIVERY_EDIT'),
  ('SALES_RETURN_SUBMIT', 'SALES_REDELIVERY_SUBMIT'),
  ('SALES_RETURN_APPROVE', 'SALES_REDELIVERY_APPROVE'),
  ('SALES_RETURN_CANCEL', 'SALES_REDELIVERY_CANCEL'),
  ('SALES_RETURN_CLOSE', 'SALES_REDELIVERY_CLOSE')
) AS g("held", "granted") ON g."held" = p."permission_code"
JOIN "sys_permission" m ON m."permission_code" = g."granted"
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
