CREATE TYPE "public"."mrp_demand_source_type" AS ENUM('SALES_ORDER', 'WORK_ORDER');--> statement-breakpoint
CREATE TYPE "public"."mrp_plan_status" AS ENUM('COMPLETED', 'COMPLETED_WITH_WARNINGS', 'SUPERSEDED', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."mrp_shortage_status" AS ENUM('OPEN', 'MATERIAL_REQUEST_PENDING', 'ACKNOWLEDGED', 'RESOLVED');--> statement-breakpoint
CREATE TYPE "public"."mrp_supply_source_type" AS ENUM('INVENTORY_AVAILABLE', 'INVENTORY_RESERVED', 'INVENTORY_QUARANTINED', 'INVENTORY_REJECTED', 'INVENTORY_EXPIRED', 'EXPECTED_RECEIPT_MANUAL');--> statement-breakpoint
CREATE TABLE "mrp_bom_explosion_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"plan_run_id" uuid NOT NULL,
	"demand_id" uuid NOT NULL,
	"level" integer NOT NULL,
	"parent_part_id" uuid NOT NULL,
	"component_type" "bom_component_type" NOT NULL,
	"component_part_id" uuid,
	"raw_material_id" uuid,
	"raw_material_size_id" uuid,
	"item_key" varchar(80) NOT NULL,
	"item_code_snapshot" varchar(120) NOT NULL,
	"item_name_snapshot" varchar(255) NOT NULL,
	"bom_id" uuid,
	"bom_revision_id" uuid,
	"bom_line_id" uuid,
	"make_buy" "bom_make_buy" NOT NULL,
	"qty_per_parent" numeric(14, 4) NOT NULL,
	"scrap_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"net_qty" numeric(14, 4) NOT NULL,
	"scrap_qty" numeric(14, 4) NOT NULL,
	"gross_qty" numeric(14, 4) NOT NULL,
	"bom_uom" varchar(30) NOT NULL,
	"base_uom" varchar(30) NOT NULL,
	"uom_conversion_factor" numeric(16, 6) DEFAULT '1.000000' NOT NULL,
	"base_gross_qty" numeric(14, 4) NOT NULL,
	"required_by_date" date,
	"path_snapshot" text NOT NULL,
	"is_leaf_requirement" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mrp_exp_level_pos_chk" CHECK ("mrp_bom_explosion_lines"."level" >= 1),
	CONSTRAINT "mrp_exp_qty_nonneg_chk" CHECK ("mrp_bom_explosion_lines"."net_qty" >= 0 AND "mrp_bom_explosion_lines"."scrap_qty" >= 0 AND "mrp_bom_explosion_lines"."gross_qty" >= 0 AND "mrp_bom_explosion_lines"."base_gross_qty" >= 0 AND "mrp_bom_explosion_lines"."uom_conversion_factor" > 0)
);
--> statement-breakpoint
CREATE TABLE "mrp_plan_demands" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"plan_run_id" uuid NOT NULL,
	"source_type" "mrp_demand_source_type" NOT NULL,
	"sales_order_id" uuid,
	"sales_order_item_id" uuid,
	"work_order_id" uuid,
	"part_id" uuid,
	"bom_revision_id" uuid,
	"source_reference" varchar(120) NOT NULL,
	"part_number_snapshot" varchar(120) NOT NULL,
	"part_name_snapshot" varchar(255) NOT NULL,
	"original_qty" numeric(14, 4) NOT NULL,
	"fulfilled_or_completed_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"committed_wo_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"net_demand_qty" numeric(14, 4) NOT NULL,
	"uom" varchar(30) NOT NULL,
	"required_by_date" date,
	"mapping_status" varchar(32) DEFAULT 'RESOLVED' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mrp_demands_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "mrp_demands_qty_nonneg_chk" CHECK ("mrp_plan_demands"."original_qty" >= 0 AND "mrp_plan_demands"."fulfilled_or_completed_qty" >= 0 AND "mrp_plan_demands"."committed_wo_qty" >= 0 AND "mrp_plan_demands"."net_demand_qty" >= 0)
);
--> statement-breakpoint
CREATE TABLE "mrp_plan_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"run_number" integer NOT NULL,
	"previous_run_id" uuid,
	"as_of_date" date NOT NULL,
	"timezone" varchar(64) DEFAULT 'Asia/Kolkata' NOT NULL,
	"status" "mrp_plan_status" NOT NULL,
	"input_snapshot_json" jsonb NOT NULL,
	"summary_json" jsonb NOT NULL,
	"warnings_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"idempotency_key" varchar(120),
	"recalculation_reason" text,
	"executed_by" uuid NOT NULL,
	"executed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mrp_runs_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "mrp_runs_plan_num_uq" UNIQUE("plan_id","run_number"),
	CONSTRAINT "mrp_runs_num_pos_chk" CHECK ("mrp_plan_runs"."run_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "mrp_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"plan_number" varchar(64) NOT NULL,
	"plan_name" varchar(200) NOT NULL,
	"status" "mrp_plan_status" DEFAULT 'COMPLETED' NOT NULL,
	"current_run_number" integer DEFAULT 1 NOT NULL,
	"latest_run_id" uuid,
	"horizon_start_date" date,
	"horizon_end_date" date,
	"include_active_work_orders" boolean DEFAULT true NOT NULL,
	"include_safety_stock" boolean DEFAULT false NOT NULL,
	"max_bom_depth" integer DEFAULT 20 NOT NULL,
	"notes" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mrp_plans_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "mrp_plans_org_number_uq" UNIQUE("organization_id","plan_number"),
	CONSTRAINT "mrp_plans_name_nonempty_chk" CHECK (char_length(btrim("mrp_plans"."plan_name")) >= 2),
	CONSTRAINT "mrp_plans_run_num_pos_chk" CHECK ("mrp_plans"."current_run_number" >= 1),
	CONSTRAINT "mrp_plans_depth_chk" CHECK ("mrp_plans"."max_bom_depth" >= 1 AND "mrp_plans"."max_bom_depth" <= 20),
	CONSTRAINT "mrp_plans_horizon_chk" CHECK ("mrp_plans"."horizon_start_date" IS NULL OR "mrp_plans"."horizon_end_date" IS NULL OR "mrp_plans"."horizon_end_date" >= "mrp_plans"."horizon_start_date")
);
--> statement-breakpoint
CREATE TABLE "mrp_requirements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"plan_run_id" uuid NOT NULL,
	"item_config_id" uuid,
	"item_kind" "inv_item_kind" NOT NULL,
	"item_key" varchar(80) NOT NULL,
	"part_id" uuid,
	"raw_material_id" uuid,
	"raw_material_size_id" uuid,
	"item_code_snapshot" varchar(120) NOT NULL,
	"item_name_snapshot" varchar(255) NOT NULL,
	"base_uom" varchar(30) NOT NULL,
	"gross_requirement_qty" numeric(14, 4) NOT NULL,
	"eligible_available_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"reserved_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"quarantined_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"rejected_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"expired_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"eligible_incoming_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"safety_stock_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"net_requirement_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"shortage_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"recommended_procurement_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"safety_stock_shortfall_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"earliest_required_date" date,
	"earliest_expected_incoming_date" date,
	"demand_count" integer DEFAULT 0 NOT NULL,
	"explosion_line_count" integer DEFAULT 0 NOT NULL,
	"is_inventory_configured" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mrp_req_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "mrp_req_run_item_uq" UNIQUE("plan_run_id","item_key"),
	CONSTRAINT "mrp_req_qty_nonneg_chk" CHECK ("mrp_requirements"."gross_requirement_qty" >= 0 AND "mrp_requirements"."eligible_available_qty" >= 0 AND "mrp_requirements"."reserved_qty" >= 0 AND "mrp_requirements"."quarantined_qty" >= 0 AND "mrp_requirements"."rejected_qty" >= 0 AND "mrp_requirements"."expired_qty" >= 0 AND "mrp_requirements"."eligible_incoming_qty" >= 0 AND "mrp_requirements"."safety_stock_qty" >= 0 AND "mrp_requirements"."net_requirement_qty" >= 0 AND "mrp_requirements"."shortage_qty" >= 0 AND "mrp_requirements"."recommended_procurement_qty" >= 0)
);
--> statement-breakpoint
CREATE TABLE "mrp_shortages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"plan_run_id" uuid NOT NULL,
	"requirement_id" uuid NOT NULL,
	"item_config_id" uuid,
	"item_key" varchar(80) NOT NULL,
	"item_code_snapshot" varchar(120) NOT NULL,
	"item_name_snapshot" varchar(255) NOT NULL,
	"base_uom" varchar(30) NOT NULL,
	"required_qty" numeric(14, 4) NOT NULL,
	"eligible_available_qty" numeric(14, 4) NOT NULL,
	"allocated_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"expected_incoming_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"shortage_qty" numeric(14, 4) NOT NULL,
	"required_by_date" date,
	"source_summary_json" jsonb NOT NULL,
	"status" "mrp_shortage_status" DEFAULT 'OPEN' NOT NULL,
	"material_request_integration_status" varchar(48) DEFAULT 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED' NOT NULL,
	"material_request_ref" varchar(80),
	"acknowledged_by" uuid,
	"acknowledged_at" timestamp with time zone,
	"acknowledgement_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mrp_shortages_run_item_uq" UNIQUE("plan_run_id","item_key"),
	CONSTRAINT "mrp_shortages_qty_pos_chk" CHECK ("mrp_shortages"."shortage_qty" > 0 AND "mrp_shortages"."required_qty" >= 0)
);
--> statement-breakpoint
CREATE TABLE "mrp_supply_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"plan_run_id" uuid NOT NULL,
	"item_key" varchar(80) NOT NULL,
	"item_config_id" uuid,
	"source_type" "mrp_supply_source_type" NOT NULL,
	"source_key" varchar(160) NOT NULL,
	"source_reference" varchar(160) NOT NULL,
	"qty" numeric(14, 4) NOT NULL,
	"uom" varchar(30) NOT NULL,
	"expected_date" date,
	"is_eligible" boolean DEFAULT false NOT NULL,
	"exclusion_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mrp_supply_run_type_key_uq" UNIQUE("plan_run_id","source_type","source_key"),
	CONSTRAINT "mrp_supply_qty_nonneg_chk" CHECK ("mrp_supply_snapshots"."qty" >= 0)
);
--> statement-breakpoint
ALTER TABLE "mrp_bom_explosion_lines" ADD CONSTRAINT "mrp_bom_explosion_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_bom_explosion_lines" ADD CONSTRAINT "mrp_bom_explosion_lines_parent_part_id_parts_id_fk" FOREIGN KEY ("parent_part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_bom_explosion_lines" ADD CONSTRAINT "mrp_bom_explosion_lines_component_part_id_parts_id_fk" FOREIGN KEY ("component_part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_bom_explosion_lines" ADD CONSTRAINT "mrp_bom_explosion_lines_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_bom_explosion_lines" ADD CONSTRAINT "mrp_bom_explosion_lines_raw_material_size_id_raw_material_sizes_id_fk" FOREIGN KEY ("raw_material_size_id") REFERENCES "public"."raw_material_sizes"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_bom_explosion_lines" ADD CONSTRAINT "mrp_bom_explosion_lines_bom_id_bom_headers_id_fk" FOREIGN KEY ("bom_id") REFERENCES "public"."bom_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_bom_explosion_lines" ADD CONSTRAINT "mrp_bom_explosion_lines_bom_revision_id_bom_revisions_id_fk" FOREIGN KEY ("bom_revision_id") REFERENCES "public"."bom_revisions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_bom_explosion_lines" ADD CONSTRAINT "mrp_bom_explosion_lines_bom_line_id_bom_lines_id_fk" FOREIGN KEY ("bom_line_id") REFERENCES "public"."bom_lines"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_bom_explosion_lines" ADD CONSTRAINT "mrp_exp_org_run_fk" FOREIGN KEY ("organization_id","plan_run_id") REFERENCES "public"."mrp_plan_runs"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_bom_explosion_lines" ADD CONSTRAINT "mrp_exp_org_demand_fk" FOREIGN KEY ("organization_id","demand_id") REFERENCES "public"."mrp_plan_demands"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_plan_demands" ADD CONSTRAINT "mrp_plan_demands_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_plan_demands" ADD CONSTRAINT "mrp_plan_demands_sales_order_id_sales_order_headers_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "public"."sales_order_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_plan_demands" ADD CONSTRAINT "mrp_plan_demands_sales_order_item_id_sales_order_items_id_fk" FOREIGN KEY ("sales_order_item_id") REFERENCES "public"."sales_order_items"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_plan_demands" ADD CONSTRAINT "mrp_plan_demands_work_order_id_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_plan_demands" ADD CONSTRAINT "mrp_plan_demands_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_plan_demands" ADD CONSTRAINT "mrp_plan_demands_bom_revision_id_bom_revisions_id_fk" FOREIGN KEY ("bom_revision_id") REFERENCES "public"."bom_revisions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_plan_demands" ADD CONSTRAINT "mrp_demands_org_run_fk" FOREIGN KEY ("organization_id","plan_run_id") REFERENCES "public"."mrp_plan_runs"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_plan_runs" ADD CONSTRAINT "mrp_plan_runs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_plan_runs" ADD CONSTRAINT "mrp_plan_runs_executed_by_users_id_fk" FOREIGN KEY ("executed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_plan_runs" ADD CONSTRAINT "mrp_runs_org_plan_fk" FOREIGN KEY ("organization_id","plan_id") REFERENCES "public"."mrp_plans"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_plans" ADD CONSTRAINT "mrp_plans_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_plans" ADD CONSTRAINT "mrp_plans_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_plans" ADD CONSTRAINT "mrp_plans_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_requirements" ADD CONSTRAINT "mrp_requirements_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_requirements" ADD CONSTRAINT "mrp_requirements_item_config_id_inventory_item_configs_id_fk" FOREIGN KEY ("item_config_id") REFERENCES "public"."inventory_item_configs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_requirements" ADD CONSTRAINT "mrp_requirements_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_requirements" ADD CONSTRAINT "mrp_requirements_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_requirements" ADD CONSTRAINT "mrp_requirements_raw_material_size_id_raw_material_sizes_id_fk" FOREIGN KEY ("raw_material_size_id") REFERENCES "public"."raw_material_sizes"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_requirements" ADD CONSTRAINT "mrp_req_org_run_fk" FOREIGN KEY ("organization_id","plan_run_id") REFERENCES "public"."mrp_plan_runs"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_shortages" ADD CONSTRAINT "mrp_shortages_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_shortages" ADD CONSTRAINT "mrp_shortages_item_config_id_inventory_item_configs_id_fk" FOREIGN KEY ("item_config_id") REFERENCES "public"."inventory_item_configs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_shortages" ADD CONSTRAINT "mrp_shortages_acknowledged_by_users_id_fk" FOREIGN KEY ("acknowledged_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_shortages" ADD CONSTRAINT "mrp_shortages_org_plan_fk" FOREIGN KEY ("organization_id","plan_id") REFERENCES "public"."mrp_plans"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_shortages" ADD CONSTRAINT "mrp_shortages_org_run_fk" FOREIGN KEY ("organization_id","plan_run_id") REFERENCES "public"."mrp_plan_runs"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_shortages" ADD CONSTRAINT "mrp_shortages_org_req_fk" FOREIGN KEY ("organization_id","requirement_id") REFERENCES "public"."mrp_requirements"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_supply_snapshots" ADD CONSTRAINT "mrp_supply_snapshots_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_supply_snapshots" ADD CONSTRAINT "mrp_supply_snapshots_item_config_id_inventory_item_configs_id_fk" FOREIGN KEY ("item_config_id") REFERENCES "public"."inventory_item_configs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "mrp_supply_snapshots" ADD CONSTRAINT "mrp_supply_org_run_fk" FOREIGN KEY ("organization_id","plan_run_id") REFERENCES "public"."mrp_plan_runs"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "mrp_exp_org_run_item_idx" ON "mrp_bom_explosion_lines" USING btree ("organization_id","plan_run_id","item_key");--> statement-breakpoint
CREATE INDEX "mrp_demands_org_run_idx" ON "mrp_plan_demands" USING btree ("organization_id","plan_run_id","source_type");--> statement-breakpoint
CREATE UNIQUE INDEX "mrp_runs_org_idem_uq" ON "mrp_plan_runs" USING btree ("organization_id","idempotency_key") WHERE "mrp_plan_runs"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "mrp_runs_org_plan_idx" ON "mrp_plan_runs" USING btree ("organization_id","plan_id","run_number");--> statement-breakpoint
CREATE INDEX "mrp_plans_org_status_idx" ON "mrp_plans" USING btree ("organization_id","status","created_at");--> statement-breakpoint
CREATE INDEX "mrp_req_org_run_idx" ON "mrp_requirements" USING btree ("organization_id","plan_run_id","shortage_qty");--> statement-breakpoint
CREATE INDEX "mrp_shortages_org_status_date_idx" ON "mrp_shortages" USING btree ("organization_id","status","required_by_date");--> statement-breakpoint
CREATE INDEX "mrp_supply_org_run_item_idx" ON "mrp_supply_snapshots" USING btree ("organization_id","plan_run_id","item_key");

--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_mrp_append_only"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'MRP historical snapshot table % is append-only and cannot be modified (operation: %)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_mrp_plan_runs_append_only" ON "public"."mrp_plan_runs";--> statement-breakpoint
CREATE TRIGGER "trg_mrp_plan_runs_append_only"
BEFORE UPDATE OR DELETE ON "public"."mrp_plan_runs"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_mrp_append_only"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_mrp_plan_demands_append_only" ON "public"."mrp_plan_demands";--> statement-breakpoint
CREATE TRIGGER "trg_mrp_plan_demands_append_only"
BEFORE UPDATE OR DELETE ON "public"."mrp_plan_demands"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_mrp_append_only"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_mrp_bom_explosion_lines_append_only" ON "public"."mrp_bom_explosion_lines";--> statement-breakpoint
CREATE TRIGGER "trg_mrp_bom_explosion_lines_append_only"
BEFORE UPDATE OR DELETE ON "public"."mrp_bom_explosion_lines"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_mrp_append_only"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_mrp_supply_snapshots_append_only" ON "public"."mrp_supply_snapshots";--> statement-breakpoint
CREATE TRIGGER "trg_mrp_supply_snapshots_append_only"
BEFORE UPDATE OR DELETE ON "public"."mrp_supply_snapshots"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_mrp_append_only"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_mrp_requirements_append_only" ON "public"."mrp_requirements";--> statement-breakpoint
CREATE TRIGGER "trg_mrp_requirements_append_only"
BEFORE UPDATE OR DELETE ON "public"."mrp_requirements"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_mrp_append_only"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_mrp_shortage_immutable"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'MRP shortage records cannot be deleted.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
     OR NEW."plan_id" IS DISTINCT FROM OLD."plan_id"
     OR NEW."plan_run_id" IS DISTINCT FROM OLD."plan_run_id"
     OR NEW."requirement_id" IS DISTINCT FROM OLD."requirement_id"
     OR NEW."item_key" IS DISTINCT FROM OLD."item_key"
     OR NEW."required_qty" IS DISTINCT FROM OLD."required_qty"
     OR NEW."eligible_available_qty" IS DISTINCT FROM OLD."eligible_available_qty"
     OR NEW."allocated_qty" IS DISTINCT FROM OLD."allocated_qty"
     OR NEW."expected_incoming_qty" IS DISTINCT FROM OLD."expected_incoming_qty"
     OR NEW."shortage_qty" IS DISTINCT FROM OLD."shortage_qty"
     OR NEW."required_by_date" IS DISTINCT FROM OLD."required_by_date" THEN
    RAISE EXCEPTION 'MRP shortage % calculated quantities and snapshot identity are immutable.', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_mrp_shortages_immutable" ON "public"."mrp_shortages";--> statement-breakpoint
CREATE TRIGGER "trg_mrp_shortages_immutable"
BEFORE UPDATE OR DELETE ON "public"."mrp_shortages"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_mrp_shortage_immutable"();--> statement-breakpoint

ALTER TABLE "public"."mrp_plans"
  ADD CONSTRAINT "mrp_plans_latest_run_fk"
  FOREIGN KEY ("latest_run_id") REFERENCES "public"."mrp_plan_runs"("id")
  ON DELETE set null ON UPDATE cascade;--> statement-breakpoint

ALTER TABLE "public"."mrp_plan_runs"
  ADD CONSTRAINT "mrp_plan_runs_previous_run_fk"
  FOREIGN KEY ("previous_run_id") REFERENCES "public"."mrp_plan_runs"("id")
  ON DELETE restrict ON UPDATE cascade;
