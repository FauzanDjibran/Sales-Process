-- One No. Stok register in two copies (P341 step 2b): log_stock_tracking (ERP) and prd_tracking
-- (Produksi) hold every No. Stok under the same id. The ERP numbers its own below 1.000.000.000,
-- Produksi its own from it; each side writes its own rows and a trigger copies them to the other in
-- the same transaction. A copy names its document by number only.
ALTER TABLE "log_stock_tracking" ALTER COLUMN "source_doc_type_id" DROP NOT NULL, ALTER COLUMN "source_doc_id" DROP NOT NULL;

-- What either side has that the other lacks.
INSERT INTO "prd_tracking" ("id", "tracking_no", "item_id", "expiry_date", "tracking_date", "source_no", "created_by", "created_at")
SELECT t."id", t."tracking_no", t."item_id", t."expiry_date", t."tracking_date", t."source_no", t."created_by", t."created_at"
FROM "log_stock_tracking" t WHERE NOT EXISTS (SELECT 1 FROM "prd_tracking" p WHERE p."id" = t."id");
-- A number production made was also written to the ERP's register by the Stock Receipt that took it in,
-- under an id of its own: that row takes production's id, so the number has one id everywhere.
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT p."id" AS pid, t."id" AS tid FROM "prd_tracking" p JOIN "log_stock_tracking" t ON t."tracking_no" = p."tracking_no" AND t."id" <> p."id" WHERE p."id" >= 1000000000 LOOP
    INSERT INTO "log_stock_tracking" ("id", "tracking_no", "tracking_date", "item_id", "source_doc_type_id", "source_doc_id", "source_no", "source_partner_id", "expiry_date", "created_by", "updated_by", "created_at", "updated_at")
    SELECT r.pid, "tracking_no" || '#', "tracking_date", "item_id", "source_doc_type_id", "source_doc_id", "source_no", "source_partner_id", "expiry_date", "created_by", "updated_by", "created_at", "updated_at" FROM "log_stock_tracking" WHERE "id" = r.tid;
    UPDATE "log_stock_ledger" SET "tracking_id" = r.pid WHERE "tracking_id" = r.tid;
    UPDATE "log_stock_balance" SET "tracking_id" = r.pid WHERE "tracking_id" = r.tid;
    UPDATE "log_stock_receipt_tracking" SET "tracking_id" = r.pid WHERE "tracking_id" = r.tid;
    UPDATE "log_delivery_note_tracking" SET "tracking_id" = r.pid WHERE "tracking_id" = r.tid;
    UPDATE "log_stock_issue_tracking" SET "tracking_id" = r.pid WHERE "tracking_id" = r.tid;
    UPDATE "log_stock_transfer_tracking" SET "tracking_id" = r.pid WHERE "tracking_id" = r.tid;
    UPDATE "log_stock_transfer_receipt_tracking" SET "tracking_id" = r.pid WHERE "tracking_id" = r.tid;
    UPDATE "log_stock_adjustment_line" SET "tracking_id" = r.pid WHERE "tracking_id" = r.tid;
    UPDATE "log_receipt_note_tracking" SET "tracking_id" = r.pid WHERE "tracking_id" = r.tid;
    DELETE FROM "log_stock_tracking" WHERE "id" = r.tid;
    UPDATE "log_stock_tracking" SET "tracking_no" = left("tracking_no", -1) WHERE "id" = r.pid;
  END LOOP;
END $$;
INSERT INTO "log_stock_tracking" ("id", "tracking_no", "tracking_date", "item_id", "source_no", "expiry_date", "created_by", "created_at", "updated_at")
SELECT p."id", p."tracking_no", p."tracking_date", p."item_id", p."source_no", p."expiry_date", p."created_by", p."created_at", p."created_at"
FROM "prd_tracking" p WHERE NOT EXISTS (SELECT 1 FROM "log_stock_tracking" t WHERE t."id" = p."id");

-- Each side copies its own rows to the other; a copy is never copied back. A removal follows when
-- nothing on the other side still names the row.
CREATE FUNCTION "log_stock_tracking_to_prd"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."id" < 1000000000 THEN
      BEGIN DELETE FROM "prd_tracking" WHERE "id" = OLD."id"; EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN NULL; END;
    END IF;
    RETURN OLD;
  END IF;
  IF NEW."id" < 1000000000 THEN
    INSERT INTO "prd_tracking" ("id", "tracking_no", "item_id", "expiry_date", "tracking_date", "source_no", "created_by", "created_at")
    VALUES (NEW."id", NEW."tracking_no", NEW."item_id", NEW."expiry_date", NEW."tracking_date", NEW."source_no", NEW."created_by", NEW."created_at")
    ON CONFLICT ("id") DO UPDATE SET "tracking_no" = EXCLUDED."tracking_no", "item_id" = EXCLUDED."item_id", "expiry_date" = EXCLUDED."expiry_date";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "log_stock_tracking_to_prd" AFTER INSERT OR UPDATE OR DELETE ON "log_stock_tracking" FOR EACH ROW EXECUTE FUNCTION "log_stock_tracking_to_prd"();

CREATE FUNCTION "prd_tracking_to_log"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."id" >= 1000000000 THEN
      BEGIN DELETE FROM "log_stock_tracking" WHERE "id" = OLD."id"; EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN NULL; END;
    END IF;
    RETURN OLD;
  END IF;
  IF NEW."id" >= 1000000000 THEN
    INSERT INTO "log_stock_tracking" ("id", "tracking_no", "tracking_date", "item_id", "source_no", "expiry_date", "created_by", "created_at", "updated_at")
    VALUES (NEW."id", NEW."tracking_no", NEW."tracking_date", NEW."item_id", NEW."source_no", NEW."expiry_date", NEW."created_by", NEW."created_at", NEW."created_at")
    ON CONFLICT ("id") DO UPDATE SET "tracking_no" = EXCLUDED."tracking_no", "item_id" = EXCLUDED."item_id", "expiry_date" = EXCLUDED."expiry_date";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "prd_tracking_to_log" AFTER INSERT OR UPDATE OR DELETE ON "prd_tracking" FOR EACH ROW EXECUTE FUNCTION "prd_tracking_to_log"();

ALTER TABLE "log_stock_tracking" DROP CONSTRAINT "log_stock_tracking_source_doc_type_id_fkey";
ALTER TABLE "log_stock_tracking" ADD CONSTRAINT "log_stock_tracking_source_doc_type_id_fkey" FOREIGN KEY ("source_doc_type_id") REFERENCES "sys_doc_type"("id") ON DELETE SET NULL ON UPDATE CASCADE;
