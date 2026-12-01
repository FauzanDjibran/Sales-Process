-- Stock Revaluation: an item pool's value changed without moving a unit (P356).
-- CreateEnum
CREATE TYPE "StockRevaluationStatus" AS ENUM ('Draft', 'Posted', 'Cancelled');

-- CreateTable
CREATE TABLE "log_stock_revaluation" (
    "id" SERIAL NOT NULL,
    "revaluation_no" TEXT NOT NULL,
    "revaluation_date" DATE NOT NULL,
    "status" "StockRevaluationStatus" NOT NULL DEFAULT 'Draft',
    "note" TEXT NOT NULL,
    "base_cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "journal_id" INTEGER,
    "status_reason" TEXT,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "log_stock_revaluation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "log_stock_revaluation_line" (
    "id" SERIAL NOT NULL,
    "stock_revaluation_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "base_cost_amount" DECIMAL(18,2) NOT NULL,
    "note" TEXT,

    CONSTRAINT "log_stock_revaluation_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "log_stock_revaluation_revaluation_no_key" ON "log_stock_revaluation"("revaluation_no");

-- CreateIndex
CREATE INDEX "log_stock_revaluation_status_revaluation_date_idx" ON "log_stock_revaluation"("status", "revaluation_date");

-- CreateIndex
CREATE INDEX "log_stock_revaluation_line_item_id_idx" ON "log_stock_revaluation_line"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "log_stock_revaluation_line_stock_revaluation_id_line_no_key" ON "log_stock_revaluation_line"("stock_revaluation_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "log_stock_revaluation_line_stock_revaluation_id_item_id_key" ON "log_stock_revaluation_line"("stock_revaluation_id", "item_id");

-- AddForeignKey
ALTER TABLE "log_stock_revaluation_line" ADD CONSTRAINT "log_stock_revaluation_line_stock_revaluation_id_fkey" FOREIGN KEY ("stock_revaluation_id") REFERENCES "log_stock_revaluation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "log_stock_revaluation_line" ADD CONSTRAINT "log_stock_revaluation_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "log_stock_revaluation_line" ADD CONSTRAINT "log_stock_revaluation_line_amount" CHECK ("base_cost_amount" <> 0);

-- Finance's, not the warehouse's: given to the frozen Administrator role only, until a role is given it.
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "updated_at") VALUES
  ('STOCK_REVALUATION_VIEW', 'Lihat Stock Revaluation', 'inventory', now()),
  ('STOCK_REVALUATION_CREATE', 'Buat Stock Revaluation', 'inventory', now()),
  ('STOCK_REVALUATION_EDIT', 'Ubah Stock Revaluation', 'inventory', now()),
  ('STOCK_REVALUATION_POST', 'Posting Stock Revaluation', 'inventory', now()),
  ('STOCK_REVALUATION_CANCEL', 'Batalkan Stock Revaluation', 'inventory', now())
ON CONFLICT ("permission_code") DO NOTHING;
INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT r."id", p."id" FROM "sys_role" r CROSS JOIN "sys_permission" p
WHERE r."is_system" AND r."role_label" = 'ADMIN' AND p."permission_code" LIKE 'STOCK_REVALUATION_%'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
