-- Packing replaces the Kotak (P375, Moulding-Packing-Plan.md step C1): a finished good and
-- the inputs it was made from, per line. No BoM, piece, CAIQ or recommendation. Kotak
-- documents cannot be carried: the production data of development is reset first.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "prd_box") THEN
    RAISE EXCEPTION 'prd_box masih berisi data: jalankan db:reset-production -- --apply dulu (P375).';
  END IF;
END $$;

-- Assembly is Packing, on screen and in code (PK1).
ALTER TYPE "PrdStepProcess" RENAME VALUE 'Assembly' TO 'Packing';

-- The Kotak and the BoM Packing go, with their Produksi copies and the triggers writing them (PK8).
DROP TABLE "prd_box_piece";
DROP TABLE "prd_box_component";
DROP TABLE "prd_box";
DROP TRIGGER IF EXISTS "connect_prd_bom_component_sync" ON "prd_bom_component";
DROP TRIGGER IF EXISTS "connect_prd_bom_sync" ON "prd_bom";
DROP FUNCTION IF EXISTS "connect_prd_bom_component_sync"();
DROP FUNCTION IF EXISTS "connect_prd_bom_sync"();
DROP TABLE "connect_prd_bom_component";
DROP TABLE "connect_prd_bom";
DROP TABLE "prd_bom_component";
DROP TABLE "prd_bom";
DELETE FROM "audit_log" WHERE "entity_key" IN ('prd_box', 'prd_bom');

-- CreateTable
CREATE TABLE "prd_packing" (
    "id" SERIAL NOT NULL,
    "packing_no" TEXT NOT NULL,
    "packing_date" DATE NOT NULL,
    "unit_id" INTEGER NOT NULL,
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

    CONSTRAINT "prd_packing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_packing_line" (
    "id" SERIAL NOT NULL,
    "packing_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "base_qty" DECIMAL(18,6) NOT NULL,
    "grams" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "is_bjl" BOOLEAN NOT NULL DEFAULT false,
    "partai_id" INTEGER,
    "tracking_id" INTEGER,
    "tracking_no" TEXT,
    "base_cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "to_bucket_id" INTEGER,

    CONSTRAINT "prd_packing_line_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "prd_packing_line_qty_positive" CHECK ("base_qty" > 0)
);

-- CreateTable
CREATE TABLE "prd_packing_input" (
    "id" SERIAL NOT NULL,
    "packing_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "job_id" INTEGER,
    "bucket_id" INTEGER NOT NULL,
    "base_qty" DECIMAL(18,6) NOT NULL,
    "grams" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "base_cost_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "base_process_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "prd_packing_input_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "prd_aux_use" ADD COLUMN "packing_id" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "prd_packing_packing_no_key" ON "prd_packing"("packing_no");
CREATE INDEX "prd_packing_unit_id_idx" ON "prd_packing"("unit_id");
CREATE UNIQUE INDEX "prd_packing_line_packing_id_line_no_key" ON "prd_packing_line"("packing_id", "line_no");
CREATE INDEX "prd_packing_line_item_id_idx" ON "prd_packing_line"("item_id");
CREATE UNIQUE INDEX "prd_packing_input_packing_id_line_no_seq_key" ON "prd_packing_input"("packing_id", "line_no", "seq");
CREATE INDEX "prd_packing_input_bucket_id_idx" ON "prd_packing_input"("bucket_id");
CREATE INDEX "prd_aux_use_packing_id_idx" ON "prd_aux_use"("packing_id");

-- AddForeignKey
ALTER TABLE "prd_packing" ADD CONSTRAINT "prd_packing_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_packing_line" ADD CONSTRAINT "prd_packing_line_packing_id_fkey" FOREIGN KEY ("packing_id") REFERENCES "prd_packing"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "prd_packing_line" ADD CONSTRAINT "prd_packing_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_packing_line" ADD CONSTRAINT "prd_packing_line_partai_id_fkey" FOREIGN KEY ("partai_id") REFERENCES "prd_partai"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "prd_packing_input" ADD CONSTRAINT "prd_packing_input_packing_id_fkey" FOREIGN KEY ("packing_id") REFERENCES "prd_packing"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "prd_aux_use" ADD CONSTRAINT "prd_aux_use_packing_id_fkey" FOREIGN KEY ("packing_id") REFERENCES "prd_packing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Bahan penolong belongs to exactly one document.
ALTER TABLE "prd_aux_use" DROP CONSTRAINT "prd_aux_use_one_document";
ALTER TABLE "prd_aux_use" ADD CONSTRAINT "prd_aux_use_one_document" CHECK (num_nonnulls("grading_id", "assign_id", "mixing_id", "packing_id") = 1);

-- The document type keeps its row and code; it now names the Packing.
UPDATE "sys_doc_type" SET "doc_table" = 'prd_packing', "doc_label" = 'Packing', "doc_name" = 'Packing' WHERE "doc_table" = 'prd_box';

-- Permissions: Packing granted to whoever held the Kotak's; the BoM and Kotak ones go.
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "description", "updated_at") VALUES
  ('PRODUCTION_PACKING_VIEW', 'Lihat Packing', 'production', 'Termasuk yang masih Draft dan yang dibatalkan.', now()),
  ('PRODUCTION_PACKING_CREATE', 'Buat Packing', 'production', NULL, now()),
  ('PRODUCTION_PACKING_EDIT', 'Ubah Packing', 'production', 'Hanya selama masih Draft.', now()),
  ('PRODUCTION_PACKING_POST', 'Posting Packing', 'production', 'Tiap baris menjadi satu No. Stok barang jadi dari inputnya, dan biaya unit dibebankan.', now()),
  ('PRODUCTION_PACKING_CANCEL', 'Batalkan Packing', 'production', 'Hanya Draft, dengan alasan.', now())
ON CONFLICT ("permission_code") DO NOTHING;

INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", m."id"
FROM "sys_role_permission" rp
JOIN "sys_permission" p ON p."id" = rp."permission_id"
JOIN (VALUES
  ('PRODUCTION_BOX_VIEW', 'PRODUCTION_PACKING_VIEW'),
  ('PRODUCTION_BOX_POST', 'PRODUCTION_PACKING_CREATE'),
  ('PRODUCTION_BOX_POST', 'PRODUCTION_PACKING_EDIT'),
  ('PRODUCTION_BOX_POST', 'PRODUCTION_PACKING_POST'),
  ('PRODUCTION_BOX_POST', 'PRODUCTION_PACKING_CANCEL')
) AS g("held", "granted") ON g."held" = p."permission_code"
JOIN "sys_permission" m ON m."permission_code" = g."granted"
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

DELETE FROM "sys_role_permission" WHERE "permission_id" IN (
  SELECT "id" FROM "sys_permission" WHERE "permission_code" LIKE 'BOM_PACKING_%' OR "permission_code" LIKE 'PRODUCTION_BOX_%' OR "permission_code" = 'PRD_BOM_VIEW'
);
DELETE FROM "sys_permission" WHERE "permission_code" LIKE 'BOM_PACKING_%' OR "permission_code" LIKE 'PRODUCTION_BOX_%' OR "permission_code" = 'PRD_BOM_VIEW';
