CREATE TYPE "public"."work_order_operation_status" AS ENUM('LOCKED', 'READY', 'IN_PROGRESS', 'PAUSED', 'AWAITING_QC', 'QC_PARTIALLY_RELEASED', 'QC_RELEASED', 'ON_HOLD', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."work_order_priority" AS ENUM('LOW', 'NORMAL', 'HIGH', 'URGENT');--> statement-breakpoint
CREATE TYPE "public"."work_order_source_type" AS ENUM('SALES_ORDER', 'STOCK_REPLENISHMENT', 'REWORK', 'TRIAL');--> statement-breakpoint
CREATE TYPE "public"."work_order_status" AS ENUM('DRAFT', 'RELEASED', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "production_work_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"work_order_number" varchar(64) NOT NULL,
	"source_type" "work_order_source_type" DEFAULT 'SALES_ORDER' NOT NULL,
	"sales_order_id" uuid,
	"sales_order_item_id" uuid,
	"part_id" uuid NOT NULL,
	"bom_revision_id" uuid,
	"routing_id" uuid NOT NULL,
	"routing_revision_id" uuid NOT NULL,
	"routing_code_snapshot" varchar(64) NOT NULL,
	"routing_revision_number_snapshot" integer NOT NULL,
	"part_number_snapshot" varchar(120) NOT NULL,
	"part_name_snapshot" varchar(240) NOT NULL,
	"sales_order_number_snapshot" varchar(64),
	"customer_name_snapshot" varchar(200),
	"uom" varchar(30) DEFAULT 'NOS' NOT NULL,
	"planned_qty" numeric(14, 3) NOT NULL,
	"released_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"completed_good_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"rework_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"scrap_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"priority" "work_order_priority" DEFAULT 'NORMAL' NOT NULL,
	"status" "work_order_status" DEFAULT 'DRAFT' NOT NULL,
	"lot_number" varchar(80),
	"planned_start_date" date,
	"planned_due_date" date,
	"released_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"hold_reason" text,
	"cancel_reason" text,
	"notes" text,
	"qc_work_order_id" uuid,
	"routing_snapshot_id" uuid,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prod_wo_org_number_uq" UNIQUE("organization_id","work_order_number"),
	CONSTRAINT "prod_wo_planned_pos_chk" CHECK ("production_work_orders"."planned_qty" > 0),
	CONSTRAINT "prod_wo_released_range_chk" CHECK ("production_work_orders"."released_qty" >= 0 AND "production_work_orders"."released_qty" <= "production_work_orders"."planned_qty"),
	CONSTRAINT "prod_wo_completed_nonneg_chk" CHECK ("production_work_orders"."completed_good_qty" >= 0),
	CONSTRAINT "prod_wo_rework_nonneg_chk" CHECK ("production_work_orders"."rework_qty" >= 0),
	CONSTRAINT "prod_wo_scrap_nonneg_chk" CHECK ("production_work_orders"."scrap_qty" >= 0),
	CONSTRAINT "prod_wo_cancel_reason_chk" CHECK ("production_work_orders"."status" <> 'CANCELLED' OR ("production_work_orders"."cancel_reason" IS NOT NULL AND length(btrim("production_work_orders"."cancel_reason")) >= 5)),
	CONSTRAINT "prod_wo_hold_reason_chk" CHECK ("production_work_orders"."status" <> 'ON_HOLD' OR ("production_work_orders"."hold_reason" IS NOT NULL AND length(btrim("production_work_orders"."hold_reason")) >= 5))
);
--> statement-breakpoint
CREATE TABLE "work_order_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"work_order_id" uuid NOT NULL,
	"operation_id" uuid,
	"document_id" uuid NOT NULL,
	"document_category" varchar(80) DEFAULT 'WORK_INSTRUCTION' NOT NULL,
	"notes" text,
	"attached_by_user_id" uuid NOT NULL,
	"attached_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wo_docs_wo_doc_uq" UNIQUE("work_order_id","document_id")
);
--> statement-breakpoint
CREATE TABLE "work_order_operations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"work_order_id" uuid NOT NULL,
	"routing_operation_id" uuid,
	"qc_phase_id" uuid,
	"operation_sequence" integer NOT NULL,
	"phase_number" integer NOT NULL,
	"operation_code" varchar(64) NOT NULL,
	"operation_name" varchar(160) NOT NULL,
	"work_instructions" text,
	"machine_category_id" uuid,
	"assigned_machine_id" uuid,
	"assigned_employee_id" uuid,
	"setup_time_snapshot" numeric(10, 2),
	"cycle_time_snapshot" numeric(10, 4),
	"time_unit_snapshot" varchar(20) DEFAULT 'MINUTES' NOT NULL,
	"expected_output_basis_snapshot" varchar(30) DEFAULT 'PER_PIECE' NOT NULL,
	"expected_output_qty_snapshot" numeric(14, 3),
	"input_output_ratio_snapshot" numeric(10, 4),
	"eligible_machine_ids_snapshot_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"required_skills_snapshot_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"checkpoint_type" varchar(40) DEFAULT 'IN_PROCESS_PHASE' NOT NULL,
	"quality_gate_id" uuid,
	"inspection_plan_id" uuid,
	"is_qc_required" boolean DEFAULT true NOT NULL,
	"is_final_operation" boolean DEFAULT false NOT NULL,
	"status" "work_order_operation_status" DEFAULT 'LOCKED' NOT NULL,
	"eligible_input_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"started_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"actual_good_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"actual_scrap_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"qc_accepted_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"qc_rework_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"qc_rejected_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"qc_held_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"actual_setup_minutes" integer DEFAULT 0 NOT NULL,
	"actual_run_minutes" integer DEFAULT 0 NOT NULL,
	"actual_downtime_minutes" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone,
	"paused_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wo_ops_wo_seq_uq" UNIQUE("work_order_id","operation_sequence"),
	CONSTRAINT "wo_ops_wo_phase_uq" UNIQUE("work_order_id","phase_number"),
	CONSTRAINT "wo_ops_mandatory_qc_chk" CHECK ("work_order_operations"."is_qc_required" = true),
	CONSTRAINT "wo_ops_seq_pos_chk" CHECK ("work_order_operations"."operation_sequence" >= 1),
	CONSTRAINT "wo_ops_phase_min_chk" CHECK ("work_order_operations"."phase_number" >= 10),
	CONSTRAINT "wo_ops_eligible_nonneg_chk" CHECK ("work_order_operations"."eligible_input_qty" >= 0),
	CONSTRAINT "wo_ops_started_nonneg_chk" CHECK ("work_order_operations"."started_qty" >= 0),
	CONSTRAINT "wo_ops_good_nonneg_chk" CHECK ("work_order_operations"."actual_good_qty" >= 0),
	CONSTRAINT "wo_ops_scrap_nonneg_chk" CHECK ("work_order_operations"."actual_scrap_qty" >= 0),
	CONSTRAINT "wo_ops_output_balance_chk" CHECK (("work_order_operations"."actual_good_qty" + "work_order_operations"."actual_scrap_qty") <= "work_order_operations"."eligible_input_qty"),
	CONSTRAINT "wo_ops_qc_nonneg_chk" CHECK ("work_order_operations"."qc_accepted_qty" >= 0 AND "work_order_operations"."qc_rework_qty" >= 0 AND "work_order_operations"."qc_rejected_qty" >= 0 AND "work_order_operations"."qc_held_qty" >= 0),
	CONSTRAINT "wo_ops_qc_balance_chk" CHECK (("work_order_operations"."qc_accepted_qty" + "work_order_operations"."qc_rework_qty" + "work_order_operations"."qc_rejected_qty" + "work_order_operations"."qc_held_qty") <= "work_order_operations"."actual_good_qty"),
	CONSTRAINT "wo_ops_setup_nonneg_chk" CHECK ("work_order_operations"."actual_setup_minutes" >= 0),
	CONSTRAINT "wo_ops_run_nonneg_chk" CHECK ("work_order_operations"."actual_run_minutes" >= 0),
	CONSTRAINT "wo_ops_downtime_nonneg_chk" CHECK ("work_order_operations"."actual_downtime_minutes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "work_order_production_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"work_order_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"entry_number" varchar(64) NOT NULL,
	"idempotency_key" varchar(120),
	"operator_user_id" uuid NOT NULL,
	"employee_id" uuid,
	"machine_id" uuid,
	"shift_id" uuid,
	"shift_code_snapshot" varchar(40),
	"shift_name_snapshot" varchar(120),
	"production_date" date NOT NULL,
	"good_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"scrap_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"rework_qty" numeric(14, 3) DEFAULT '0' NOT NULL,
	"setup_minutes" integer DEFAULT 0 NOT NULL,
	"run_minutes" integer DEFAULT 0 NOT NULL,
	"downtime_minutes" integer DEFAULT 0 NOT NULL,
	"downtime_reason" varchar(240),
	"scrap_reason" varchar(240),
	"notes" text,
	"qc_stage_log_id" uuid,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wo_entries_org_number_uq" UNIQUE("organization_id","entry_number"),
	CONSTRAINT "wo_entries_qty_pos_chk" CHECK ("work_order_production_entries"."good_qty" >= 0 AND "work_order_production_entries"."scrap_qty" >= 0 AND "work_order_production_entries"."rework_qty" >= 0 AND ("work_order_production_entries"."good_qty" + "work_order_production_entries"."scrap_qty") > 0),
	CONSTRAINT "wo_entries_minutes_nonneg_chk" CHECK ("work_order_production_entries"."setup_minutes" >= 0 AND "work_order_production_entries"."run_minutes" >= 0 AND "work_order_production_entries"."downtime_minutes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "work_order_status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"work_order_id" uuid NOT NULL,
	"operation_id" uuid,
	"event_type" varchar(64) NOT NULL,
	"from_status" varchar(40),
	"to_status" varchar(40) NOT NULL,
	"reason" text,
	"metadata_json" jsonb,
	"changed_by_user_id" uuid,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "production_work_orders" ADD CONSTRAINT "production_work_orders_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "production_work_orders" ADD CONSTRAINT "production_work_orders_sales_order_id_sales_order_headers_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "public"."sales_order_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "production_work_orders" ADD CONSTRAINT "production_work_orders_sales_order_item_id_sales_order_items_id_fk" FOREIGN KEY ("sales_order_item_id") REFERENCES "public"."sales_order_items"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "production_work_orders" ADD CONSTRAINT "production_work_orders_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "production_work_orders" ADD CONSTRAINT "production_work_orders_bom_revision_id_bom_revisions_id_fk" FOREIGN KEY ("bom_revision_id") REFERENCES "public"."bom_revisions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "production_work_orders" ADD CONSTRAINT "production_work_orders_routing_id_routing_headers_id_fk" FOREIGN KEY ("routing_id") REFERENCES "public"."routing_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "production_work_orders" ADD CONSTRAINT "production_work_orders_routing_revision_id_routing_revisions_id_fk" FOREIGN KEY ("routing_revision_id") REFERENCES "public"."routing_revisions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "production_work_orders" ADD CONSTRAINT "production_work_orders_qc_work_order_id_qc_production_work_orders_id_fk" FOREIGN KEY ("qc_work_order_id") REFERENCES "public"."qc_production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "production_work_orders" ADD CONSTRAINT "production_work_orders_routing_snapshot_id_routing_production_snapshots_id_fk" FOREIGN KEY ("routing_snapshot_id") REFERENCES "public"."routing_production_snapshots"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "production_work_orders" ADD CONSTRAINT "production_work_orders_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "production_work_orders" ADD CONSTRAINT "production_work_orders_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_documents" ADD CONSTRAINT "work_order_documents_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_documents" ADD CONSTRAINT "work_order_documents_work_order_id_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."production_work_orders"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_documents" ADD CONSTRAINT "work_order_documents_operation_id_work_order_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."work_order_operations"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_documents" ADD CONSTRAINT "work_order_documents_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_documents" ADD CONSTRAINT "work_order_documents_attached_by_user_id_users_id_fk" FOREIGN KEY ("attached_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_operations" ADD CONSTRAINT "work_order_operations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_operations" ADD CONSTRAINT "work_order_operations_work_order_id_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."production_work_orders"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_operations" ADD CONSTRAINT "work_order_operations_routing_operation_id_routing_operations_id_fk" FOREIGN KEY ("routing_operation_id") REFERENCES "public"."routing_operations"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_operations" ADD CONSTRAINT "work_order_operations_qc_phase_id_qc_production_phases_id_fk" FOREIGN KEY ("qc_phase_id") REFERENCES "public"."qc_production_phases"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_operations" ADD CONSTRAINT "work_order_operations_machine_category_id_machine_categories_id_fk" FOREIGN KEY ("machine_category_id") REFERENCES "public"."machine_categories"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_operations" ADD CONSTRAINT "work_order_operations_assigned_machine_id_machines_id_fk" FOREIGN KEY ("assigned_machine_id") REFERENCES "public"."machines"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_operations" ADD CONSTRAINT "work_order_operations_assigned_employee_id_employee_profiles_id_fk" FOREIGN KEY ("assigned_employee_id") REFERENCES "public"."employee_profiles"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_operations" ADD CONSTRAINT "work_order_operations_quality_gate_id_quality_gates_id_fk" FOREIGN KEY ("quality_gate_id") REFERENCES "public"."quality_gates"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_operations" ADD CONSTRAINT "work_order_operations_inspection_plan_id_quality_inspection_plans_id_fk" FOREIGN KEY ("inspection_plan_id") REFERENCES "public"."quality_inspection_plans"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_production_entries" ADD CONSTRAINT "work_order_production_entries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_production_entries" ADD CONSTRAINT "work_order_production_entries_work_order_id_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_production_entries" ADD CONSTRAINT "work_order_production_entries_operation_id_work_order_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."work_order_operations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_production_entries" ADD CONSTRAINT "work_order_production_entries_operator_user_id_users_id_fk" FOREIGN KEY ("operator_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_production_entries" ADD CONSTRAINT "work_order_production_entries_employee_id_employee_profiles_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employee_profiles"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_production_entries" ADD CONSTRAINT "work_order_production_entries_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_production_entries" ADD CONSTRAINT "work_order_production_entries_shift_id_shift_definitions_id_fk" FOREIGN KEY ("shift_id") REFERENCES "public"."shift_definitions"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_production_entries" ADD CONSTRAINT "work_order_production_entries_qc_stage_log_id_qc_production_stage_logs_id_fk" FOREIGN KEY ("qc_stage_log_id") REFERENCES "public"."qc_production_stage_logs"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_status_history" ADD CONSTRAINT "work_order_status_history_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_status_history" ADD CONSTRAINT "work_order_status_history_work_order_id_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."production_work_orders"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_status_history" ADD CONSTRAINT "work_order_status_history_operation_id_work_order_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."work_order_operations"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "work_order_status_history" ADD CONSTRAINT "work_order_status_history_changed_by_user_id_users_id_fk" FOREIGN KEY ("changed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "prod_wo_qc_wo_uq" ON "production_work_orders" USING btree ("qc_work_order_id") WHERE "production_work_orders"."qc_work_order_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "prod_wo_org_status_idx" ON "production_work_orders" USING btree ("organization_id","status","created_at");--> statement-breakpoint
CREATE INDEX "prod_wo_org_part_idx" ON "production_work_orders" USING btree ("organization_id","part_id","status");--> statement-breakpoint
CREATE INDEX "prod_wo_org_so_idx" ON "production_work_orders" USING btree ("organization_id","sales_order_id");--> statement-breakpoint
CREATE INDEX "wo_docs_wo_op_idx" ON "work_order_documents" USING btree ("work_order_id","operation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wo_ops_qc_phase_uq" ON "work_order_operations" USING btree ("qc_phase_id") WHERE "work_order_operations"."qc_phase_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "wo_ops_wo_status_idx" ON "work_order_operations" USING btree ("work_order_id","operation_sequence","status");--> statement-breakpoint
CREATE UNIQUE INDEX "wo_entries_org_idem_uq" ON "work_order_production_entries" USING btree ("organization_id","idempotency_key") WHERE "work_order_production_entries"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "wo_entries_wo_op_date_idx" ON "work_order_production_entries" USING btree ("work_order_id","operation_id","production_date","recorded_at");--> statement-breakpoint
CREATE INDEX "wo_entries_org_date_idx" ON "work_order_production_entries" USING btree ("organization_id","production_date","recorded_at");--> statement-breakpoint
CREATE INDEX "wo_history_wo_changed_idx" ON "work_order_status_history" USING btree ("work_order_id","changed_at");--> statement-breakpoint

-- Authoritative Module 11 <-> Module 18 Foreign Keys & Execution Gate Integrity Triggers

ALTER TABLE "qc_production_work_orders"
  ADD CONSTRAINT "qc_wo_authoritative_wo_fk"
  FOREIGN KEY ("authoritative_work_order_id") REFERENCES "public"."production_work_orders"("id")
  ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint

ALTER TABLE "qc_production_phases"
  ADD CONSTRAINT "qc_phases_authoritative_wo_op_fk"
  FOREIGN KEY ("authoritative_wo_operation_id") REFERENCES "public"."work_order_operations"("id")
  ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint

ALTER TABLE "qc_production_work_orders"
  ADD CONSTRAINT "qc_wo_module11_auth_link_chk"
  CHECK ("ownership_mode" <> 'MODULE_11_AUTHORITATIVE' OR "authoritative_work_order_id" IS NOT NULL);--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_wo_append_only_record"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; % on record % is forbidden.',
    TG_TABLE_NAME, TG_OP, OLD."id"
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_wo_entries_append_only" ON "public"."work_order_production_entries";--> statement-breakpoint
CREATE TRIGGER "trg_guard_wo_entries_append_only"
BEFORE UPDATE OR DELETE ON "public"."work_order_production_entries"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_wo_append_only_record"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_wo_history_append_only" ON "public"."work_order_status_history";--> statement-breakpoint
CREATE TRIGGER "trg_guard_wo_history_append_only"
BEFORE UPDATE OR DELETE ON "public"."work_order_status_history"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_wo_append_only_record"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_wo_operation_execution_gate"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  wo_status text;
  prior_accepted numeric;
  min_seq integer;
BEGIN
  IF NEW."is_qc_required" IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Work order operation % (%) cannot disable mandatory Quality Control.',
      NEW."id", NEW."operation_code"
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT pwo."status"::text
    INTO wo_status
    FROM "public"."production_work_orders" pwo
   WHERE pwo."id" = NEW."work_order_id";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent production work order % not found.', NEW."work_order_id"
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF NEW."status" IN ('IN_PROGRESS', 'AWAITING_QC') AND wo_status NOT IN ('RELEASED', 'IN_PROGRESS') THEN
    RAISE EXCEPTION 'Work order operation % cannot execute when parent work order status is %.',
      NEW."operation_code", wo_status
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT MIN(op."operation_sequence")
    INTO min_seq
    FROM "public"."work_order_operations" op
   WHERE op."work_order_id" = NEW."work_order_id"
     AND op."id" <> NEW."id";

  IF min_seq IS NOT NULL AND NEW."operation_sequence" > min_seq THEN
    SELECT COALESCE(prev."qc_accepted_qty", 0)
      INTO prior_accepted
      FROM "public"."work_order_operations" prev
     WHERE prev."work_order_id" = NEW."work_order_id"
       AND prev."operation_sequence" < NEW."operation_sequence"
     ORDER BY prev."operation_sequence" DESC
     LIMIT 1;

    IF COALESCE(NEW."eligible_input_qty", 0) > COALESCE(prior_accepted, 0) + 0.0005 THEN
      RAISE EXCEPTION 'Downstream operation % eligible input (%) exceeds prior operation QC accepted qty (%).',
        NEW."operation_code", NEW."eligible_input_qty", COALESCE(prior_accepted, 0)
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."status" IN ('READY', 'IN_PROGRESS', 'PAUSED', 'AWAITING_QC', 'QC_PARTIALLY_RELEASED', 'QC_RELEASED')
       AND COALESCE(NEW."eligible_input_qty", 0) <= 0 THEN
      RAISE EXCEPTION 'Downstream operation % cannot unlock without QC-accepted quantity from prior operation.',
        NEW."operation_code"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_wo_operation_execution_gate" ON "public"."work_order_operations";--> statement-breakpoint
CREATE TRIGGER "trg_guard_wo_operation_execution_gate"
BEFORE INSERT OR UPDATE ON "public"."work_order_operations"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_wo_operation_execution_gate"();
