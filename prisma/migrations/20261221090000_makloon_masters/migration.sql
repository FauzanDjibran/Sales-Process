-- Makloon masters (P390): Kelompok HPP Makloon, Jenis Biaya Makloon, and the Item's Barang Jadi Makloon mark.
-- AlterTable
ALTER TABLE "m_item" ADD COLUMN     "is_makloon_fg" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mkl_hpp_group_id" INTEGER;

-- CreateTable
CREATE TABLE "mkl_hpp_group" (
    "id" SERIAL NOT NULL,
    "hpp_group_code" TEXT NOT NULL,
    "hpp_group_label" TEXT NOT NULL,
    "hpp_group_name" TEXT NOT NULL,
    "uom_id" INTEGER NOT NULL,
    "wip_account_id" INTEGER NOT NULL,
    "hpp_account_id" INTEGER NOT NULL,
    "note" TEXT,
    "status" "ActiveStatus" NOT NULL DEFAULT 'Active',
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mkl_hpp_group_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mkl_cost_type" (
    "id" SERIAL NOT NULL,
    "cost_type_code" TEXT NOT NULL,
    "cost_type_label" TEXT NOT NULL,
    "cost_type_name" TEXT NOT NULL,
    "expense_account_id" INTEGER NOT NULL,
    "note" TEXT,
    "status" "ActiveStatus" NOT NULL DEFAULT 'Active',
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mkl_cost_type_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mkl_hpp_group_hpp_group_code_key" ON "mkl_hpp_group"("hpp_group_code");

-- CreateIndex
CREATE INDEX "mkl_hpp_group_wip_account_id_idx" ON "mkl_hpp_group"("wip_account_id");

-- CreateIndex
CREATE INDEX "mkl_hpp_group_hpp_account_id_idx" ON "mkl_hpp_group"("hpp_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "mkl_cost_type_cost_type_code_key" ON "mkl_cost_type"("cost_type_code");

-- CreateIndex
CREATE INDEX "mkl_cost_type_expense_account_id_idx" ON "mkl_cost_type"("expense_account_id");

-- AddForeignKey
ALTER TABLE "m_item" ADD CONSTRAINT "m_item_mkl_hpp_group_id_fkey" FOREIGN KEY ("mkl_hpp_group_id") REFERENCES "mkl_hpp_group"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_hpp_group" ADD CONSTRAINT "mkl_hpp_group_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "ref_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_hpp_group" ADD CONSTRAINT "mkl_hpp_group_wip_account_id_fkey" FOREIGN KEY ("wip_account_id") REFERENCES "acc_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_hpp_group" ADD CONSTRAINT "mkl_hpp_group_hpp_account_id_fkey" FOREIGN KEY ("hpp_account_id") REFERENCES "acc_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mkl_cost_type" ADD CONSTRAINT "mkl_cost_type_expense_account_id_fkey" FOREIGN KEY ("expense_account_id") REFERENCES "acc_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A Kelompok HPP is named exactly when the Item is a Barang Jadi Makloon (M15).
ALTER TABLE "m_item" ADD CONSTRAINT "m_item_makloon_group" CHECK ("is_makloon_fg" = ("mkl_hpp_group_id" IS NOT NULL));

-- The Makloon module is the Administrator's until a role is given it (P313).
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "updated_at") VALUES
  ('MENU_MAKLOON_ACCESS', 'Akses menu Makloon', 'makloon', now()),
  ('MAKLOON_HPP_GROUP_VIEW', 'Lihat Kelompok HPP Makloon', 'makloon', now()),
  ('MAKLOON_HPP_GROUP_CREATE', 'Tambah Kelompok HPP Makloon', 'makloon', now()),
  ('MAKLOON_HPP_GROUP_EDIT', 'Ubah Kelompok HPP Makloon', 'makloon', now()),
  ('MAKLOON_HPP_GROUP_ACTIVATE', 'Aktifkan Kelompok HPP Makloon', 'makloon', now()),
  ('MAKLOON_HPP_GROUP_DEACTIVATE', 'Nonaktifkan Kelompok HPP Makloon', 'makloon', now()),
  ('MAKLOON_COST_TYPE_VIEW', 'Lihat Jenis Biaya Makloon', 'makloon', now()),
  ('MAKLOON_COST_TYPE_CREATE', 'Tambah Jenis Biaya Makloon', 'makloon', now()),
  ('MAKLOON_COST_TYPE_EDIT', 'Ubah Jenis Biaya Makloon', 'makloon', now()),
  ('MAKLOON_COST_TYPE_ACTIVATE', 'Aktifkan Jenis Biaya Makloon', 'makloon', now()),
  ('MAKLOON_COST_TYPE_DEACTIVATE', 'Nonaktifkan Jenis Biaya Makloon', 'makloon', now())
ON CONFLICT ("permission_code") DO NOTHING;
INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT r."id", p."id" FROM "sys_role" r CROSS JOIN "sys_permission" p
WHERE r."is_system" AND r."role_label" = 'ADMIN' AND (p."permission_code" LIKE 'MAKLOON_%' OR p."permission_code" = 'MENU_MAKLOON_ACCESS')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
