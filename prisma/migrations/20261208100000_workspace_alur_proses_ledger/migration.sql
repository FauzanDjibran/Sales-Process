-- The buckets moved in place by 20261208090000_workspace_alur_proses keep their identity
-- on every one of their ledger rows: the stage and the process follow the bucket.
UPDATE "prd_ledger" l SET "stage" = b."stage", "unit_step_id" = b."unit_step_id"
  FROM "prd_balance" b
 WHERE b."id" = l."bucket_id"
   AND (l."stage" <> b."stage" OR l."unit_step_id" IS DISTINCT FROM b."unit_step_id");
