-- Phase 18 D-05: Quality Rejection Ledger Immutability & Submitted Inspection Snapshot Lock

CREATE OR REPLACE FUNCTION "public"."fn_guard_quality_rejections_immutable"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Audit-controlled quality_rejections record % is append-only and cannot be modified or deleted.', OLD."id"
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_quality_rejections_immutable" ON "public"."quality_rejections";--> statement-breakpoint
CREATE TRIGGER "trg_guard_quality_rejections_immutable"
BEFORE UPDATE OR DELETE ON "public"."quality_rejections"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_quality_rejections_immutable"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_quality_inspection_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'quality_inspections records are audit-controlled and cannot be deleted (%).', OLD."id"
      USING ERRCODE = 'check_violation';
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
      OR NEW."auto_evaluation_result" IS DISTINCT FROM OLD."auto_evaluation_result"
      OR NEW."characteristics_snapshot_json" IS DISTINCT FROM OLD."characteristics_snapshot_json"
      OR NEW."approved_by_user_id" IS DISTINCT FROM OLD."approved_by_user_id"
      OR NEW."approved_at" IS DISTINCT FROM OLD."approved_at" THEN
      RAISE EXCEPTION 'Finalized quality inspection % identity, quantities, and snapshots are immutable.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."status" <> OLD."status" AND NOT (
      (OLD."status" IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING') AND NEW."status" = 'CLOSED')
      OR (OLD."status" = 'REWORK_REQUIRED' AND NEW."status" = 'REINSPECTION_PENDING')
    ) THEN
      RAISE EXCEPTION 'Invalid status transition on finalized quality inspection % from % to %.', OLD."id", OLD."status", NEW."status"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
