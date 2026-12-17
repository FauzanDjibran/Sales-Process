-- Penutupan HPP Makloon (Makloon-Plan.md step 5): one close per fiscal period with the
-- figures it closed, the period's Makloon lock, and its two permissions.

-- AlterTable
ALTER TABLE "acc_fiscal_period" ADD COLUMN     "makloon_closed_at" TIMESTAMPTZ(6),
ADD COLUMN     "makloon_closed_by" INTEGER;

-- CreateTable
CREATE TABLE "mkl_close" (
    "id" SERIAL NOT NULL,
    "close_no" TEXT NOT NULL,
    "fiscal_period_id" INTEGER NOT NULL,
    "close_date" DATE NOT NULL,
    "bop_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "note" TEXT NOT NULL,
    "journal_id" INTEGER,
    "closed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_by" INTEGER NOT NULL,

    CONSTRAINT "mkl_close_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mkl_close_line" (
    "id" SERIAL NOT NULL,
    "close_id" INTEGER NOT NULL,
    "hpp_group_id" INTEGER NOT NULL,
    "uom_id" INTEGER NOT NULL,
    "base_wip_open_amount" DECIMAL(18,2) NOT NULL,
    "base_issued_amount" DECIMAL(18,2) NOT NULL,
    "base_wip_end_amount" DECIMAL(18,2) NOT NULL,
    "base_material_amount" DECIMAL(18,2) NOT NULL,
    "base_bop_amount" DECIMAL(18,2) NOT NULL,
    "base_cost_amount" DECIMAL(18,2) NOT NULL,
    "produced_qty" DECIMAL(18,6) NOT NULL,
    "opening_qty" DECIMAL(18,6) NOT NULL,
    "base_opening_amount" DECIMAL(18,2) NOT NULL,
    "sold_qty" DECIMAL(18,6) NOT NULL,
    "base_hpp_amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "mkl_close_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mkl_close_cost" (
    "id" SERIAL NOT NULL,
    "close_id" INTEGER NOT NULL,
    "cost_type_id" INTEGER NOT NULL,
    "base_amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "mkl_close_cost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mkl_close_item" (
    "id" SERIAL NOT NULL,
    "close_id" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "hpp_group_id" INTEGER NOT NULL,
    "opening_qty" DECIMAL(18,6) NOT NULL,
    "base_opening_amount" DECIMAL(18,2) NOT NULL,
    "produced_qty" DECIMAL(18,6) NOT NULL,
    "base_cost_amount" DECIMAL(18,2) NOT NULL,
    "sold_qty" DECIMAL(18,6) NOT NULL,
    "base_hpp_amount" DECIMAL(18,2) NOT NULL,
    "end_qty" DECIMAL(18,6) NOT NULL,
    "base_end_amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "mkl_close_item_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mkl_close_close_no_key" ON "mkl_close"("close_no");

-- CreateIndex
CREATE UNIQUE INDEX "mkl_close_fiscal_period_id_key" ON "mkl_close"("fiscal_period_id");

-- CreateIndex
CREATE UNIQUE INDEX "mkl_close_line_close_id_hpp_group_id_key" ON "mkl_close_line"("close_id", "hpp_group_id");

-- CreateIndex
CREATE UNIQUE INDEX "mkl_close_cost_close_id_cost_type_id_key" ON "mkl_close_cost"("close_id", "cost_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "mkl_close_item_close_id_item_id_key" ON "mkl_close_item"("close_id", "item_id");

-- AddForeignKey
ALTER TABLE "mkl_close" ADD CONSTRAINT "mkl_close_fiscal_period_id_fkey" FOREIGN KEY ("fiscal_period_id") REFERENCES "acc_fiscal_period"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_close_line" ADD CONSTRAINT "mkl_close_line_close_id_fkey" FOREIGN KEY ("close_id") REFERENCES "mkl_close"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_close_line" ADD CONSTRAINT "mkl_close_line_hpp_group_id_fkey" FOREIGN KEY ("hpp_group_id") REFERENCES "mkl_hpp_group"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_close_line" ADD CONSTRAINT "mkl_close_line_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "ref_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_close_cost" ADD CONSTRAINT "mkl_close_cost_close_id_fkey" FOREIGN KEY ("close_id") REFERENCES "mkl_close"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_close_cost" ADD CONSTRAINT "mkl_close_cost_cost_type_id_fkey" FOREIGN KEY ("cost_type_id") REFERENCES "mkl_cost_type"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_close_item" ADD CONSTRAINT "mkl_close_item_close_id_fkey" FOREIGN KEY ("close_id") REFERENCES "mkl_close"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_close_item" ADD CONSTRAINT "mkl_close_item_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_close_item" ADD CONSTRAINT "mkl_close_item_hpp_group_id_fkey" FOREIGN KEY ("hpp_group_id") REFERENCES "mkl_hpp_group"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "mkl_close" ADD CONSTRAINT "mkl_close_bop_check" CHECK ("bop_amount" >= 0);
ALTER TABLE "mkl_close_line" ADD CONSTRAINT "mkl_close_line_wip_check"
  CHECK ("base_wip_end_amount" >= 0 AND "base_wip_end_amount" <= "base_wip_open_amount" + "base_issued_amount");

INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "updated_at") VALUES
  ('MAKLOON_CLOSE_VIEW', 'Lihat Penutupan HPP Makloon', 'makloon', now()),
  ('MAKLOON_CLOSE_RUN', 'Jalankan Penutupan HPP Makloon', 'makloon', now())
ON CONFLICT ("permission_code") DO NOTHING;

INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT r."id", p."id" FROM "sys_role" r CROSS JOIN "sys_permission" p
WHERE r."is_system" AND r."role_label" = 'ADMIN'
  AND p."permission_code" IN ('MAKLOON_CLOSE_VIEW', 'MAKLOON_CLOSE_RUN')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
