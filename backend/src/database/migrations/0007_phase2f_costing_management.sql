CREATE TYPE "public"."costing_charge_allocation_type" AS ENUM('ONE_TIME', 'AMORTIZED', 'FIXED_PER_UNIT', 'FIXED_PER_BATCH', 'PERCENT_OF_MFG_COST', 'PERCENT_OF_CONVERSION');--> statement-breakpoint
CREATE TYPE "public"."costing_charge_domain" AS ENUM('TOOLING', 'DIE_MOULD', 'FIXTURE', 'JIG', 'DEVELOPMENT_NRE', 'INDIRECT_LABOUR', 'FACTORY_OVERHEAD', 'UTILITIES', 'PACKING', 'INSPECTION_TESTING', 'FREIGHT', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."costing_labour_basis" AS ENUM('CYCLE_BASED', 'DIRECT_HOURS');--> statement-breakpoint
CREATE TYPE "public"."costing_material_input_basis" AS ENUM('GROSS_AND_NET_WEIGHT', 'NET_WEIGHT_AND_SCRAP_PCT');--> statement-breakpoint
CREATE TYPE "public"."costing_pricing_method" AS ENUM('MARKUP_ON_COST', 'GROSS_MARGIN_ON_PRICE');--> statement-breakpoint
CREATE TYPE "public"."costing_process_category" AS ENUM('DIE_CASTING', 'MACHINING', 'DRILLING', 'GRINDING', 'SURFACE_TREATMENT', 'HEAT_TREATMENT', 'STAMPING', 'EDM', 'WIRE_CUT', 'SUBCONTRACTING', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."costing_rounding_mode" AS ENUM('HALF_UP');--> statement-breakpoint
CREATE TYPE "public"."costing_status" AS ENUM('DRAFT', 'SUBMITTED_FOR_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED');--> statement-breakpoint
CREATE TABLE "costing_engineering_invalidations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"costing_sheet_id" uuid NOT NULL,
	"rfq_item_id" uuid NOT NULL,
	"superseded_dfm_review_id" uuid NOT NULL,
	"reopened_dfm_review_id" uuid NOT NULL,
	"superseded_drawing_revision_id" uuid,
	"new_drawing_revision_id" uuid,
	"costing_status_at_invalidation" "costing_status" NOT NULL,
	"reason" text NOT NULL,
	"invalidated_by" uuid,
	"invalidated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"acknowledged_at" timestamp with time zone,
	"acknowledged_by" uuid,
	CONSTRAINT "costing_eng_inv_diff_reviews_chk" CHECK ("costing_engineering_invalidations"."superseded_dfm_review_id" <> "costing_engineering_invalidations"."reopened_dfm_review_id")
);
--> statement-breakpoint
CREATE TABLE "costing_material_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"costing_sheet_id" uuid NOT NULL,
	"line_order" integer NOT NULL,
	"material_name" varchar(160) NOT NULL,
	"material_grade" varchar(100) NOT NULL,
	"material_spec" varchar(160),
	"material_form" varchar(80) NOT NULL,
	"input_basis" "costing_material_input_basis" NOT NULL,
	"net_weight_kg" numeric(14, 4) NOT NULL,
	"gross_input_weight_kg" numeric(14, 4),
	"scrap_allowance_pct" numeric(7, 4),
	"effective_gross_weight_kg" numeric(14, 4),
	"recoverable_scrap_weight_kg" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"material_rate_per_kg" numeric(14, 4) NOT NULL,
	"scrap_recovery_rate_per_kg" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"scrap_recovery_pct" numeric(7, 4) DEFAULT '100.0000' NOT NULL,
	"gross_material_cost" numeric(16, 4),
	"scrap_credit" numeric(16, 4),
	"net_material_cost" numeric(16, 4),
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "costing_mat_line_order_chk" CHECK ("costing_material_items"."line_order" >= 1),
	CONSTRAINT "costing_mat_net_weight_chk" CHECK ("costing_material_items"."net_weight_kg" > 0),
	CONSTRAINT "costing_mat_input_basis_chk" CHECK (("costing_material_items"."input_basis" = 'GROSS_AND_NET_WEIGHT' AND "costing_material_items"."gross_input_weight_kg" IS NOT NULL AND "costing_material_items"."gross_input_weight_kg" >= "costing_material_items"."net_weight_kg" AND ("costing_material_items"."scrap_allowance_pct" IS NULL OR "costing_material_items"."scrap_allowance_pct" = 0)) OR ("costing_material_items"."input_basis" = 'NET_WEIGHT_AND_SCRAP_PCT' AND "costing_material_items"."scrap_allowance_pct" IS NOT NULL AND "costing_material_items"."scrap_allowance_pct" >= 0 AND "costing_material_items"."gross_input_weight_kg" IS NULL)),
	CONSTRAINT "costing_mat_rec_scrap_wt_chk" CHECK ("costing_material_items"."recoverable_scrap_weight_kg" >= 0),
	CONSTRAINT "costing_mat_rate_chk" CHECK ("costing_material_items"."material_rate_per_kg" >= 0),
	CONSTRAINT "costing_mat_scrap_rate_chk" CHECK ("costing_material_items"."scrap_recovery_rate_per_kg" >= 0),
	CONSTRAINT "costing_mat_scrap_rec_pct_chk" CHECK ("costing_material_items"."scrap_recovery_pct" >= 0 AND "costing_material_items"."scrap_recovery_pct" <= 100)
);
--> statement-breakpoint
CREATE TABLE "costing_process_operations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"costing_sheet_id" uuid NOT NULL,
	"operation_number" integer NOT NULL,
	"operation_name" varchar(160) NOT NULL,
	"process_category" "costing_process_category" NOT NULL,
	"machine_class" varchar(120),
	"is_subcontracted" boolean DEFAULT false NOT NULL,
	"subcontract_vendor_hint" varchar(160),
	"subcontract_unit_rate" numeric(14, 4),
	"cycle_time_sec" numeric(12, 3) DEFAULT '0.000' NOT NULL,
	"cavities_per_cycle" integer DEFAULT 1 NOT NULL,
	"machine_rate_per_hr" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"setup_time_mins" numeric(10, 2) DEFAULT '0.00' NOT NULL,
	"setup_labour_rate_per_hr" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"batch_capacity" numeric(14, 3),
	"yield_loss_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"labour_basis" "costing_labour_basis" DEFAULT 'CYCLE_BASED' NOT NULL,
	"operator_count" numeric(6, 2) DEFAULT '0.00' NOT NULL,
	"direct_labour_hours_per_unit" numeric(12, 6) DEFAULT '0.000000' NOT NULL,
	"labour_rate_per_hr" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"process_cost_per_unit" numeric(16, 4),
	"setup_cost_per_unit" numeric(16, 4),
	"subcontract_cost_per_unit" numeric(16, 4),
	"direct_labour_cost_per_unit" numeric(16, 4),
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "costing_proc_op_num_chk" CHECK ("costing_process_operations"."operation_number" >= 1),
	CONSTRAINT "costing_proc_cavities_chk" CHECK ("costing_process_operations"."cavities_per_cycle" >= 1),
	CONSTRAINT "costing_proc_cycle_time_chk" CHECK ("costing_process_operations"."cycle_time_sec" >= 0),
	CONSTRAINT "costing_proc_machine_rate_chk" CHECK ("costing_process_operations"."machine_rate_per_hr" >= 0),
	CONSTRAINT "costing_proc_setup_time_chk" CHECK ("costing_process_operations"."setup_time_mins" >= 0),
	CONSTRAINT "costing_proc_setup_labour_chk" CHECK ("costing_process_operations"."setup_labour_rate_per_hr" >= 0),
	CONSTRAINT "costing_proc_batch_cap_chk" CHECK ("costing_process_operations"."batch_capacity" IS NULL OR "costing_process_operations"."batch_capacity" > 0),
	CONSTRAINT "costing_proc_yield_loss_chk" CHECK ("costing_process_operations"."yield_loss_pct" >= 0 AND "costing_process_operations"."yield_loss_pct" < 100),
	CONSTRAINT "costing_proc_op_count_chk" CHECK ("costing_process_operations"."operator_count" >= 0),
	CONSTRAINT "costing_proc_direct_hrs_chk" CHECK ("costing_process_operations"."direct_labour_hours_per_unit" >= 0),
	CONSTRAINT "costing_proc_labour_rate_chk" CHECK ("costing_process_operations"."labour_rate_per_hr" >= 0),
	CONSTRAINT "costing_proc_subcontract_rate_chk" CHECK ("costing_process_operations"."subcontract_unit_rate" IS NULL OR "costing_process_operations"."subcontract_unit_rate" >= 0),
	CONSTRAINT "costing_proc_subcontract_mode_chk" CHECK (("costing_process_operations"."is_subcontracted" = true AND "costing_process_operations"."subcontract_unit_rate" IS NOT NULL AND "costing_process_operations"."machine_rate_per_hr" = 0 AND "costing_process_operations"."cycle_time_sec" = 0 AND "costing_process_operations"."setup_time_mins" = 0 AND "costing_process_operations"."setup_labour_rate_per_hr" = 0 AND "costing_process_operations"."operator_count" = 0 AND "costing_process_operations"."direct_labour_hours_per_unit" = 0) OR ("costing_process_operations"."is_subcontracted" = false AND "costing_process_operations"."subcontract_unit_rate" IS NULL)),
	CONSTRAINT "costing_proc_labour_basis_chk" CHECK (("costing_process_operations"."labour_basis" = 'CYCLE_BASED' AND "costing_process_operations"."direct_labour_hours_per_unit" = 0) OR ("costing_process_operations"."labour_basis" = 'DIRECT_HOURS' AND "costing_process_operations"."operator_count" = 0))
);
--> statement-breakpoint
CREATE TABLE "costing_quantity_breaks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"costing_sheet_id" uuid NOT NULL,
	"tier_order" integer NOT NULL,
	"min_qty" numeric(14, 3) NOT NULL,
	"max_qty" numeric(14, 3),
	"reference_qty" numeric(14, 3) NOT NULL,
	"is_primary_rfq_tier" boolean DEFAULT false NOT NULL,
	"pricing_method_override" "costing_pricing_method",
	"target_margin_or_markup_pct_override" numeric(7, 4),
	"net_material_cost_per_unit" numeric(16, 4),
	"conversion_cost_per_unit" numeric(16, 4),
	"setup_cost_per_unit" numeric(16, 4),
	"overhead_cost_per_unit" numeric(16, 4),
	"total_mfg_cost_per_unit" numeric(16, 4),
	"cost_with_contingency_per_unit" numeric(16, 4),
	"selling_price_per_unit" numeric(16, 4),
	"effective_margin_pct" numeric(7, 4),
	"total_tier_reference_value" numeric(18, 4),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "costing_tier_order_chk" CHECK ("costing_quantity_breaks"."tier_order" >= 1),
	CONSTRAINT "costing_tier_min_qty_chk" CHECK ("costing_quantity_breaks"."min_qty" > 0),
	CONSTRAINT "costing_tier_max_qty_chk" CHECK ("costing_quantity_breaks"."max_qty" IS NULL OR "costing_quantity_breaks"."max_qty" >= "costing_quantity_breaks"."min_qty"),
	CONSTRAINT "costing_tier_ref_qty_chk" CHECK ("costing_quantity_breaks"."reference_qty" >= "costing_quantity_breaks"."min_qty" AND ("costing_quantity_breaks"."max_qty" IS NULL OR "costing_quantity_breaks"."reference_qty" <= "costing_quantity_breaks"."max_qty")),
	CONSTRAINT "costing_tier_override_pct_chk" CHECK ("costing_quantity_breaks"."target_margin_or_markup_pct_override" IS NULL OR ("costing_quantity_breaks"."target_margin_or_markup_pct_override" >= 0 AND (COALESCE("costing_quantity_breaks"."pricing_method_override", 'MARKUP_ON_COST') <> 'GROSS_MARGIN_ON_PRICE' OR "costing_quantity_breaks"."target_margin_or_markup_pct_override" < 100)))
);
--> statement-breakpoint
CREATE TABLE "costing_sheets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"costing_number" varchar(40) NOT NULL,
	"rfq_id" uuid NOT NULL,
	"rfq_item_id" uuid NOT NULL,
	"dfm_review_id" uuid NOT NULL,
	"drawing_revision_id" uuid,
	"supersedes_costing_id" uuid,
	"version_number" integer DEFAULT 1 NOT NULL,
	"status" "costing_status" DEFAULT 'DRAFT' NOT NULL,
	"currency_code" varchar(3) DEFAULT 'INR' NOT NULL,
	"exchange_rate_to_inr" numeric(14, 6) DEFAULT '1.000000' NOT NULL,
	"base_quantity" numeric(14, 3) NOT NULL,
	"unit_of_measure" varchar(30) NOT NULL,
	"pricing_method" "costing_pricing_method" DEFAULT 'MARKUP_ON_COST' NOT NULL,
	"target_margin_or_markup_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"contingency_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"rounding_step" numeric(10, 4) DEFAULT '0.0100' NOT NULL,
	"rounding_mode" "costing_rounding_mode" DEFAULT 'HALF_UP' NOT NULL,
	"validity_days" integer DEFAULT 30 NOT NULL,
	"payment_terms" text,
	"delivery_terms" text,
	"lead_time_days" integer,
	"assumptions" text,
	"internal_notes" text,
	"engineering_snapshot_json" jsonb NOT NULL,
	"formula_version" varchar(24),
	"engine_version" varchar(24),
	"calculation_hash" varchar(64),
	"calculated_at" timestamp with time zone,
	"calculated_by" uuid,
	"gross_material_cost_per_unit" numeric(16, 4),
	"scrap_recovery_per_unit" numeric(16, 4),
	"net_material_cost_per_unit" numeric(16, 4),
	"process_cost_per_unit" numeric(16, 4),
	"setup_cost_per_unit" numeric(16, 4),
	"subcontract_cost_per_unit" numeric(16, 4),
	"direct_labour_cost_per_unit" numeric(16, 4),
	"amortized_tooling_per_unit" numeric(16, 4),
	"one_time_tooling_total" numeric(16, 4),
	"one_time_charges_total" numeric(16, 4),
	"conversion_cost_per_unit" numeric(16, 4),
	"overhead_cost_per_unit" numeric(16, 4),
	"total_mfg_cost_per_unit" numeric(16, 4),
	"contingency_per_unit" numeric(16, 4),
	"cost_with_contingency_per_unit" numeric(16, 4),
	"recommended_selling_price_per_unit" numeric(16, 4),
	"effective_margin_pct" numeric(7, 4),
	"total_batch_selling_value" numeric(18, 4),
	"assigned_to_user_id" uuid,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"approval_notes" text,
	"rejected_by" uuid,
	"rejected_at" timestamp with time zone,
	"rejection_reason" text,
	"cancelled_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancellation_reason" text,
	"superseded_at" timestamp with time zone,
	"revision_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "costing_sheets_id_item_uq" UNIQUE("id","rfq_item_id"),
	CONSTRAINT "costing_sheets_version_chk" CHECK ("costing_sheets"."version_number" >= 1),
	CONSTRAINT "costing_sheets_base_qty_chk" CHECK ("costing_sheets"."base_quantity" > 0),
	CONSTRAINT "costing_sheets_fx_rate_chk" CHECK ("costing_sheets"."exchange_rate_to_inr" > 0),
	CONSTRAINT "costing_sheets_pricing_pct_chk" CHECK ("costing_sheets"."target_margin_or_markup_pct" >= 0 AND ("costing_sheets"."pricing_method" <> 'GROSS_MARGIN_ON_PRICE' OR "costing_sheets"."target_margin_or_markup_pct" < 100)),
	CONSTRAINT "costing_sheets_contingency_pct_chk" CHECK ("costing_sheets"."contingency_pct" >= 0 AND "costing_sheets"."contingency_pct" <= 100),
	CONSTRAINT "costing_sheets_rounding_step_chk" CHECK ("costing_sheets"."rounding_step" > 0),
	CONSTRAINT "costing_sheets_validity_days_chk" CHECK ("costing_sheets"."validity_days" > 0),
	CONSTRAINT "costing_sheets_lead_time_chk" CHECK ("costing_sheets"."lead_time_days" IS NULL OR "costing_sheets"."lead_time_days" >= 0),
	CONSTRAINT "costing_sheets_submitted_meta_chk" CHECK ("costing_sheets"."status" <> 'SUBMITTED_FOR_APPROVAL' OR "costing_sheets"."submitted_at" IS NOT NULL),
	CONSTRAINT "costing_sheets_approved_meta_chk" CHECK ("costing_sheets"."status" <> 'APPROVED' OR ("costing_sheets"."approved_at" IS NOT NULL AND "costing_sheets"."submitted_at" IS NOT NULL AND "costing_sheets"."calculation_hash" IS NOT NULL AND "costing_sheets"."calculated_at" IS NOT NULL)),
	CONSTRAINT "costing_sheets_rejected_meta_chk" CHECK ("costing_sheets"."status" <> 'REJECTED' OR ("costing_sheets"."rejected_at" IS NOT NULL AND "costing_sheets"."rejection_reason" IS NOT NULL)),
	CONSTRAINT "costing_sheets_cancelled_meta_chk" CHECK ("costing_sheets"."status" <> 'CANCELLED' OR ("costing_sheets"."cancelled_at" IS NOT NULL AND "costing_sheets"."cancellation_reason" IS NOT NULL)),
	CONSTRAINT "costing_sheets_superseded_meta_chk" CHECK ("costing_sheets"."status" <> 'SUPERSEDED' OR "costing_sheets"."superseded_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "costing_tooling_and_charges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"costing_sheet_id" uuid NOT NULL,
	"line_order" integer NOT NULL,
	"charge_domain" "costing_charge_domain" NOT NULL,
	"description" varchar(200) NOT NULL,
	"allocation_type" "costing_charge_allocation_type" NOT NULL,
	"amount" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"percentage_value" numeric(7, 4),
	"amortization_quantity" numeric(14, 3),
	"expected_tool_life_qty" numeric(14, 3),
	"batch_size" numeric(14, 3),
	"amortized_or_unit_amount" numeric(16, 4),
	"one_time_amount" numeric(16, 4),
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "costing_charge_line_order_chk" CHECK ("costing_tooling_and_charges"."line_order" >= 1),
	CONSTRAINT "costing_charge_amount_chk" CHECK ("costing_tooling_and_charges"."amount" >= 0),
	CONSTRAINT "costing_charge_pct_chk" CHECK ("costing_tooling_and_charges"."percentage_value" IS NULL OR ("costing_tooling_and_charges"."percentage_value" >= 0 AND "costing_tooling_and_charges"."percentage_value" <= 100)),
	CONSTRAINT "costing_charge_amort_qty_chk" CHECK ("costing_tooling_and_charges"."amortization_quantity" IS NULL OR "costing_tooling_and_charges"."amortization_quantity" > 0),
	CONSTRAINT "costing_charge_tool_life_chk" CHECK ("costing_tooling_and_charges"."expected_tool_life_qty" IS NULL OR "costing_tooling_and_charges"."expected_tool_life_qty" > 0),
	CONSTRAINT "costing_charge_tool_life_vs_amort_chk" CHECK ("costing_tooling_and_charges"."expected_tool_life_qty" IS NULL OR "costing_tooling_and_charges"."amortization_quantity" IS NULL OR "costing_tooling_and_charges"."expected_tool_life_qty" >= "costing_tooling_and_charges"."amortization_quantity"),
	CONSTRAINT "costing_charge_batch_size_chk" CHECK ("costing_tooling_and_charges"."batch_size" IS NULL OR "costing_tooling_and_charges"."batch_size" > 0),
	CONSTRAINT "costing_charge_alloc_shape_chk" CHECK (("costing_tooling_and_charges"."allocation_type" IN ('PERCENT_OF_MFG_COST', 'PERCENT_OF_CONVERSION') AND "costing_tooling_and_charges"."percentage_value" IS NOT NULL AND "costing_tooling_and_charges"."amount" = 0 AND "costing_tooling_and_charges"."amortization_quantity" IS NULL AND "costing_tooling_and_charges"."batch_size" IS NULL) OR ("costing_tooling_and_charges"."allocation_type" = 'AMORTIZED' AND "costing_tooling_and_charges"."amortization_quantity" IS NOT NULL AND "costing_tooling_and_charges"."percentage_value" IS NULL AND "costing_tooling_and_charges"."batch_size" IS NULL) OR ("costing_tooling_and_charges"."allocation_type" = 'FIXED_PER_BATCH' AND "costing_tooling_and_charges"."batch_size" IS NOT NULL AND "costing_tooling_and_charges"."percentage_value" IS NULL AND "costing_tooling_and_charges"."amortization_quantity" IS NULL) OR ("costing_tooling_and_charges"."allocation_type" IN ('ONE_TIME', 'FIXED_PER_UNIT') AND "costing_tooling_and_charges"."percentage_value" IS NULL AND "costing_tooling_and_charges"."amortization_quantity" IS NULL AND "costing_tooling_and_charges"."batch_size" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "costing_engineering_invalidations" ADD CONSTRAINT "costing_engineering_invalidations_costing_sheet_id_costing_sheets_id_fk" FOREIGN KEY ("costing_sheet_id") REFERENCES "public"."costing_sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_engineering_invalidations" ADD CONSTRAINT "costing_engineering_invalidations_rfq_item_id_rfq_items_id_fk" FOREIGN KEY ("rfq_item_id") REFERENCES "public"."rfq_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_engineering_invalidations" ADD CONSTRAINT "costing_engineering_invalidations_superseded_dfm_review_id_dfm_reviews_id_fk" FOREIGN KEY ("superseded_dfm_review_id") REFERENCES "public"."dfm_reviews"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_engineering_invalidations" ADD CONSTRAINT "costing_engineering_invalidations_reopened_dfm_review_id_dfm_reviews_id_fk" FOREIGN KEY ("reopened_dfm_review_id") REFERENCES "public"."dfm_reviews"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_engineering_invalidations" ADD CONSTRAINT "costing_engineering_invalidations_superseded_drawing_revision_id_engineering_drawing_revisions_id_fk" FOREIGN KEY ("superseded_drawing_revision_id") REFERENCES "public"."engineering_drawing_revisions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_engineering_invalidations" ADD CONSTRAINT "costing_engineering_invalidations_new_drawing_revision_id_engineering_drawing_revisions_id_fk" FOREIGN KEY ("new_drawing_revision_id") REFERENCES "public"."engineering_drawing_revisions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_engineering_invalidations" ADD CONSTRAINT "costing_engineering_invalidations_invalidated_by_users_id_fk" FOREIGN KEY ("invalidated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_engineering_invalidations" ADD CONSTRAINT "costing_engineering_invalidations_acknowledged_by_users_id_fk" FOREIGN KEY ("acknowledged_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_engineering_invalidations" ADD CONSTRAINT "costing_eng_inv_sheet_item_fk" FOREIGN KEY ("costing_sheet_id","rfq_item_id") REFERENCES "public"."costing_sheets"("id","rfq_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_engineering_invalidations" ADD CONSTRAINT "costing_eng_inv_sup_dfm_item_fk" FOREIGN KEY ("superseded_dfm_review_id","rfq_item_id") REFERENCES "public"."dfm_reviews"("id","rfq_item_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_engineering_invalidations" ADD CONSTRAINT "costing_eng_inv_reopen_dfm_item_fk" FOREIGN KEY ("reopened_dfm_review_id","rfq_item_id") REFERENCES "public"."dfm_reviews"("id","rfq_item_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_material_items" ADD CONSTRAINT "costing_material_items_costing_sheet_id_costing_sheets_id_fk" FOREIGN KEY ("costing_sheet_id") REFERENCES "public"."costing_sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_process_operations" ADD CONSTRAINT "costing_process_operations_costing_sheet_id_costing_sheets_id_fk" FOREIGN KEY ("costing_sheet_id") REFERENCES "public"."costing_sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_quantity_breaks" ADD CONSTRAINT "costing_quantity_breaks_costing_sheet_id_costing_sheets_id_fk" FOREIGN KEY ("costing_sheet_id") REFERENCES "public"."costing_sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_rfq_id_rfqs_id_fk" FOREIGN KEY ("rfq_id") REFERENCES "public"."rfqs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_rfq_item_id_rfq_items_id_fk" FOREIGN KEY ("rfq_item_id") REFERENCES "public"."rfq_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_dfm_review_id_dfm_reviews_id_fk" FOREIGN KEY ("dfm_review_id") REFERENCES "public"."dfm_reviews"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_drawing_revision_id_engineering_drawing_revisions_id_fk" FOREIGN KEY ("drawing_revision_id") REFERENCES "public"."engineering_drawing_revisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_supersedes_costing_id_costing_sheets_id_fk" FOREIGN KEY ("supersedes_costing_id") REFERENCES "public"."costing_sheets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_calculated_by_users_id_fk" FOREIGN KEY ("calculated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_assigned_to_user_id_users_id_fk" FOREIGN KEY ("assigned_to_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_rejected_by_users_id_fk" FOREIGN KEY ("rejected_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_item_rfq_fk" FOREIGN KEY ("rfq_item_id","rfq_id") REFERENCES "public"."rfq_items"("id","rfq_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_dfm_item_fk" FOREIGN KEY ("dfm_review_id","rfq_item_id") REFERENCES "public"."dfm_reviews"("id","rfq_item_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_drawing_item_fk" FOREIGN KEY ("drawing_revision_id","rfq_item_id") REFERENCES "public"."engineering_drawing_revisions"("id","rfq_item_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_supersedes_item_fk" FOREIGN KEY ("supersedes_costing_id","rfq_item_id") REFERENCES "public"."costing_sheets"("id","rfq_item_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "costing_tooling_and_charges" ADD CONSTRAINT "costing_tooling_and_charges_costing_sheet_id_costing_sheets_id_fk" FOREIGN KEY ("costing_sheet_id") REFERENCES "public"."costing_sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "costing_eng_inv_sheet_reopen_uq" ON "costing_engineering_invalidations" USING btree ("costing_sheet_id","reopened_dfm_review_id");--> statement-breakpoint
CREATE INDEX "costing_eng_inv_sheet_ack_idx" ON "costing_engineering_invalidations" USING btree ("costing_sheet_id","acknowledged_at");--> statement-breakpoint
CREATE INDEX "costing_eng_inv_item_time_idx" ON "costing_engineering_invalidations" USING btree ("rfq_item_id","invalidated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "costing_material_items_sheet_order_uq" ON "costing_material_items" USING btree ("costing_sheet_id","line_order");--> statement-breakpoint
CREATE INDEX "costing_material_items_sheet_idx" ON "costing_material_items" USING btree ("costing_sheet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "costing_process_ops_sheet_op_uq" ON "costing_process_operations" USING btree ("costing_sheet_id","operation_number");--> statement-breakpoint
CREATE INDEX "costing_process_ops_sheet_idx" ON "costing_process_operations" USING btree ("costing_sheet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "costing_qty_breaks_sheet_order_uq" ON "costing_quantity_breaks" USING btree ("costing_sheet_id","tier_order");--> statement-breakpoint
CREATE UNIQUE INDEX "costing_qty_breaks_sheet_min_uq" ON "costing_quantity_breaks" USING btree ("costing_sheet_id","min_qty");--> statement-breakpoint
CREATE UNIQUE INDEX "costing_qty_breaks_primary_uq" ON "costing_quantity_breaks" USING btree ("costing_sheet_id") WHERE "costing_quantity_breaks"."is_primary_rfq_tier" = true;--> statement-breakpoint
CREATE INDEX "costing_qty_breaks_sheet_idx" ON "costing_quantity_breaks" USING btree ("costing_sheet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "costing_sheets_number_uq" ON "costing_sheets" USING btree ("costing_number");--> statement-breakpoint
CREATE UNIQUE INDEX "costing_sheets_item_version_uq" ON "costing_sheets" USING btree ("rfq_item_id","version_number");--> statement-breakpoint
CREATE UNIQUE INDEX "costing_sheets_approved_item_uq" ON "costing_sheets" USING btree ("rfq_item_id") WHERE "costing_sheets"."status" = 'APPROVED';--> statement-breakpoint
CREATE UNIQUE INDEX "costing_sheets_active_item_uq" ON "costing_sheets" USING btree ("rfq_item_id") WHERE "costing_sheets"."status" IN ('DRAFT', 'SUBMITTED_FOR_APPROVAL');--> statement-breakpoint
CREATE INDEX "costing_sheets_rfq_status_idx" ON "costing_sheets" USING btree ("rfq_id","status");--> statement-breakpoint
CREATE INDEX "costing_sheets_dfm_review_idx" ON "costing_sheets" USING btree ("dfm_review_id");--> statement-breakpoint
CREATE INDEX "costing_sheets_assigned_status_idx" ON "costing_sheets" USING btree ("assigned_to_user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "costing_tooling_charges_sheet_order_uq" ON "costing_tooling_and_charges" USING btree ("costing_sheet_id","line_order");--> statement-breakpoint
CREATE INDEX "costing_tooling_charges_sheet_idx" ON "costing_tooling_and_charges" USING btree ("costing_sheet_id");