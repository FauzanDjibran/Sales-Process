-- P411: a signature slot holds a name only, and its city is the company's.
DELETE FROM "sys_setting"
WHERE "setting_key" IN (
  'print_city',
  'sign_ar_advance_issuer_title',
  'sign_permit_advance_issuer_title',
  'sign_ar_invoice_issuer_title',
  'sign_permit_invoice_issuer_title'
);

-- P411: the branch a bill prints beside the bank; required on the form for a Bank.
ALTER TABLE "m_cash_bank" ADD COLUMN "bank_branch" TEXT;
