-- Credit Note Pembelian (P393, Purchase-Return-Plan.md §6, PD1).
-- CreateTable
CREATE TABLE "fin_ap_credit_note" (
    "id" SERIAL NOT NULL,
    "credit_no" TEXT NOT NULL,
    "credit_date" DATE NOT NULL,
    "status" "CreditNoteStatus" NOT NULL DEFAULT 'Draft',
    "invoice_id" INTEGER NOT NULL,
    "purchase_order_id" INTEGER NOT NULL,
    "supplier_id" INTEGER NOT NULL,
    "currency_id" INTEGER NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "is_taxable" BOOLEAN NOT NULL,
    "supplier_return_no" TEXT,
    "note" TEXT,
    "dpp_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "dpp_other_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ppn_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "pph_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "base_dpp_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "base_ppn_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "base_pph_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "base_total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ap_item_id" INTEGER,
    "journal_id" INTEGER,
    "status_reason" TEXT,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_ap_credit_note_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_ap_credit_note_line" (
    "id" SERIAL NOT NULL,
    "credit_note_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "invoice_line_id" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "qty" DECIMAL(18,6) NOT NULL,
    "dpp_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_dpp_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "dpp_other_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ppn_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "base_dpp_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "base_ppn_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "fin_ap_credit_note_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fin_ap_credit_note_credit_no_key" ON "fin_ap_credit_note"("credit_no");

-- CreateIndex
CREATE INDEX "fin_ap_credit_note_invoice_id_idx" ON "fin_ap_credit_note"("invoice_id");

-- CreateIndex
CREATE INDEX "fin_ap_credit_note_status_credit_date_idx" ON "fin_ap_credit_note"("status", "credit_date");

-- CreateIndex
CREATE INDEX "fin_ap_credit_note_line_invoice_line_id_idx" ON "fin_ap_credit_note_line"("invoice_line_id");

-- CreateIndex
CREATE INDEX "fin_ap_credit_note_line_item_id_idx" ON "fin_ap_credit_note_line"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "fin_ap_credit_note_line_credit_note_id_line_no_key" ON "fin_ap_credit_note_line"("credit_note_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "fin_ap_credit_note_line_credit_note_id_invoice_line_id_key" ON "fin_ap_credit_note_line"("credit_note_id", "invoice_line_id");

-- AddForeignKey
ALTER TABLE "fin_ap_credit_note" ADD CONSTRAINT "fin_ap_credit_note_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "fin_ap_invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ap_credit_note" ADD CONSTRAINT "fin_ap_credit_note_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "m_partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ap_credit_note" ADD CONSTRAINT "fin_ap_credit_note_currency_id_fkey" FOREIGN KEY ("currency_id") REFERENCES "ref_currency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ap_credit_note_line" ADD CONSTRAINT "fin_ap_credit_note_line_credit_note_id_fkey" FOREIGN KEY ("credit_note_id") REFERENCES "fin_ap_credit_note"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ap_credit_note_line" ADD CONSTRAINT "fin_ap_credit_note_line_invoice_line_id_fkey" FOREIGN KEY ("invoice_line_id") REFERENCES "fin_ap_invoice_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_ap_credit_note_line" ADD CONSTRAINT "fin_ap_credit_note_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "fin_ap_credit_note_line" ADD CONSTRAINT "fin_ap_credit_note_line_qty_positive" CHECK ("qty" > 0);
ALTER TABLE "fin_ap_credit_note" ADD CONSTRAINT "fin_ap_credit_note_total" CHECK ("total_amount" = "dpp_amount" + "ppn_amount" - "pph_amount");

INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "description", "updated_at") VALUES
  ('PURCHASE_CREDIT_NOTE_VIEW', 'Lihat Credit Note Pembelian', 'finance', 'Termasuk yang masih Draft dan yang dibatalkan.', now()),
  ('PURCHASE_CREDIT_NOTE_CREATE', 'Buat Credit Note Pembelian', 'finance', 'Dari Invoice Pembelian yang barangnya sudah dikirim balik ke supplier.', now()),
  ('PURCHASE_CREDIT_NOTE_EDIT', 'Ubah Credit Note Pembelian', 'finance', 'Hanya selama masih Draft.', now()),
  ('PURCHASE_CREDIT_NOTE_POST', 'Posting Credit Note Pembelian', 'finance', 'Mengurangi hutang, PPN Masukan dan Barang Diterima Belum Ditagih.', now()),
  ('PURCHASE_CREDIT_NOTE_CANCEL', 'Batalkan Credit Note Pembelian', 'finance', 'Hanya Draft, dengan alasan.', now())
ON CONFLICT ("permission_code") DO NOTHING;

INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", m."id"
FROM "sys_role_permission" rp
JOIN "sys_permission" p ON p."id" = rp."permission_id"
JOIN (VALUES
  ('PURCHASE_INVOICE_VIEW', 'PURCHASE_CREDIT_NOTE_VIEW'),
  ('PURCHASE_INVOICE_CREATE', 'PURCHASE_CREDIT_NOTE_CREATE'),
  ('PURCHASE_INVOICE_EDIT', 'PURCHASE_CREDIT_NOTE_EDIT'),
  ('PURCHASE_INVOICE_POST', 'PURCHASE_CREDIT_NOTE_POST'),
  ('PURCHASE_INVOICE_CANCEL', 'PURCHASE_CREDIT_NOTE_CANCEL')
) AS g("held", "granted") ON g."held" = p."permission_code"
JOIN "sys_permission" m ON m."permission_code" = g."granted"
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
