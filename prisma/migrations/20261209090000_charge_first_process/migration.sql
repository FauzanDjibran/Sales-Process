-- P370: the Unit rate is charged at the first process on the gram it takes in, so no input gram is carried.
ALTER TABLE "prd_balance" DROP COLUMN "entry_grams_balance";
ALTER TABLE "prd_ledger" DROP COLUMN "entry_grams_change";
