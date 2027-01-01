-- PPIC's words on how an order went (P437, step 3). What was sent is read from its Transfer Line.
ALTER TABLE "prd_spread_order" ADD COLUMN "analysis" TEXT, ADD COLUMN "solution" TEXT;
