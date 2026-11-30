-- Produksi knows the Gudang Transit from its copy of the warehouses (P341 step 6), kept when a warehouse
-- or the System Default setting changes.
ALTER TABLE "connect_ref_warehouse" ADD COLUMN "is_transit" BOOLEAN NOT NULL DEFAULT false;
UPDATE "connect_ref_warehouse" w SET "is_transit" = (w."id"::text = (SELECT "setting_value" FROM "sys_setting" WHERE "setting_key" = 'transit_warehouse'));
UPDATE "connect_ref_warehouse" SET "is_transit" = false WHERE "is_transit" IS NULL;

CREATE OR REPLACE FUNCTION "connect_ref_warehouse_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_ref_warehouse" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_ref_warehouse" ("id", "warehouse_code", "warehouse_label", "warehouse_name", "status", "is_transit")
  VALUES (NEW."id", NEW."warehouse_code", NEW."warehouse_label", NEW."warehouse_name", NEW."status",
          COALESCE(NEW."id"::text = (SELECT "setting_value" FROM "sys_setting" WHERE "setting_key" = 'transit_warehouse'), false))
  ON CONFLICT ("id") DO UPDATE SET "warehouse_code" = EXCLUDED."warehouse_code", "warehouse_label" = EXCLUDED."warehouse_label",
    "warehouse_name" = EXCLUDED."warehouse_name", "status" = EXCLUDED."status", "is_transit" = EXCLUDED."is_transit";
  RETURN NEW;
END $$;

CREATE FUNCTION "connect_transit_setting_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."setting_key" = 'transit_warehouse' THEN
    UPDATE "connect_ref_warehouse" SET "is_transit" = COALESCE("id"::text = NEW."setting_value", false);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "connect_transit_setting_sync" AFTER INSERT OR UPDATE ON "sys_setting" FOR EACH ROW EXECUTE FUNCTION "connect_transit_setting_sync"();
