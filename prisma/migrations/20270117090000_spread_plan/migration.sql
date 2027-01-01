-- Planning Penyebaran (P437): PPIC's form for one period, its orders per day and Line, and their boxes.
-- CreateEnum
CREATE TYPE "PrdSpreadPlanStatus" AS ENUM ('Draft', 'Released', 'Cancelled');

-- CreateTable
CREATE TABLE "prd_spread_plan" (
    "id" SERIAL NOT NULL,
    "plan_no" TEXT NOT NULL,
    "date_from" DATE NOT NULL,
    "date_to" DATE NOT NULL,
    "from_unit_id" INTEGER NOT NULL,
    "status" "PrdSpreadPlanStatus" NOT NULL DEFAULT 'Draft',
    "status_reason" TEXT,
    "note" TEXT,
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prd_spread_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_spread_order" (
    "id" SERIAL NOT NULL,
    "spread_plan_id" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "order_date" DATE NOT NULL,
    "to_line_id" INTEGER NOT NULL,
    "closed_at" TIMESTAMPTZ(6),
    "closed_by" INTEGER,
    "status_reason" TEXT,

    CONSTRAINT "prd_spread_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prd_spread_box" (
    "id" SERIAL NOT NULL,
    "spread_order_id" INTEGER NOT NULL,
    "box_no" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "base_qty" DECIMAL(18,6) NOT NULL,

    CONSTRAINT "prd_spread_box_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "prd_spread_plan_plan_no_key" ON "prd_spread_plan"("plan_no");

-- CreateIndex
CREATE INDEX "prd_spread_plan_from_unit_id_status_idx" ON "prd_spread_plan"("from_unit_id", "status");

-- CreateIndex
CREATE INDEX "prd_spread_order_order_date_idx" ON "prd_spread_order"("order_date");

-- CreateIndex
CREATE UNIQUE INDEX "prd_spread_order_spread_plan_id_seq_key" ON "prd_spread_order"("spread_plan_id", "seq");

-- CreateIndex
CREATE INDEX "prd_spread_box_item_id_idx" ON "prd_spread_box"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "prd_spread_box_spread_order_id_box_no_key" ON "prd_spread_box"("spread_order_id", "box_no");

-- AddForeignKey
ALTER TABLE "prd_spread_plan" ADD CONSTRAINT "prd_spread_plan_from_unit_id_fkey" FOREIGN KEY ("from_unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_spread_order" ADD CONSTRAINT "prd_spread_order_spread_plan_id_fkey" FOREIGN KEY ("spread_plan_id") REFERENCES "prd_spread_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_spread_order" ADD CONSTRAINT "prd_spread_order_to_line_id_fkey" FOREIGN KEY ("to_line_id") REFERENCES "connect_prd_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_spread_box" ADD CONSTRAINT "prd_spread_box_spread_order_id_fkey" FOREIGN KEY ("spread_order_id") REFERENCES "prd_spread_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prd_spread_box" ADD CONSTRAINT "prd_spread_box_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "prd_spread_plan" ADD CONSTRAINT "prd_spread_plan_period_check" CHECK ("date_to" >= "date_from");
ALTER TABLE "prd_spread_order" ADD CONSTRAINT "prd_spread_order_closed_check" CHECK (("closed_at" IS NULL) = ("closed_by" IS NULL) AND ("closed_at" IS NULL) = ("status_reason" IS NULL));
ALTER TABLE "prd_spread_box" ADD CONSTRAINT "prd_spread_box_qty_check" CHECK ("base_qty" > 0);

-- Seen by whoever sees Transfer Line; made, released and closed by the Administrator until a PPIC role is given it.
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "description", "updated_at") VALUES
  ('SPREAD_PLAN_VIEW', 'Lihat Planning Penyebaran', 'production', 'Perintah PPIC per tanggal dan pemenuhannya.', now()),
  ('SPREAD_PLAN_CREATE', 'Buat Planning Penyebaran', 'production', NULL, now()),
  ('SPREAD_PLAN_EDIT', 'Ubah Planning Penyebaran', 'production', 'Hanya selama masih Draft, termasuk membatalkannya.', now()),
  ('SPREAD_PLAN_RELEASE', 'Rilis Planning Penyebaran', 'production', 'Mengunci perintahnya; juga menambah perintah ke planning yang sudah dirilis.', now()),
  ('SPREAD_PLAN_CLOSE', 'Tutup perintah Penyebaran', 'production', 'Hanya yang belum dikirim, dengan alasan.', now())
ON CONFLICT ("permission_code") DO NOTHING;

INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT r."id", p."id" FROM "sys_role" r CROSS JOIN "sys_permission" p
WHERE r."is_system" AND r."role_label" = 'ADMIN' AND p."permission_code" LIKE 'SPREAD\_PLAN\_%'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT rp."role_id", v."id" FROM "sys_role_permission" rp JOIN "sys_permission" t ON t."id" = rp."permission_id" AND t."permission_code" = 'PRODUCTION_TRANSFER_VIEW'
CROSS JOIN "sys_permission" v WHERE v."permission_code" = 'SPREAD_PLAN_VIEW'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
