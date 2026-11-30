-- Produksi 1 / Produksi 2 (P347, W157). One active routing per line, and one active segment before the
-- partai with older versions kept; the line's variance account goes, variance being one global period cost.

-- Of several active routings of one line (or of the segment), the newest stays active.
UPDATE "prd_routing" r SET "status" = 'Inactive', "updated_at" = now()
WHERE r."status" = 'Active' AND EXISTS (
  SELECT 1 FROM "prd_routing" o WHERE o."status" = 'Active' AND o."id" > r."id" AND o."line_id" IS NOT DISTINCT FROM r."line_id");
DROP INDEX IF EXISTS "prd_routing_one_segment";
CREATE UNIQUE INDEX "prd_routing_one_active" ON "prd_routing" ("line_id") NULLS NOT DISTINCT WHERE "status" = 'Active';

ALTER TABLE "prd_line" DROP COLUMN "variance_account_id";
