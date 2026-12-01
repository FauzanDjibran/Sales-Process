-- Stock Adjustment as a direct correction (P357): Draft → Posting, no approval,
-- valued at the moving average only.
UPDATE "log_stock_adjustment" SET "status" = 'Draft' WHERE "status" = 'Submitted';
UPDATE "log_stock_adjustment" SET "status" = 'Cancelled' WHERE "status" = 'Rejected';

ALTER TYPE "StockAdjustmentStatus" RENAME TO "StockAdjustmentStatus_old";
CREATE TYPE "StockAdjustmentStatus" AS ENUM ('Draft', 'Posted', 'Cancelled');
ALTER TABLE "log_stock_adjustment" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "log_stock_adjustment" ALTER COLUMN "status" TYPE "StockAdjustmentStatus" USING ("status"::text::"StockAdjustmentStatus");
ALTER TABLE "log_stock_adjustment" ALTER COLUMN "status" SET DEFAULT 'Draft';
DROP TYPE "StockAdjustmentStatus_old";

-- No value is ever typed: an excess comes in at the average of an item that holds stock.
ALTER TABLE "log_stock_adjustment_line" DROP COLUMN "base_typed_amount";

-- One step, one permission: whoever could submit or approve may post.
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "updated_at")
VALUES ('STOCK_ADJUSTMENT_POST', 'Posting Stock Adjustment', 'inventory', now())
ON CONFLICT ("permission_code") DO NOTHING;
INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", m."id" FROM "sys_role_permission" rp
JOIN "sys_permission" p ON p."id" = rp."permission_id"
JOIN "sys_permission" m ON m."permission_code" = 'STOCK_ADJUSTMENT_POST'
WHERE p."permission_code" IN ('STOCK_ADJUSTMENT_SUBMIT', 'STOCK_ADJUSTMENT_APPROVE')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT r."id", p."id" FROM "sys_role" r CROSS JOIN "sys_permission" p
WHERE r."is_system" AND r."role_label" = 'ADMIN' AND p."permission_code" = 'STOCK_ADJUSTMENT_POST'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
DELETE FROM "sys_role_permission" WHERE "permission_id" IN
  (SELECT "id" FROM "sys_permission" WHERE "permission_code" IN ('STOCK_ADJUSTMENT_SUBMIT', 'STOCK_ADJUSTMENT_APPROVE'));
DELETE FROM "sys_permission" WHERE "permission_code" IN ('STOCK_ADJUSTMENT_SUBMIT', 'STOCK_ADJUSTMENT_APPROVE');
