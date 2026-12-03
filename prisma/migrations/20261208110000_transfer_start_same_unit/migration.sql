-- Mulai Proses is a prd_transfer inside one Unit (Workspace-Alur-Proses-Plan §2.2): only it may name
-- the same Unit at both ends; a Push or a BSTB still goes to another Unit.
ALTER TABLE "prd_transfer" DROP CONSTRAINT "prd_transfer_units_differ";
ALTER TABLE "prd_transfer" ADD CONSTRAINT "prd_transfer_units_differ" CHECK ("kind" = 'Start' OR "from_unit_id" <> "to_unit_id");
