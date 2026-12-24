-- Module 8 & Module 18 Release Ledger & Disposition Integrity Hardening (0028)
-- Enforces strict phase/work-order matching, approved-inspection bounds, downstream input caps,
-- finished-goods eligibility bounds, and handover scope at PostgreSQL trigger level.

CREATE OR REPLACE FUNCTION "public"."fn_guard_qc_phase_handover_scope"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  p_wo_id uuid;
  p_org_id uuid;
  p_num integer;
  next_wo_id uuid;
  next_num integer;
  approved_accepted numeric;
BEGIN
  SELECT p."work_order_id", p."organization_id", p."phase_number"
    INTO p_wo_id, p_org_id, p_num
    FROM "public"."qc_production_phases" p
   WHERE p."id" = NEW."phase_id";

  IF NOT FOUND OR p_wo_id IS DISTINCT FROM NEW."work_order_id" OR p_org_id IS DISTINCT FROM NEW."organization_id" THEN
    RAISE EXCEPTION 'Handover phase % does not belong to work order % in organization %.',
      NEW."phase_id", NEW."work_order_id", NEW."organization_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."next_phase_id" IS NOT NULL THEN
    SELECT p."work_order_id", p."phase_number"
      INTO next_wo_id, next_num
      FROM "public"."qc_production_phases" p
     WHERE p."id" = NEW."next_phase_id";

    IF NOT FOUND OR next_wo_id IS DISTINCT FROM NEW."work_order_id" OR next_num <= p_num THEN
      RAISE EXCEPTION 'Handover next_phase_id % is invalid for work order % and phase %.',
        NEW."next_phase_id", NEW."work_order_id", NEW."phase_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF COALESCE(NEW."released_qty", 0) + COALESCE(NEW."rework_qty", 0) + COALESCE(NEW."rejected_qty", 0)
     > COALESCE(NEW."handover_qty", 0) + 0.0005 THEN
    RAISE EXCEPTION 'Handover dispositioned quantities exceed handover_qty (%).', NEW."handover_qty"
      USING ERRCODE = 'check_violation';
  END IF;

  IF COALESCE(NEW."released_qty", 0) > 0 THEN
    SELECT COALESCE(SUM(qi."accepted_qty"), 0)
      INTO approved_accepted
      FROM "public"."quality_inspections" qi
     WHERE qi."handover_id" = NEW."id"
       AND qi."phase_id" = NEW."phase_id"
       AND qi."work_order_id" = NEW."work_order_id"
       AND qi."status" IN ('PASSED', 'PARTIALLY_ACCEPTED', 'REINSPECTION_PENDING', 'CLOSED');

    -- Note: during approveDisposition handover is updated right before inspection finalizes unless
    -- an approved inspection exists; ensure status = PASSED/PARTIALLY_ACCEPTED cannot hold phantom released_qty
    IF NEW."status" NOT IN ('PENDING_QC', 'IN_INSPECTION') AND approved_accepted = 0 THEN
      -- Check if an inspection for this handover is currently SUBMITTED for approval in the active tx
      IF NOT EXISTS (
        SELECT 1
          FROM "public"."quality_inspections" qi
         WHERE qi."handover_id" = NEW."id"
           AND qi."phase_id" = NEW."phase_id"
           AND qi."work_order_id" = NEW."work_order_id"
           AND qi."status" IN ('SUBMITTED', 'PASSED', 'PARTIALLY_ACCEPTED')
      ) THEN
        RAISE EXCEPTION 'Handover % cannot release quantity without a submitted/approved inspection for phase %.',
          NEW."id", NEW."phase_id"
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_qc_phase_handover_scope" ON "public"."qc_phase_handovers";--> statement-breakpoint
CREATE TRIGGER "trg_guard_qc_phase_handover_scope"
BEFORE INSERT OR UPDATE ON "public"."qc_phase_handovers"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_qc_phase_handover_scope"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_quality_inspection_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  p_wo_id uuid;
  p_org_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'quality_inspections records are audit-controlled and cannot be deleted (%).', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."phase_id" IS NOT NULL THEN
    SELECT p."work_order_id", p."organization_id"
      INTO p_wo_id, p_org_id
      FROM "public"."qc_production_phases" p
     WHERE p."id" = NEW."phase_id";

    IF NOT FOUND OR p_wo_id IS DISTINCT FROM NEW."work_order_id" OR p_org_id IS DISTINCT FROM NEW."organization_id" THEN
      RAISE EXCEPTION 'Inspection phase % does not belong to work order % in organization %.',
        NEW."phase_id", NEW."work_order_id", NEW."organization_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."handover_id" IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
        FROM "public"."qc_phase_handovers" h
       WHERE h."id" = NEW."handover_id"
         AND h."phase_id" = NEW."phase_id"
         AND h."work_order_id" = NEW."work_order_id"
         AND h."organization_id" = NEW."organization_id"
    ) THEN
      RAISE EXCEPTION 'Inspection handover % does not match phase % and work order %.',
        NEW."handover_id", NEW."phase_id", NEW."work_order_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW."status" IN ('PASSED', 'PARTIALLY_ACCEPTED', 'FAILED', 'REWORK_REQUIRED', 'CLOSED') THEN
      RAISE EXCEPTION 'Inspection % cannot be inserted directly in finalized status %.', NEW."id", NEW."status"
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."approved_by_user_id" IS NOT NULL
     AND (OLD."approved_by_user_id" IS DISTINCT FROM NEW."approved_by_user_id") THEN
    IF EXISTS (
      SELECT 1
        FROM "public"."quality_inspection_measurements" m
       WHERE m."inspection_id" = NEW."id"
         AND m."measured_by_user_id" = NEW."approved_by_user_id"
    ) THEN
      RAISE EXCEPTION 'User % recorded measurements on inspection % and cannot self-approve.',
        NEW."approved_by_user_id", NEW."id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."status" IN ('PASSED', 'PARTIALLY_ACCEPTED', 'FAILED', 'REWORK_REQUIRED')
     AND NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF OLD."status" IS DISTINCT FROM 'SUBMITTED' THEN
      RAISE EXCEPTION 'Inspection % cannot transition directly to % without SUBMITTED state (current: %).',
        OLD."id", NEW."status", OLD."status"
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."approved_by_user_id" IS NULL
       OR NEW."approved_by_user_id" IS NOT DISTINCT FROM OLD."inspector_user_id"
       OR NEW."approved_by_user_id" IS NOT DISTINCT FROM OLD."submitted_by_user_id" THEN
      RAISE EXCEPTION 'Inspection % disposition requires an independent approver distinct from inspector and submitter.',
        OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;

    IF ABS(
      (COALESCE(NEW."accepted_qty", 0) + COALESCE(NEW."rework_qty", 0) + COALESCE(NEW."rejected_qty", 0))
      - COALESCE(NEW."inspected_qty", 0)
    ) > 0.0005 THEN
      RAISE EXCEPTION 'Inspection % disposition quantities must reconcile strictly to inspected_qty (%).',
        OLD."id", NEW."inspected_qty"
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."status" = 'FAILED' AND COALESCE(NEW."accepted_qty", 0) > 0.0005 THEN
      RAISE EXCEPTION 'FAILED inspection % cannot declare positive accepted_qty (%).', OLD."id", NEW."accepted_qty"
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."status" = 'REWORK_REQUIRED' AND (COALESCE(NEW."accepted_qty", 0) > 0.0005 OR COALESCE(NEW."rework_qty", 0) <= 0) THEN
      RAISE EXCEPTION 'REWORK_REQUIRED inspection % cannot declare accepted_qty and must have positive rework_qty.',
        OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."status" IN ('PASSED', 'PARTIALLY_ACCEPTED') AND COALESCE(NEW."accepted_qty", 0) <= 0 THEN
      RAISE EXCEPTION 'Inspection % in status % requires positive accepted_qty.', OLD."id", NEW."status"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF OLD."status" = 'SUBMITTED' THEN
    IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
      OR NEW."inspection_number" IS DISTINCT FROM OLD."inspection_number"
      OR NEW."inspection_type" IS DISTINCT FROM OLD."inspection_type"
      OR NEW."checkpoint_type" IS DISTINCT FROM OLD."checkpoint_type"
      OR NEW."work_order_id" IS DISTINCT FROM OLD."work_order_id"
      OR NEW."phase_id" IS DISTINCT FROM OLD."phase_id"
      OR NEW."handover_id" IS DISTINCT FROM OLD."handover_id"
      OR NEW."parent_inspection_id" IS DISTINCT FROM OLD."parent_inspection_id"
      OR NEW."rework_order_id" IS DISTINCT FROM OLD."rework_order_id"
      OR NEW."vendor_id" IS DISTINCT FROM OLD."vendor_id"
      OR NEW."part_id" IS DISTINCT FROM OLD."part_id"
      OR NEW."machine_id" IS DISTINCT FROM OLD."machine_id"
      OR NEW."quality_gate_id" IS DISTINCT FROM OLD."quality_gate_id"
      OR NEW."inspection_plan_id" IS DISTINCT FROM OLD."inspection_plan_id"
      OR NEW."plan_revision_snapshot" IS DISTINCT FROM OLD."plan_revision_snapshot"
      OR NEW."characteristics_snapshot_json" IS DISTINCT FROM OLD."characteristics_snapshot_json"
      OR NEW."lot_number" IS DISTINCT FROM OLD."lot_number"
      OR NEW."heat_number" IS DISTINCT FROM OLD."heat_number"
      OR NEW."grn_reference" IS DISTINCT FROM OLD."grn_reference"
      OR NEW."inspected_qty" IS DISTINCT FROM OLD."inspected_qty"
      OR NEW."auto_evaluation_result" IS DISTINCT FROM OLD."auto_evaluation_result"
      OR NEW."inspector_user_id" IS DISTINCT FROM OLD."inspector_user_id"
      OR NEW."inspector_employee_id" IS DISTINCT FROM OLD."inspector_employee_id"
      OR NEW."submitted_by_user_id" IS DISTINCT FROM OLD."submitted_by_user_id"
      OR NEW."submitted_at" IS DISTINCT FROM OLD."submitted_at"
      OR NEW."created_by" IS DISTINCT FROM OLD."created_by"
      OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
      RAISE EXCEPTION 'Submitted quality inspection % snapshot, identity, and quantities are immutable.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."status" IS DISTINCT FROM OLD."status"
       AND NEW."status" NOT IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'CLOSED') THEN
      RAISE EXCEPTION 'Invalid status transition on submitted quality inspection % from % to %.', OLD."id", OLD."status", NEW."status"
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD."status" IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED') THEN
    IF NEW."inspector_user_id" IS DISTINCT FROM OLD."inspector_user_id"
      OR NEW."submitted_by_user_id" IS DISTINCT FROM OLD."submitted_by_user_id"
      OR NEW."handover_id" IS DISTINCT FROM OLD."handover_id"
      OR NEW."work_order_id" IS DISTINCT FROM OLD."work_order_id"
      OR NEW."phase_id" IS DISTINCT FROM OLD."phase_id"
      OR NEW."inspected_qty" IS DISTINCT FROM OLD."inspected_qty"
      OR NEW."accepted_qty" IS DISTINCT FROM OLD."accepted_qty"
      OR NEW."rework_qty" IS DISTINCT FROM OLD."rework_qty"
      OR NEW."rejected_qty" IS DISTINCT FROM OLD."rejected_qty"
      OR NEW."characteristics_snapshot_json" IS DISTINCT FROM OLD."characteristics_snapshot_json" THEN
      RAISE EXCEPTION 'Finalized quality inspection % cannot alter actor, context, or dispositioned quantities.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_quality_inspection_immutability" ON "public"."quality_inspections";--> statement-breakpoint
CREATE TRIGGER "trg_guard_quality_inspection_immutability"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."quality_inspections"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_quality_inspection_immutability"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_qc_phase_mandatory_qc"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  has_handover boolean;
  approved_accepted_qty numeric;
  prev_released numeric;
BEGIN
  IF NEW."is_qc_required" IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Every production phase requires mandatory Quality Control verification (is_qc_required must be true).'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (
      (NEW."status" IN ('QC_PASSED', 'PARTIALLY_RELEASED') AND NEW."status" IS DISTINCT FROM OLD."status")
      OR COALESCE(NEW."qc_released_qty", 0) > COALESCE(OLD."qc_released_qty", 0)
      OR COALESCE(NEW."qc_held_qty", 0) > COALESCE(OLD."qc_held_qty", 0)
    ) THEN
      SELECT EXISTS (
        SELECT 1
          FROM "public"."qc_phase_handovers" h
         WHERE h."phase_id" = NEW."id"
           AND h."work_order_id" = NEW."work_order_id"
           AND h."organization_id" = NEW."organization_id"
      )
        INTO has_handover;

      SELECT COALESCE(SUM(qi."accepted_qty"), 0)
        INTO approved_accepted_qty
        FROM "public"."quality_inspections" qi
       WHERE qi."phase_id" = NEW."id"
         AND qi."work_order_id" = NEW."work_order_id"
         AND qi."organization_id" = NEW."organization_id"
         AND qi."status" IN ('PASSED', 'PARTIALLY_ACCEPTED', 'REINSPECTION_PENDING', 'CLOSED');

      IF NOT has_handover OR approved_accepted_qty <= 0 THEN
        RAISE EXCEPTION 'Production phase % cannot release quantity or transition to % without a matching QC handover and approved QC inspection.',
          NEW."id", NEW."status"
          USING ERRCODE = 'check_violation';
      END IF;

      IF (COALESCE(NEW."qc_released_qty", 0) + COALESCE(NEW."qc_held_qty", 0)) > (approved_accepted_qty + 0.0005) THEN
        RAISE EXCEPTION 'Production phase % released + held quantity (%) exceeds approved QC accepted quantity (%).',
          NEW."id",
          (COALESCE(NEW."qc_released_qty", 0) + COALESCE(NEW."qc_held_qty", 0)),
          approved_accepted_qty
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;

    IF (
      COALESCE(NEW."eligible_input_qty", 0) > COALESCE(OLD."eligible_input_qty", 0)
      OR (NEW."status" IN ('RELEASED_TO_PRODUCTION', 'IN_PROGRESS') AND OLD."status" = 'LOCKED')
    ) THEN
      SELECT p."qc_released_qty"
        INTO prev_released
        FROM "public"."qc_production_phases" p
       WHERE p."work_order_id" = NEW."work_order_id"
         AND p."phase_number" < NEW."phase_number"
       ORDER BY p."phase_number" DESC
       LIMIT 1;

      IF FOUND THEN
        IF COALESCE(prev_released, 0) <= 0 OR COALESCE(NEW."eligible_input_qty", 0) > (COALESCE(prev_released, 0) + 0.0005) THEN
          RAISE EXCEPTION 'Downstream phase % eligible_input_qty (%) cannot exceed upstream released quantity (%).',
            NEW."id", NEW."eligible_input_qty", prev_released
            USING ERRCODE = 'check_violation';
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_qc_fg_eligibility_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  insp_wo_id uuid;
  insp_org_id uuid;
  insp_status text;
  insp_accepted numeric;
  phase_is_final boolean;
BEGIN
  SELECT qi."work_order_id", qi."organization_id", qi."status"::text, qi."accepted_qty", p."is_final_phase"
    INTO insp_wo_id, insp_org_id, insp_status, insp_accepted, phase_is_final
    FROM "public"."quality_inspections" qi
    LEFT JOIN "public"."qc_production_phases" p ON p."id" = qi."phase_id"
   WHERE qi."id" = NEW."final_inspection_id";

  IF NOT FOUND
     OR insp_wo_id IS DISTINCT FROM NEW."work_order_id"
     OR insp_org_id IS DISTINCT FROM NEW."organization_id"
     OR COALESCE(phase_is_final, false) IS DISTINCT FROM true
     OR insp_status NOT IN ('PASSED', 'PARTIALLY_ACCEPTED')
     OR COALESCE(NEW."eligible_qty", 0) <= 0
     OR COALESCE(NEW."eligible_qty", 0) > (COALESCE(insp_accepted, 0) + 0.0005) THEN
    RAISE EXCEPTION 'Finished goods eligibility % requires an approved final-phase inspection for work order % with eligible_qty <= accepted_qty.',
      NEW."id", NEW."work_order_id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_qc_fg_eligibility_integrity" ON "public"."qc_finished_goods_eligibility";--> statement-breakpoint
CREATE TRIGGER "trg_guard_qc_fg_eligibility_integrity"
BEFORE INSERT OR UPDATE ON "public"."qc_finished_goods_eligibility"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_qc_fg_eligibility_integrity"();
