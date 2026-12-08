-- The claimed No. Stok is withdrawn (RP10): the lot is decided only at receipt.
ALTER TABLE "sal_return_line" DROP COLUMN "claimed_tracking_no";
