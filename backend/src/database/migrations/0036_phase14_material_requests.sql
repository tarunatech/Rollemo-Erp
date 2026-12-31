CREATE TYPE "public"."material_request_line_status" AS ENUM('PENDING', 'PARTIALLY_APPROVED', 'APPROVED', 'REJECTED', 'PARTIALLY_FULFILLED', 'FULFILLED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."material_request_source_type" AS ENUM('MANUAL', 'WORK_ORDER', 'MRP_SHORTAGE');--> statement-breakpoint
CREATE TYPE "public"."material_request_status" AS ENUM('DRAFT', 'SUBMITTED', 'PARTIALLY_APPROVED', 'APPROVED', 'PARTIALLY_FULFILLED', 'FULFILLED', 'REJECTED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "material_request_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"material_request_id" uuid NOT NULL,
	"action" varchar(64) NOT NULL,
	"from_status" "material_request_status",
	"to_status" "material_request_status" NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"notes" text,
	"metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "material_request_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"material_request_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"item_kind" "inv_item_kind" NOT NULL,
	"item_config_id" uuid,
	"part_id" uuid,
	"raw_material_id" uuid,
	"raw_material_size_id" uuid,
	"item_key" varchar(80) NOT NULL,
	"item_code_snapshot" varchar(120) NOT NULL,
	"item_name_snapshot" varchar(255) NOT NULL,
	"uom" varchar(30) NOT NULL,
	"requested_qty" numeric(14, 4) NOT NULL,
	"approved_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"fulfilled_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"available_qty_snapshot" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"mrp_shortage_id" uuid,
	"mrp_requirement_id" uuid,
	"inventory_issue_id" uuid,
	"inventory_reservation_id" uuid,
	"line_status" "material_request_line_status" DEFAULT 'PENDING' NOT NULL,
	"required_by_date" date,
	"remarks" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mr_lines_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "mr_lines_req_num_uq" UNIQUE("material_request_id","line_number"),
	CONSTRAINT "mr_lines_num_pos_chk" CHECK ("material_request_lines"."line_number" >= 1),
	CONSTRAINT "mr_lines_qty_bounds_chk" CHECK ("material_request_lines"."requested_qty" > 0 AND "material_request_lines"."approved_qty" >= 0 AND "material_request_lines"."approved_qty" <= "material_request_lines"."requested_qty" AND "material_request_lines"."fulfilled_qty" >= 0 AND "material_request_lines"."fulfilled_qty" <= "material_request_lines"."approved_qty"),
	CONSTRAINT "mr_lines_item_xor_chk" CHECK (("material_request_lines"."item_kind" = 'PART' AND "material_request_lines"."part_id" IS NOT NULL AND "material_request_lines"."raw_material_id" IS NULL AND "material_request_lines"."raw_material_size_id" IS NULL) OR ("material_request_lines"."item_kind" = 'RAW_MATERIAL_SIZE' AND "material_request_lines"."part_id" IS NULL AND "material_request_lines"."raw_material_id" IS NOT NULL AND "material_request_lines"."raw_material_size_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "material_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"request_number" varchar(64) NOT NULL,
	"source_type" "material_request_source_type" DEFAULT 'MANUAL' NOT NULL,
	"status" "material_request_status" DEFAULT 'DRAFT' NOT NULL,
	"requesting_department" varchar(120) NOT NULL,
	"requested_by_user_id" uuid NOT NULL,
	"work_order_id" uuid,
	"mrp_plan_id" uuid,
	"mrp_plan_run_id" uuid,
	"required_by_date" date NOT NULL,
	"purpose" varchar(240) NOT NULL,
	"remarks" text,
	"procurement_integration_status" varchar(48) DEFAULT 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED' NOT NULL,
	"idempotency_key" varchar(120),
	"submitted_by_user_id" uuid,
	"submitted_at" timestamp with time zone,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"review_notes" text,
	"cancelled_by_user_id" uuid,
	"cancelled_at" timestamp with time zone,
	"cancellation_reason" text,
	"fulfilled_at" timestamp with time zone,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mr_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "mr_org_number_uq" UNIQUE("organization_id","request_number"),
	CONSTRAINT "mr_dept_nonempty_chk" CHECK (char_length(btrim("material_requests"."requesting_department")) >= 2),
	CONSTRAINT "mr_purpose_nonempty_chk" CHECK (char_length(btrim("material_requests"."purpose")) >= 2)
);
--> statement-breakpoint
ALTER TABLE "material_request_history" ADD CONSTRAINT "material_request_history_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_request_history" ADD CONSTRAINT "material_request_history_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_request_history" ADD CONSTRAINT "mr_hist_org_req_fk" FOREIGN KEY ("organization_id","material_request_id") REFERENCES "public"."material_requests"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_request_lines" ADD CONSTRAINT "material_request_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_request_lines" ADD CONSTRAINT "material_request_lines_item_config_id_inventory_item_configs_id_fk" FOREIGN KEY ("item_config_id") REFERENCES "public"."inventory_item_configs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_request_lines" ADD CONSTRAINT "material_request_lines_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_request_lines" ADD CONSTRAINT "material_request_lines_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_request_lines" ADD CONSTRAINT "material_request_lines_raw_material_size_id_raw_material_sizes_id_fk" FOREIGN KEY ("raw_material_size_id") REFERENCES "public"."raw_material_sizes"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_request_lines" ADD CONSTRAINT "material_request_lines_mrp_shortage_id_mrp_shortages_id_fk" FOREIGN KEY ("mrp_shortage_id") REFERENCES "public"."mrp_shortages"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_request_lines" ADD CONSTRAINT "material_request_lines_mrp_requirement_id_mrp_requirements_id_fk" FOREIGN KEY ("mrp_requirement_id") REFERENCES "public"."mrp_requirements"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_request_lines" ADD CONSTRAINT "material_request_lines_inventory_issue_id_inventory_issues_id_fk" FOREIGN KEY ("inventory_issue_id") REFERENCES "public"."inventory_issues"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_request_lines" ADD CONSTRAINT "material_request_lines_inventory_reservation_id_inventory_reservations_id_fk" FOREIGN KEY ("inventory_reservation_id") REFERENCES "public"."inventory_reservations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_request_lines" ADD CONSTRAINT "mr_lines_org_req_fk" FOREIGN KEY ("organization_id","material_request_id") REFERENCES "public"."material_requests"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_work_order_id_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_mrp_plan_id_mrp_plans_id_fk" FOREIGN KEY ("mrp_plan_id") REFERENCES "public"."mrp_plans"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_mrp_plan_run_id_mrp_plan_runs_id_fk" FOREIGN KEY ("mrp_plan_run_id") REFERENCES "public"."mrp_plan_runs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_submitted_by_user_id_users_id_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_cancelled_by_user_id_users_id_fk" FOREIGN KEY ("cancelled_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "mr_hist_org_req_idx" ON "material_request_history" USING btree ("organization_id","material_request_id","created_at");--> statement-breakpoint
CREATE INDEX "mr_lines_org_req_idx" ON "material_request_lines" USING btree ("organization_id","material_request_id");--> statement-breakpoint
CREATE INDEX "mr_lines_org_mrp_shortage_idx" ON "material_request_lines" USING btree ("organization_id","mrp_shortage_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mr_org_idem_uq" ON "material_requests" USING btree ("organization_id","idempotency_key") WHERE "material_requests"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "mr_org_status_date_idx" ON "material_requests" USING btree ("organization_id","status","required_by_date");--> statement-breakpoint
CREATE INDEX "mr_org_mrp_run_idx" ON "material_requests" USING btree ("organization_id","mrp_plan_run_id");--> statement-breakpoint
CREATE INDEX "mr_org_wo_idx" ON "material_requests" USING btree ("organization_id","work_order_id");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_mr_history_append_only"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Material request history table % is append-only and cannot be modified (operation: %)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_mr_history_append_only" ON "public"."material_request_history";--> statement-breakpoint
CREATE TRIGGER "trg_mr_history_append_only"
BEFORE UPDATE OR DELETE ON "public"."material_request_history"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_mr_history_append_only"();
