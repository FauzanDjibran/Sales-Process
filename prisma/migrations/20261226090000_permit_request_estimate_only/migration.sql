-- P397 step 2: the Pengajuan Perizinan holds the estimate only, Open → Ditutup.
-- Its realisation moved to the Realisasi Perizinan (step 1); cost_paid_amount
-- goes at step 4. Refuses a database still holding a realised Pengajuan.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "sal_permit_request" WHERE "status" IN ('Realized', 'Done') OR "realization_date" IS NOT NULL) THEN
    RAISE EXCEPTION 'Masih ada Pengajuan Perizinan yang direalisasi di dokumennya sendiri: reset dulu (P397, QRZ6).';
  END IF;
END $$;

-- AlterEnum
BEGIN;
CREATE TYPE "PermitRequestStatus_new" AS ENUM ('Draft', 'Submitted', 'Open', 'Cancelled', 'Rejected', 'Closed');
ALTER TABLE "public"."sal_permit_request" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "sal_permit_request" ALTER COLUMN "status" TYPE "PermitRequestStatus_new" USING ("status"::text::"PermitRequestStatus_new");
ALTER TYPE "PermitRequestStatus" RENAME TO "PermitRequestStatus_old";
ALTER TYPE "PermitRequestStatus_new" RENAME TO "PermitRequestStatus";
DROP TYPE "public"."PermitRequestStatus_old";
ALTER TABLE "sal_permit_request" ALTER COLUMN "status" SET DEFAULT 'Draft';
COMMIT;

-- DropIndex
DROP INDEX "sal_permit_request_realization_no_key";

-- AlterTable
ALTER TABLE "sal_permit_request" DROP COLUMN "realization_date",
DROP COLUMN "realization_no",
DROP COLUMN "realization_note",
DROP COLUMN "realized_amount",
DROP COLUMN "realized_dpp",
DROP COLUMN "realized_dpp_other",
DROP COLUMN "realized_ppn",
DROP COLUMN "realized_total";

-- AlterTable
ALTER TABLE "sal_permit_request_line" DROP COLUMN "is_added",
DROP COLUMN "realized_price";


DELETE FROM "sys_role_permission" WHERE "permission_id" IN (SELECT "id" FROM "sys_permission" WHERE "permission_code" = 'PERMIT_REQUEST_REALIZE');
DELETE FROM "sys_permission" WHERE "permission_code" = 'PERMIT_REQUEST_REALIZE';
