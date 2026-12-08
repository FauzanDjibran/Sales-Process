-- A Sales Return line may name the No. Stok the customer complains about (RP10).
ALTER TABLE "sal_return_line" ADD COLUMN "claimed_tracking_no" TEXT;
