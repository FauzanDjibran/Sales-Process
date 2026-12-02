-- A Bank names its bank, account number and holder, printed where a bill says
-- where to pay (P363). The banks are system data, seeded (prisma/seed.ts).
CREATE TABLE "sys_bank" (
    "id" SERIAL NOT NULL,
    "bank_code" TEXT NOT NULL,
    "bank_label" TEXT NOT NULL,
    "bank_name" TEXT NOT NULL,
    "status" "ActiveStatus" NOT NULL DEFAULT 'Active',
    "created_by" INTEGER NOT NULL,
    "updated_by" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sys_bank_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sys_bank_bank_code_key" ON "sys_bank"("bank_code");
CREATE UNIQUE INDEX "sys_bank_bank_label_key" ON "sys_bank"("bank_label");

ALTER TABLE "m_cash_bank" ADD COLUMN "bank_id" INTEGER,
ADD COLUMN "bank_account_no" TEXT,
ADD COLUMN "bank_account_holder" TEXT;

ALTER TABLE "m_cash_bank" ADD CONSTRAINT "m_cash_bank_bank_id_fkey" FOREIGN KEY ("bank_id") REFERENCES "sys_bank"("id") ON DELETE SET NULL ON UPDATE CASCADE;
