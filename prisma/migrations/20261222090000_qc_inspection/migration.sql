-- QC Inspection: stock moved between statuses, quantity and value unchanged (P391).
-- CreateEnum
CREATE TYPE "QcInspectionStatus" AS ENUM ('Draft', 'Posted', 'Cancelled');

-- CreateTable
CREATE TABLE "log_qc_inspection" (
    "id" SERIAL NOT NULL,
    "inspection_no" TEXT NOT NULL,
    "inspection_date" DATE NOT NULL,
    "status" "QcInspectionStatus" NOT NULL DEFAULT 'Draft',
    "warehouse_id" INTEGER NOT NULL,
    "inspector" TEXT,
    "note" TEXT,
    "status_reason" TEXT,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "log_qc_inspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "log_qc_inspection_line" (
    "id" SERIAL NOT NULL,
    "qc_inspection_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "tracking_id" INTEGER NOT NULL,
    "tracking_no" TEXT NOT NULL,
    "location_id" INTEGER,
    "from_stock_status_id" INTEGER NOT NULL,
    "to_stock_status_id" INTEGER NOT NULL,
    "book_qty" DECIMAL(18,6) NOT NULL,
    "base_qty" DECIMAL(18,6) NOT NULL,
    "base_cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "reason" TEXT,

    CONSTRAINT "log_qc_inspection_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "log_qc_inspection_inspection_no_key" ON "log_qc_inspection"("inspection_no");

-- CreateIndex
CREATE INDEX "log_qc_inspection_status_inspection_date_idx" ON "log_qc_inspection"("status", "inspection_date");

-- CreateIndex
CREATE INDEX "log_qc_inspection_warehouse_id_idx" ON "log_qc_inspection"("warehouse_id");

-- CreateIndex
CREATE INDEX "log_qc_inspection_line_tracking_id_idx" ON "log_qc_inspection_line"("tracking_id");

-- CreateIndex
CREATE UNIQUE INDEX "log_qc_inspection_line_qc_inspection_id_line_no_key" ON "log_qc_inspection_line"("qc_inspection_id", "line_no");

-- AddForeignKey
ALTER TABLE "log_qc_inspection" ADD CONSTRAINT "log_qc_inspection_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "ref_warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "log_qc_inspection_line" ADD CONSTRAINT "log_qc_inspection_line_qc_inspection_id_fkey" FOREIGN KEY ("qc_inspection_id") REFERENCES "log_qc_inspection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "log_qc_inspection_line" ADD CONSTRAINT "log_qc_inspection_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "log_qc_inspection_line" ADD CONSTRAINT "log_qc_inspection_line_qty" CHECK ("base_qty" > 0 AND "base_qty" <= "book_qty");
ALTER TABLE "log_qc_inspection_line" ADD CONSTRAINT "log_qc_inspection_line_status" CHECK ("from_stock_status_id" <> "to_stock_status_id");

-- The warehouse's work, granted to whoever may do the matching step of a Stock Adjustment.
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "updated_at") VALUES
  ('QC_INSPECTION_VIEW', 'Lihat QC Inspection', 'inventory', now()),
  ('QC_INSPECTION_CREATE', 'Buat QC Inspection', 'inventory', now()),
  ('QC_INSPECTION_EDIT', 'Ubah QC Inspection', 'inventory', now()),
  ('QC_INSPECTION_POST', 'Posting QC Inspection', 'inventory', now()),
  ('QC_INSPECTION_CANCEL', 'Batalkan QC Inspection', 'inventory', now())
ON CONFLICT ("permission_code") DO NOTHING;
INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", q."id" FROM "sys_role_permission" rp
JOIN "sys_permission" p ON p."id" = rp."permission_id"
JOIN "sys_permission" q ON q."permission_code" = replace(p."permission_code", 'STOCK_ADJUSTMENT_', 'QC_INSPECTION_')
WHERE p."permission_code" LIKE 'STOCK_ADJUSTMENT_%'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT r."id", p."id" FROM "sys_role" r CROSS JOIN "sys_permission" p
WHERE r."is_system" AND r."role_label" = 'ADMIN' AND p."permission_code" LIKE 'QC_INSPECTION_%'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
