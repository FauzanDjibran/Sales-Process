-- P371: the Pengerjaan document is Cabut, of two types. Single keeps a karyawan per line;
-- Team names its karyawan in prd_work_employee and its lines name none.
CREATE TYPE "PrdWorkType" AS ENUM ('Single', 'Team');

ALTER TABLE "prd_work" ADD COLUMN "work_type" "PrdWorkType" NOT NULL DEFAULT 'Single';

ALTER TABLE "prd_work_line" ALTER COLUMN "employee_id" DROP NOT NULL;

CREATE TABLE "prd_work_employee" (
    "id" SERIAL NOT NULL,
    "work_id" INTEGER NOT NULL,
    "employee_id" INTEGER NOT NULL,
    CONSTRAINT "prd_work_employee_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "prd_work_employee_work_id_employee_id_key" ON "prd_work_employee"("work_id", "employee_id");
ALTER TABLE "prd_work_employee" ADD CONSTRAINT "prd_work_employee_work_id_fkey" FOREIGN KEY ("work_id") REFERENCES "prd_work"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "prd_work_employee" ADD CONSTRAINT "prd_work_employee_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "m_employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Words on screen follow the catalogue and the seed; the document type is renamed here too.
UPDATE "sys_doc_type" SET "doc_label" = 'Cabut', "doc_name" = 'Cabut' WHERE "doc_table" = 'prd_work';
