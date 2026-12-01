-- Stock Revaluation types the new value of a pool, not a rise or fall (P358).
ALTER TABLE "log_stock_revaluation_line" ADD COLUMN "base_book_amount" DECIMAL(18,2), ADD COLUMN "base_new_amount" DECIMAL(18,2);

-- A posted line: the value before and after it, from the valuation row it wrote.
UPDATE "log_stock_revaluation_line" l
SET "base_book_amount" = v."value_balance" - v."value_change", "base_new_amount" = v."value_balance"
FROM "log_stock_revaluation" r, "sys_doc_type" d, "log_stock_valuation_ledger" v
WHERE r."id" = l."stock_revaluation_id" AND r."status" = 'Posted'
  AND d."doc_table" = 'log_stock_revaluation'
  AND v."source_doc_type_id" = d."id" AND v."source_doc_id" = r."id" AND v."item_id" = l."item_id";

-- Any other line: the pool as it stands, and what its change would make of it.
UPDATE "log_stock_revaluation_line" l
SET "base_book_amount" = COALESCE(p."value_balance", 0),
    "base_new_amount" = GREATEST(0, COALESCE(p."value_balance", 0) + l."base_cost_amount")
FROM "log_stock_revaluation_line" x
LEFT JOIN "log_stock_valuation_balance" p ON p."item_id" = x."item_id"
WHERE x."id" = l."id" AND l."base_book_amount" IS NULL;

ALTER TABLE "log_stock_revaluation_line" ALTER COLUMN "base_book_amount" SET NOT NULL, ALTER COLUMN "base_new_amount" SET NOT NULL;
ALTER TABLE "log_stock_revaluation_line" ADD CONSTRAINT "log_stock_revaluation_line_new" CHECK ("base_new_amount" >= 0);
