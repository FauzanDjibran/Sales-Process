-- Penutupan Biaya Produksi (P426, Closing-Produksi-Plan.md): one close per fiscal period, with what
-- each Line used, made and bore. Its journal is the variance only.
CREATE TABLE "prd_cost_close" (
    "id" SERIAL NOT NULL,
    "close_no" TEXT NOT NULL,
    "fiscal_period_id" INTEGER NOT NULL,
    "close_date" DATE NOT NULL,
    "share_basis" TEXT NOT NULL,
    "base_standard_amount" DECIMAL(18,2) NOT NULL,
    "base_actual_amount" DECIMAL(18,2) NOT NULL,
    "base_variance_amount" DECIMAL(18,2) NOT NULL,
    "journal_id" INTEGER,
    "closed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_by" INTEGER NOT NULL,
    CONSTRAINT "prd_cost_close_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "prd_cost_close_variance_check" CHECK ("base_variance_amount" = "base_actual_amount" - "base_standard_amount")
);
CREATE UNIQUE INDEX "prd_cost_close_close_no_key" ON "prd_cost_close"("close_no");
CREATE UNIQUE INDEX "prd_cost_close_fiscal_period_id_key" ON "prd_cost_close"("fiscal_period_id");
ALTER TABLE "prd_cost_close" ADD CONSTRAINT "prd_cost_close_fiscal_period_id_fkey" FOREIGN KEY ("fiscal_period_id") REFERENCES "acc_fiscal_period"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "prd_cost_close_line" (
    "id" SERIAL NOT NULL,
    "close_id" INTEGER NOT NULL,
    "line_id" INTEGER,
    "uom_id" INTEGER,
    "base_issued_amount" DECIMAL(18,2) NOT NULL,
    "base_aux_amount" DECIMAL(18,2) NOT NULL,
    "base_scrap_amount" DECIMAL(18,2) NOT NULL,
    "base_returned_amount" DECIMAL(18,2) NOT NULL,
    "base_output_amount" DECIMAL(18,2) NOT NULL,
    "output_qty" DECIMAL(18,6) NOT NULL,
    "share_weight" DECIMAL(18,2) NOT NULL,
    "base_standard_amount" DECIMAL(18,2) NOT NULL,
    "base_actual_amount" DECIMAL(18,2) NOT NULL,
    "base_variance_amount" DECIMAL(18,2) NOT NULL,
    CONSTRAINT "prd_cost_close_line_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "prd_cost_close_line_variance_check" CHECK ("base_variance_amount" = "base_actual_amount" - "base_standard_amount")
);
CREATE UNIQUE INDEX "prd_cost_close_line_close_id_line_id_key" ON "prd_cost_close_line"("close_id", "line_id") NULLS NOT DISTINCT;
ALTER TABLE "prd_cost_close_line" ADD CONSTRAINT "prd_cost_close_line_close_id_fkey" FOREIGN KEY ("close_id") REFERENCES "prd_cost_close"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "prd_cost_close_line" ADD CONSTRAINT "prd_cost_close_line_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "prd_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_cost_close_line" ADD CONSTRAINT "prd_cost_close_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "ref_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "prd_cost_close_cost" (
    "id" SERIAL NOT NULL,
    "close_id" INTEGER NOT NULL,
    "account_id" INTEGER NOT NULL,
    "base_amount" DECIMAL(18,2) NOT NULL,
    CONSTRAINT "prd_cost_close_cost_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "prd_cost_close_cost_close_id_account_id_key" ON "prd_cost_close_cost"("close_id", "account_id");
ALTER TABLE "prd_cost_close_cost" ADD CONSTRAINT "prd_cost_close_cost_close_id_fkey" FOREIGN KEY ("close_id") REFERENCES "prd_cost_close"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "prd_cost_close_cost" ADD CONSTRAINT "prd_cost_close_cost_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "acc_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
