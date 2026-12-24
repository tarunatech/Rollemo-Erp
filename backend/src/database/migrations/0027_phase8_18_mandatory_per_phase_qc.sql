-- Module 8 & Module 18 Mandatory Per-Phase QC Gate Enforcement
-- Existing historical routing_operations / routing_production_snapshots rows are preserved untouched.

CREATE OR REPLACE FUNCTION "public"."fn_guard_qc_phase_mandatory_qc"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  has_handover boolean;
  has_disposition_inspection boolean;
BEGIN
  IF NEW."is_qc_required" IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Every production phase requires mandatory Quality Control verification (is_qc_required must be true).'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (
      (NEW."status" IN ('QC_PASSED', 'PARTIALLY_RELEASED') AND NEW."status" IS DISTINCT FROM OLD."status")
      OR COALESCE(NEW."qc_released_qty", 0) > COALESCE(OLD."qc_released_qty", 0)
    ) THEN
      SELECT EXISTS (
        SELECT 1
          FROM "public"."qc_phase_handovers" h
         WHERE h."phase_id" = NEW."id"
      )
        INTO has_handover;

      SELECT EXISTS (
        SELECT 1
          FROM "public"."quality_inspections" qi
         WHERE qi."phase_id" = NEW."id"
           AND qi."status" IN ('SUBMITTED', 'PASSED', 'PARTIALLY_ACCEPTED')
      )
        INTO has_disposition_inspection;

      IF NOT has_handover OR NOT has_disposition_inspection THEN
        RAISE EXCEPTION 'Production phase % cannot release quantity or transition to % without a QC handover and submitted/approved QC inspection.',
          NEW."id", NEW."status"
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_qc_phase_mandatory_qc" ON "public"."qc_production_phases";--> statement-breakpoint
CREATE TRIGGER "trg_guard_qc_phase_mandatory_qc"
BEFORE INSERT OR UPDATE ON "public"."qc_production_phases"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_qc_phase_mandatory_qc"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_routing_op_mandatory_qc"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."is_qc_required" IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Every routing operation requires a mandatory Quality Control checkpoint (is_qc_required must be true).'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_routing_op_mandatory_qc" ON "public"."routing_operations";--> statement-breakpoint
CREATE TRIGGER "trg_guard_routing_op_mandatory_qc"
BEFORE INSERT OR UPDATE ON "public"."routing_operations"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_routing_op_mandatory_qc"();
