-- P397 step 4: Biaya Perizinan pays a Realisasi Perizinan without a partner, and
-- what it paid is kept on the Realisasi. The Pengajuan no longer holds a cost.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "sal_permit_request" WHERE "cost_paid_amount" <> 0)
     OR EXISTS (SELECT 1 FROM "fin_cash_bank_tx_line" l JOIN "sys_doc_type" d ON d."id" = l."doc_type_id" WHERE d."doc_table" = 'sal_permit_request') THEN
    RAISE EXCEPTION 'Masih ada Biaya Perizinan atas Pengajuan Perizinan: reset dulu (P397, QRZ6).';
  END IF;
END $$;

-- AlterTable
ALTER TABLE "sal_permit_request" DROP COLUMN "cost_paid_amount";

-- What posted payments paid never goes below nothing nor above the DPP (P132).
ALTER TABLE "sal_permit_realization" ADD CONSTRAINT "sal_permit_realization_cost_paid_check"
  CHECK ("cost_paid_amount" >= 0 AND "cost_paid_amount" <= "dpp_amount");
