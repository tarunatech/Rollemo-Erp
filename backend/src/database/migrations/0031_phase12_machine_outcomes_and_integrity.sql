CREATE TYPE "public"."machine_downtime_category" AS ENUM('BREAKDOWN', 'SETUP', 'MATERIAL_WAIT', 'REWORK', 'MAINTENANCE', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."machine_downtime_status" AS ENUM('OPEN', 'RESOLVED');--> statement-breakpoint
CREATE TABLE "machine_downtime_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid,
	"downtime_number" varchar(40) NOT NULL,
	"machine_id" uuid NOT NULL,
	"work_order_id" uuid,
	"operation_id" uuid,
	"maintenance_order_id" uuid,
	"category" "machine_downtime_category" NOT NULL,
	"status" "machine_downtime_status" DEFAULT 'OPEN' NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"duration_minutes" integer,
	"shift_id" uuid,
	"shift_code_snapshot" varchar(40),
	"shift_name_snapshot" varchar(120),
	"shift_production_date" date NOT NULL,
	"reason_detail" text NOT NULL,
	"resolution_notes" text,
	"reported_by_user_id" uuid NOT NULL,
	"resolved_by_user_id" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "machine_downtime_logs_number_uq" UNIQUE("downtime_number"),
	CONSTRAINT "machine_downtime_logs_reason_chk" CHECK (length(btrim("machine_downtime_logs"."reason_detail")) >= 3),
	CONSTRAINT "machine_downtime_logs_range_chk" CHECK ("machine_downtime_logs"."ended_at" IS NULL OR "machine_downtime_logs"."ended_at" >= "machine_downtime_logs"."started_at"),
	CONSTRAINT "machine_downtime_logs_mins_chk" CHECK ("machine_downtime_logs"."duration_minutes" IS NULL OR "machine_downtime_logs"."duration_minutes" >= 0),
	CONSTRAINT "machine_downtime_logs_state_chk" CHECK (("machine_downtime_logs"."status" = 'OPEN' AND "machine_downtime_logs"."ended_at" IS NULL AND "machine_downtime_logs"."resolved_by_user_id" IS NULL) OR ("machine_downtime_logs"."status" = 'RESOLVED' AND "machine_downtime_logs"."ended_at" IS NOT NULL AND "machine_downtime_logs"."duration_minutes" IS NOT NULL AND "machine_downtime_logs"."resolved_by_user_id" IS NOT NULL AND "machine_downtime_logs"."resolved_at" IS NOT NULL))
);
--> statement-breakpoint
DROP INDEX "machines_code_lower_uq";--> statement-breakpoint
DROP INDEX "machines_serial_lower_uq";--> statement-breakpoint
DROP INDEX "machines_asset_tag_lower_uq";--> statement-breakpoint
ALTER TABLE "machines" ADD COLUMN "organization_id" uuid;--> statement-breakpoint
ALTER TABLE "machine_maintenance_orders" ADD COLUMN "organization_id" uuid;--> statement-breakpoint
ALTER TABLE "machine_maintenance_plans" ADD COLUMN "organization_id" uuid;--> statement-breakpoint
ALTER TABLE "machine_downtime_logs" ADD CONSTRAINT "machine_downtime_logs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_downtime_logs" ADD CONSTRAINT "machine_downtime_logs_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_downtime_logs" ADD CONSTRAINT "machine_downtime_logs_work_order_id_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_downtime_logs" ADD CONSTRAINT "machine_downtime_logs_operation_id_work_order_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."work_order_operations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_downtime_logs" ADD CONSTRAINT "machine_downtime_logs_maintenance_order_id_machine_maintenance_orders_id_fk" FOREIGN KEY ("maintenance_order_id") REFERENCES "public"."machine_maintenance_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_downtime_logs" ADD CONSTRAINT "machine_downtime_logs_shift_id_shift_definitions_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shift_definitions"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_downtime_logs" ADD CONSTRAINT "machine_downtime_logs_reported_by_user_id_users_id_fk" FOREIGN KEY ("reported_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_downtime_logs" ADD CONSTRAINT "machine_downtime_logs_resolved_by_user_id_users_id_fk" FOREIGN KEY ("resolved_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "machine_downtime_logs_machine_started_idx" ON "machine_downtime_logs" USING btree ("machine_id","started_at");--> statement-breakpoint
CREATE INDEX "machine_downtime_logs_org_date_idx" ON "machine_downtime_logs" USING btree ("organization_id","shift_production_date");--> statement-breakpoint
CREATE INDEX "machine_downtime_logs_status_idx" ON "machine_downtime_logs" USING btree ("status","category");--> statement-breakpoint
CREATE INDEX "machine_downtime_logs_wo_idx" ON "machine_downtime_logs" USING btree ("work_order_id","operation_id");--> statement-breakpoint
ALTER TABLE "machines" ADD CONSTRAINT "machines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_orders" ADD CONSTRAINT "machine_maintenance_orders_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_plans" ADD CONSTRAINT "machine_maintenance_plans_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "machines_org_code_lower_uq" ON "machines" USING btree (COALESCE("organization_id", '00000000-0000-0000-0000-000000000000'::uuid),lower("machine_code"));--> statement-breakpoint
CREATE UNIQUE INDEX "machines_org_serial_lower_uq" ON "machines" USING btree (COALESCE("organization_id", '00000000-0000-0000-0000-000000000000'::uuid),lower("serial_number")) WHERE "machines"."serial_number" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "machines_org_asset_tag_lower_uq" ON "machines" USING btree (COALESCE("organization_id", '00000000-0000-0000-0000-000000000000'::uuid),lower("asset_tag")) WHERE "machines"."asset_tag" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "machines_org_id_idx" ON "machines" USING btree ("organization_id");
--> statement-breakpoint

-- Backfill existing Module 12 records with default organization when present
UPDATE "public"."machines"
   SET "organization_id" = (SELECT "id" FROM "public"."organizations" ORDER BY "created_at" ASC LIMIT 1)
 WHERE "organization_id" IS NULL
   AND EXISTS (SELECT 1 FROM "public"."organizations");--> statement-breakpoint

UPDATE "public"."machine_maintenance_plans" mp
   SET "organization_id" = COALESCE(
     (SELECT m."organization_id" FROM "public"."machines" m WHERE m."id" = mp."machine_id"),
     (SELECT "id" FROM "public"."organizations" ORDER BY "created_at" ASC LIMIT 1)
   )
 WHERE mp."organization_id" IS NULL;--> statement-breakpoint

UPDATE "public"."machine_maintenance_orders" mmo
   SET "organization_id" = COALESCE(
     (SELECT m."organization_id" FROM "public"."machines" m WHERE m."id" = mmo."machine_id"),
     (SELECT "id" FROM "public"."organizations" ORDER BY "created_at" ASC LIMIT 1)
   )
 WHERE mmo."organization_id" IS NULL;--> statement-breakpoint

-- Default organization assignment for legacy single-org callers + cross-org consistency
CREATE OR REPLACE FUNCTION "public"."fn_default_machine_org_id"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  mach_org uuid;
  def_org uuid;
BEGIN
  IF TG_TABLE_NAME IN ('machine_maintenance_plans', 'machine_maintenance_orders', 'machine_downtime_logs') THEN
    SELECT "organization_id"
      INTO mach_org
      FROM "public"."machines"
     WHERE "id" = NEW."machine_id";

    IF NEW."organization_id" IS NULL THEN
      NEW."organization_id" := mach_org;
    ELSIF mach_org IS NOT NULL AND NEW."organization_id" IS DISTINCT FROM mach_org THEN
      RAISE EXCEPTION 'Record organization_id % violates machine % organization isolation (%).',
        NEW."organization_id", NEW."machine_id", mach_org
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."organization_id" IS NULL THEN
    SELECT "id" INTO def_org FROM "public"."organizations" ORDER BY "created_at" ASC LIMIT 1;
    NEW."organization_id" := def_org;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_default_machines_org_id" ON "public"."machines";--> statement-breakpoint
CREATE TRIGGER "trg_default_machines_org_id"
BEFORE INSERT ON "public"."machines"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_default_machine_org_id"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_default_maint_plans_org_id" ON "public"."machine_maintenance_plans";--> statement-breakpoint
CREATE TRIGGER "trg_default_maint_plans_org_id"
BEFORE INSERT ON "public"."machine_maintenance_plans"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_default_machine_org_id"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_default_maint_orders_org_id" ON "public"."machine_maintenance_orders";--> statement-breakpoint
CREATE TRIGGER "trg_default_maint_orders_org_id"
BEFORE INSERT ON "public"."machine_maintenance_orders"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_default_machine_org_id"();--> statement-breakpoint

-- Guard machine operational transitions, blocking maintenance holds, and retirement
CREATE OR REPLACE FUNCTION "public"."fn_guard_machine_status_and_holds"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  blocking_cnt integer;
  open_maint_cnt integer;
  open_dt_cnt integer;
  active_op_cnt integer;
BEGIN
  IF OLD."status" = 'RETIRED' AND NEW."status" IS DISTINCT FROM 'RETIRED' THEN
    RAISE EXCEPTION 'Retired machine % cannot transition back to %.', OLD."machine_code", NEW."status"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."status" IN ('IDLE', 'RUNNING') AND (
    OLD."status" IN ('MAINTENANCE', 'BREAKDOWN')
    OR NEW."status" IS DISTINCT FROM OLD."status"
  ) THEN
    SELECT COUNT(*)
      INTO blocking_cnt
      FROM "public"."machine_maintenance_orders" mmo
     WHERE mmo."machine_id" = NEW."id"
       AND mmo."blocking_hold_active" = true;

    IF blocking_cnt > 0 THEN
      RAISE EXCEPTION 'Machine % cannot enter status % while % active blocking maintenance hold(s) exist.',
        NEW."machine_code", NEW."status", blocking_cnt
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."status" = 'RETIRED' AND OLD."status" IS DISTINCT FROM 'RETIRED' THEN
    SELECT COUNT(*)
      INTO open_maint_cnt
      FROM "public"."machine_maintenance_orders" mmo
     WHERE mmo."machine_id" = NEW."id"
       AND mmo."status" NOT IN ('CLOSED', 'CANCELLED');

    IF open_maint_cnt > 0 THEN
      RAISE EXCEPTION 'Machine % cannot be retired while % open maintenance order(s) exist.',
        NEW."machine_code", open_maint_cnt
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT COUNT(*)
      INTO open_dt_cnt
      FROM "public"."machine_downtime_logs" mdl
     WHERE mdl."machine_id" = NEW."id"
       AND mdl."status" = 'OPEN';

    IF open_dt_cnt > 0 THEN
      RAISE EXCEPTION 'Machine % cannot be retired while % open downtime event(s) exist.',
        NEW."machine_code", open_dt_cnt
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT COUNT(*)
      INTO active_op_cnt
      FROM "public"."work_order_operations" op
      JOIN "public"."production_work_orders" pwo ON pwo."id" = op."work_order_id"
     WHERE op."assigned_machine_id" = NEW."id"
       AND pwo."status" NOT IN ('COMPLETED', 'CANCELLED')
       AND op."status" NOT IN ('QC_RELEASED', 'CANCELLED');

    IF active_op_cnt > 0 THEN
      RAISE EXCEPTION 'Machine % cannot be retired while % active work order operation(s) reference it.',
        NEW."machine_code", active_op_cnt
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_machine_status_and_holds" ON "public"."machines";--> statement-breakpoint
CREATE TRIGGER "trg_guard_machine_status_and_holds"
BEFORE UPDATE ON "public"."machines"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_machine_status_and_holds"();--> statement-breakpoint

-- Append-only immutability on machine_status_history
CREATE OR REPLACE FUNCTION "public"."fn_guard_machine_status_history_immutable"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'machine_status_history is immutable; % on record % is forbidden.', TG_OP, OLD."id"
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_machine_status_history_immutable" ON "public"."machine_status_history";--> statement-breakpoint
CREATE TRIGGER "trg_guard_machine_status_history_immutable"
BEFORE UPDATE OR DELETE ON "public"."machine_status_history"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_machine_status_history_immutable"();--> statement-breakpoint

-- Guard machine_downtime_logs org isolation, WO/op matching, and resolved immutability
CREATE OR REPLACE FUNCTION "public"."fn_guard_machine_downtime_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  mach_org uuid;
  wo_org uuid;
  op_wo uuid;
  op_org uuid;
  mo_mach uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'machine_downtime_logs records cannot be deleted (%).', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD."status" = 'RESOLVED' THEN
    IF NEW."status" IS DISTINCT FROM OLD."status"
      OR NEW."machine_id" IS DISTINCT FROM OLD."machine_id"
      OR NEW."category" IS DISTINCT FROM OLD."category"
      OR NEW."started_at" IS DISTINCT FROM OLD."started_at"
      OR NEW."ended_at" IS DISTINCT FROM OLD."ended_at"
      OR NEW."duration_minutes" IS DISTINCT FROM OLD."duration_minutes"
      OR NEW."reported_by_user_id" IS DISTINCT FROM OLD."reported_by_user_id"
      OR NEW."resolved_by_user_id" IS DISTINCT FROM OLD."resolved_by_user_id"
      OR NEW."shift_production_date" IS DISTINCT FROM OLD."shift_production_date" THEN
      RAISE EXCEPTION 'Resolved machine downtime log % is historical and immutable.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  SELECT "organization_id" INTO mach_org FROM "public"."machines" WHERE "id" = NEW."machine_id";
  IF mach_org IS NOT NULL AND NEW."organization_id" IS NOT NULL AND mach_org IS DISTINCT FROM NEW."organization_id" THEN
    RAISE EXCEPTION 'Downtime machine % violates organization isolation.', NEW."machine_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."work_order_id" IS NOT NULL THEN
    SELECT "organization_id" INTO wo_org FROM "public"."production_work_orders" WHERE "id" = NEW."work_order_id";
    IF wo_org IS DISTINCT FROM NEW."organization_id" THEN
      RAISE EXCEPTION 'Downtime work_order_id % violates organization isolation.', NEW."work_order_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."operation_id" IS NOT NULL THEN
    SELECT "work_order_id", "organization_id" INTO op_wo, op_org
      FROM "public"."work_order_operations" WHERE "id" = NEW."operation_id";
    IF op_org IS DISTINCT FROM NEW."organization_id"
       OR (NEW."work_order_id" IS NOT NULL AND op_wo IS DISTINCT FROM NEW."work_order_id") THEN
      RAISE EXCEPTION 'Downtime operation_id % does not match work order/organization.', NEW."operation_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."maintenance_order_id" IS NOT NULL THEN
    SELECT "machine_id" INTO mo_mach FROM "public"."machine_maintenance_orders" WHERE "id" = NEW."maintenance_order_id";
    IF mo_mach IS DISTINCT FROM NEW."machine_id" THEN
      RAISE EXCEPTION 'Downtime maintenance_order_id % does not belong to machine %.', NEW."maintenance_order_id", NEW."machine_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_machine_downtime_integrity" ON "public"."machine_downtime_logs";--> statement-breakpoint
CREATE TRIGGER "trg_guard_machine_downtime_integrity"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."machine_downtime_logs"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_machine_downtime_integrity"();--> statement-breakpoint

-- Guard work_order_operations against concurrent IN_PROGRESS conflict or unavailable/cross-org machine
CREATE OR REPLACE FUNCTION "public"."fn_guard_wo_op_machine_exclusivity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  m_org uuid;
  m_status text;
  m_active boolean;
  hold_cnt integer;
  competing_cnt integer;
BEGIN
  IF NEW."assigned_machine_id" IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT "organization_id", "status"::text, "is_active"
    INTO m_org, m_status, m_active
    FROM "public"."machines"
   WHERE "id" = NEW."assigned_machine_id";

  IF m_org IS NOT NULL AND m_org IS DISTINCT FROM NEW."organization_id" THEN
    RAISE EXCEPTION 'Assigned machine % violates organization isolation for operation %.',
      NEW."assigned_machine_id", NEW."operation_code"
      USING ERRCODE = 'check_violation';
  END IF;

  IF (TG_OP = 'INSERT' OR OLD."assigned_machine_id" IS DISTINCT FROM NEW."assigned_machine_id") THEN
    IF m_active IS DISTINCT FROM true OR m_status = 'RETIRED' THEN
      RAISE EXCEPTION 'Cannot assign inactive or retired machine % to operation %.',
        NEW."assigned_machine_id", NEW."operation_code"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."status" = 'IN_PROGRESS' AND (TG_OP = 'INSERT' OR OLD."status" IS DISTINCT FROM 'IN_PROGRESS' OR OLD."assigned_machine_id" IS DISTINCT FROM NEW."assigned_machine_id") THEN
    IF m_active IS DISTINCT FROM true OR m_status IN ('MAINTENANCE', 'BREAKDOWN', 'RETIRED') THEN
      RAISE EXCEPTION 'Machine % in status % cannot run operation %.',
        NEW."assigned_machine_id", m_status, NEW."operation_code"
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT COUNT(*)
      INTO hold_cnt
      FROM "public"."machine_maintenance_orders" mmo
     WHERE mmo."machine_id" = NEW."assigned_machine_id"
       AND mmo."blocking_hold_active" = true;

    IF hold_cnt > 0 THEN
      RAISE EXCEPTION 'Machine % has % active blocking maintenance hold(s) and cannot start operation %.',
        NEW."assigned_machine_id", hold_cnt, NEW."operation_code"
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT COUNT(*)
      INTO competing_cnt
      FROM "public"."work_order_operations" other_op
     WHERE other_op."assigned_machine_id" = NEW."assigned_machine_id"
       AND other_op."id" <> NEW."id"
       AND other_op."status" = 'IN_PROGRESS';

    IF competing_cnt > 0 THEN
      RAISE EXCEPTION 'Machine % is already running another active work-order operation and cannot start %.',
        NEW."assigned_machine_id", NEW."operation_code"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_wo_op_machine_exclusivity" ON "public"."work_order_operations";--> statement-breakpoint
CREATE TRIGGER "trg_guard_wo_op_machine_exclusivity"
BEFORE INSERT OR UPDATE ON "public"."work_order_operations"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_wo_op_machine_exclusivity"();
