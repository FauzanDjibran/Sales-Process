-- What Produksi has used of the ERP's masters and periods (P341 step 6), so the ERP stops reading the
-- production tables to lock a master or to close a year. Filled from what production already holds.
CREATE TABLE "connect_prd_usage" (
  "id" SERIAL NOT NULL,
  "source_table" TEXT NOT NULL,
  "source_id" INTEGER NOT NULL,
  "first_used_on" DATE NOT NULL,
  CONSTRAINT "connect_prd_usage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "connect_prd_usage_source_table_source_id_key" ON "connect_prd_usage"("source_table", "source_id");

INSERT INTO "connect_prd_usage" ("source_table", "source_id", "first_used_on")
SELECT 'm_item', t."item_id", MIN(l."posting_date") FROM "prd_ledger" l JOIN "prd_tracking" t ON t."id" = l."tracking_id" GROUP BY t."item_id"
UNION ALL
SELECT 'ref_unit_step', l."unit_step_id", MIN(l."posting_date") FROM "prd_ledger" l WHERE l."unit_step_id" IS NOT NULL GROUP BY l."unit_step_id"
UNION ALL
SELECT 'acc_fiscal_period', p."id", MIN(l."posting_date") FROM "prd_ledger" l JOIN "acc_fiscal_period" p ON l."posting_date" BETWEEN p."start_date" AND p."end_date" GROUP BY p."id"
UNION ALL
SELECT 'prd_routing', r.routing_id, MIN(r.d) FROM (
  SELECT "routing_id", "partai_date" AS d FROM "prd_partai"
  UNION ALL SELECT i."routing_id", t."tracking_date" FROM "prd_tracking_info" i JOIN "prd_tracking" t ON t."id" = i."tracking_id" WHERE i."routing_id" IS NOT NULL
) r GROUP BY r.routing_id;
