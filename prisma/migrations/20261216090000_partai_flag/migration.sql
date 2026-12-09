-- Buat Partai as a routing step flag (Partai-Flag-Plan.md, P379). A Line has one routing from its
-- first Unit; the step marked Buat Partai is the last one whose goods hold no partai, and what leaves
-- it becomes one partai. The routing without a Line (the segment before the partai) goes: its steps
-- are put in front of every Line's routing, the last of them marked. Stamps and partai name the
-- segment, so the production data of development is reset first.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "prd_tracking_info") OR EXISTS (SELECT 1 FROM "prd_partai") THEN
    RAISE EXCEPTION 'Data produksi masih ada: jalankan db:reset-production -- --apply dulu (Partai-Flag-Plan).';
  END IF;
END $$;

ALTER TABLE "prd_routing_step" ADD COLUMN "forms_partai" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "connect_prd_routing_step" ADD COLUMN "forms_partai" BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION "connect_prd_routing_step_sync"() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM "connect_prd_routing_step" WHERE "id" = OLD."id";
    RETURN OLD;
  END IF;
  INSERT INTO "connect_prd_routing_step" ("id", "routing_id", "seq", "unit_id", "is_checkpoint", "is_skippable", "forms_partai") VALUES (NEW."id", NEW."routing_id", NEW."seq", NEW."unit_id", NEW."is_checkpoint", NEW."is_skippable", NEW."forms_partai")
  ON CONFLICT ("id") DO UPDATE SET "routing_id" = EXCLUDED."routing_id", "seq" = EXCLUDED."seq", "unit_id" = EXCLUDED."unit_id", "is_checkpoint" = EXCLUDED."is_checkpoint", "is_skippable" = EXCLUDED."is_skippable", "forms_partai" = EXCLUDED."forms_partai";
  RETURN NEW;
END $$;

-- Every Line's routing takes the segment in front: the active one, else the latest.
DO $$
DECLARE seg INT; n INT; r RECORD;
BEGIN
  SELECT "id" INTO seg FROM "prd_routing" WHERE "line_id" IS NULL ORDER BY ("status" = 'Active') DESC, "id" DESC LIMIT 1;
  IF seg IS NULL THEN RETURN; END IF;
  SELECT count(*) INTO n FROM "prd_routing_step" WHERE "routing_id" = seg;
  FOR r IN SELECT "id" FROM "prd_routing" WHERE "line_id" IS NOT NULL LOOP
    -- shift in two moves, so (routing_id, seq) stays unique on the way
    UPDATE "prd_routing_step" SET "seq" = -"seq" WHERE "routing_id" = r."id";
    UPDATE "prd_routing_step" SET "seq" = n - "seq" WHERE "routing_id" = r."id";
    INSERT INTO "prd_routing_step" ("routing_id", "seq", "unit_id", "is_checkpoint", "is_skippable", "forms_partai")
    SELECT r."id", s."seq", s."unit_id", false, s."is_skippable", s."seq" = n
    FROM "prd_routing_step" s WHERE s."routing_id" = seg
      AND NOT EXISTS (SELECT 1 FROM "prd_routing_step" x WHERE x."routing_id" = r."id" AND x."unit_id" = s."unit_id");
  END LOOP;
END $$;

DELETE FROM "connect_prd_usage" WHERE "source_table" = 'prd_routing' AND "source_id" IN (SELECT "id" FROM "prd_routing" WHERE "line_id" IS NULL);
DELETE FROM "prd_routing" WHERE "line_id" IS NULL;
ALTER TABLE "prd_routing" ALTER COLUMN "line_id" SET NOT NULL;
ALTER TABLE "connect_prd_routing" ALTER COLUMN "line_id" SET NOT NULL;

-- A stamp names the Line and its one routing.
ALTER TABLE "prd_tracking_info" DROP CONSTRAINT "prd_tracking_info_line_routing_id_fkey";
DROP INDEX "prd_tracking_info_line_routing_id_idx";
ALTER TABLE "prd_tracking_info" DROP COLUMN "line_routing_id";

-- A routing always has its Line, so the Line is no longer set null on delete.
ALTER TABLE "prd_routing" DROP CONSTRAINT "prd_routing_line_id_fkey";
ALTER TABLE "prd_routing" ADD CONSTRAINT "prd_routing_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "prd_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "connect_prd_routing" DROP CONSTRAINT "connect_prd_routing_line_id_fkey";
ALTER TABLE "connect_prd_routing" ADD CONSTRAINT "connect_prd_routing_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "connect_prd_line"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
