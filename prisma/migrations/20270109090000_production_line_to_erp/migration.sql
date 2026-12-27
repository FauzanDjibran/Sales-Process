-- The production close reads every figure per Line (P425, Closing-Produksi-Plan.md §7):
-- what a Production Issue sent, and the bahan penolong and beban of each production posting.
ALTER TABLE "connect_prd_issue_line" ADD COLUMN "line_id" INTEGER;
ALTER TABLE "connect_prd_issue_line" ADD CONSTRAINT "connect_prd_issue_line_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "prd_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "connect_prd_posting" ADD COLUMN "line_id" INTEGER, ADD COLUMN "base_aux_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "connect_prd_posting" ADD CONSTRAINT "connect_prd_posting_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "prd_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- What was sent and posted before: the Line is the stamp of the No. Stok, which bahan penolong has none of.
UPDATE "connect_prd_issue_line" l SET "line_id" = i."line_id"
FROM "prd_tracking" t JOIN "prd_tracking_info" i ON i."tracking_id" = t."id"
WHERE t."tracking_no" = l."tracking_no";

UPDATE "connect_prd_posting" p SET "line_id" = s."line_id"
FROM (SELECT g."source_doc_type_id", g."source_doc_id", MIN(i."line_id") AS "line_id"
      FROM "prd_ledger" g JOIN "prd_tracking_info" i ON i."tracking_id" = g."tracking_id"
      GROUP BY 1, 2) s
WHERE s."source_doc_type_id" = p."source_doc_type_id" AND s."source_doc_id" = p."source_doc_id";

UPDATE "connect_prd_posting" p SET "base_aux_amount" = a."amount"
FROM (SELECT d."id" AS "doc_type_id", COALESCE(u."grading_id", u."assign_id", u."mixing_id", u."packing_id") AS "doc_id", SUM(u."base_cost_amount") AS "amount"
      FROM "prd_aux_use" u
      JOIN "sys_doc_type" d ON d."doc_table" = CASE WHEN u."grading_id" IS NOT NULL THEN 'prd_grading' WHEN u."assign_id" IS NOT NULL THEN 'prd_assign' WHEN u."mixing_id" IS NOT NULL THEN 'prd_mixing' ELSE 'prd_packing' END
      GROUP BY 1, 2) a
WHERE a."doc_type_id" = p."source_doc_type_id" AND a."doc_id" = p."source_doc_id";
