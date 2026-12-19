CREATE TABLE "qc_held_qty_resolutions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"resolution_number" varchar(64) NOT NULL,
	"work_order_id" uuid NOT NULL,
	"source_phase_id" uuid NOT NULL,
	"resolution_type" varchar(40) NOT NULL,
	"resolved_qty" numeric(14, 3) NOT NULL,
	"target_phase_id" uuid,
	"follow_up_work_order_id" uuid,
	"rejection_id" uuid,
	"reason" text NOT NULL,
	"resolved_by_user_id" uuid NOT NULL,
	"resolved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qc_held_res_org_number_uq" UNIQUE("organization_id","resolution_number"),
	CONSTRAINT "qc_held_res_qty_pos_chk" CHECK ("qc_held_qty_resolutions"."resolved_qty" > 0),
	CONSTRAINT "qc_held_res_type_chk" CHECK ("qc_held_qty_resolutions"."resolution_type" IN ('RELEASE_TO_NEXT_PHASE', 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER', 'SCRAP_HELD_QTY')),
	CONSTRAINT "qc_held_res_target_chk" CHECK ("qc_held_qty_resolutions"."resolution_type" <> 'RELEASE_TO_NEXT_PHASE' OR ("qc_held_qty_resolutions"."target_phase_id" IS NOT NULL AND "qc_held_qty_resolutions"."follow_up_work_order_id" IS NULL)),
	CONSTRAINT "qc_held_res_followup_chk" CHECK ("qc_held_qty_resolutions"."resolution_type" <> 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER' OR ("qc_held_qty_resolutions"."follow_up_work_order_id" IS NOT NULL AND "qc_held_qty_resolutions"."target_phase_id" IS NULL)),
	CONSTRAINT "qc_held_res_scrap_chk" CHECK ("qc_held_qty_resolutions"."resolution_type" <> 'SCRAP_HELD_QTY' OR ("qc_held_qty_resolutions"."rejection_id" IS NOT NULL AND "qc_held_qty_resolutions"."target_phase_id" IS NULL AND "qc_held_qty_resolutions"."follow_up_work_order_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "quality_inspections" DROP CONSTRAINT "quality_inspections_no_self_approval_chk";--> statement-breakpoint
DROP INDEX "quality_inspections_rework_order_uq";--> statement-breakpoint
ALTER TABLE "qc_production_phases" ADD COLUMN "qc_held_qty" numeric(14, 3) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "qc_production_phases" ADD COLUMN "authoritative_routing_operation_id" uuid;--> statement-breakpoint
ALTER TABLE "qc_production_phases" ADD COLUMN "authoritative_wo_operation_id" uuid;--> statement-breakpoint
ALTER TABLE "qc_production_work_orders" ADD COLUMN "ownership_mode" varchar(32) DEFAULT 'TRANSITIONAL_BRIDGE' NOT NULL;--> statement-breakpoint
ALTER TABLE "qc_production_work_orders" ADD COLUMN "parent_work_order_id" uuid;--> statement-breakpoint
ALTER TABLE "qc_production_work_orders" ADD COLUMN "authoritative_work_order_id" uuid;--> statement-breakpoint
ALTER TABLE "qc_production_work_orders" ADD COLUMN "authoritative_routing_id" uuid;--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD COLUMN "submitted_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "qc_held_qty_resolutions" ADD CONSTRAINT "qc_held_qty_resolutions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_held_qty_resolutions" ADD CONSTRAINT "qc_held_qty_resolutions_work_order_id_qc_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."qc_production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_held_qty_resolutions" ADD CONSTRAINT "qc_held_qty_resolutions_source_phase_id_qc_production_phases_id_fk" FOREIGN KEY ("source_phase_id") REFERENCES "public"."qc_production_phases"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_held_qty_resolutions" ADD CONSTRAINT "qc_held_qty_resolutions_target_phase_id_qc_production_phases_id_fk" FOREIGN KEY ("target_phase_id") REFERENCES "public"."qc_production_phases"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_held_qty_resolutions" ADD CONSTRAINT "qc_held_qty_resolutions_follow_up_work_order_id_qc_production_work_orders_id_fk" FOREIGN KEY ("follow_up_work_order_id") REFERENCES "public"."qc_production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_held_qty_resolutions" ADD CONSTRAINT "qc_held_qty_resolutions_rejection_id_quality_rejections_id_fk" FOREIGN KEY ("rejection_id") REFERENCES "public"."quality_rejections"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "qc_held_qty_resolutions" ADD CONSTRAINT "qc_held_qty_resolutions_resolved_by_user_id_users_id_fk" FOREIGN KEY ("resolved_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "qc_held_res_followup_wo_uq" ON "qc_held_qty_resolutions" USING btree ("follow_up_work_order_id") WHERE "qc_held_qty_resolutions"."follow_up_work_order_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "qc_held_res_phase_idx" ON "qc_held_qty_resolutions" USING btree ("source_phase_id","resolved_at");--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_submitted_by_user_id_users_id_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "qc_work_orders_parent_wo_idx" ON "qc_production_work_orders" USING btree ("parent_work_order_id");--> statement-breakpoint
CREATE INDEX "quality_inspections_rework_order_idx" ON "quality_inspections" USING btree ("rework_order_id");--> statement-breakpoint
ALTER TABLE "qc_production_phases" ADD CONSTRAINT "qc_phases_qc_held_nonneg_chk" CHECK ("qc_production_phases"."qc_held_qty" >= 0);--> statement-breakpoint
ALTER TABLE "qc_production_phases" ADD CONSTRAINT "qc_phases_output_balance_chk" CHECK (("qc_production_phases"."completed_good_qty" + "qc_production_phases"."operator_rejected_qty") <= "qc_production_phases"."eligible_input_qty");--> statement-breakpoint
ALTER TABLE "qc_production_phases" ADD CONSTRAINT "qc_phases_qc_balance_chk" CHECK (("qc_production_phases"."qc_released_qty" + "qc_production_phases"."qc_held_qty" + "qc_production_phases"."qc_rework_qty" + "qc_production_phases"."qc_scrap_qty") <= "qc_production_phases"."completed_good_qty");--> statement-breakpoint
ALTER TABLE "qc_production_work_orders" ADD CONSTRAINT "qc_work_orders_ownership_mode_chk" CHECK ("qc_production_work_orders"."ownership_mode" IN ('TRANSITIONAL_BRIDGE', 'MODULE_11_AUTHORITATIVE'));--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_no_self_approval_chk" CHECK ("quality_inspections"."approved_by_user_id" IS NULL OR ("quality_inspections"."approved_by_user_id" <> "quality_inspections"."inspector_user_id" AND ("quality_inspections"."submitted_by_user_id" IS NULL OR "quality_inspections"."approved_by_user_id" <> "quality_inspections"."submitted_by_user_id")));

--> statement-breakpoint

-- Phase 18 Module 18 Production Quality Gate Hardening Triggers

CREATE OR REPLACE FUNCTION "public"."fn_guard_qc_phase_sequence_gate"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  phase_status text;
  phase_eligible numeric;
  phase_wo_id uuid;
  phase_num integer;
  prev_released numeric;
BEGIN
  IF NEW."status" IN ('IN_PROGRESS', 'COMPLETED')
     AND (TG_OP = 'INSERT' OR OLD."status" IS DISTINCT FROM NEW."status") THEN
    SELECT "status"::text, "eligible_input_qty", "work_order_id", "phase_number"
      INTO phase_status, phase_eligible, phase_wo_id, phase_num
      FROM "public"."qc_production_phases"
     WHERE "id" = NEW."phase_id";

    IF phase_status NOT IN ('RELEASED_TO_PRODUCTION', 'IN_PROGRESS') OR COALESCE(phase_eligible, 0) <= 0 THEN
      RAISE EXCEPTION 'Production phase % is blocked by Quality Control gate (status=%, eligible_input_qty=%).',
        NEW."phase_id", phase_status, phase_eligible
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT p."qc_released_qty"
      INTO prev_released
      FROM "public"."qc_production_phases" p
     WHERE p."work_order_id" = phase_wo_id
       AND p."phase_number" < phase_num
     ORDER BY p."phase_number" DESC
     LIMIT 1;

    IF FOUND AND COALESCE(prev_released, 0) <= 0 THEN
      RAISE EXCEPTION 'Production phase % cannot start because upstream phase has not released any QC-accepted quantity.',
        NEW."phase_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_qc_stage_log_completed_immutable"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" = 'COMPLETED' THEN
      RAISE EXCEPTION 'Historical completed stage log % cannot be deleted.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD."status" = 'COMPLETED' AND (
    NEW."status" IS DISTINCT FROM OLD."status"
    OR NEW."input_qty" IS DISTINCT FROM OLD."input_qty"
    OR NEW."output_good_qty" IS DISTINCT FROM OLD."output_good_qty"
    OR NEW."operator_scrap_qty" IS DISTINCT FROM OLD."operator_scrap_qty"
    OR NEW."completed_at" IS DISTINCT FROM OLD."completed_at"
    OR NEW."operator_user_id" IS DISTINCT FROM OLD."operator_user_id"
  ) THEN
    RAISE EXCEPTION 'Historical completed stage log % is immutable.', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_qc_stage_log_completed_immutable" ON "public"."qc_production_stage_logs";--> statement-breakpoint
CREATE TRIGGER "trg_guard_qc_stage_log_completed_immutable"
BEFORE UPDATE OR DELETE ON "public"."qc_production_stage_logs"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_qc_stage_log_completed_immutable"();--> statement-breakpoint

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

  IF OLD."status" IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'REINSPECTION_PENDING', 'CLOSED') THEN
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
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_quality_ledger_no_delete"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Audit-controlled quality table % cannot delete record %.', TG_TABLE_NAME, OLD."id"
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_qc_held_resolution_immutable"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'qc_held_qty_resolutions record % is append-only and immutable.', OLD."id"
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_qc_handovers_no_delete" ON "public"."qc_phase_handovers";--> statement-breakpoint
CREATE TRIGGER "trg_guard_qc_handovers_no_delete"
BEFORE DELETE ON "public"."qc_phase_handovers"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_quality_ledger_no_delete"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_quality_rework_no_delete" ON "public"."quality_rework_orders";--> statement-breakpoint
CREATE TRIGGER "trg_guard_quality_rework_no_delete"
BEFORE DELETE ON "public"."quality_rework_orders"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_quality_ledger_no_delete"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_quality_certificates_no_delete" ON "public"."quality_certificates";--> statement-breakpoint
CREATE TRIGGER "trg_guard_quality_certificates_no_delete"
BEFORE DELETE ON "public"."quality_certificates"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_quality_ledger_no_delete"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_qc_fg_eligibility_no_delete" ON "public"."qc_finished_goods_eligibility";--> statement-breakpoint
CREATE TRIGGER "trg_guard_qc_fg_eligibility_no_delete"
BEFORE DELETE ON "public"."qc_finished_goods_eligibility"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_quality_ledger_no_delete"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_qc_held_resolution_immutable" ON "public"."qc_held_qty_resolutions";--> statement-breakpoint
CREATE TRIGGER "trg_guard_qc_held_resolution_immutable"
BEFORE UPDATE OR DELETE ON "public"."qc_held_qty_resolutions"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_qc_held_resolution_immutable"();
