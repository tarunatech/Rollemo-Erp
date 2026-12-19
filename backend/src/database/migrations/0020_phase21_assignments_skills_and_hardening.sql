CREATE TYPE "public"."employee_shift_assignment_status" AS ENUM('ACTIVE', 'CLOSED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."employee_skill_document_kind" AS ENUM('CERTIFICATE', 'TRAINING_RECORD', 'ASSESSMENT_EVIDENCE', 'VERIFICATION_EVIDENCE');--> statement-breakpoint
CREATE TYPE "public"."employee_skill_status" AS ENUM('DRAFT', 'PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'EXPIRED', 'REVOKED', 'SUPERSEDED');--> statement-breakpoint
CREATE TABLE "employee_shift_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" uuid NOT NULL,
	"shift_definition_id" uuid NOT NULL,
	"calendar_id" uuid NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"status" "employee_shift_assignment_status" DEFAULT 'ACTIVE' NOT NULL,
	"assignment_reason" text NOT NULL,
	"notes" text,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"close_reason" text,
	"superseded_by_assignment_id" uuid,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancellation_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "emp_shift_assign_effective_range_chk" CHECK ("employee_shift_assignments"."effective_to" IS NULL OR "employee_shift_assignments"."effective_to" >= "employee_shift_assignments"."effective_from"),
	CONSTRAINT "emp_shift_assign_reason_nonempty_chk" CHECK (length(btrim("employee_shift_assignments"."assignment_reason")) >= 3),
	CONSTRAINT "emp_shift_assign_status_meta_chk" CHECK (("employee_shift_assignments"."status" = 'ACTIVE' AND "employee_shift_assignments"."closed_at" IS NULL AND "employee_shift_assignments"."cancelled_at" IS NULL) OR ("employee_shift_assignments"."status" = 'CLOSED' AND "employee_shift_assignments"."closed_at" IS NOT NULL AND "employee_shift_assignments"."effective_to" IS NOT NULL AND length(btrim("employee_shift_assignments"."close_reason")) >= 3 AND "employee_shift_assignments"."cancelled_at" IS NULL) OR ("employee_shift_assignments"."status" = 'CANCELLED' AND "employee_shift_assignments"."cancelled_at" IS NOT NULL AND length(btrim("employee_shift_assignments"."cancellation_reason")) >= 3 AND "employee_shift_assignments"."closed_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "employee_skill_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_skill_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"document_kind" "employee_skill_document_kind" NOT NULL,
	"remarks" text,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "employee_skills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employee_id" uuid NOT NULL,
	"skill_id" uuid NOT NULL,
	"proficiency_level_id" uuid NOT NULL,
	"assessment_date" date NOT NULL,
	"expiry_date" date,
	"status" "employee_skill_status" DEFAULT 'DRAFT' NOT NULL,
	"competency_notes" text,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"submission_notes" text,
	"verified_by" uuid,
	"verified_at" timestamp with time zone,
	"verification_reason" text,
	"rejected_by" uuid,
	"rejected_at" timestamp with time zone,
	"rejection_reason" text,
	"revoked_by" uuid,
	"revoked_at" timestamp with time zone,
	"revocation_reason" text,
	"supersedes_record_id" uuid,
	"superseded_at" timestamp with time zone,
	"superseded_by" uuid,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employee_skills_expiry_ge_assessment_chk" CHECK ("employee_skills"."expiry_date" IS NULL OR "employee_skills"."expiry_date" >= "employee_skills"."assessment_date"),
	CONSTRAINT "employee_skills_no_self_verify_chk" CHECK ("employee_skills"."verified_by" IS NULL OR (("employee_skills"."created_by" IS NULL OR "employee_skills"."verified_by" <> "employee_skills"."created_by") AND ("employee_skills"."submitted_by" IS NULL OR "employee_skills"."verified_by" <> "employee_skills"."submitted_by")))
);
--> statement-breakpoint
CREATE TABLE "skill_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_code" varchar(32) NOT NULL,
	"category_name" varchar(120) NOT NULL,
	"description" text,
	"display_order" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"deactivated_at" timestamp with time zone,
	"deactivated_by" uuid,
	"deactivation_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "skill_categories_code_nonempty_chk" CHECK (length(btrim("skill_categories"."category_code")) >= 2),
	CONSTRAINT "skill_categories_code_upper_chk" CHECK ("skill_categories"."category_code" = upper(btrim("skill_categories"."category_code"))),
	CONSTRAINT "skill_categories_name_nonempty_chk" CHECK (length(btrim("skill_categories"."category_name")) >= 2),
	CONSTRAINT "skill_categories_order_pos_chk" CHECK ("skill_categories"."display_order" >= 1),
	CONSTRAINT "skill_categories_deact_meta_chk" CHECK (("skill_categories"."is_active" = true AND "skill_categories"."deactivated_at" IS NULL) OR ("skill_categories"."is_active" = false AND "skill_categories"."deactivated_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "skill_definitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid NOT NULL,
	"proficiency_scale_id" uuid NOT NULL,
	"skill_code" varchar(32) NOT NULL,
	"skill_name" varchar(150) NOT NULL,
	"description" text,
	"requires_verification" boolean DEFAULT true NOT NULL,
	"requires_expiry" boolean DEFAULT false NOT NULL,
	"default_validity_days" integer,
	"requires_evidence" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"deactivated_at" timestamp with time zone,
	"deactivated_by" uuid,
	"deactivation_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "skill_defs_code_nonempty_chk" CHECK (length(btrim("skill_definitions"."skill_code")) >= 2),
	CONSTRAINT "skill_defs_code_upper_chk" CHECK ("skill_definitions"."skill_code" = upper(btrim("skill_definitions"."skill_code"))),
	CONSTRAINT "skill_defs_name_nonempty_chk" CHECK (length(btrim("skill_definitions"."skill_name")) >= 2),
	CONSTRAINT "skill_defs_validity_days_pos_chk" CHECK ("skill_definitions"."default_validity_days" IS NULL OR "skill_definitions"."default_validity_days" > 0),
	CONSTRAINT "skill_defs_deact_meta_chk" CHECK (("skill_definitions"."is_active" = true AND "skill_definitions"."deactivated_at" IS NULL) OR ("skill_definitions"."is_active" = false AND "skill_definitions"."deactivated_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "skill_proficiency_levels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scale_id" uuid NOT NULL,
	"level_rank" integer NOT NULL,
	"level_code" varchar(32) NOT NULL,
	"level_name" varchar(100) NOT NULL,
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "skill_prof_levels_rank_pos_chk" CHECK ("skill_proficiency_levels"."level_rank" >= 1),
	CONSTRAINT "skill_prof_levels_code_nonempty_chk" CHECK (length(btrim("skill_proficiency_levels"."level_code")) >= 1),
	CONSTRAINT "skill_prof_levels_code_upper_chk" CHECK ("skill_proficiency_levels"."level_code" = upper(btrim("skill_proficiency_levels"."level_code"))),
	CONSTRAINT "skill_prof_levels_name_nonempty_chk" CHECK (length(btrim("skill_proficiency_levels"."level_name")) >= 1)
);
--> statement-breakpoint
CREATE TABLE "skill_proficiency_scales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scale_code" varchar(32) NOT NULL,
	"scale_name" varchar(120) NOT NULL,
	"description" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"deactivated_at" timestamp with time zone,
	"deactivated_by" uuid,
	"deactivation_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "skill_prof_scales_code_nonempty_chk" CHECK (length(btrim("skill_proficiency_scales"."scale_code")) >= 2),
	CONSTRAINT "skill_prof_scales_code_upper_chk" CHECK ("skill_proficiency_scales"."scale_code" = upper(btrim("skill_proficiency_scales"."scale_code"))),
	CONSTRAINT "skill_prof_scales_name_nonempty_chk" CHECK (length(btrim("skill_proficiency_scales"."scale_name")) >= 2)
);
--> statement-breakpoint
ALTER TABLE "shift_definitions" ADD COLUMN "deactivated_effective_date" date;--> statement-breakpoint
ALTER TABLE "shift_calendars" ADD COLUMN "deactivated_effective_date" date;--> statement-breakpoint
ALTER TABLE "employee_shift_assignments" ADD CONSTRAINT "employee_shift_assignments_employee_id_employee_profiles_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employee_profiles"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_shift_assignments" ADD CONSTRAINT "employee_shift_assignments_shift_definition_id_shift_definitions_id_fk" FOREIGN KEY ("shift_definition_id") REFERENCES "public"."shift_definitions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_shift_assignments" ADD CONSTRAINT "employee_shift_assignments_calendar_id_shift_calendars_id_fk" FOREIGN KEY ("calendar_id") REFERENCES "public"."shift_calendars"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_shift_assignments" ADD CONSTRAINT "employee_shift_assignments_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_shift_assignments" ADD CONSTRAINT "employee_shift_assignments_superseded_by_assignment_id_employee_shift_assignments_id_fk" FOREIGN KEY ("superseded_by_assignment_id") REFERENCES "public"."employee_shift_assignments"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_shift_assignments" ADD CONSTRAINT "employee_shift_assignments_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_shift_assignments" ADD CONSTRAINT "employee_shift_assignments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_shift_assignments" ADD CONSTRAINT "employee_shift_assignments_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_skill_documents" ADD CONSTRAINT "employee_skill_documents_employee_skill_id_employee_skills_id_fk" FOREIGN KEY ("employee_skill_id") REFERENCES "public"."employee_skills"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_skill_documents" ADD CONSTRAINT "employee_skill_documents_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_skill_documents" ADD CONSTRAINT "employee_skill_documents_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_skills" ADD CONSTRAINT "employee_skills_employee_id_employee_profiles_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employee_profiles"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_skills" ADD CONSTRAINT "employee_skills_skill_id_skill_definitions_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skill_definitions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_skills" ADD CONSTRAINT "employee_skills_proficiency_level_id_skill_proficiency_levels_id_fk" FOREIGN KEY ("proficiency_level_id") REFERENCES "public"."skill_proficiency_levels"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_skills" ADD CONSTRAINT "employee_skills_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_skills" ADD CONSTRAINT "employee_skills_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_skills" ADD CONSTRAINT "employee_skills_rejected_by_users_id_fk" FOREIGN KEY ("rejected_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_skills" ADD CONSTRAINT "employee_skills_revoked_by_users_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_skills" ADD CONSTRAINT "employee_skills_supersedes_record_id_employee_skills_id_fk" FOREIGN KEY ("supersedes_record_id") REFERENCES "public"."employee_skills"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_skills" ADD CONSTRAINT "employee_skills_superseded_by_users_id_fk" FOREIGN KEY ("superseded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_skills" ADD CONSTRAINT "employee_skills_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_skills" ADD CONSTRAINT "employee_skills_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "skill_categories" ADD CONSTRAINT "skill_categories_deactivated_by_users_id_fk" FOREIGN KEY ("deactivated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "skill_categories" ADD CONSTRAINT "skill_categories_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "skill_categories" ADD CONSTRAINT "skill_categories_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "skill_definitions" ADD CONSTRAINT "skill_definitions_category_id_skill_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."skill_categories"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "skill_definitions" ADD CONSTRAINT "skill_definitions_proficiency_scale_id_skill_proficiency_scales_id_fk" FOREIGN KEY ("proficiency_scale_id") REFERENCES "public"."skill_proficiency_scales"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "skill_definitions" ADD CONSTRAINT "skill_definitions_deactivated_by_users_id_fk" FOREIGN KEY ("deactivated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "skill_definitions" ADD CONSTRAINT "skill_definitions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "skill_definitions" ADD CONSTRAINT "skill_definitions_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "skill_proficiency_levels" ADD CONSTRAINT "skill_proficiency_levels_scale_id_skill_proficiency_scales_id_fk" FOREIGN KEY ("scale_id") REFERENCES "public"."skill_proficiency_scales"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "skill_proficiency_scales" ADD CONSTRAINT "skill_proficiency_scales_deactivated_by_users_id_fk" FOREIGN KEY ("deactivated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "skill_proficiency_scales" ADD CONSTRAINT "skill_proficiency_scales_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "skill_proficiency_scales" ADD CONSTRAINT "skill_proficiency_scales_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "emp_shift_assign_emp_status_idx" ON "employee_shift_assignments" USING btree ("employee_id","status");--> statement-breakpoint
CREATE INDEX "emp_shift_assign_emp_dates_idx" ON "employee_shift_assignments" USING btree ("employee_id","effective_from","effective_to");--> statement-breakpoint
CREATE INDEX "emp_shift_assign_shift_idx" ON "employee_shift_assignments" USING btree ("shift_definition_id","status");--> statement-breakpoint
CREATE INDEX "emp_shift_assign_cal_idx" ON "employee_shift_assignments" USING btree ("calendar_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "employee_skill_docs_rec_doc_uq" ON "employee_skill_documents" USING btree ("employee_skill_id","document_id");--> statement-breakpoint
CREATE INDEX "employee_skill_docs_rec_idx" ON "employee_skill_documents" USING btree ("employee_skill_id");--> statement-breakpoint
CREATE INDEX "employee_skill_docs_doc_idx" ON "employee_skill_documents" USING btree ("document_id");--> statement-breakpoint
CREATE UNIQUE INDEX "employee_skills_one_open_per_emp_skill_uq" ON "employee_skills" USING btree ("employee_id","skill_id") WHERE "employee_skills"."status" IN ('DRAFT', 'PENDING_VERIFICATION', 'VERIFIED');--> statement-breakpoint
CREATE INDEX "employee_skills_emp_status_idx" ON "employee_skills" USING btree ("employee_id","status");--> statement-breakpoint
CREATE INDEX "employee_skills_skill_status_idx" ON "employee_skills" USING btree ("skill_id","status");--> statement-breakpoint
CREATE INDEX "employee_skills_expiry_idx" ON "employee_skills" USING btree ("expiry_date","status");--> statement-breakpoint
CREATE UNIQUE INDEX "skill_categories_code_lower_uq" ON "skill_categories" USING btree (lower("category_code"));--> statement-breakpoint
CREATE INDEX "skill_categories_active_idx" ON "skill_categories" USING btree ("is_active","display_order");--> statement-breakpoint
CREATE UNIQUE INDEX "skill_defs_code_lower_uq" ON "skill_definitions" USING btree (lower("skill_code"));--> statement-breakpoint
CREATE INDEX "skill_defs_cat_active_idx" ON "skill_definitions" USING btree ("category_id","is_active");--> statement-breakpoint
CREATE INDEX "skill_defs_scale_idx" ON "skill_definitions" USING btree ("proficiency_scale_id");--> statement-breakpoint
CREATE UNIQUE INDEX "skill_prof_levels_scale_rank_uq" ON "skill_proficiency_levels" USING btree ("scale_id","level_rank");--> statement-breakpoint
CREATE UNIQUE INDEX "skill_prof_levels_scale_code_lower_uq" ON "skill_proficiency_levels" USING btree ("scale_id",lower("level_code"));--> statement-breakpoint
CREATE INDEX "skill_prof_levels_scale_idx" ON "skill_proficiency_levels" USING btree ("scale_id","level_rank");--> statement-breakpoint
CREATE UNIQUE INDEX "skill_prof_scales_code_lower_uq" ON "skill_proficiency_scales" USING btree (lower("scale_code"));--> statement-breakpoint
CREATE UNIQUE INDEX "skill_prof_scales_one_active_default_uq" ON "skill_proficiency_scales" USING btree ("is_default") WHERE "skill_proficiency_scales"."is_default" = true AND "skill_proficiency_scales"."is_active" = true;--> statement-breakpoint
CREATE INDEX "skill_prof_scales_active_idx" ON "skill_proficiency_scales" USING btree ("is_active");--> statement-breakpoint

-- Phase 21 Calendar Hardening, Shift Assignments & Skill Matrix PostgreSQL Triggers

CREATE OR REPLACE FUNCTION "public"."fn_guard_shift_calendars_update_window"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."calendar_code" IS DISTINCT FROM OLD."calendar_code"
    OR NEW."effective_from" IS DISTINCT FROM OLD."effective_from"
    OR NEW."created_by" IS DISTINCT FROM OLD."created_by"
    OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'Shift calendar id, code, effective_from, created_by, and created_at are immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."effective_to" IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM "public"."shift_calendar_holidays" h
      WHERE h."calendar_id" = NEW."id"
        AND h."is_active" = true
        AND h."holiday_date" > NEW."effective_to"
    ) THEN
      RAISE EXCEPTION 'Cannot set calendar effective_to to % while active holidays exist after that date', NEW."effective_to"
        USING ERRCODE = 'check_violation';
    END IF;

    IF EXISTS (
      SELECT 1 FROM "public"."shift_calendar_exceptions" e
      WHERE e."calendar_id" = NEW."id"
        AND e."is_active" = true
        AND e."exception_date" > NEW."effective_to"
    ) THEN
      RAISE EXCEPTION 'Cannot set calendar effective_to to % while active exceptions exist after that date', NEW."effective_to"
        USING ERRCODE = 'check_violation';
    END IF;

    IF EXISTS (
      SELECT 1 FROM "public"."shift_calendar_weekly_off_rules" w
      WHERE w."calendar_id" = NEW."id"
        AND w."is_active" = true
        AND (w."effective_from" > NEW."effective_to" OR (w."effective_to" IS NOT NULL AND w."effective_to" > NEW."effective_to"))
    ) THEN
      RAISE EXCEPTION 'Cannot set calendar effective_to to % while active weekly-off rules extend beyond that date', NEW."effective_to"
        USING ERRCODE = 'check_violation';
    END IF;

    IF EXISTS (
      SELECT 1 FROM "public"."shift_calendar_shift_schedules" s
      WHERE s."calendar_id" = NEW."id"
        AND s."is_active" = true
        AND (s."effective_from" > NEW."effective_to" OR (s."effective_to" IS NOT NULL AND s."effective_to" > NEW."effective_to"))
    ) THEN
      RAISE EXCEPTION 'Cannot set calendar effective_to to % while active shift schedules extend beyond that date', NEW."effective_to"
        USING ERRCODE = 'check_violation';
    END IF;

    IF EXISTS (
      SELECT 1 FROM "public"."employee_shift_assignments" a
      WHERE a."calendar_id" = NEW."id"
        AND a."status" = 'ACTIVE'
        AND (a."effective_from" > NEW."effective_to" OR (a."effective_to" IS NOT NULL AND a."effective_to" > NEW."effective_to"))
    ) THEN
      RAISE EXCEPTION 'Cannot set calendar effective_to to % while active shift assignments extend beyond that date', NEW."effective_to"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_shift_calendars_update_window" ON "public"."shift_calendars";--> statement-breakpoint
CREATE TRIGGER "trg_guard_shift_calendars_update_window"
BEFORE UPDATE ON "public"."shift_calendars"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_shift_calendars_update_window"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_shift_calendar_weekly_off_rules_integrity"()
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

  SELECT "is_active", "effective_from", "effective_to"
  INTO v_cal_active, v_cal_from, v_cal_to
  FROM "public"."shift_calendars"
  WHERE "id" = NEW."calendar_id"
  FOR UPDATE;

  IF NOT FOUND OR v_cal_active = false THEN
    RAISE EXCEPTION 'Cannot add weekly-off rule to missing or inactive shift calendar %', NEW."calendar_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."effective_from" < v_cal_from
    OR (v_cal_to IS NOT NULL AND (NEW."effective_from" > v_cal_to OR (NEW."effective_to" IS NOT NULL AND NEW."effective_to" > v_cal_to))) THEN
    RAISE EXCEPTION 'Weekly-off rule effective window [%, %] falls outside calendar effective window [%, %]',
      NEW."effective_from", COALESCE(NEW."effective_to"::text, 'infinity'), v_cal_from, COALESCE(v_cal_to::text, 'infinity')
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

CREATE OR REPLACE FUNCTION "public"."fn_guard_shift_calendar_shift_schedules_integrity"()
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

  SELECT "is_active", "effective_from", "effective_to"
  INTO v_cal_active, v_cal_from, v_cal_to
  FROM "public"."shift_calendars"
  WHERE "id" = NEW."calendar_id"
  FOR UPDATE;

  IF NOT FOUND OR v_cal_active = false THEN
    RAISE EXCEPTION 'Cannot add shift schedule to missing or inactive shift calendar %', NEW."calendar_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."effective_from" < v_cal_from
    OR (v_cal_to IS NOT NULL AND (NEW."effective_from" > v_cal_to OR (NEW."effective_to" IS NOT NULL AND NEW."effective_to" > v_cal_to))) THEN
    RAISE EXCEPTION 'Shift schedule effective window [%, %] falls outside calendar effective window [%, %]',
      NEW."effective_from", COALESCE(NEW."effective_to"::text, 'infinity'), v_cal_from, COALESCE(v_cal_to::text, 'infinity')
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

CREATE OR REPLACE FUNCTION "public"."fn_guard_employee_shift_assignments_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_emp_active boolean;
  v_emp_status "public"."employment_status";
  v_shift_active boolean;
  v_cal_active boolean;
  v_cal_from date;
  v_cal_to date;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'employee_shift_assignments records are immutable history and cannot be deleted; close or cancel instead'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Allow a single-step link of superseded_by_assignment_id right after closing an assignment
    IF OLD."status" = 'CLOSED' AND NEW."status" = 'CLOSED'
      AND OLD."superseded_by_assignment_id" IS NULL
      AND NEW."superseded_by_assignment_id" IS NOT NULL
      AND NEW."id" IS NOT DISTINCT FROM OLD."id"
      AND NEW."employee_id" IS NOT DISTINCT FROM OLD."employee_id"
      AND NEW."shift_definition_id" IS NOT DISTINCT FROM OLD."shift_definition_id"
      AND NEW."calendar_id" IS NOT DISTINCT FROM OLD."calendar_id"
      AND NEW."effective_from" IS NOT DISTINCT FROM OLD."effective_from"
      AND NEW."effective_to" IS NOT DISTINCT FROM OLD."effective_to"
      AND NEW."assignment_reason" IS NOT DISTINCT FROM OLD."assignment_reason"
      AND NEW."closed_at" IS NOT DISTINCT FROM OLD."closed_at"
      AND NEW."closed_by" IS NOT DISTINCT FROM OLD."closed_by"
      AND NEW."close_reason" IS NOT DISTINCT FROM OLD."close_reason" THEN
      RETURN NEW;
    END IF;

    IF OLD."status" IN ('CLOSED', 'CANCELLED') THEN
      RAISE EXCEPTION 'Terminal employee shift assignment % (status: %) is immutable', OLD."id", OLD."status"
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."id" IS DISTINCT FROM OLD."id"
      OR NEW."employee_id" IS DISTINCT FROM OLD."employee_id"
      OR NEW."shift_definition_id" IS DISTINCT FROM OLD."shift_definition_id"
      OR NEW."calendar_id" IS DISTINCT FROM OLD."calendar_id"
      OR NEW."effective_from" IS DISTINCT FROM OLD."effective_from"
      OR NEW."assignment_reason" IS DISTINCT FROM OLD."assignment_reason"
      OR NEW."created_by" IS DISTINCT FROM OLD."created_by"
      OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
      RAISE EXCEPTION 'Core assignment identity, employee, shift, calendar, and effective_from are immutable'
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD."effective_to" IS NOT NULL AND NEW."status" <> 'CANCELLED' AND (NEW."effective_to" IS NULL OR NEW."effective_to" > OLD."effective_to") THEN
      RAISE EXCEPTION 'Bounded assignment effective_to cannot be extended past %', OLD."effective_to"
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."status" <> 'CANCELLED' AND EXISTS (
      SELECT 1
      FROM "public"."employee_shift_assignments" a
      WHERE a."employee_id" = NEW."employee_id"
        AND a."id" <> NEW."id"
        AND a."status" <> 'CANCELLED'
        AND daterange(a."effective_from", COALESCE(a."effective_to", 'infinity'::date), '[]')
         && daterange(NEW."effective_from", COALESCE(NEW."effective_to", 'infinity'::date), '[]')
    ) THEN
      RAISE EXCEPTION 'Overlapping shift assignment exists for employee % across [%, %]',
        NEW."employee_id", NEW."effective_from", COALESCE(NEW."effective_to"::text, 'infinity')
        USING ERRCODE = 'exclusion_violation';
    END IF;

    RETURN NEW;
  END IF;

  -- INSERT
  SELECT "is_active", "employment_status"
  INTO v_emp_active, v_emp_status
  FROM "public"."employee_profiles"
  WHERE "id" = NEW."employee_id"
  FOR UPDATE;

  IF NOT FOUND OR v_emp_active = false OR v_emp_status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'Employee % is missing or not eligible (ACTIVE) for shift assignment', NEW."employee_id"
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT "is_active"
  INTO v_shift_active
  FROM "public"."shift_definitions"
  WHERE "id" = NEW."shift_definition_id"
  FOR SHARE;

  IF NOT FOUND OR v_shift_active = false THEN
    RAISE EXCEPTION 'Shift definition % is missing or inactive', NEW."shift_definition_id"
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT "is_active", "effective_from", "effective_to"
  INTO v_cal_active, v_cal_from, v_cal_to
  FROM "public"."shift_calendars"
  WHERE "id" = NEW."calendar_id"
  FOR SHARE;

  IF NOT FOUND OR v_cal_active = false THEN
    RAISE EXCEPTION 'Shift calendar % is missing or inactive', NEW."calendar_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."effective_from" < v_cal_from
    OR (v_cal_to IS NOT NULL AND (NEW."effective_from" > v_cal_to OR (NEW."effective_to" IS NOT NULL AND NEW."effective_to" > v_cal_to))) THEN
    RAISE EXCEPTION 'Shift assignment window [%, %] falls outside calendar effective window [%, %]',
      NEW."effective_from", COALESCE(NEW."effective_to"::text, 'infinity'), v_cal_from, COALESCE(v_cal_to::text, 'infinity')
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM "public"."shift_definition_revisions" r
    WHERE r."shift_definition_id" = NEW."shift_definition_id"
      AND r."effective_from" <= NEW."effective_from"
      AND (r."effective_to" IS NULL OR r."effective_to" >= NEW."effective_from")
  ) THEN
    RAISE EXCEPTION 'Shift definition % has no applicable revision on assignment effective_from %',
      NEW."shift_definition_id", NEW."effective_from"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM "public"."shift_calendar_shift_schedules" sc
    WHERE sc."calendar_id" = NEW."calendar_id"
      AND sc."shift_definition_id" = NEW."shift_definition_id"
      AND sc."is_active" = true
      AND daterange(sc."effective_from", COALESCE(sc."effective_to", 'infinity'::date), '[]')
       && daterange(NEW."effective_from", COALESCE(NEW."effective_to", 'infinity'::date), '[]')
  ) THEN
    RAISE EXCEPTION 'Shift definition % is not actively scheduled on shift calendar % across [%, %]',
      NEW."shift_definition_id", NEW."calendar_id", NEW."effective_from", COALESCE(NEW."effective_to"::text, 'infinity')
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."status" <> 'CANCELLED' AND EXISTS (
    SELECT 1
    FROM "public"."employee_shift_assignments" a
    WHERE a."employee_id" = NEW."employee_id"
      AND a."id" <> NEW."id"
      AND a."status" <> 'CANCELLED'
      AND daterange(a."effective_from", COALESCE(a."effective_to", 'infinity'::date), '[]')
       && daterange(NEW."effective_from", COALESCE(NEW."effective_to", 'infinity'::date), '[]')
  ) THEN
    RAISE EXCEPTION 'Overlapping shift assignment exists for employee % across [%, %]',
      NEW."employee_id", NEW."effective_from", COALESCE(NEW."effective_to"::text, 'infinity')
      USING ERRCODE = 'exclusion_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_employee_shift_assignments_integrity" ON "public"."employee_shift_assignments";--> statement-breakpoint
CREATE TRIGGER "trg_guard_employee_shift_assignments_integrity"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."employee_shift_assignments"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_employee_shift_assignments_integrity"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_skill_master_no_delete"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% records cannot be deleted; deactivate or revoke instead', TG_TABLE_NAME
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_skill_categories_no_delete" ON "public"."skill_categories";--> statement-breakpoint
CREATE TRIGGER "trg_guard_skill_categories_no_delete"
BEFORE DELETE ON "public"."skill_categories"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_skill_master_no_delete"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_skill_prof_scales_no_delete" ON "public"."skill_proficiency_scales";--> statement-breakpoint
CREATE TRIGGER "trg_guard_skill_prof_scales_no_delete"
BEFORE DELETE ON "public"."skill_proficiency_scales"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_skill_master_no_delete"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_skill_prof_levels_no_delete" ON "public"."skill_proficiency_levels";--> statement-breakpoint
CREATE TRIGGER "trg_guard_skill_prof_levels_no_delete"
BEFORE DELETE ON "public"."skill_proficiency_levels"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_skill_master_no_delete"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_skill_definitions_no_delete" ON "public"."skill_definitions";--> statement-breakpoint
CREATE TRIGGER "trg_guard_skill_definitions_no_delete"
BEFORE DELETE ON "public"."skill_definitions"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_skill_master_no_delete"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_employee_skill_documents_no_delete" ON "public"."employee_skill_documents";--> statement-breakpoint
CREATE TRIGGER "trg_guard_employee_skill_documents_no_delete"
BEFORE DELETE ON "public"."employee_skill_documents"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_skill_master_no_delete"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_employee_skills_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_emp_user_id uuid;
  v_skill_active boolean;
  v_skill_scale_id uuid;
  v_req_expiry boolean;
  v_req_evidence boolean;
  v_level_scale_id uuid;
  v_level_active boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'employee_skills records are audit-preserved history and cannot be deleted'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT "user_id"
  INTO v_emp_user_id
  FROM "public"."employee_profiles"
  WHERE "id" = NEW."employee_id"
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee % not found for skill record', NEW."employee_id"
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT "is_active", "proficiency_scale_id", "requires_expiry", "requires_evidence"
  INTO v_skill_active, v_skill_scale_id, v_req_expiry, v_req_evidence
  FROM "public"."skill_definitions"
  WHERE "id" = NEW."skill_id"
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Skill definition % not found', NEW."skill_id"
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT "scale_id", "is_active"
  INTO v_level_scale_id, v_level_active
  FROM "public"."skill_proficiency_levels"
  WHERE "id" = NEW."proficiency_level_id"
  FOR SHARE;

  IF NOT FOUND OR v_level_active = false OR v_level_scale_id <> v_skill_scale_id THEN
    RAISE EXCEPTION 'Proficiency level % is inactive or does not belong to skill scale %',
      NEW."proficiency_level_id", v_skill_scale_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."verified_by" IS NOT NULL THEN
    IF (v_emp_user_id IS NOT NULL AND NEW."verified_by" = v_emp_user_id)
      OR (NEW."created_by" IS NOT NULL AND NEW."verified_by" = NEW."created_by")
      OR (NEW."submitted_by" IS NOT NULL AND NEW."verified_by" = NEW."submitted_by") THEN
      RAISE EXCEPTION 'Self-verification is prohibited for employee skill record %', NEW."id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT v_skill_active THEN
      RAISE EXCEPTION 'Cannot assign inactive skill definition %', NEW."skill_id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'New employee skill records must start in DRAFT status before submission/verification'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."employee_id" IS DISTINCT FROM OLD."employee_id"
    OR NEW."skill_id" IS DISTINCT FROM OLD."skill_id"
    OR NEW."created_by" IS DISTINCT FROM OLD."created_by"
    OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'Employee skill identity, employee_id, skill_id, and creator metadata are immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD."status" IN ('REVOKED', 'SUPERSEDED') THEN
    RAISE EXCEPTION 'Terminal employee skill record % (status: %) is immutable', OLD."id", OLD."status"
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD."status" IN ('VERIFIED', 'EXPIRED', 'REJECTED') AND NEW."status" = 'SUPERSEDED' THEN
    RETURN NEW;
  END IF;

  IF OLD."status" IN ('EXPIRED', 'REJECTED') THEN
    RAISE EXCEPTION 'Historical employee skill record % (status: %) cannot transition to %', OLD."id", OLD."status", NEW."status"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."status" = 'PENDING_VERIFICATION' AND OLD."status" = 'DRAFT' THEN
    IF NEW."submitted_by" IS NULL OR NEW."submitted_at" IS NULL THEN
      RAISE EXCEPTION 'Submitting employee skill % requires submitted_by and submitted_at', NEW."id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF v_req_expiry AND NEW."expiry_date" IS NULL THEN
      RAISE EXCEPTION 'Skill % requires expiry_date before verification submission', NEW."skill_id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF v_req_evidence AND NOT EXISTS (
      SELECT 1
      FROM "public"."employee_skill_documents" esd
      JOIN "public"."documents" d ON d."id" = esd."document_id"
      WHERE esd."employee_skill_id" = NEW."id"
        AND d."is_active" = true
        AND d."deleted_at" IS NULL
    ) THEN
      RAISE EXCEPTION 'Skill % requires at least one uploaded active evidence document before submission', NEW."skill_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."status" = 'VERIFIED' THEN
    IF OLD."status" <> 'PENDING_VERIFICATION' THEN
      RAISE EXCEPTION 'Employee skill % can only be verified from PENDING_VERIFICATION (current: %)', NEW."id", OLD."status"
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."verified_by" IS NULL OR NEW."verified_at" IS NULL OR length(btrim(COALESCE(NEW."verification_reason", ''))) < 3 THEN
      RAISE EXCEPTION 'Verifying employee skill % requires verified_by, verified_at, and reason', NEW."id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."status" = 'REJECTED' THEN
    IF OLD."status" <> 'PENDING_VERIFICATION' THEN
      RAISE EXCEPTION 'Employee skill % can only be rejected from PENDING_VERIFICATION', NEW."id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."rejected_by" IS NULL OR NEW."rejected_at" IS NULL OR length(btrim(COALESCE(NEW."rejection_reason", ''))) < 3 THEN
      RAISE EXCEPTION 'Rejecting employee skill % requires rejected_by, rejected_at, and reason', NEW."id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."status" = 'REVOKED' THEN
    IF NEW."revoked_by" IS NULL OR NEW."revoked_at" IS NULL OR length(btrim(COALESCE(NEW."revocation_reason", ''))) < 3 THEN
      RAISE EXCEPTION 'Revoking employee skill % requires revoked_by, revoked_at, and reason', NEW."id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_employee_skills_integrity" ON "public"."employee_skills";--> statement-breakpoint
CREATE TRIGGER "trg_guard_employee_skills_integrity"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."employee_skills"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_employee_skills_integrity"();