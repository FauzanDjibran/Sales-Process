-- Copies of the ERP masters Produksi works with (P341 step 1). Same id as the source; a trigger on
-- each source writes its copy in the same transaction. Production tables point at the copies.

CREATE TABLE "connect_ref_uom" (
  "id" INTEGER NOT NULL,
  "uom_code" TEXT NOT NULL,
  "uom_label" TEXT NOT NULL,
  "uom_name" TEXT NOT NULL,
  "status" "ActiveStatus" NOT NULL,
  CONSTRAINT "connect_ref_uom_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "connect_ref_uom_uom_code_key" ON "connect_ref_uom"("uom_code");
INSERT INTO "connect_ref_uom" ("id", "uom_code", "uom_label", "uom_name", "status") SELECT "id", "uom_code", "uom_label", "uom_name", "status" FROM "ref_uom";
CREATE TABLE "connect_m_item" (
  "id" INTEGER NOT NULL,
  "item_code" TEXT NOT NULL,
  "item_label" TEXT NOT NULL,
  "item_name" TEXT NOT NULL,
  "item_type" "ItemType" NOT NULL,
  "base_uom_id" INTEGER NOT NULL,
  "track_stock" BOOLEAN NOT NULL,
  "has_expiry" BOOLEAN NOT NULL,
  "is_bjl" BOOLEAN NOT NULL,
  "status" "ActiveStatus" NOT NULL,
  CONSTRAINT "connect_m_item_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "connect_m_item_item_code_key" ON "connect_m_item"("item_code");
CREATE INDEX "connect_m_item_base_uom_id_idx" ON "connect_m_item"("base_uom_id");
INSERT INTO "connect_m_item" ("id", "item_code", "item_label", "item_name", "item_type", "base_uom_id", "track_stock", "has_expiry", "is_bjl", "status") SELECT "id", "item_code", "item_label", "item_name", "item_type", "base_uom_id", "track_stock", "has_expiry", "is_bjl", "status" FROM "m_item";
CREATE TABLE "connect_ref_warehouse" (
  "id" INTEGER NOT NULL,
  "warehouse_code" TEXT NOT NULL,
  "warehouse_label" TEXT NOT NULL,
  "warehouse_name" TEXT NOT NULL,
  "status" "ActiveStatus" NOT NULL,
  CONSTRAINT "connect_ref_warehouse_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "connect_ref_warehouse_warehouse_code_key" ON "connect_ref_warehouse"("warehouse_code");
INSERT INTO "connect_ref_warehouse" ("id", "warehouse_code", "warehouse_label", "warehouse_name", "status") SELECT "id", "warehouse_code", "warehouse_label", "warehouse_name", "status" FROM "ref_warehouse";
CREATE TABLE "connect_ref_workstation" (
  "id" INTEGER NOT NULL,
  "workstation_code" TEXT NOT NULL,
  "workstation_label" TEXT NOT NULL,
  "workstation_name" TEXT NOT NULL,
  "status" "ActiveStatus" NOT NULL,
  CONSTRAINT "connect_ref_workstation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "connect_ref_workstation_workstation_code_key" ON "connect_ref_workstation"("workstation_code");
INSERT INTO "connect_ref_workstation" ("id", "workstation_code", "workstation_label", "workstation_name", "status") SELECT "id", "workstation_code", "workstation_label", "workstation_name", "status" FROM "ref_workstation";
CREATE TABLE "connect_ref_unit" (
  "id" INTEGER NOT NULL,
  "unit_code" TEXT NOT NULL,
  "unit_label" TEXT NOT NULL,
  "unit_name" TEXT NOT NULL,
  "workstation_id" INTEGER,
  "allow_reproses" BOOLEAN NOT NULL,
  "has_qc" BOOLEAN NOT NULL,
  "status" "ActiveStatus" NOT NULL,
  CONSTRAINT "connect_ref_unit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "connect_ref_unit_unit_code_key" ON "connect_ref_unit"("unit_code");
CREATE INDEX "connect_ref_unit_workstation_id_idx" ON "connect_ref_unit"("workstation_id");
INSERT INTO "connect_ref_unit" ("id", "unit_code", "unit_label", "unit_name", "workstation_id", "allow_reproses", "has_qc", "status") SELECT "id", "unit_code", "unit_label", "unit_name", "workstation_id", "allow_reproses", "has_qc", "status" FROM "ref_unit";
CREATE TABLE "connect_ref_unit_step" (
  "id" INTEGER NOT NULL,
  "unit_id" INTEGER NOT NULL,
  "seq" INTEGER NOT NULL,
  "process" "PrdStepProcess" NOT NULL,
  CONSTRAINT "connect_ref_unit_step_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "connect_ref_unit_step_unit_id_idx" ON "connect_ref_unit_step"("unit_id");
INSERT INTO "connect_ref_unit_step" ("id", "unit_id", "seq", "process") SELECT "id", "unit_id", "seq", "process" FROM "ref_unit_step";
CREATE TABLE "connect_prd_line" (
  "id" INTEGER NOT NULL,
  "line_code" TEXT NOT NULL,
  "line_label" TEXT NOT NULL,
  "line_name" TEXT NOT NULL,
  "status" "ActiveStatus" NOT NULL,
  CONSTRAINT "connect_prd_line_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "connect_prd_line_line_code_key" ON "connect_prd_line"("line_code");
INSERT INTO "connect_prd_line" ("id", "line_code", "line_label", "line_name", "status") SELECT "id", "line_code", "line_label", "line_name", "status" FROM "prd_line";
CREATE TABLE "connect_prd_routing" (
  "id" INTEGER NOT NULL,
  "routing_code" TEXT NOT NULL,
  "routing_label" TEXT NOT NULL,
  "routing_name" TEXT NOT NULL,
  "line_id" INTEGER,
  "status" "ActiveStatus" NOT NULL,
  CONSTRAINT "connect_prd_routing_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "connect_prd_routing_routing_code_key" ON "connect_prd_routing"("routing_code");
CREATE INDEX "connect_prd_routing_line_id_idx" ON "connect_prd_routing"("line_id");
INSERT INTO "connect_prd_routing" ("id", "routing_code", "routing_label", "routing_name", "line_id", "status") SELECT "id", "routing_code", "routing_label", "routing_name", "line_id", "status" FROM "prd_routing";
CREATE TABLE "connect_prd_routing_step" (
  "id" INTEGER NOT NULL,
  "routing_id" INTEGER NOT NULL,
  "seq" INTEGER NOT NULL,
  "unit_id" INTEGER NOT NULL,
  "is_checkpoint" BOOLEAN NOT NULL,
  "is_skippable" BOOLEAN NOT NULL,
  CONSTRAINT "connect_prd_routing_step_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "connect_prd_routing_step_routing_id_idx" ON "connect_prd_routing_step"("routing_id");
CREATE INDEX "connect_prd_routing_step_unit_id_idx" ON "connect_prd_routing_step"("unit_id");
INSERT INTO "connect_prd_routing_step" ("id", "routing_id", "seq", "unit_id", "is_checkpoint", "is_skippable") SELECT "id", "routing_id", "seq", "unit_id", "is_checkpoint", "is_skippable" FROM "prd_routing_step";
CREATE TABLE "connect_prd_rate_version" (
  "id" INTEGER NOT NULL,
  "rate_code" TEXT NOT NULL,
  "rate_label" TEXT NOT NULL,
  "rate_name" TEXT NOT NULL,
  "status" "ActiveStatus" NOT NULL,
  CONSTRAINT "connect_prd_rate_version_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "connect_prd_rate_version_rate_code_key" ON "connect_prd_rate_version"("rate_code");
INSERT INTO "connect_prd_rate_version" ("id", "rate_code", "rate_label", "rate_name", "status") SELECT "id", "rate_code", "rate_label", "rate_name", "status" FROM "prd_rate_version";
CREATE TABLE "connect_prd_rate_version_line" (
  "id" INTEGER NOT NULL,
  "version_id" INTEGER NOT NULL,
  "unit_id" INTEGER NOT NULL,
  "rate" DECIMAL(18,6) NOT NULL,
  CONSTRAINT "connect_prd_rate_version_line_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "connect_prd_rate_version_line_version_id_idx" ON "connect_prd_rate_version_line"("version_id");
CREATE INDEX "connect_prd_rate_version_line_unit_id_idx" ON "connect_prd_rate_version_line"("unit_id");
INSERT INTO "connect_prd_rate_version_line" ("id", "version_id", "unit_id", "rate") SELECT "id", "version_id", "unit_id", "rate" FROM "prd_rate_version_line";
CREATE TABLE "connect_prd_bom" (
  "id" INTEGER NOT NULL,
  "bom_code" TEXT NOT NULL,
  "bom_label" TEXT NOT NULL,
  "bom_name" TEXT NOT NULL,
  "item_id" INTEGER NOT NULL,
  "target_grams" DECIMAL(18,6) NOT NULL,
  "tolerance_grams" DECIMAL(18,6) NOT NULL,
  "min_pieces" INTEGER NOT NULL,
  "max_pieces" INTEGER NOT NULL,
  "status" "ActiveStatus" NOT NULL,
  CONSTRAINT "connect_prd_bom_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "connect_prd_bom_bom_code_key" ON "connect_prd_bom"("bom_code");
CREATE INDEX "connect_prd_bom_item_id_idx" ON "connect_prd_bom"("item_id");
INSERT INTO "connect_prd_bom" ("id", "bom_code", "bom_label", "bom_name", "item_id", "target_grams", "tolerance_grams", "min_pieces", "max_pieces", "status") SELECT "id", "bom_code", "bom_label", "bom_name", "item_id", "target_grams", "tolerance_grams", "min_pieces", "max_pieces", "status" FROM "prd_bom";
CREATE TABLE "connect_prd_bom_component" (
  "id" INTEGER NOT NULL,
  "bom_id" INTEGER NOT NULL,
  "item_id" INTEGER NOT NULL,
  "base_qty" DECIMAL(18,6) NOT NULL,
  "sort_order" INTEGER NOT NULL,
  CONSTRAINT "connect_prd_bom_component_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "connect_prd_bom_component_bom_id_idx" ON "connect_prd_bom_component"("bom_id");
CREATE INDEX "connect_prd_bom_component_item_id_idx" ON "connect_prd_bom_component"("item_id");
INSERT INTO "connect_prd_bom_component" ("id", "bom_id", "item_id", "base_qty", "sort_order") SELECT "id", "bom_id", "item_id", "base_qty", "sort_order" FROM "prd_bom_component";
ALTER TABLE "connect_m_item" ADD CONSTRAINT "connect_m_item_base_uom_id_fkey" FOREIGN KEY ("base_uom_id") REFERENCES "connect_ref_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "connect_ref_unit" ADD CONSTRAINT "connect_ref_unit_workstation_id_fkey" FOREIGN KEY ("workstation_id") REFERENCES "connect_ref_workstation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "connect_ref_unit_step" ADD CONSTRAINT "connect_ref_unit_step_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "connect_prd_routing" ADD CONSTRAINT "connect_prd_routing_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "connect_prd_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "connect_prd_routing_step" ADD CONSTRAINT "connect_prd_routing_step_routing_id_fkey" FOREIGN KEY ("routing_id") REFERENCES "connect_prd_routing"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "connect_prd_routing_step" ADD CONSTRAINT "connect_prd_routing_step_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "connect_prd_rate_version_line" ADD CONSTRAINT "connect_prd_rate_version_line_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "connect_prd_rate_version"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "connect_prd_rate_version_line" ADD CONSTRAINT "connect_prd_rate_version_line_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "connect_prd_bom" ADD CONSTRAINT "connect_prd_bom_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "connect_prd_bom_component" ADD CONSTRAINT "connect_prd_bom_component_bom_id_fkey" FOREIGN KEY ("bom_id") REFERENCES "connect_prd_bom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "connect_prd_bom_component" ADD CONSTRAINT "connect_prd_bom_component_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The copy is written in the sender's transaction (P341 K3) by a trigger on each master, so every
-- way a master is saved (form, registry, seed, script, test) reaches it.
CREATE FUNCTION "connect_ref_uom_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_ref_uom" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_ref_uom" ("id", "uom_code", "uom_label", "uom_name", "status") VALUES (NEW."id", NEW."uom_code", NEW."uom_label", NEW."uom_name", NEW."status")
  ON CONFLICT ("id") DO UPDATE SET "uom_code" = EXCLUDED."uom_code", "uom_label" = EXCLUDED."uom_label", "uom_name" = EXCLUDED."uom_name", "status" = EXCLUDED."status";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_ref_uom_sync" AFTER INSERT OR UPDATE OR DELETE ON "ref_uom" FOR EACH ROW EXECUTE FUNCTION "connect_ref_uom_sync"();
CREATE FUNCTION "connect_m_item_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_m_item" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_m_item" ("id", "item_code", "item_label", "item_name", "item_type", "base_uom_id", "track_stock", "has_expiry", "is_bjl", "status") VALUES (NEW."id", NEW."item_code", NEW."item_label", NEW."item_name", NEW."item_type", NEW."base_uom_id", NEW."track_stock", NEW."has_expiry", NEW."is_bjl", NEW."status")
  ON CONFLICT ("id") DO UPDATE SET "item_code" = EXCLUDED."item_code", "item_label" = EXCLUDED."item_label", "item_name" = EXCLUDED."item_name", "item_type" = EXCLUDED."item_type", "base_uom_id" = EXCLUDED."base_uom_id", "track_stock" = EXCLUDED."track_stock", "has_expiry" = EXCLUDED."has_expiry", "is_bjl" = EXCLUDED."is_bjl", "status" = EXCLUDED."status";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_m_item_sync" AFTER INSERT OR UPDATE OR DELETE ON "m_item" FOR EACH ROW EXECUTE FUNCTION "connect_m_item_sync"();
CREATE FUNCTION "connect_ref_warehouse_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_ref_warehouse" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_ref_warehouse" ("id", "warehouse_code", "warehouse_label", "warehouse_name", "status") VALUES (NEW."id", NEW."warehouse_code", NEW."warehouse_label", NEW."warehouse_name", NEW."status")
  ON CONFLICT ("id") DO UPDATE SET "warehouse_code" = EXCLUDED."warehouse_code", "warehouse_label" = EXCLUDED."warehouse_label", "warehouse_name" = EXCLUDED."warehouse_name", "status" = EXCLUDED."status";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_ref_warehouse_sync" AFTER INSERT OR UPDATE OR DELETE ON "ref_warehouse" FOR EACH ROW EXECUTE FUNCTION "connect_ref_warehouse_sync"();
CREATE FUNCTION "connect_ref_workstation_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_ref_workstation" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_ref_workstation" ("id", "workstation_code", "workstation_label", "workstation_name", "status") VALUES (NEW."id", NEW."workstation_code", NEW."workstation_label", NEW."workstation_name", NEW."status")
  ON CONFLICT ("id") DO UPDATE SET "workstation_code" = EXCLUDED."workstation_code", "workstation_label" = EXCLUDED."workstation_label", "workstation_name" = EXCLUDED."workstation_name", "status" = EXCLUDED."status";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_ref_workstation_sync" AFTER INSERT OR UPDATE OR DELETE ON "ref_workstation" FOR EACH ROW EXECUTE FUNCTION "connect_ref_workstation_sync"();
CREATE FUNCTION "connect_ref_unit_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_ref_unit" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_ref_unit" ("id", "unit_code", "unit_label", "unit_name", "workstation_id", "allow_reproses", "has_qc", "status") VALUES (NEW."id", NEW."unit_code", NEW."unit_label", NEW."unit_name", NEW."workstation_id", NEW."allow_reproses", NEW."has_qc", NEW."status")
  ON CONFLICT ("id") DO UPDATE SET "unit_code" = EXCLUDED."unit_code", "unit_label" = EXCLUDED."unit_label", "unit_name" = EXCLUDED."unit_name", "workstation_id" = EXCLUDED."workstation_id", "allow_reproses" = EXCLUDED."allow_reproses", "has_qc" = EXCLUDED."has_qc", "status" = EXCLUDED."status";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_ref_unit_sync" AFTER INSERT OR UPDATE OR DELETE ON "ref_unit" FOR EACH ROW EXECUTE FUNCTION "connect_ref_unit_sync"();
CREATE FUNCTION "connect_ref_unit_step_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_ref_unit_step" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_ref_unit_step" ("id", "unit_id", "seq", "process") VALUES (NEW."id", NEW."unit_id", NEW."seq", NEW."process")
  ON CONFLICT ("id") DO UPDATE SET "unit_id" = EXCLUDED."unit_id", "seq" = EXCLUDED."seq", "process" = EXCLUDED."process";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_ref_unit_step_sync" AFTER INSERT OR UPDATE OR DELETE ON "ref_unit_step" FOR EACH ROW EXECUTE FUNCTION "connect_ref_unit_step_sync"();
CREATE FUNCTION "connect_prd_line_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_prd_line" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_prd_line" ("id", "line_code", "line_label", "line_name", "status") VALUES (NEW."id", NEW."line_code", NEW."line_label", NEW."line_name", NEW."status")
  ON CONFLICT ("id") DO UPDATE SET "line_code" = EXCLUDED."line_code", "line_label" = EXCLUDED."line_label", "line_name" = EXCLUDED."line_name", "status" = EXCLUDED."status";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_prd_line_sync" AFTER INSERT OR UPDATE OR DELETE ON "prd_line" FOR EACH ROW EXECUTE FUNCTION "connect_prd_line_sync"();
CREATE FUNCTION "connect_prd_routing_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_prd_routing" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_prd_routing" ("id", "routing_code", "routing_label", "routing_name", "line_id", "status") VALUES (NEW."id", NEW."routing_code", NEW."routing_label", NEW."routing_name", NEW."line_id", NEW."status")
  ON CONFLICT ("id") DO UPDATE SET "routing_code" = EXCLUDED."routing_code", "routing_label" = EXCLUDED."routing_label", "routing_name" = EXCLUDED."routing_name", "line_id" = EXCLUDED."line_id", "status" = EXCLUDED."status";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_prd_routing_sync" AFTER INSERT OR UPDATE OR DELETE ON "prd_routing" FOR EACH ROW EXECUTE FUNCTION "connect_prd_routing_sync"();
CREATE FUNCTION "connect_prd_routing_step_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_prd_routing_step" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_prd_routing_step" ("id", "routing_id", "seq", "unit_id", "is_checkpoint", "is_skippable") VALUES (NEW."id", NEW."routing_id", NEW."seq", NEW."unit_id", NEW."is_checkpoint", NEW."is_skippable")
  ON CONFLICT ("id") DO UPDATE SET "routing_id" = EXCLUDED."routing_id", "seq" = EXCLUDED."seq", "unit_id" = EXCLUDED."unit_id", "is_checkpoint" = EXCLUDED."is_checkpoint", "is_skippable" = EXCLUDED."is_skippable";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_prd_routing_step_sync" AFTER INSERT OR UPDATE OR DELETE ON "prd_routing_step" FOR EACH ROW EXECUTE FUNCTION "connect_prd_routing_step_sync"();
CREATE FUNCTION "connect_prd_rate_version_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_prd_rate_version" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_prd_rate_version" ("id", "rate_code", "rate_label", "rate_name", "status") VALUES (NEW."id", NEW."rate_code", NEW."rate_label", NEW."rate_name", NEW."status")
  ON CONFLICT ("id") DO UPDATE SET "rate_code" = EXCLUDED."rate_code", "rate_label" = EXCLUDED."rate_label", "rate_name" = EXCLUDED."rate_name", "status" = EXCLUDED."status";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_prd_rate_version_sync" AFTER INSERT OR UPDATE OR DELETE ON "prd_rate_version" FOR EACH ROW EXECUTE FUNCTION "connect_prd_rate_version_sync"();
CREATE FUNCTION "connect_prd_rate_version_line_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_prd_rate_version_line" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_prd_rate_version_line" ("id", "version_id", "unit_id", "rate") VALUES (NEW."id", NEW."version_id", NEW."unit_id", NEW."rate")
  ON CONFLICT ("id") DO UPDATE SET "version_id" = EXCLUDED."version_id", "unit_id" = EXCLUDED."unit_id", "rate" = EXCLUDED."rate";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_prd_rate_version_line_sync" AFTER INSERT OR UPDATE OR DELETE ON "prd_rate_version_line" FOR EACH ROW EXECUTE FUNCTION "connect_prd_rate_version_line_sync"();
CREATE FUNCTION "connect_prd_bom_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_prd_bom" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_prd_bom" ("id", "bom_code", "bom_label", "bom_name", "item_id", "target_grams", "tolerance_grams", "min_pieces", "max_pieces", "status") VALUES (NEW."id", NEW."bom_code", NEW."bom_label", NEW."bom_name", NEW."item_id", NEW."target_grams", NEW."tolerance_grams", NEW."min_pieces", NEW."max_pieces", NEW."status")
  ON CONFLICT ("id") DO UPDATE SET "bom_code" = EXCLUDED."bom_code", "bom_label" = EXCLUDED."bom_label", "bom_name" = EXCLUDED."bom_name", "item_id" = EXCLUDED."item_id", "target_grams" = EXCLUDED."target_grams", "tolerance_grams" = EXCLUDED."tolerance_grams", "min_pieces" = EXCLUDED."min_pieces", "max_pieces" = EXCLUDED."max_pieces", "status" = EXCLUDED."status";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_prd_bom_sync" AFTER INSERT OR UPDATE OR DELETE ON "prd_bom" FOR EACH ROW EXECUTE FUNCTION "connect_prd_bom_sync"();
CREATE FUNCTION "connect_prd_bom_component_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_prd_bom_component" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_prd_bom_component" ("id", "bom_id", "item_id", "base_qty", "sort_order") VALUES (NEW."id", NEW."bom_id", NEW."item_id", NEW."base_qty", NEW."sort_order")
  ON CONFLICT ("id") DO UPDATE SET "bom_id" = EXCLUDED."bom_id", "item_id" = EXCLUDED."item_id", "base_qty" = EXCLUDED."base_qty", "sort_order" = EXCLUDED."sort_order";
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_prd_bom_component_sync" AFTER INSERT OR UPDATE OR DELETE ON "prd_bom_component" FOR EACH ROW EXECUTE FUNCTION "connect_prd_bom_component_sync"();

-- Production tables point at the copies, not the ERP masters.
ALTER TABLE "connect_prd_routing" DROP CONSTRAINT "connect_prd_routing_line_id_fkey";
ALTER TABLE "connect_ref_unit" DROP CONSTRAINT "connect_ref_unit_workstation_id_fkey";
ALTER TABLE "prd_balance" DROP CONSTRAINT "prd_balance_item_id_fkey";
ALTER TABLE "prd_balance" DROP CONSTRAINT "prd_balance_unit_id_fkey";
ALTER TABLE "prd_balance" DROP CONSTRAINT "prd_balance_unit_step_id_fkey";
ALTER TABLE "prd_balance" DROP CONSTRAINT "prd_balance_uom_id_fkey";
ALTER TABLE "prd_box" DROP CONSTRAINT "prd_box_bom_id_fkey";
ALTER TABLE "prd_box" DROP CONSTRAINT "prd_box_item_id_fkey";
ALTER TABLE "prd_box" DROP CONSTRAINT "prd_box_unit_id_fkey";
ALTER TABLE "prd_box" DROP CONSTRAINT "prd_box_unit_step_id_fkey";
ALTER TABLE "prd_grading" DROP CONSTRAINT "prd_grading_unit_id_fkey";
ALTER TABLE "prd_grading_output" DROP CONSTRAINT "prd_grading_output_item_id_fkey";
ALTER TABLE "prd_issue" DROP CONSTRAINT "prd_issue_unit_id_fkey";
ALTER TABLE "prd_issue_line" DROP CONSTRAINT "prd_issue_line_item_id_fkey";
ALTER TABLE "prd_job" DROP CONSTRAINT "prd_job_unit_id_fkey";
ALTER TABLE "prd_job_order" DROP CONSTRAINT "prd_job_order_unit_id_fkey";
ALTER TABLE "prd_job_order" DROP CONSTRAINT "prd_job_order_unit_step_id_fkey";
ALTER TABLE "prd_job_order_line" DROP CONSTRAINT "prd_job_order_line_target_item_id_fkey";
ALTER TABLE "prd_kerja" DROP CONSTRAINT "prd_kerja_unit_id_fkey";
ALTER TABLE "prd_kerja" DROP CONSTRAINT "prd_kerja_unit_step_id_fkey";
ALTER TABLE "prd_ledger" DROP CONSTRAINT "prd_ledger_item_id_fkey";
ALTER TABLE "prd_ledger" DROP CONSTRAINT "prd_ledger_unit_id_fkey";
ALTER TABLE "prd_partai" DROP CONSTRAINT "prd_partai_line_id_fkey";
ALTER TABLE "prd_partai" DROP CONSTRAINT "prd_partai_rate_version_id_fkey";
ALTER TABLE "prd_partai" DROP CONSTRAINT "prd_partai_routing_id_fkey";
ALTER TABLE "prd_qc_check" DROP CONSTRAINT "prd_qc_check_unit_id_fkey";
ALTER TABLE "prd_receipt" DROP CONSTRAINT "prd_receipt_unit_id_fkey";
ALTER TABLE "prd_receipt_line" DROP CONSTRAINT "prd_receipt_line_item_id_fkey";
ALTER TABLE "prd_tracking_info" DROP CONSTRAINT "prd_tracking_info_rate_version_id_fkey";
ALTER TABLE "prd_tracking_info" DROP CONSTRAINT "prd_tracking_info_routing_id_fkey";
ALTER TABLE "prd_transfer" DROP CONSTRAINT "prd_transfer_from_unit_id_fkey";
ALTER TABLE "prd_transfer" DROP CONSTRAINT "prd_transfer_line_id_fkey";
ALTER TABLE "prd_transfer" DROP CONSTRAINT "prd_transfer_to_unit_id_fkey";
ALTER TABLE "prd_user_unit" DROP CONSTRAINT "prd_user_unit_unit_id_fkey";
ALTER TABLE "prd_work" DROP CONSTRAINT "prd_work_unit_id_fkey";
ALTER TABLE "prd_partai" ADD CONSTRAINT "prd_partai_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "connect_prd_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_partai" ADD CONSTRAINT "prd_partai_routing_id_fkey" FOREIGN KEY ("routing_id") REFERENCES "connect_prd_routing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_partai" ADD CONSTRAINT "prd_partai_rate_version_id_fkey" FOREIGN KEY ("rate_version_id") REFERENCES "connect_prd_rate_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_job" ADD CONSTRAINT "prd_job_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_tracking_info" ADD CONSTRAINT "prd_tracking_info_rate_version_id_fkey" FOREIGN KEY ("rate_version_id") REFERENCES "connect_prd_rate_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_tracking_info" ADD CONSTRAINT "prd_tracking_info_routing_id_fkey" FOREIGN KEY ("routing_id") REFERENCES "connect_prd_routing"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "prd_balance" ADD CONSTRAINT "prd_balance_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_balance" ADD CONSTRAINT "prd_balance_unit_step_id_fkey" FOREIGN KEY ("unit_step_id") REFERENCES "connect_ref_unit_step"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "prd_balance" ADD CONSTRAINT "prd_balance_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_balance" ADD CONSTRAINT "prd_balance_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "connect_ref_uom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_box" ADD CONSTRAINT "prd_box_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_box" ADD CONSTRAINT "prd_box_unit_step_id_fkey" FOREIGN KEY ("unit_step_id") REFERENCES "connect_ref_unit_step"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_box" ADD CONSTRAINT "prd_box_bom_id_fkey" FOREIGN KEY ("bom_id") REFERENCES "connect_prd_bom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_box" ADD CONSTRAINT "prd_box_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_job_order" ADD CONSTRAINT "prd_job_order_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_job_order" ADD CONSTRAINT "prd_job_order_unit_step_id_fkey" FOREIGN KEY ("unit_step_id") REFERENCES "connect_ref_unit_step"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_job_order_line" ADD CONSTRAINT "prd_job_order_line_target_item_id_fkey" FOREIGN KEY ("target_item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_kerja" ADD CONSTRAINT "prd_kerja_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_kerja" ADD CONSTRAINT "prd_kerja_unit_step_id_fkey" FOREIGN KEY ("unit_step_id") REFERENCES "connect_ref_unit_step"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_receipt" ADD CONSTRAINT "prd_receipt_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_receipt_line" ADD CONSTRAINT "prd_receipt_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_issue" ADD CONSTRAINT "prd_issue_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_issue_line" ADD CONSTRAINT "prd_issue_line_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_transfer" ADD CONSTRAINT "prd_transfer_from_unit_id_fkey" FOREIGN KEY ("from_unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_transfer" ADD CONSTRAINT "prd_transfer_to_unit_id_fkey" FOREIGN KEY ("to_unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_transfer" ADD CONSTRAINT "prd_transfer_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "connect_prd_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "prd_ledger" ADD CONSTRAINT "prd_ledger_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_ledger" ADD CONSTRAINT "prd_ledger_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_grading" ADD CONSTRAINT "prd_grading_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_grading_output" ADD CONSTRAINT "prd_grading_output_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "connect_m_item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_work" ADD CONSTRAINT "prd_work_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_qc_check" ADD CONSTRAINT "prd_qc_check_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prd_user_unit" ADD CONSTRAINT "prd_user_unit_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "connect_ref_unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "connect_ref_unit" ADD CONSTRAINT "connect_ref_unit_workstation_id_fkey" FOREIGN KEY ("workstation_id") REFERENCES "connect_ref_workstation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "connect_prd_routing" ADD CONSTRAINT "connect_prd_routing_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "connect_prd_line"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Master ERP in Produksi (C-7, K8): one view permission per menu, given to every role that may view the master in the ERP.
INSERT INTO "sys_permission" ("permission_code", "permission_name", "module", "description", "updated_at") VALUES
  ('PRD_ITEM_VIEW', 'Lihat Item (Master ERP)', 'production', 'Salinan dari ERP, hanya lihat.', now()),
  ('PRD_UOM_VIEW', 'Lihat Satuan (Master ERP)', 'production', 'Salinan dari ERP, hanya lihat.', now()),
  ('PRD_WAREHOUSE_VIEW', 'Lihat Gudang (Master ERP)', 'production', 'Salinan dari ERP, hanya lihat.', now()),
  ('PRD_WORKSTATION_VIEW', 'Lihat Workstation (Master ERP)', 'production', 'Salinan dari ERP, hanya lihat.', now()),
  ('PRD_UNIT_VIEW', 'Lihat Unit (Master ERP)', 'production', 'Salinan dari ERP, hanya lihat.', now()),
  ('PRD_LINE_VIEW', 'Lihat Line Produksi (Master ERP)', 'production', 'Salinan dari ERP, hanya lihat.', now()),
  ('PRD_ROUTING_VIEW', 'Lihat Routing (Master ERP)', 'production', 'Salinan dari ERP, hanya lihat.', now()),
  ('PRD_RATE_VERSION_VIEW', 'Lihat Standard Cost (Master ERP)', 'production', 'Salinan dari ERP, hanya lihat.', now()),
  ('PRD_BOM_VIEW', 'Lihat BoM Packing (Master ERP)', 'production', 'Salinan dari ERP, hanya lihat.', now())
ON CONFLICT ("permission_code") DO NOTHING;
INSERT INTO "sys_role_permission" ("role_id", "permission_id")
SELECT DISTINCT rp."role_id", m."id"
FROM "sys_role_permission" rp
JOIN "sys_permission" p ON p."id" = rp."permission_id"
JOIN (VALUES ('ITEM_VIEW', 'PRD_ITEM_VIEW'), ('UOM_VIEW', 'PRD_UOM_VIEW'), ('WAREHOUSE_VIEW', 'PRD_WAREHOUSE_VIEW'), ('WORKSTATION_VIEW', 'PRD_WORKSTATION_VIEW'), ('UNIT_VIEW', 'PRD_UNIT_VIEW'), ('LINE_VIEW', 'PRD_LINE_VIEW'), ('ROUTING_VIEW', 'PRD_ROUTING_VIEW'), ('RATE_VERSION_VIEW', 'PRD_RATE_VERSION_VIEW'), ('BOM_PACKING_VIEW', 'PRD_BOM_VIEW')) AS k(erp, prd) ON k.erp = p."permission_code"
JOIN "sys_permission" m ON m."permission_code" = k.prd
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
