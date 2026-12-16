-- CreateTable
CREATE TABLE "ref_charge_type" (
    "id" SERIAL NOT NULL,
    "charge_code" TEXT NOT NULL,
    "charge_label" TEXT NOT NULL,
    "charge_name" TEXT NOT NULL,
    "usage" "WhtUsage" NOT NULL DEFAULT 'Sales',
    "account_id" INTEGER NOT NULL,
    "default_description" TEXT,
    "note" TEXT,
    "status" "ActiveStatus" NOT NULL DEFAULT 'Active',
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ref_charge_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_ar_charge" (
    "id" SERIAL NOT NULL,
    "charge_no" TEXT NOT NULL,
    "charge_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'Draft',
    "customer_id" INTEGER NOT NULL,
    "address_id" INTEGER NOT NULL,
    "cash_bank_id" INTEGER NOT NULL,
    "payment_term_id" INTEGER NOT NULL,
    "price_mode" "PriceMode" NOT NULL,
    "is_taxable" BOOLEAN NOT NULL,
    "ppn_rate" DECIMAL(9,4),
    "ppn_dpp_other_numerator" INTEGER,
    "ppn_dpp_other_denominator" INTEGER,
    "withholding_tax_id" INTEGER,
    "withholding_rate" DECIMAL(9,4),
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "dpp_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "dpp_other_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ppn_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "journal_id" INTEGER,
    "ar_item_id" INTEGER,
    "note" TEXT,
    "cancel_reason" TEXT,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_ar_charge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_ar_charge_line" (
    "id" SERIAL NOT NULL,
    "charge_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "charge_type_id" INTEGER NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "dpp_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "description" TEXT,

    CONSTRAINT "fin_ar_charge_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_ap_charge" (
    "id" SERIAL NOT NULL,
    "charge_no" TEXT NOT NULL,
    "charge_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'Draft',
    "supplier_id" INTEGER NOT NULL,
    "payment_term_id" INTEGER NOT NULL,
    "supplier_invoice_no" TEXT NOT NULL,
    "supplier_invoice_date" DATE NOT NULL,
    "supplier_tax_invoice_no" TEXT,
    "price_mode" "PriceMode" NOT NULL,
    "is_taxable" BOOLEAN NOT NULL,
    "ppn_rate" DECIMAL(9,4),
    "ppn_dpp_other_numerator" INTEGER,
    "ppn_dpp_other_denominator" INTEGER,
    "withholding_tax_id" INTEGER,
    "withholding_rate" DECIMAL(9,4),
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "dpp_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "dpp_other_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ppn_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "pph_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "payable_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "journal_id" INTEGER,
    "ap_item_id" INTEGER,
    "note" TEXT,
    "cancel_reason" TEXT,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_ap_charge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_ap_charge_line" (
    "id" SERIAL NOT NULL,
    "charge_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "charge_type_id" INTEGER NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "dpp_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "description" TEXT,

    CONSTRAINT "fin_ap_charge_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ref_charge_type_charge_code_key" ON "ref_charge_type"("charge_code");

-- CreateIndex
CREATE INDEX "ref_charge_type_account_id_idx" ON "ref_charge_type"("account_id");

-- CreateIndex
CREATE INDEX "ref_charge_type_usage_idx" ON "ref_charge_type"("usage");

-- CreateIndex
CREATE UNIQUE INDEX "fin_ar_charge_charge_no_key" ON "fin_ar_charge"("charge_no");

-- CreateIndex
CREATE INDEX "fin_ar_charge_customer_id_idx" ON "fin_ar_charge"("customer_id");

-- CreateIndex
CREATE INDEX "fin_ar_charge_status_charge_date_idx" ON "fin_ar_charge"("status", "charge_date");

-- CreateIndex
CREATE INDEX "fin_ar_charge_line_charge_type_id_idx" ON "fin_ar_charge_line"("charge_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "fin_ar_charge_line_charge_id_line_no_key" ON "fin_ar_charge_line"("charge_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "fin_ap_charge_charge_no_key" ON "fin_ap_charge"("charge_no");

-- CreateIndex
CREATE INDEX "fin_ap_charge_supplier_id_supplier_invoice_no_idx" ON "fin_ap_charge"("supplier_id", "supplier_invoice_no");

-- CreateIndex
CREATE INDEX "fin_ap_charge_status_charge_date_idx" ON "fin_ap_charge"("status", "charge_date");

-- CreateIndex
CREATE INDEX "fin_ap_charge_line_charge_type_id_idx" ON "fin_ap_charge_line"("charge_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "fin_ap_charge_line_charge_id_line_no_key" ON "fin_ap_charge_line"("charge_id", "line_no");

-- AddForeignKey
ALTER TABLE "ref_charge_type" ADD CONSTRAINT "ref_charge_type_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "acc_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ar_charge" ADD CONSTRAINT "fin_ar_charge_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "m_partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ar_charge" ADD CONSTRAINT "fin_ar_charge_address_id_fkey" FOREIGN KEY ("address_id") REFERENCES "m_partner_address"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ar_charge" ADD CONSTRAINT "fin_ar_charge_cash_bank_id_fkey" FOREIGN KEY ("cash_bank_id") REFERENCES "m_cash_bank"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ar_charge" ADD CONSTRAINT "fin_ar_charge_payment_term_id_fkey" FOREIGN KEY ("payment_term_id") REFERENCES "ref_payment_term"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ar_charge" ADD CONSTRAINT "fin_ar_charge_withholding_tax_id_fkey" FOREIGN KEY ("withholding_tax_id") REFERENCES "ref_withholding_tax"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ar_charge_line" ADD CONSTRAINT "fin_ar_charge_line_charge_id_fkey" FOREIGN KEY ("charge_id") REFERENCES "fin_ar_charge"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ar_charge_line" ADD CONSTRAINT "fin_ar_charge_line_charge_type_id_fkey" FOREIGN KEY ("charge_type_id") REFERENCES "ref_charge_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ap_charge" ADD CONSTRAINT "fin_ap_charge_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "m_partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ap_charge" ADD CONSTRAINT "fin_ap_charge_payment_term_id_fkey" FOREIGN KEY ("payment_term_id") REFERENCES "ref_payment_term"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ap_charge" ADD CONSTRAINT "fin_ap_charge_withholding_tax_id_fkey" FOREIGN KEY ("withholding_tax_id") REFERENCES "ref_withholding_tax"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ap_charge_line" ADD CONSTRAINT "fin_ap_charge_line_charge_id_fkey" FOREIGN KEY ("charge_id") REFERENCES "fin_ap_charge"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ap_charge_line" ADD CONSTRAINT "fin_ap_charge_line_charge_type_id_fkey" FOREIGN KEY ("charge_type_id") REFERENCES "ref_charge_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tagihan Lain-lain (Tagihan-Lain-lain-Plan.md): who may keep Jenis PPh keeps
-- Jenis Tagihan Lain-lain; who may work an Invoice works its Tagihan Lain-lain.
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "description", "updated_at") VALUES
  ('CHARGE_TYPE_VIEW', 'Lihat Jenis Tagihan Lain-lain', 'master', NULL, now()),
  ('CHARGE_TYPE_CREATE', 'Tambah Jenis Tagihan Lain-lain', 'master', NULL, now()),
  ('CHARGE_TYPE_EDIT', 'Ubah Jenis Tagihan Lain-lain', 'master', NULL, now()),
  ('CHARGE_TYPE_ACTIVATE', 'Aktifkan Jenis Tagihan Lain-lain', 'master', NULL, now()),
  ('CHARGE_TYPE_DEACTIVATE', 'Nonaktifkan Jenis Tagihan Lain-lain', 'master', NULL, now()),
  ('SALES_CHARGE_VIEW', 'Lihat Tagihan Lain-lain Penjualan', 'finance', 'Termasuk yang masih Draft dan yang dibatalkan.', now()),
  ('SALES_CHARGE_CREATE', 'Buat Tagihan Lain-lain Penjualan', 'finance', NULL, now()),
  ('SALES_CHARGE_EDIT', 'Ubah Tagihan Lain-lain Penjualan', 'finance', 'Hanya selama masih Draft.', now()),
  ('SALES_CHARGE_POST', 'Posting Tagihan Lain-lain Penjualan', 'finance', 'Mengakui piutang, pendapatan dan PPN Keluaran.', now()),
  ('SALES_CHARGE_CANCEL', 'Batalkan Tagihan Lain-lain Penjualan', 'finance', 'Hanya Draft, dengan alasan.', now()),
  ('PURCHASE_CHARGE_VIEW', 'Lihat Tagihan Lain-lain Pembelian', 'finance', 'Termasuk yang masih Draft dan yang dibatalkan.', now()),
  ('PURCHASE_CHARGE_CREATE', 'Buat Tagihan Lain-lain Pembelian', 'finance', NULL, now()),
  ('PURCHASE_CHARGE_EDIT', 'Ubah Tagihan Lain-lain Pembelian', 'finance', 'Hanya selama masih Draft.', now()),
  ('PURCHASE_CHARGE_POST', 'Posting Tagihan Lain-lain Pembelian', 'finance', 'Mengakui biaya, PPN Masukan, hutang dan Hutang PPh.', now()),
  ('PURCHASE_CHARGE_CANCEL', 'Batalkan Tagihan Lain-lain Pembelian', 'finance', 'Hanya Draft, dengan alasan.', now())
ON CONFLICT ("permission_code") DO NOTHING;

INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", m."id"
FROM "sys_role_permission" rp
JOIN "sys_permission" p ON p."id" = rp."permission_id"
JOIN (VALUES
  ('WITHHOLDING_TAX_VIEW', 'CHARGE_TYPE_VIEW'),
  ('WITHHOLDING_TAX_CREATE', 'CHARGE_TYPE_CREATE'),
  ('WITHHOLDING_TAX_EDIT', 'CHARGE_TYPE_EDIT'),
  ('WITHHOLDING_TAX_ACTIVATE', 'CHARGE_TYPE_ACTIVATE'),
  ('WITHHOLDING_TAX_DEACTIVATE', 'CHARGE_TYPE_DEACTIVATE'),
  ('SALES_INVOICE_VIEW', 'SALES_CHARGE_VIEW'),
  ('SALES_INVOICE_CREATE', 'SALES_CHARGE_CREATE'),
  ('SALES_INVOICE_EDIT', 'SALES_CHARGE_EDIT'),
  ('SALES_INVOICE_POST', 'SALES_CHARGE_POST'),
  ('SALES_INVOICE_CANCEL', 'SALES_CHARGE_CANCEL'),
  ('PURCHASE_INVOICE_VIEW', 'PURCHASE_CHARGE_VIEW'),
  ('PURCHASE_INVOICE_CREATE', 'PURCHASE_CHARGE_CREATE'),
  ('PURCHASE_INVOICE_EDIT', 'PURCHASE_CHARGE_EDIT'),
  ('PURCHASE_INVOICE_POST', 'PURCHASE_CHARGE_POST'),
  ('PURCHASE_INVOICE_CANCEL', 'PURCHASE_CHARGE_CANCEL')
) AS g("held", "granted") ON g."held" = p."permission_code"
JOIN "sys_permission" m ON m."permission_code" = g."granted"
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
