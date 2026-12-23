-- The Pengajuan Pengiriman Kembali is gone (P413 SR42): a Delivery Note return_redelivery now
-- draws on a Keputusan Retur (Sales-Return-Decision-Plan.md step 18).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "sal_return_redelivery")
     OR EXISTS (SELECT 1 FROM "log_delivery_note" n JOIN "sys_doc_type" t ON t."id" = n."source_doc_type_id" WHERE t."doc_table" = 'sal_return_redelivery') THEN
    RAISE EXCEPTION 'This database still holds a Pengajuan Pengiriman Kembali or a Delivery Note made from one: decide what becomes of it first';
  END IF;
END $$;

DROP TABLE "sal_return_redelivery_line";
DROP TABLE "sal_return_redelivery";
DROP TYPE "RedeliveryStatus";

DELETE FROM "sys_role_permission" WHERE "permission_id" IN (SELECT "id" FROM "sys_permission" WHERE "permission_code" LIKE 'SALES\_REDELIVERY\_%');
DELETE FROM "sys_permission" WHERE "permission_code" LIKE 'SALES\_REDELIVERY\_%';

-- A document type's code follows its place in the seed's list, so what came after moves up.
DO $$
DECLARE freed TEXT;
BEGIN
  DELETE FROM "sys_doc_type" WHERE "doc_table" = 'sal_return_redelivery' RETURNING "doc_code" INTO freed;
  IF freed IS NOT NULL THEN
    UPDATE "sys_doc_type" SET "doc_code" = freed WHERE "doc_table" = 'sal_return_decision';
  END IF;
END $$;
