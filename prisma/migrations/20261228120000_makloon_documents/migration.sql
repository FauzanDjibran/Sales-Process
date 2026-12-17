-- Makloon documents, steps 2-4 of Makloon-Plan.md: Penerimaan Barang Jadi, Pemakaian Bahan, Pengeluaran Biaya.
-- CreateEnum
CREATE TYPE "MklReceiptStatus" AS ENUM ('Draft', 'Received', 'Cancelled');

-- CreateEnum
CREATE TYPE "MklDocStatus" AS ENUM ('Draft', 'Posted', 'Cancelled');

-- CreateTable
CREATE TABLE "mkl_receipt" (
    "id" SERIAL NOT NULL,
    "receipt_no" TEXT NOT NULL,
    "receipt_date" DATE NOT NULL,
    "warehouse_id" INTEGER NOT NULL,
    "status" "MklReceiptStatus" NOT NULL DEFAULT 'Draft',
    "status_reason" TEXT,
    "note" TEXT,
    "received_at" TIMESTAMPTZ(6),
    "received_by" INTEGER,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mkl_receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mkl_receipt_line" (
    "id" SERIAL NOT NULL,
    "receipt_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "hpp_group_id" INTEGER NOT NULL,
    "uom_id" INTEGER NOT NULL,
    "base_qty" DECIMAL(18,6) NOT NULL,
    "tracking_no" TEXT,
    "tracking_id" INTEGER,
    "expiry_date" DATE,
    "location_id" INTEGER,
    "stock_status_id" INTEGER NOT NULL,

    CONSTRAINT "mkl_receipt_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mkl_issue" (
    "id" SERIAL NOT NULL,
    "issue_no" TEXT NOT NULL,
    "issue_date" DATE NOT NULL,
    "warehouse_id" INTEGER NOT NULL,
    "hpp_group_id" INTEGER NOT NULL,
    "status" "MklDocStatus" NOT NULL DEFAULT 'Draft',
    "status_reason" TEXT,
    "note" TEXT,
    "base_cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "journal_id" INTEGER,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mkl_issue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mkl_issue_line" (
    "id" SERIAL NOT NULL,
    "issue_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "uom_id" INTEGER NOT NULL,
    "base_qty" DECIMAL(18,6) NOT NULL,
    "base_cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "mkl_issue_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mkl_issue_tracking" (
    "id" SERIAL NOT NULL,
    "issue_line_id" INTEGER NOT NULL,
    "pick_no" INTEGER NOT NULL,
    "tracking_id" INTEGER NOT NULL,
    "location_id" INTEGER,
    "stock_status_id" INTEGER NOT NULL,
    "base_qty" DECIMAL(18,6) NOT NULL,
    "base_cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "mkl_issue_tracking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mkl_cost_payment" (
    "id" SERIAL NOT NULL,
    "payment_no" TEXT NOT NULL,
    "payment_date" DATE NOT NULL,
    "cash_bank_id" INTEGER NOT NULL,
    "payee_name" TEXT,
    "reference_no" TEXT,
    "status" "MklDocStatus" NOT NULL DEFAULT 'Draft',
    "status_reason" TEXT,
    "note" TEXT,
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "fee_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "journal_id" INTEGER,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mkl_cost_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mkl_cost_payment_line" (
    "id" SERIAL NOT NULL,
    "cost_payment_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "cost_type_id" INTEGER NOT NULL,
    "expense_account_id" INTEGER,
    "description" TEXT,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "mkl_cost_payment_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mkl_receipt_receipt_no_key" ON "mkl_receipt"("receipt_no");

-- CreateIndex
CREATE INDEX "mkl_receipt_status_receipt_date_idx" ON "mkl_receipt"("status", "receipt_date");

-- CreateIndex
CREATE INDEX "mkl_receipt_line_item_id_idx" ON "mkl_receipt_line"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "mkl_receipt_line_receipt_id_line_no_key" ON "mkl_receipt_line"("receipt_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "mkl_issue_issue_no_key" ON "mkl_issue"("issue_no");

-- CreateIndex
CREATE INDEX "mkl_issue_status_issue_date_idx" ON "mkl_issue"("status", "issue_date");

-- CreateIndex
CREATE INDEX "mkl_issue_hpp_group_id_idx" ON "mkl_issue"("hpp_group_id");

-- CreateIndex
CREATE INDEX "mkl_issue_line_item_id_idx" ON "mkl_issue_line"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "mkl_issue_line_issue_id_line_no_key" ON "mkl_issue_line"("issue_id", "line_no");

-- CreateIndex
CREATE INDEX "mkl_issue_tracking_tracking_id_idx" ON "mkl_issue_tracking"("tracking_id");

-- CreateIndex
CREATE UNIQUE INDEX "mkl_issue_tracking_issue_line_id_pick_no_key" ON "mkl_issue_tracking"("issue_line_id", "pick_no");

-- CreateIndex
-- NULLS NOT DISTINCT (Prisma cannot express it): a lot in a warehouse without locations is picked once per line.
CREATE UNIQUE INDEX "mkl_issue_tracking_pick_key" ON "mkl_issue_tracking"("issue_line_id", "tracking_id", "location_id", "stock_status_id") NULLS NOT DISTINCT;

-- CreateIndex
CREATE UNIQUE INDEX "mkl_cost_payment_payment_no_key" ON "mkl_cost_payment"("payment_no");

-- CreateIndex
CREATE INDEX "mkl_cost_payment_status_payment_date_idx" ON "mkl_cost_payment"("status", "payment_date");

-- CreateIndex
CREATE INDEX "mkl_cost_payment_line_cost_type_id_idx" ON "mkl_cost_payment_line"("cost_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "mkl_cost_payment_line_cost_payment_id_line_no_key" ON "mkl_cost_payment_line"("cost_payment_id", "line_no");

-- AddForeignKey
ALTER TABLE "mkl_receipt" ADD CONSTRAINT "mkl_receipt_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "ref_warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_receipt_line" ADD CONSTRAINT "mkl_receipt_line_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "mkl_receipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_receipt_line" ADD CONSTRAINT "mkl_receipt_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_receipt_line" ADD CONSTRAINT "mkl_receipt_line_hpp_group_id_fkey" FOREIGN KEY ("hpp_group_id") REFERENCES "mkl_hpp_group"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_receipt_line" ADD CONSTRAINT "mkl_receipt_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "ref_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_receipt_line" ADD CONSTRAINT "mkl_receipt_line_tracking_id_fkey" FOREIGN KEY ("tracking_id") REFERENCES "log_stock_tracking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_receipt_line" ADD CONSTRAINT "mkl_receipt_line_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "ref_warehouse_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_receipt_line" ADD CONSTRAINT "mkl_receipt_line_stock_status_id_fkey" FOREIGN KEY ("stock_status_id") REFERENCES "sys_stock_status"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_issue" ADD CONSTRAINT "mkl_issue_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "ref_warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_issue" ADD CONSTRAINT "mkl_issue_hpp_group_id_fkey" FOREIGN KEY ("hpp_group_id") REFERENCES "mkl_hpp_group"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_issue_line" ADD CONSTRAINT "mkl_issue_line_issue_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "mkl_issue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_issue_line" ADD CONSTRAINT "mkl_issue_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_issue_line" ADD CONSTRAINT "mkl_issue_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "ref_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_issue_tracking" ADD CONSTRAINT "mkl_issue_tracking_issue_line_id_fkey" FOREIGN KEY ("issue_line_id") REFERENCES "mkl_issue_line"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_issue_tracking" ADD CONSTRAINT "mkl_issue_tracking_tracking_id_fkey" FOREIGN KEY ("tracking_id") REFERENCES "log_stock_tracking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_issue_tracking" ADD CONSTRAINT "mkl_issue_tracking_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "ref_warehouse_location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_issue_tracking" ADD CONSTRAINT "mkl_issue_tracking_stock_status_id_fkey" FOREIGN KEY ("stock_status_id") REFERENCES "sys_stock_status"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_cost_payment" ADD CONSTRAINT "mkl_cost_payment_cash_bank_id_fkey" FOREIGN KEY ("cash_bank_id") REFERENCES "m_cash_bank"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_cost_payment_line" ADD CONSTRAINT "mkl_cost_payment_line_cost_payment_id_fkey" FOREIGN KEY ("cost_payment_id") REFERENCES "mkl_cost_payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_cost_payment_line" ADD CONSTRAINT "mkl_cost_payment_line_cost_type_id_fkey" FOREIGN KEY ("cost_type_id") REFERENCES "mkl_cost_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_cost_payment_line" ADD CONSTRAINT "mkl_cost_payment_line_expense_account_id_fkey" FOREIGN KEY ("expense_account_id") REFERENCES "acc_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Quantities and amounts are positive; a cost payment's figures never go below nothing.
ALTER TABLE "mkl_receipt_line" ADD CONSTRAINT "mkl_receipt_line_qty" CHECK ("base_qty" > 0);
ALTER TABLE "mkl_issue_line" ADD CONSTRAINT "mkl_issue_line_qty" CHECK ("base_qty" > 0);
ALTER TABLE "mkl_issue_tracking" ADD CONSTRAINT "mkl_issue_tracking_qty" CHECK ("base_qty" > 0);
ALTER TABLE "mkl_cost_payment_line" ADD CONSTRAINT "mkl_cost_payment_line_amount" CHECK ("amount" > 0);
ALTER TABLE "mkl_cost_payment" ADD CONSTRAINT "mkl_cost_payment_amounts" CHECK ("total_amount" >= 0 AND "fee_amount" >= 0);

-- The three documents, like the masters, are the Administrator's until a role is given them (P313).
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "updated_at") VALUES
  ('MAKLOON_RECEIPT_VIEW', 'Lihat Penerimaan Barang Jadi', 'makloon', now()),
  ('MAKLOON_RECEIPT_CREATE', 'Buat Penerimaan Barang Jadi', 'makloon', now()),
  ('MAKLOON_RECEIPT_EDIT', 'Ubah Penerimaan Barang Jadi', 'makloon', now()),
  ('MAKLOON_RECEIPT_RECEIVE', 'Terima Penerimaan Barang Jadi', 'makloon', now()),
  ('MAKLOON_RECEIPT_CANCEL', 'Batalkan Penerimaan Barang Jadi', 'makloon', now()),
  ('MAKLOON_ISSUE_VIEW', 'Lihat Pemakaian Bahan', 'makloon', now()),
  ('MAKLOON_ISSUE_CREATE', 'Buat Pemakaian Bahan', 'makloon', now()),
  ('MAKLOON_ISSUE_EDIT', 'Ubah Pemakaian Bahan', 'makloon', now()),
  ('MAKLOON_ISSUE_POST', 'Posting Pemakaian Bahan', 'makloon', now()),
  ('MAKLOON_ISSUE_CANCEL', 'Batalkan Pemakaian Bahan', 'makloon', now()),
  ('MAKLOON_COST_PAYMENT_VIEW', 'Lihat Pengeluaran Biaya Makloon', 'makloon', now()),
  ('MAKLOON_COST_PAYMENT_CREATE', 'Buat Pengeluaran Biaya Makloon', 'makloon', now()),
  ('MAKLOON_COST_PAYMENT_EDIT', 'Ubah Pengeluaran Biaya Makloon', 'makloon', now()),
  ('MAKLOON_COST_PAYMENT_POST', 'Posting Pengeluaran Biaya Makloon', 'makloon', now()),
  ('MAKLOON_COST_PAYMENT_CANCEL', 'Batalkan Pengeluaran Biaya Makloon', 'makloon', now())
ON CONFLICT ("permission_code") DO NOTHING;
INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT r."id", p."id" FROM "sys_role" r CROSS JOIN "sys_permission" p
WHERE r."is_system" AND r."role_label" = 'ADMIN'
  AND p."permission_code" ~ '^MAKLOON_(RECEIPT|ISSUE|COST_PAYMENT)_'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
