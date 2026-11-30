-- Produksi's own No. Stok register (P341 step 2, C-5). Every No. Stok production holds or made
-- is copied in with the id it had, so no production row changes; the ERP register keeps them too.
CREATE TABLE "prd_tracking" (
  "id" SERIAL NOT NULL,
  "tracking_no" TEXT NOT NULL,
  "item_id" INTEGER NOT NULL,
  "expiry_date" DATE,
  "tracking_date" DATE NOT NULL,
  "source_no" TEXT NOT NULL,
  "created_by" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "prd_tracking_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "prd_tracking_tracking_no_key" ON "prd_tracking"("tracking_no");
CREATE INDEX "prd_tracking_item_id_idx" ON "prd_tracking"("item_id");
ALTER TABLE "prd_tracking" ADD CONSTRAINT "prd_tracking_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "prd_tracking" ("id", "tracking_no", "item_id", "expiry_date", "tracking_date", "source_no", "created_by", "created_at")
SELECT t."id", t."tracking_no", t."item_id", t."expiry_date", t."tracking_date", t."source_no", t."created_by", t."created_at"
FROM "log_stock_tracking" t
WHERE t."id" IN (SELECT "tracking_id" FROM "prd_ledger" UNION SELECT "tracking_id" FROM "prd_balance"
                 UNION SELECT "from_tracking_id" FROM "prd_tracking_link" UNION SELECT "to_tracking_id" FROM "prd_tracking_link"
                 UNION SELECT "tracking_id" FROM "prd_tracking_info" UNION SELECT "tracking_id" FROM "prd_job" WHERE "tracking_id" IS NOT NULL);

-- A No. Stok production makes is numbered far above the ERP's, so the two never meet.
SELECT setval(pg_get_serial_sequence('prd_tracking', 'id'), GREATEST(1000000000, (SELECT COALESCE(MAX("id"), 0) FROM "prd_tracking")), false);

-- The ERP records a Unit's charge against the No. Stok by its number, as it does the partai (P318).
ALTER TABLE "prd_cost_entry" ADD COLUMN "tracking_no" TEXT;
UPDATE "prd_cost_entry" e SET "tracking_no" = t."tracking_no" FROM "log_stock_tracking" t WHERE t."id" = e."tracking_id";
ALTER TABLE "prd_cost_entry" ALTER COLUMN "tracking_no" SET NOT NULL;
ALTER TABLE "prd_cost_entry" DROP COLUMN "tracking_id";
CREATE INDEX "prd_cost_entry_tracking_no_idx" ON "prd_cost_entry"("tracking_no");

-- Production tables point at their own register.
ALTER TABLE "prd_balance" DROP CONSTRAINT "prd_balance_tracking_id_fkey";
ALTER TABLE "prd_job" DROP CONSTRAINT "prd_job_tracking_id_fkey";
ALTER TABLE "prd_ledger" DROP CONSTRAINT "prd_ledger_tracking_id_fkey";
ALTER TABLE "prd_tracking_info" DROP CONSTRAINT "prd_tracking_info_tracking_id_fkey";
ALTER TABLE "prd_tracking_link" DROP CONSTRAINT "prd_tracking_link_from_tracking_id_fkey";
ALTER TABLE "prd_tracking_link" DROP CONSTRAINT "prd_tracking_link_to_tracking_id_fkey";
ALTER TABLE "prd_job" ADD CONSTRAINT "prd_job_tracking_id_fkey" FOREIGN KEY ("tracking_id") REFERENCES "prd_tracking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_tracking_info" ADD CONSTRAINT "prd_tracking_info_tracking_id_fkey" FOREIGN KEY ("tracking_id") REFERENCES "prd_tracking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_balance" ADD CONSTRAINT "prd_balance_tracking_id_fkey" FOREIGN KEY ("tracking_id") REFERENCES "prd_tracking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_ledger" ADD CONSTRAINT "prd_ledger_tracking_id_fkey" FOREIGN KEY ("tracking_id") REFERENCES "prd_tracking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_tracking_link" ADD CONSTRAINT "prd_tracking_link_from_tracking_id_fkey" FOREIGN KEY ("from_tracking_id") REFERENCES "prd_tracking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_tracking_link" ADD CONSTRAINT "prd_tracking_link_to_tracking_id_fkey" FOREIGN KEY ("to_tracking_id") REFERENCES "prd_tracking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
