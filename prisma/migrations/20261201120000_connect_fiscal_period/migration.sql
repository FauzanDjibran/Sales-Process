-- Produksi reads its copies only (P341 step 6): the fiscal periods it may post in, and the unique keys
-- the master copies need to be read as their sources are.
CREATE UNIQUE INDEX "connect_prd_bom_component_bom_id_item_id_key" ON "connect_prd_bom_component"("bom_id", "item_id");
CREATE UNIQUE INDEX "connect_prd_rate_version_line_version_id_unit_id_key" ON "connect_prd_rate_version_line"("version_id", "unit_id");
CREATE UNIQUE INDEX "connect_prd_routing_step_routing_id_seq_key" ON "connect_prd_routing_step"("routing_id", "seq");
CREATE UNIQUE INDEX "connect_prd_routing_step_routing_id_unit_id_key" ON "connect_prd_routing_step"("routing_id", "unit_id");
CREATE UNIQUE INDEX "connect_ref_unit_step_unit_id_seq_key" ON "connect_ref_unit_step"("unit_id", "seq");
CREATE UNIQUE INDEX "connect_ref_unit_step_unit_id_process_key" ON "connect_ref_unit_step"("unit_id", "process");

CREATE TABLE "connect_acc_fiscal_period" (
  "id" INTEGER NOT NULL,
  "fiscal_year_id" INTEGER NOT NULL,
  "period_name" TEXT NOT NULL,
  "start_date" DATE NOT NULL,
  "end_date" DATE NOT NULL,
  "status" "FiscalPeriodStatus" NOT NULL,
  "year_open" BOOLEAN NOT NULL,
  "production_costed_at" TIMESTAMPTZ(6),
  CONSTRAINT "connect_acc_fiscal_period_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "connect_acc_fiscal_period_start_date_end_date_idx" ON "connect_acc_fiscal_period"("start_date", "end_date");
INSERT INTO "connect_acc_fiscal_period"
SELECT p."id", p."fiscal_year_id", p."period_name", p."start_date", p."end_date", p."status", y."status" = 'Open', p."production_costed_at"
FROM "acc_fiscal_period" p JOIN "acc_fiscal_year" y ON y."id" = p."fiscal_year_id";

CREATE FUNCTION "connect_acc_fiscal_period_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_acc_fiscal_period" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_acc_fiscal_period"
  SELECT NEW."id", NEW."fiscal_year_id", NEW."period_name", NEW."start_date", NEW."end_date", NEW."status", y."status" = 'Open', NEW."production_costed_at"
  FROM "acc_fiscal_year" y WHERE y."id" = NEW."fiscal_year_id"
  ON CONFLICT ("id") DO UPDATE SET "fiscal_year_id" = EXCLUDED."fiscal_year_id", "period_name" = EXCLUDED."period_name", "start_date" = EXCLUDED."start_date",
    "end_date" = EXCLUDED."end_date", "status" = EXCLUDED."status", "year_open" = EXCLUDED."year_open", "production_costed_at" = EXCLUDED."production_costed_at";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_acc_fiscal_period_sync" AFTER INSERT OR UPDATE OR DELETE ON "acc_fiscal_period" FOR EACH ROW EXECUTE FUNCTION "connect_acc_fiscal_period_sync"();

CREATE FUNCTION "connect_acc_fiscal_year_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "connect_acc_fiscal_period" SET "year_open" = (NEW."status" = 'Open') WHERE "fiscal_year_id" = NEW."id";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_acc_fiscal_year_sync" AFTER UPDATE OF "status" ON "acc_fiscal_year" FOR EACH ROW EXECUTE FUNCTION "connect_acc_fiscal_year_sync"();
