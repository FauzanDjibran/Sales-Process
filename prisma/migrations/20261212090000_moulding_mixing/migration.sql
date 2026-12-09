-- Moulding as Mixing then Job Order (P374, Moulding-Packing-Plan.md steps A1, B1).
-- A Job Order line now names its karyawan, so existing Job Orders cannot be carried:
-- the production data of development is reset first (db:reset-production).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "prd_job_order") THEN
    RAISE EXCEPTION 'prd_job_order masih berisi data: jalankan db:reset-production -- --apply dulu (P374).';
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "PrdJobOrderStatus" AS ENUM ('Running', 'Finished');

-- AlterEnum
ALTER TYPE "PrdStepProcess" ADD VALUE 'Mixing';

-- AlterTable
ALTER TABLE "prd_job_order" ADD COLUMN     "status" "PrdJobOrderStatus" NOT NULL DEFAULT 'Running';

-- AlterTable
ALTER TABLE "prd_job_order_line" ADD COLUMN     "employee_id" INTEGER NOT NULL,
ADD COLUMN     "finished_at" TIMESTAMPTZ(6),
ADD COLUMN     "finished_by" INTEGER,
ADD COLUMN     "status" "PrdJobOrderStatus" NOT NULL DEFAULT 'Running';

-- AlterTable
ALTER TABLE "prd_aux_use" ADD COLUMN     "mixing_id" INTEGER;

-- CreateTable
CREATE TABLE "prd_mixing" (
    "id" SERIAL NOT NULL,
    "mixing_no" TEXT NOT NULL,
    "mixing_date" DATE NOT NULL,
    "unit_id" INTEGER NOT NULL,
    "partai_id" INTEGER,
    "status" "PrdDocStatus" NOT NULL DEFAULT 'Draft',
    "grams" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "base_input_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "base_process_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "base_aux_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "base_scrap_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "status_reason" TEXT,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prd_mixing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_mixing_input" (
    "id" SERIAL NOT NULL,
    "mixing_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "job_id" INTEGER,
    "bucket_id" INTEGER NOT NULL,
    "base_qty" DECIMAL(18,6) NOT NULL,
    "grams" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "base_cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "base_process_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "prd_mixing_input_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_mixing_output" (
    "id" SERIAL NOT NULL,
    "mixing_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "base_qty" DECIMAL(18,6) NOT NULL,
    "grams" DECIMAL(18,6) NOT NULL,
    "is_bjl" BOOLEAN NOT NULL DEFAULT false,
    "tracking_id" INTEGER,
    "tracking_no" TEXT,
    "base_cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "to_bucket_id" INTEGER,

    CONSTRAINT "prd_mixing_output_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_mixing_employee" (
    "id" SERIAL NOT NULL,
    "mixing_id" INTEGER NOT NULL,
    "employee_id" INTEGER NOT NULL,

    CONSTRAINT "prd_mixing_employee_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "prd_mixing_mixing_no_key" ON "prd_mixing"("mixing_no");

-- CreateIndex
CREATE INDEX "prd_mixing_unit_id_idx" ON "prd_mixing"("unit_id");

-- CreateIndex
CREATE INDEX "prd_mixing_input_bucket_id_idx" ON "prd_mixing_input"("bucket_id");

-- CreateIndex
CREATE UNIQUE INDEX "prd_mixing_input_mixing_id_line_no_key" ON "prd_mixing_input"("mixing_id", "line_no");

-- CreateIndex
CREATE INDEX "prd_mixing_output_item_id_idx" ON "prd_mixing_output"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "prd_mixing_output_mixing_id_line_no_key" ON "prd_mixing_output"("mixing_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "prd_mixing_employee_mixing_id_employee_id_key" ON "prd_mixing_employee"("mixing_id", "employee_id");

-- CreateIndex
CREATE INDEX "prd_aux_use_mixing_id_idx" ON "prd_aux_use"("mixing_id");

-- AddForeignKey
ALTER TABLE "prd_job_order_line" ADD CONSTRAINT "prd_job_order_line_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "m_employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_mixing" ADD CONSTRAINT "prd_mixing_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_mixing" ADD CONSTRAINT "prd_mixing_partai_id_fkey" FOREIGN KEY ("partai_id") REFERENCES "prd_partai"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_mixing_input" ADD CONSTRAINT "prd_mixing_input_mixing_id_fkey" FOREIGN KEY ("mixing_id") REFERENCES "prd_mixing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_mixing_output" ADD CONSTRAINT "prd_mixing_output_mixing_id_fkey" FOREIGN KEY ("mixing_id") REFERENCES "prd_mixing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_mixing_output" ADD CONSTRAINT "prd_mixing_output_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_mixing_employee" ADD CONSTRAINT "prd_mixing_employee_mixing_id_fkey" FOREIGN KEY ("mixing_id") REFERENCES "prd_mixing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_mixing_employee" ADD CONSTRAINT "prd_mixing_employee_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "m_employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_aux_use" ADD CONSTRAINT "prd_aux_use_mixing_id_fkey" FOREIGN KEY ("mixing_id") REFERENCES "prd_mixing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Bahan penolong belongs to exactly one document: a No. Grading, an Assign or a Mixing.
ALTER TABLE "prd_aux_use" DROP CONSTRAINT "prd_aux_use_one_document";
ALTER TABLE "prd_aux_use" ADD CONSTRAINT "prd_aux_use_one_document" CHECK (num_nonnulls("grading_id", "assign_id", "mixing_id") = 1);

-- A finished line says when and by whom, and only then.
ALTER TABLE "prd_job_order_line" ADD CONSTRAINT "prd_job_order_line_finished" CHECK (("status" = 'Finished') = ("finished_at" IS NOT NULL));

INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "description", "updated_at") VALUES
  ('PRODUCTION_MIXING_VIEW', 'Lihat Mixing', 'production', 'Termasuk yang masih Draft dan yang dibatalkan.', now()),
  ('PRODUCTION_MIXING_CREATE', 'Buat Mixing', 'production', NULL, now()),
  ('PRODUCTION_MIXING_EDIT', 'Ubah Mixing', 'production', 'Hanya selama masih Draft.', now()),
  ('PRODUCTION_MIXING_POST', 'Posting Mixing', 'production', 'Barang satu partai dicampur menjadi No. Stok baru tanpa No. Job, dan biaya unit dibebankan.', now()),
  ('PRODUCTION_MIXING_CANCEL', 'Batalkan Mixing', 'production', 'Hanya Draft, dengan alasan.', now()),
  ('PRODUCTION_JOB_ORDER_FINISH', 'Selesaikan Job Order', 'production', 'Per baris; barang lanjut ke QC Check atau Stand By tanpa mengubah gram atau nilai.', now())
ON CONFLICT ("permission_code") DO NOTHING;

UPDATE "sys_permission" SET "permission_name" = 'Mulai Job Order', "description" = 'Mengambil input tiap baris menjadi No. Stok dan No. Job baru yang Sedang Dikerjakan; satu karyawan per baris.' WHERE "permission_code" = 'PRODUCTION_JOB_ORDER_POST';

-- Whoever could grade may mix; whoever could start a Job Order may finish one.
INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", m."id"
FROM "sys_role_permission" rp
JOIN "sys_permission" p ON p."id" = rp."permission_id"
JOIN "sys_permission" m ON m."permission_code" = CASE p."permission_code"
  WHEN 'PRODUCTION_GRADING_VIEW' THEN 'PRODUCTION_MIXING_VIEW'
  WHEN 'PRODUCTION_GRADING_CREATE' THEN 'PRODUCTION_MIXING_CREATE'
  WHEN 'PRODUCTION_GRADING_EDIT' THEN 'PRODUCTION_MIXING_EDIT'
  WHEN 'PRODUCTION_GRADING_POST' THEN 'PRODUCTION_MIXING_POST'
  WHEN 'PRODUCTION_GRADING_CANCEL' THEN 'PRODUCTION_MIXING_CANCEL'
  WHEN 'PRODUCTION_JOB_ORDER_POST' THEN 'PRODUCTION_JOB_ORDER_FINISH'
END
WHERE p."permission_code" IN ('PRODUCTION_GRADING_VIEW', 'PRODUCTION_GRADING_CREATE', 'PRODUCTION_GRADING_EDIT', 'PRODUCTION_GRADING_POST', 'PRODUCTION_GRADING_CANCEL', 'PRODUCTION_JOB_ORDER_POST')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
