-- Workspace Alur Proses (docs/produksi/Workspace-Alur-Proses-Plan.md): one Persiapan per Unit
-- (no process), Working is the process goods are in, and the input gram carried to the last process.

ALTER TYPE "PrdTransferKind" ADD VALUE 'Start';

ALTER TABLE "prd_balance" ADD COLUMN "entry_grams_balance" DECIMAL(18,6) NOT NULL DEFAULT 0;
ALTER TABLE "prd_ledger" ADD COLUMN "entry_grams_change" DECIMAL(18,6) NOT NULL DEFAULT 0;

-- Goods already held are moved in place, nothing is deleted:
--   Persiapan of a Unit's first process  → the Unit's Persiapan (no process);
--   Persiapan of a later process         → that process (Working): results waiting for the next process;
--   Sedang Dikerjakan (Pengerjaan)       → stays Working.
-- Goods in a process carry their gram as their input gram, written on the bucket's last ledger row too,
-- so the bucket still equals its rows.
UPDATE "prd_balance" b SET "stage" = 'Working'
  FROM "connect_ref_unit_step" s
 WHERE b."unit_step_id" = s."id" AND b."stage" = 'Preparation'
   AND EXISTS (SELECT 1 FROM "connect_ref_unit_step" e WHERE e."unit_id" = s."unit_id" AND e."seq" < s."seq");

UPDATE "prd_balance" SET "unit_step_id" = NULL WHERE "stage" = 'Preparation';

UPDATE "prd_balance" b SET "entry_grams_balance" =
  CASE WHEN u."uom_label" = 'GR' THEN b."qty_balance" ELSE b."qty_balance" * COALESCE(i."grams", 0) END
  FROM "connect_ref_uom" u, "prd_balance" bb LEFT JOIN "prd_tracking_info" i ON i."tracking_id" = bb."tracking_id"
 WHERE bb."id" = b."id" AND u."id" = b."uom_id" AND b."stage" = 'Working' AND b."qty_balance" > 0;

UPDATE "prd_ledger" l SET "entry_grams_change" = b."entry_grams_balance"
  FROM "prd_balance" b
 WHERE b."entry_grams_balance" <> 0
   AND l."id" = (SELECT max(x."id") FROM "prd_ledger" x WHERE x."bucket_id" = b."id");
