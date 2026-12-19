CREATE TYPE "public"."shift_calendar_exception_type" AS ENUM('WORKING_DAY_OVERRIDE', 'NON_WORKING_DAY_OVERRIDE', 'SHIFT_SUBSTITUTION', 'SPECIAL_OPERATING_DAY');--> statement-breakpoint
CREATE TYPE "public"."shift_holiday_type" AS ENUM('PUBLIC_HOLIDAY', 'PLANT_HOLIDAY');--> statement-breakpoint
CREATE TYPE "public"."shift_weekly_off_recurrence" AS ENUM('EVERY_WEEK');--> statement-breakpoint
CREATE TABLE "shift_calendar_exceptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"calendar_id" uuid NOT NULL,
	"exception_date" date NOT NULL,
	"exception_type" "shift_calendar_exception_type" NOT NULL,
	"target_shift_definition_id" uuid,
	"substitute_shift_definition_id" uuid,
	"reason" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	"revocation_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shift_cal_exc_reason_nonempty_chk" CHECK (length(btrim("shift_calendar_exceptions"."reason")) >= 3),
	CONSTRAINT "shift_cal_exc_subst_chk" CHECK (("shift_calendar_exceptions"."exception_type" = 'SHIFT_SUBSTITUTION' AND "shift_calendar_exceptions"."target_shift_definition_id" IS NOT NULL AND "shift_calendar_exceptions"."substitute_shift_definition_id" IS NOT NULL AND "shift_calendar_exceptions"."substitute_shift_definition_id" <> "shift_calendar_exceptions"."target_shift_definition_id") OR ("shift_calendar_exceptions"."exception_type" <> 'SHIFT_SUBSTITUTION' AND "shift_calendar_exceptions"."substitute_shift_definition_id" IS NULL)),
	CONSTRAINT "shift_cal_exc_revoked_meta_chk" CHECK (("shift_calendar_exceptions"."is_active" = true AND "shift_calendar_exceptions"."revoked_at" IS NULL) OR ("shift_calendar_exceptions"."is_active" = false AND "shift_calendar_exceptions"."revoked_at" IS NOT NULL AND length(btrim("shift_calendar_exceptions"."revocation_reason")) >= 3))
);
--> statement-breakpoint
CREATE TABLE "shift_calendar_holidays" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"calendar_id" uuid NOT NULL,
	"holiday_date" date NOT NULL,
	"holiday_name" varchar(150) NOT NULL,
	"description" text,
	"holiday_type" "shift_holiday_type" NOT NULL,
	"shift_definition_id" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancellation_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shift_cal_holidays_name_nonempty_chk" CHECK (length(btrim("shift_calendar_holidays"."holiday_name")) >= 2),
	CONSTRAINT "shift_cal_holidays_cancel_meta_chk" CHECK (("shift_calendar_holidays"."is_active" = true AND "shift_calendar_holidays"."cancelled_at" IS NULL) OR ("shift_calendar_holidays"."is_active" = false AND "shift_calendar_holidays"."cancelled_at" IS NOT NULL AND length(btrim("shift_calendar_holidays"."cancellation_reason")) >= 3))
);
--> statement-breakpoint
CREATE TABLE "shift_calendar_shift_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"calendar_id" uuid NOT NULL,
	"shift_definition_id" uuid NOT NULL,
	"iso_weekday" smallint,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"reason" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"close_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shift_cal_sched_weekday_chk" CHECK ("shift_calendar_shift_schedules"."iso_weekday" IS NULL OR ("shift_calendar_shift_schedules"."iso_weekday" >= 1 AND "shift_calendar_shift_schedules"."iso_weekday" <= 7)),
	CONSTRAINT "shift_cal_sched_effective_range_chk" CHECK ("shift_calendar_shift_schedules"."effective_to" IS NULL OR "shift_calendar_shift_schedules"."effective_to" >= "shift_calendar_shift_schedules"."effective_from"),
	CONSTRAINT "shift_cal_sched_reason_nonempty_chk" CHECK (length(btrim("shift_calendar_shift_schedules"."reason")) >= 3),
	CONSTRAINT "shift_cal_sched_closed_meta_chk" CHECK (("shift_calendar_shift_schedules"."is_active" = true AND "shift_calendar_shift_schedules"."closed_at" IS NULL) OR ("shift_calendar_shift_schedules"."is_active" = false AND "shift_calendar_shift_schedules"."closed_at" IS NOT NULL AND length(btrim("shift_calendar_shift_schedules"."close_reason")) >= 3))
);
--> statement-breakpoint
CREATE TABLE "shift_calendar_weekly_off_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"calendar_id" uuid NOT NULL,
	"shift_definition_id" uuid,
	"iso_weekday" smallint NOT NULL,
	"recurrence_pattern" "shift_weekly_off_recurrence" DEFAULT 'EVERY_WEEK' NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"reason" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"close_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shift_cal_wo_weekday_chk" CHECK ("shift_calendar_weekly_off_rules"."iso_weekday" >= 1 AND "shift_calendar_weekly_off_rules"."iso_weekday" <= 7),
	CONSTRAINT "shift_cal_wo_effective_range_chk" CHECK ("shift_calendar_weekly_off_rules"."effective_to" IS NULL OR "shift_calendar_weekly_off_rules"."effective_to" >= "shift_calendar_weekly_off_rules"."effective_from"),
	CONSTRAINT "shift_cal_wo_reason_nonempty_chk" CHECK (length(btrim("shift_calendar_weekly_off_rules"."reason")) >= 3),
	CONSTRAINT "shift_cal_wo_closed_meta_chk" CHECK (("shift_calendar_weekly_off_rules"."is_active" = true AND "shift_calendar_weekly_off_rules"."closed_at" IS NULL) OR ("shift_calendar_weekly_off_rules"."is_active" = false AND "shift_calendar_weekly_off_rules"."closed_at" IS NOT NULL AND length(btrim("shift_calendar_weekly_off_rules"."close_reason")) >= 3))
);
--> statement-breakpoint
CREATE TABLE "shift_calendars" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"calendar_code" varchar(32) NOT NULL,
	"calendar_name" varchar(120) NOT NULL,
	"description" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"timezone" varchar(80) NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"is_active" boolean DEFAULT true NOT NULL,
	"deactivated_at" timestamp with time zone,
	"deactivated_by" uuid,
	"deactivation_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shift_calendars_code_nonempty_chk" CHECK (length(btrim("shift_calendars"."calendar_code")) >= 2),
	CONSTRAINT "shift_calendars_code_upper_chk" CHECK ("shift_calendars"."calendar_code" = upper(btrim("shift_calendars"."calendar_code"))),
	CONSTRAINT "shift_calendars_name_nonempty_chk" CHECK (length(btrim("shift_calendars"."calendar_name")) >= 2),
	CONSTRAINT "shift_calendars_tz_nonempty_chk" CHECK (length(btrim("shift_calendars"."timezone")) >= 2),
	CONSTRAINT "shift_calendars_effective_range_chk" CHECK ("shift_calendars"."effective_to" IS NULL OR "shift_calendars"."effective_to" >= "shift_calendars"."effective_from"),
	CONSTRAINT "shift_calendars_deactivated_meta_chk" CHECK (("shift_calendars"."is_active" = true AND "shift_calendars"."deactivated_at" IS NULL) OR ("shift_calendars"."is_active" = false AND "shift_calendars"."deactivated_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "shift_calendar_exceptions" ADD CONSTRAINT "shift_calendar_exceptions_calendar_id_shift_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "public"."shift_calendars"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_exceptions" ADD CONSTRAINT "shift_calendar_exceptions_target_shift_definition_id_shift_definitions_id_fk" FOREIGN KEY ("target_shift_definition_id") REFERENCES "public"."shift_definitions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_exceptions" ADD CONSTRAINT "shift_calendar_exceptions_substitute_shift_definition_id_shift_definitions_id_fk" FOREIGN KEY ("substitute_shift_definition_id") REFERENCES "public"."shift_definitions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_exceptions" ADD CONSTRAINT "shift_calendar_exceptions_revoked_by_users_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_exceptions" ADD CONSTRAINT "shift_calendar_exceptions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_exceptions" ADD CONSTRAINT "shift_calendar_exceptions_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_holidays" ADD CONSTRAINT "shift_calendar_holidays_calendar_id_shift_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "public"."shift_calendars"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_holidays" ADD CONSTRAINT "shift_calendar_holidays_shift_definition_id_shift_definitions_id_fk" FOREIGN KEY ("shift_definition_id") REFERENCES "public"."shift_definitions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_holidays" ADD CONSTRAINT "shift_calendar_holidays_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_holidays" ADD CONSTRAINT "shift_calendar_holidays_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_holidays" ADD CONSTRAINT "shift_calendar_holidays_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_shift_schedules" ADD CONSTRAINT "shift_calendar_shift_schedules_calendar_id_shift_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "public"."shift_calendars"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_shift_schedules" ADD CONSTRAINT "shift_calendar_shift_schedules_shift_definition_id_shift_definitions_id_fk" FOREIGN KEY ("shift_definition_id") REFERENCES "public"."shift_definitions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_shift_schedules" ADD CONSTRAINT "shift_calendar_shift_schedules_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_shift_schedules" ADD CONSTRAINT "shift_calendar_shift_schedules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_shift_schedules" ADD CONSTRAINT "shift_calendar_shift_schedules_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_weekly_off_rules" ADD CONSTRAINT "shift_calendar_weekly_off_rules_calendar_id_shift_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "public"."shift_calendars"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_weekly_off_rules" ADD CONSTRAINT "shift_calendar_weekly_off_rules_shift_definition_id_shift_definitions_id_fk" FOREIGN KEY ("shift_definition_id") REFERENCES "public"."shift_definitions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_weekly_off_rules" ADD CONSTRAINT "shift_calendar_weekly_off_rules_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_weekly_off_rules" ADD CONSTRAINT "shift_calendar_weekly_off_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendar_weekly_off_rules" ADD CONSTRAINT "shift_calendar_weekly_off_rules_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendars" ADD CONSTRAINT "shift_calendars_deactivated_by_users_id_fk" FOREIGN KEY ("deactivated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendars" ADD CONSTRAINT "shift_calendars_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_calendars" ADD CONSTRAINT "shift_calendars_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "shift_cal_exc_active_scope_uq" ON "shift_calendar_exceptions" USING btree ("calendar_id","exception_date",COALESCE("target_shift_definition_id", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "shift_calendar_exceptions"."is_active" = true;--> statement-breakpoint
CREATE INDEX "shift_cal_exc_date_idx" ON "shift_calendar_exceptions" USING btree ("calendar_id","exception_date");--> statement-breakpoint
CREATE INDEX "shift_cal_exc_active_idx" ON "shift_calendar_exceptions" USING btree ("calendar_id","is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "shift_cal_holidays_active_uq" ON "shift_calendar_holidays" USING btree ("calendar_id","holiday_date",COALESCE("shift_definition_id", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "shift_calendar_holidays"."is_active" = true;--> statement-breakpoint
CREATE INDEX "shift_cal_holidays_date_idx" ON "shift_calendar_holidays" USING btree ("calendar_id","holiday_date");--> statement-breakpoint
CREATE INDEX "shift_cal_holidays_active_idx" ON "shift_calendar_holidays" USING btree ("calendar_id","is_active");--> statement-breakpoint
CREATE INDEX "shift_cal_sched_cal_active_idx" ON "shift_calendar_shift_schedules" USING btree ("calendar_id","is_active");--> statement-breakpoint
CREATE INDEX "shift_cal_sched_shift_idx" ON "shift_calendar_shift_schedules" USING btree ("calendar_id","shift_definition_id");--> statement-breakpoint
CREATE INDEX "shift_cal_wo_cal_active_idx" ON "shift_calendar_weekly_off_rules" USING btree ("calendar_id","is_active");--> statement-breakpoint
CREATE INDEX "shift_cal_wo_lookup_idx" ON "shift_calendar_weekly_off_rules" USING btree ("calendar_id","iso_weekday","effective_from","effective_to");--> statement-breakpoint
CREATE UNIQUE INDEX "shift_calendars_code_lower_uq" ON "shift_calendars" USING btree (lower("calendar_code"));--> statement-breakpoint
CREATE UNIQUE INDEX "shift_calendars_one_active_default_uq" ON "shift_calendars" USING btree ("is_default") WHERE "shift_calendars"."is_default" = true AND "shift_calendars"."is_active" = true;--> statement-breakpoint
CREATE INDEX "shift_calendars_is_active_idx" ON "shift_calendars" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "shift_calendars_is_default_idx" ON "shift_calendars" USING btree ("is_default");--> statement-breakpoint
CREATE INDEX "shift_calendars_effective_idx" ON "shift_calendars" USING btree ("effective_from","effective_to");
--> statement-breakpoint

-- Phase 21B.2.1 PostgreSQL lifecycle, immutability, concurrency, and cross-row integrity triggers

CREATE OR REPLACE FUNCTION "public"."fn_guard_shift_calendars_no_delete"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'shift_calendars records cannot be deleted; deactivate instead'
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_shift_calendars_no_delete" ON "public"."shift_calendars";--> statement-breakpoint
CREATE TRIGGER "trg_guard_shift_calendars_no_delete"
BEFORE DELETE ON "public"."shift_calendars"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_shift_calendars_no_delete"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_shift_calendar_weekly_off_rules_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cal_active boolean;
  v_shift_active boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'shift_calendar_weekly_off_rules records are immutable and cannot be deleted'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD."is_active" = false THEN
      RAISE EXCEPTION 'Closed weekly-off rule % is immutable', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."is_active" = true THEN
      RAISE EXCEPTION 'Active weekly-off rule % cannot be mutated in place; close it and create a new rule', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."id" IS DISTINCT FROM OLD."id"
      OR NEW."calendar_id" IS DISTINCT FROM OLD."calendar_id"
      OR NEW."shift_definition_id" IS DISTINCT FROM OLD."shift_definition_id"
      OR NEW."iso_weekday" IS DISTINCT FROM OLD."iso_weekday"
      OR NEW."recurrence_pattern" IS DISTINCT FROM OLD."recurrence_pattern"
      OR NEW."effective_from" IS DISTINCT FROM OLD."effective_from"
      OR NEW."reason" IS DISTINCT FROM OLD."reason"
      OR NEW."created_by" IS DISTINCT FROM OLD."created_by"
      OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
      RAISE EXCEPTION 'Weekly-off rule identity, scope, weekday, and effective_from are immutable when closing'
        USING ERRCODE = 'check_violation';
    END IF;
    IF OLD."effective_to" IS NOT NULL AND (NEW."effective_to" IS NULL OR NEW."effective_to" > OLD."effective_to") THEN
      RAISE EXCEPTION 'Closed effective_to on weekly-off rule % cannot be reopened or extended', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- INSERT
  SELECT "is_active"
  INTO v_cal_active
  FROM "public"."shift_calendars"
  WHERE "id" = NEW."calendar_id"
  FOR UPDATE;

  IF NOT FOUND OR v_cal_active = false THEN
    RAISE EXCEPTION 'Cannot add weekly-off rule to missing or inactive shift calendar %', NEW."calendar_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."shift_definition_id" IS NOT NULL THEN
    SELECT "is_active"
    INTO v_shift_active
    FROM "public"."shift_definitions"
    WHERE "id" = NEW."shift_definition_id"
    FOR SHARE;
    IF NOT FOUND OR v_shift_active = false THEN
      RAISE EXCEPTION 'Cannot scope weekly-off rule to missing or inactive shift definition %', NEW."shift_definition_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "public"."shift_calendar_weekly_off_rules" r
    WHERE r."calendar_id" = NEW."calendar_id"
      AND r."id" <> NEW."id"
      AND r."iso_weekday" = NEW."iso_weekday"
      AND COALESCE(r."shift_definition_id", '00000000-0000-0000-0000-000000000000'::uuid)
        = COALESCE(NEW."shift_definition_id", '00000000-0000-0000-0000-000000000000'::uuid)
      AND daterange(r."effective_from", COALESCE(r."effective_to", 'infinity'::date), '[]')
       && daterange(NEW."effective_from", COALESCE(NEW."effective_to", 'infinity'::date), '[]')
  ) THEN
    RAISE EXCEPTION 'Overlapping weekly-off rule for calendar %, weekday %, effective [%, %]',
      NEW."calendar_id", NEW."iso_weekday", NEW."effective_from", COALESCE(NEW."effective_to"::text, 'infinity')
      USING ERRCODE = 'exclusion_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_shift_calendar_weekly_off_rules_integrity" ON "public"."shift_calendar_weekly_off_rules";--> statement-breakpoint
CREATE TRIGGER "trg_guard_shift_calendar_weekly_off_rules_integrity"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."shift_calendar_weekly_off_rules"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_shift_calendar_weekly_off_rules_integrity"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_shift_calendar_shift_schedules_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cal_active boolean;
  v_shift_active boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'shift_calendar_shift_schedules records are immutable and cannot be deleted'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD."is_active" = false THEN
      RAISE EXCEPTION 'Closed shift schedule % is immutable', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."is_active" = true THEN
      RAISE EXCEPTION 'Active shift schedule % cannot be mutated in place; close it and create a new schedule', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."id" IS DISTINCT FROM OLD."id"
      OR NEW."calendar_id" IS DISTINCT FROM OLD."calendar_id"
      OR NEW."shift_definition_id" IS DISTINCT FROM OLD."shift_definition_id"
      OR NEW."iso_weekday" IS DISTINCT FROM OLD."iso_weekday"
      OR NEW."effective_from" IS DISTINCT FROM OLD."effective_from"
      OR NEW."reason" IS DISTINCT FROM OLD."reason"
      OR NEW."created_by" IS DISTINCT FROM OLD."created_by"
      OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
      RAISE EXCEPTION 'Shift schedule identity, shift reference, weekday, and effective_from are immutable when closing'
        USING ERRCODE = 'check_violation';
    END IF;
    IF OLD."effective_to" IS NOT NULL AND (NEW."effective_to" IS NULL OR NEW."effective_to" > OLD."effective_to") THEN
      RAISE EXCEPTION 'Closed effective_to on shift schedule % cannot be reopened or extended', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- INSERT
  SELECT "is_active"
  INTO v_cal_active
  FROM "public"."shift_calendars"
  WHERE "id" = NEW."calendar_id"
  FOR UPDATE;

  IF NOT FOUND OR v_cal_active = false THEN
    RAISE EXCEPTION 'Cannot add shift schedule to missing or inactive shift calendar %', NEW."calendar_id"
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT "is_active"
  INTO v_shift_active
  FROM "public"."shift_definitions"
  WHERE "id" = NEW."shift_definition_id"
  FOR SHARE;

  IF NOT FOUND OR v_shift_active = false THEN
    RAISE EXCEPTION 'Cannot schedule missing or inactive shift definition %', NEW."shift_definition_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "public"."shift_calendar_shift_schedules" s
    WHERE s."calendar_id" = NEW."calendar_id"
      AND s."shift_definition_id" = NEW."shift_definition_id"
      AND s."id" <> NEW."id"
      AND (s."iso_weekday" IS NULL OR NEW."iso_weekday" IS NULL OR s."iso_weekday" = NEW."iso_weekday")
      AND daterange(s."effective_from", COALESCE(s."effective_to", 'infinity'::date), '[]')
       && daterange(NEW."effective_from", COALESCE(NEW."effective_to", 'infinity'::date), '[]')
  ) THEN
    RAISE EXCEPTION 'Overlapping shift schedule for calendar %, shift %',
      NEW."calendar_id", NEW."shift_definition_id"
      USING ERRCODE = 'exclusion_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_shift_calendar_shift_schedules_integrity" ON "public"."shift_calendar_shift_schedules";--> statement-breakpoint
CREATE TRIGGER "trg_guard_shift_calendar_shift_schedules_integrity"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."shift_calendar_shift_schedules"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_shift_calendar_shift_schedules_integrity"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_shift_calendar_holidays_lifecycle"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cal_active boolean;
  v_cal_from date;
  v_cal_to date;
  v_shift_active boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'shift_calendar_holidays records cannot be deleted; cancel with reason instead'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD."is_active" = false THEN
      RAISE EXCEPTION 'Cancelled holiday % is immutable', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."is_active" = true THEN
      RAISE EXCEPTION 'Active holiday % cannot be rewritten; cancel and recreate if needed', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."id" IS DISTINCT FROM OLD."id"
      OR NEW."calendar_id" IS DISTINCT FROM OLD."calendar_id"
      OR NEW."holiday_date" IS DISTINCT FROM OLD."holiday_date"
      OR NEW."holiday_name" IS DISTINCT FROM OLD."holiday_name"
      OR NEW."description" IS DISTINCT FROM OLD."description"
      OR NEW."holiday_type" IS DISTINCT FROM OLD."holiday_type"
      OR NEW."shift_definition_id" IS DISTINCT FROM OLD."shift_definition_id"
      OR NEW."created_by" IS DISTINCT FROM OLD."created_by"
      OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
      RAISE EXCEPTION 'Holiday core identity, date, type, and scope are immutable on cancellation'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- INSERT
  SELECT "is_active", "effective_from", "effective_to"
  INTO v_cal_active, v_cal_from, v_cal_to
  FROM "public"."shift_calendars"
  WHERE "id" = NEW."calendar_id"
  FOR UPDATE;

  IF NOT FOUND OR v_cal_active = false THEN
    RAISE EXCEPTION 'Cannot add holiday to missing or inactive shift calendar %', NEW."calendar_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."holiday_date" < v_cal_from OR (v_cal_to IS NOT NULL AND NEW."holiday_date" > v_cal_to) THEN
    RAISE EXCEPTION 'Holiday date % falls outside calendar effective window [%, %]',
      NEW."holiday_date", v_cal_from, COALESCE(v_cal_to::text, 'infinity')
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."shift_definition_id" IS NOT NULL THEN
    SELECT "is_active"
    INTO v_shift_active
    FROM "public"."shift_definitions"
    WHERE "id" = NEW."shift_definition_id"
    FOR SHARE;
    IF NOT FOUND OR v_shift_active = false THEN
      RAISE EXCEPTION 'Cannot scope holiday to missing or inactive shift definition %', NEW."shift_definition_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_shift_calendar_holidays_lifecycle" ON "public"."shift_calendar_holidays";--> statement-breakpoint
CREATE TRIGGER "trg_guard_shift_calendar_holidays_lifecycle"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."shift_calendar_holidays"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_shift_calendar_holidays_lifecycle"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_shift_calendar_exceptions_lifecycle"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cal_active boolean;
  v_cal_from date;
  v_cal_to date;
  v_shift_active boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'shift_calendar_exceptions records are append-only and cannot be deleted'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD."is_active" = false THEN
      RAISE EXCEPTION 'Revoked calendar exception % is immutable', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."is_active" = true THEN
      RAISE EXCEPTION 'Active calendar exception % cannot be rewritten; revoke it instead', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."id" IS DISTINCT FROM OLD."id"
      OR NEW."calendar_id" IS DISTINCT FROM OLD."calendar_id"
      OR NEW."exception_date" IS DISTINCT FROM OLD."exception_date"
      OR NEW."exception_type" IS DISTINCT FROM OLD."exception_type"
      OR NEW."target_shift_definition_id" IS DISTINCT FROM OLD."target_shift_definition_id"
      OR NEW."substitute_shift_definition_id" IS DISTINCT FROM OLD."substitute_shift_definition_id"
      OR NEW."reason" IS DISTINCT FROM OLD."reason"
      OR NEW."created_by" IS DISTINCT FROM OLD."created_by"
      OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
      RAISE EXCEPTION 'Calendar exception identity, date, type, shift references, and reason are immutable on revocation'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- INSERT
  SELECT "is_active", "effective_from", "effective_to"
  INTO v_cal_active, v_cal_from, v_cal_to
  FROM "public"."shift_calendars"
  WHERE "id" = NEW."calendar_id"
  FOR UPDATE;

  IF NOT FOUND OR v_cal_active = false THEN
    RAISE EXCEPTION 'Cannot add exception to missing or inactive shift calendar %', NEW."calendar_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."exception_date" < v_cal_from OR (v_cal_to IS NOT NULL AND NEW."exception_date" > v_cal_to) THEN
    RAISE EXCEPTION 'Exception date % falls outside calendar effective window [%, %]',
      NEW."exception_date", v_cal_from, COALESCE(v_cal_to::text, 'infinity')
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."target_shift_definition_id" IS NOT NULL THEN
    SELECT "is_active"
    INTO v_shift_active
    FROM "public"."shift_definitions"
    WHERE "id" = NEW."target_shift_definition_id"
    FOR SHARE;
    IF NOT FOUND OR v_shift_active = false THEN
      RAISE EXCEPTION 'Target shift definition % is missing or inactive', NEW."target_shift_definition_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."substitute_shift_definition_id" IS NOT NULL THEN
    SELECT "is_active"
    INTO v_shift_active
    FROM "public"."shift_definitions"
    WHERE "id" = NEW."substitute_shift_definition_id"
    FOR SHARE;
    IF NOT FOUND OR v_shift_active = false THEN
      RAISE EXCEPTION 'Substitute shift definition % is missing or inactive', NEW."substitute_shift_definition_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_shift_calendar_exceptions_lifecycle" ON "public"."shift_calendar_exceptions";--> statement-breakpoint
CREATE TRIGGER "trg_guard_shift_calendar_exceptions_lifecycle"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."shift_calendar_exceptions"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_shift_calendar_exceptions_lifecycle"();
