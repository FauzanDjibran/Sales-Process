-- P397 step 1: Realisasi Perizinan as its own document, Biaya Perizinan without
-- a partner, Invoice Perizinan over several Realisasi. Additive: the old
-- Pengajuan columns go when code stops reading them (steps 2 and 4).

-- Existing Perizinan documents are reset, not converted (QRZ6).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "sal_permit_request")
     OR EXISTS (SELECT 1 FROM "fin_ar_permit_advance")
     OR EXISTS (SELECT 1 FROM "fin_ar_permit_invoice")
     OR EXISTS (SELECT 1 FROM "fin_cash_bank_tx" WHERE "purpose" = 'permit_cost') THEN
    RAISE EXCEPTION 'Database masih memuat dokumen Perizinan: reset dulu (P397, QRZ6).';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "PermitRealizationStatus" AS ENUM ('Draft', 'Issued', 'Cancelled');
-- AlterEnum
ALTER TYPE "PermitRequestStatus" ADD VALUE 'Closed';
-- DropForeignKey
ALTER TABLE "fin_cash_bank_tx" DROP CONSTRAINT "fin_cash_bank_tx_partner_id_fkey";
-- AlterTable
ALTER TABLE "fin_cash_bank_tx" ALTER COLUMN "partner_id" DROP NOT NULL;
-- CreateTable
CREATE TABLE "sal_permit_realization" (
    "id" SERIAL NOT NULL,
    "realization_no" TEXT NOT NULL,
    "realization_date" DATE NOT NULL,
    "status" "PermitRealizationStatus" NOT NULL DEFAULT 'Draft',
    "permit_request_id" INTEGER NOT NULL,
    "note" TEXT,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "dpp_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "dpp_other_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ppn_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "cost_paid_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status_reason" TEXT,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sal_permit_realization_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "sal_permit_realization_line" (
    "id" SERIAL NOT NULL,
    "realization_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "request_line_id" INTEGER,
    "permit_type_id" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "estimate_price" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "realized_price" DECIMAL(18,2) NOT NULL,
    CONSTRAINT "sal_permit_realization_line_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "fin_ar_permit_invoice_realization" (
    "id" SERIAL NOT NULL,
    "invoice_id" INTEGER NOT NULL,
    "realization_id" INTEGER NOT NULL,
    "realization_no" TEXT NOT NULL,
    "dpp_amount" DECIMAL(18,2) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    CONSTRAINT "fin_ar_permit_invoice_realization_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "sal_permit_realization_realization_no_key" ON "sal_permit_realization"("realization_no");
-- CreateIndex
CREATE INDEX "sal_permit_realization_permit_request_id_idx" ON "sal_permit_realization"("permit_request_id");
-- CreateIndex
CREATE INDEX "sal_permit_realization_status_realization_date_idx" ON "sal_permit_realization"("status", "realization_date");
-- CreateIndex
CREATE INDEX "sal_permit_realization_line_request_line_id_idx" ON "sal_permit_realization_line"("request_line_id");
-- CreateIndex
CREATE UNIQUE INDEX "sal_permit_realization_line_realization_id_line_no_key" ON "sal_permit_realization_line"("realization_id", "line_no");
-- CreateIndex
CREATE UNIQUE INDEX "sal_permit_realization_line_realization_id_permit_type_id_key" ON "sal_permit_realization_line"("realization_id", "permit_type_id");
-- CreateIndex
CREATE INDEX "fin_ar_permit_invoice_realization_realization_id_idx" ON "fin_ar_permit_invoice_realization"("realization_id");
-- CreateIndex
CREATE UNIQUE INDEX "fin_ar_permit_invoice_realization_invoice_id_realization_id_key" ON "fin_ar_permit_invoice_realization"("invoice_id", "realization_id");
-- AddForeignKey
ALTER TABLE "sal_permit_realization" ADD CONSTRAINT "sal_permit_realization_permit_request_id_fkey" FOREIGN KEY ("permit_request_id") REFERENCES "sal_permit_request"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "sal_permit_realization_line" ADD CONSTRAINT "sal_permit_realization_line_realization_id_fkey" FOREIGN KEY ("realization_id") REFERENCES "sal_permit_realization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "sal_permit_realization_line" ADD CONSTRAINT "sal_permit_realization_line_request_line_id_fkey" FOREIGN KEY ("request_line_id") REFERENCES "sal_permit_request_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "sal_permit_realization_line" ADD CONSTRAINT "sal_permit_realization_line_permit_type_id_fkey" FOREIGN KEY ("permit_type_id") REFERENCES "ref_permit_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "fin_ar_permit_invoice_realization" ADD CONSTRAINT "fin_ar_permit_invoice_realization_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "fin_ar_permit_invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "fin_cash_bank_tx" ADD CONSTRAINT "fin_cash_bank_tx_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "m_partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Only Biaya Perizinan may name no partner.
ALTER TABLE "fin_cash_bank_tx" ADD CONSTRAINT "fin_cash_bank_tx_partner_check"
  CHECK ("partner_id" IS NOT NULL OR "purpose" = 'permit_cost');

INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "description", "updated_at") VALUES
  ('PERMIT_REQUEST_CLOSE', 'Tutup Pengajuan Perizinan', 'sales', 'Menutup Pengajuan yang tidak akan direalisasi lagi, dengan alasan.', now()),
  ('PERMIT_REALIZATION_VIEW', 'Lihat Realisasi Perizinan', 'sales', 'Termasuk yang masih Draft dan yang dibatalkan.', now()),
  ('PERMIT_REALIZATION_CREATE', 'Buat Realisasi Perizinan', 'sales', NULL, now()),
  ('PERMIT_REALIZATION_EDIT', 'Ubah Realisasi Perizinan', 'sales', 'Hanya selama masih Draft.', now()),
  ('PERMIT_REALIZATION_ISSUE', 'Terbitkan Realisasi Perizinan', 'sales', NULL, now()),
  ('PERMIT_REALIZATION_CANCEL', 'Batalkan Realisasi Perizinan', 'sales', 'Draft, atau yang diterbitkan selama belum ditagih atau dibayar biayanya, dengan alasan.', now())
ON CONFLICT ("permission_code") DO NOTHING;

INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", m."id"
FROM "sys_role_permission" rp
JOIN "sys_permission" p ON p."id" = rp."permission_id"
JOIN (VALUES
  ('PERMIT_REQUEST_CANCEL', 'PERMIT_REQUEST_CLOSE'),
  ('PERMIT_REQUEST_VIEW', 'PERMIT_REALIZATION_VIEW'),
  ('PERMIT_REQUEST_REALIZE', 'PERMIT_REALIZATION_CREATE'),
  ('PERMIT_REQUEST_REALIZE', 'PERMIT_REALIZATION_EDIT'),
  ('PERMIT_REQUEST_REALIZE', 'PERMIT_REALIZATION_ISSUE'),
  ('PERMIT_REQUEST_REALIZE', 'PERMIT_REALIZATION_CANCEL')
) AS g("held", "granted") ON g."held" = p."permission_code"
JOIN "sys_permission" m ON m."permission_code" = g."granted"
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
