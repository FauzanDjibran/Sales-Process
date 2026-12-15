-- A Purchase Order plans its Uang Muka Pembelian; Setujui turns each plan row into a Draft bill (P388).
CREATE TABLE "pur_order_advance_plan" (
    "id" SERIAL NOT NULL,
    "order_id" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "amount_type" "AdvanceAmountType" NOT NULL,
    "amount_value" DECIMAL(18,4) NOT NULL,
    "planned_date" DATE NOT NULL,
    "due_days" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "note" TEXT,
    "advance_id" INTEGER,

    CONSTRAINT "pur_order_advance_plan_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pur_order_advance_plan_value" CHECK ("amount_value" > 0),
    CONSTRAINT "pur_order_advance_plan_due" CHECK ("due_days" >= 0)
);

CREATE UNIQUE INDEX "pur_order_advance_plan_order_id_seq_key" ON "pur_order_advance_plan"("order_id", "seq");

ALTER TABLE "pur_order_advance_plan" ADD CONSTRAINT "pur_order_advance_plan_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "pur_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
