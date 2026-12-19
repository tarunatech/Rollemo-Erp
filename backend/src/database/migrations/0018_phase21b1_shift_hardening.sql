-- Phase 21B.1.2: Database-level revision immutability, inclusive effective-date overlap prevention,
-- break interval range enforcement, and deferred break-total consistency triggers.

CREATE OR REPLACE FUNCTION "public"."fn_guard_shift_definition_revision_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'shift_definition_revisions records are immutable and cannot be deleted'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD."status" = 'SUPERSEDED' THEN
    RAISE EXCEPTION 'SUPERSEDED shift definition revision % is immutable', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."status" <> 'SUPERSEDED' THEN
    RAISE EXCEPTION 'ACTIVE shift definition revision % can only be updated during transition to SUPERSEDED', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."shift_definition_id" IS DISTINCT FROM OLD."shift_definition_id"
    OR NEW."revision_number" IS DISTINCT FROM OLD."revision_number"
    OR NEW."start_time" IS DISTINCT FROM OLD."start_time"
    OR NEW."end_time" IS DISTINCT FROM OLD."end_time"
    OR NEW."is_overnight" IS DISTINCT FROM OLD."is_overnight"
    OR NEW."timezone" IS DISTINCT FROM OLD."timezone"
    OR NEW."production_date_anchor" IS DISTINCT FROM OLD."production_date_anchor"
    OR NEW."gross_duration_minutes" IS DISTINCT FROM OLD."gross_duration_minutes"
    OR NEW."paid_break_minutes" IS DISTINCT FROM OLD."paid_break_minutes"
    OR NEW."unpaid_break_minutes" IS DISTINCT FROM OLD."unpaid_break_minutes"
    OR NEW."net_working_minutes" IS DISTINCT FROM OLD."net_working_minutes"
    OR NEW."effective_from" IS DISTINCT FROM OLD."effective_from"
    OR NEW."change_reason" IS DISTINCT FROM OLD."change_reason"
    OR NEW."created_by" IS DISTINCT FROM OLD."created_by"
    OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'Shift revision timing, timezone, break totals, effective_from, and identity columns are immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD."effective_to" IS NOT NULL AND (NEW."effective_to" IS NULL OR NEW."effective_to" > OLD."effective_to") THEN
    RAISE EXCEPTION 'Closed effective_to on shift revision % cannot be reopened or extended when superseding', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."superseded_at" IS NULL THEN
    RAISE EXCEPTION 'superseded_at is required when superseding shift revision %', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_shift_definition_revision_immutability" ON "public"."shift_definition_revisions";--> statement-breakpoint
CREATE TRIGGER "trg_guard_shift_definition_revision_immutability"
BEFORE UPDATE OR DELETE ON "public"."shift_definition_revisions"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_shift_definition_revision_immutability"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_shift_definition_revision_effective_dates"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM 1
  FROM "public"."shift_definitions"
  WHERE "id" = NEW."shift_definition_id"
  FOR UPDATE;

  IF EXISTS (
    SELECT 1
    FROM "public"."shift_definition_revisions" r
    WHERE r."shift_definition_id" = NEW."shift_definition_id"
      AND r."id" <> NEW."id"
      AND daterange(r."effective_from", COALESCE(r."effective_to", 'infinity'::date), '[]')
       && daterange(NEW."effective_from", COALESCE(NEW."effective_to", 'infinity'::date), '[]')
  ) THEN
    RAISE EXCEPTION 'Overlapping inclusive effective-date range [%, %] for shift definition % is prohibited',
      NEW."effective_from", COALESCE(NEW."effective_to"::text, 'infinity'), NEW."shift_definition_id"
      USING ERRCODE = 'exclusion_violation';
  END IF;

  IF TG_OP = 'INSERT' AND EXISTS (
    SELECT 1
    FROM "public"."shift_definition_revisions" r
    WHERE r."shift_definition_id" = NEW."shift_definition_id"
      AND r."revision_number" < NEW."revision_number"
      AND NEW."effective_from" <= r."effective_from"
  ) THEN
    RAISE EXCEPTION 'Revision % effective_from (%) must be strictly greater than prior revision effective_from for shift %',
      NEW."revision_number", NEW."effective_from", NEW."shift_definition_id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_shift_definition_revision_effective_dates" ON "public"."shift_definition_revisions";--> statement-breakpoint
CREATE TRIGGER "trg_guard_shift_definition_revision_effective_dates"
BEFORE INSERT OR UPDATE OF "effective_from", "effective_to" ON "public"."shift_definition_revisions"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_shift_definition_revision_effective_dates"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_shift_break_intervals_append_only"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'shift_break_intervals records are append-only and cannot be updated or deleted'
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_shift_break_intervals_append_only" ON "public"."shift_break_intervals";--> statement-breakpoint
CREATE TRIGGER "trg_guard_shift_break_intervals_append_only"
BEFORE UPDATE OR DELETE ON "public"."shift_break_intervals"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_shift_break_intervals_append_only"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_shift_break_interval_insert"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_gross_minutes integer;
  v_rev_status "public"."shift_revision_status";
BEGIN
  SELECT "gross_duration_minutes", "status"
  INTO v_gross_minutes, v_rev_status
  FROM "public"."shift_definition_revisions"
  WHERE "id" = NEW."shift_revision_id"
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_rev_status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'Cannot insert break intervals onto non-ACTIVE shift revision %', NEW."shift_revision_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."end_offset_minutes" > v_gross_minutes THEN
    RAISE EXCEPTION 'Break interval end_offset_minutes (%) exceeds shift revision % gross_duration_minutes (%)',
      NEW."end_offset_minutes", NEW."shift_revision_id", v_gross_minutes
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "public"."shift_break_intervals" b
    WHERE b."shift_revision_id" = NEW."shift_revision_id"
      AND b."id" <> NEW."id"
      AND int4range(b."start_offset_minutes", b."end_offset_minutes", '[)')
       && int4range(NEW."start_offset_minutes", NEW."end_offset_minutes", '[)')
  ) THEN
    RAISE EXCEPTION 'Overlapping break interval [%, %) within shift revision % is prohibited',
      NEW."start_offset_minutes", NEW."end_offset_minutes", NEW."shift_revision_id"
      USING ERRCODE = 'exclusion_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_shift_break_interval_insert" ON "public"."shift_break_intervals";--> statement-breakpoint
CREATE TRIGGER "trg_guard_shift_break_interval_insert"
BEFORE INSERT ON "public"."shift_break_intervals"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_shift_break_interval_insert"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_check_shift_revision_break_totals"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_rev_id uuid;
  v_expected_paid integer;
  v_expected_unpaid integer;
  v_actual_paid integer;
  v_actual_unpaid integer;
BEGIN
  IF TG_TABLE_NAME = 'shift_definition_revisions' THEN
    v_rev_id := NEW."id";
  ELSE
    v_rev_id := NEW."shift_revision_id";
  END IF;

  SELECT "paid_break_minutes", "unpaid_break_minutes"
  INTO v_expected_paid, v_expected_unpaid
  FROM "public"."shift_definition_revisions"
  WHERE "id" = v_rev_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN "is_paid" THEN "duration_minutes" ELSE 0 END), 0)::integer,
    COALESCE(SUM(CASE WHEN NOT "is_paid" THEN "duration_minutes" ELSE 0 END), 0)::integer
  INTO v_actual_paid, v_actual_unpaid
  FROM "public"."shift_break_intervals"
  WHERE "shift_revision_id" = v_rev_id;

  IF v_actual_paid IS DISTINCT FROM v_expected_paid OR v_actual_unpaid IS DISTINCT FROM v_expected_unpaid THEN
    RAISE EXCEPTION 'Shift revision % declared break totals (paid=%, unpaid=%) do not match stored break intervals (paid=%, unpaid=%)',
      v_rev_id, v_expected_paid, v_expected_unpaid, v_actual_paid, v_actual_unpaid
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_check_shift_revision_break_totals_on_rev" ON "public"."shift_definition_revisions";--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "trg_check_shift_revision_break_totals_on_rev"
AFTER INSERT ON "public"."shift_definition_revisions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_check_shift_revision_break_totals"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_check_shift_revision_break_totals_on_break" ON "public"."shift_break_intervals";--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "trg_check_shift_revision_break_totals_on_break"
AFTER INSERT ON "public"."shift_break_intervals"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_check_shift_revision_break_totals"();
