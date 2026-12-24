CREATE TYPE "public"."inv_adjustment_status" AS ENUM('POSTED', 'REVERSED');--> statement-breakpoint
CREATE TYPE "public"."inv_adjustment_type" AS ENUM('INCREASE', 'DECREASE', 'SCRAP_WRITE_OFF');--> statement-breakpoint
CREATE TYPE "public"."inv_issue_status" AS ENUM('POSTED', 'PARTIALLY_REVERSED', 'REVERSED');--> statement-breakpoint
CREATE TYPE "public"."inv_issue_type" AS ENUM('FIFO_GENERAL', 'RESERVATION_CONSUMPTION', 'WORK_ORDER_ISSUE');--> statement-breakpoint
CREATE TYPE "public"."inv_item_kind" AS ENUM('PART', 'RAW_MATERIAL_SIZE');--> statement-breakpoint
CREATE TYPE "public"."inv_ledger_movement_type" AS ENUM('OPENING_RECEIPT', 'MANUAL_RECEIPT', 'PURCHASE_GRN_RECEIPT', 'FG_RECEIPT', 'SUBCONTRACT_RETURN_RECEIPT', 'RECEIPT_REVERSAL', 'QC_PARTIAL_ACCEPT', 'QC_ACCEPT_RELEASE', 'QC_QUARANTINE_HOLD', 'QC_REJECT_SCRAP', 'SUPPLIER_RETURN', 'RESERVE', 'RESERVATION_RELEASE', 'RESERVATION_RELEASE_QUARANTINED', 'FIFO_ISSUE', 'WORK_ORDER_ISSUE', 'RESERVATION_CONSUMPTION', 'ISSUE_REVERSAL', 'SHOP_FLOOR_RETURN', 'SHOP_FLOOR_RETURN_REVERSAL', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'SCRAP_WRITE_OFF', 'ADJUSTMENT_REVERSAL');--> statement-breakpoint
CREATE TYPE "public"."inv_lot_qc_status" AS ENUM('PENDING_QC', 'PARTIALLY_ACCEPTED', 'ACCEPTED', 'QUARANTINED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."inv_qc_app_action" AS ENUM('INITIAL_INSPECTION_DISPOSITION', 'REINSPECTION_HOLD', 'REINSPECTION_RELEASE', 'FG_ELIGIBILITY_RECEIPT');--> statement-breakpoint
CREATE TYPE "public"."inv_receipt_status" AS ENUM('POSTED', 'PARTIALLY_REVERSED', 'REVERSED');--> statement-breakpoint
CREATE TYPE "public"."inv_receipt_type" AS ENUM('OPENING_BALANCE', 'MANUAL_RECEIPT', 'PURCHASE_GRN_REF', 'PRODUCTION_FG_RECEIPT', 'SUBCONTRACT_RETURN_REF');--> statement-breakpoint
CREATE TYPE "public"."inv_reservation_source_type" AS ENUM('WORK_ORDER', 'SALES_ORDER', 'MATERIAL_REQUEST', 'MANUAL');--> statement-breakpoint
CREATE TYPE "public"."inv_reservation_status" AS ENUM('ACTIVE', 'PARTIALLY_CONSUMED', 'CONSUMED', 'RELEASED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."inv_return_status" AS ENUM('POSTED', 'PARTIALLY_REVERSED', 'REVERSED');--> statement-breakpoint
CREATE TYPE "public"."inv_stock_bucket" AS ENUM('AVAILABLE', 'RESERVED', 'QUARANTINED', 'CONSUMED', 'REJECTED', 'SUPPLIER_RETURNED', 'RECEIPT_REVERSED', 'RETURN_REVERSED');--> statement-breakpoint
CREATE TYPE "public"."inv_stock_stage" AS ENUM('RAW_MATERIAL', 'BOUGHT_OUT', 'WIP_COMPONENT', 'FINISHED_GOOD', 'TOOLING_SPARE');--> statement-breakpoint
CREATE TABLE "inventory_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"adjustment_number" varchar(64) NOT NULL,
	"item_config_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"adjustment_type" "inv_adjustment_type" NOT NULL,
	"status" "inv_adjustment_status" DEFAULT 'POSTED' NOT NULL,
	"uom" varchar(30) NOT NULL,
	"qty" numeric(14, 4) NOT NULL,
	"unit_cost_inr" numeric(16, 4) NOT NULL,
	"extended_cost_inr" numeric(18, 4) NOT NULL,
	"reason_code" varchar(64) NOT NULL,
	"reason_notes" text NOT NULL,
	"reversed_restored_bucket" "inv_stock_bucket",
	"reversed_by_user_id" uuid,
	"reversed_at" timestamp with time zone,
	"reversal_reason" text,
	"idempotency_key" varchar(120),
	"reversal_idempotency_key" varchar(120),
	"adjusted_by_user_id" uuid NOT NULL,
	"adjusted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_adj_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_adj_org_number_uq" UNIQUE("organization_id","adjustment_number"),
	CONSTRAINT "inv_adj_uom_chk" CHECK ("inventory_adjustments"."uom" = upper(btrim("inventory_adjustments"."uom"))),
	CONSTRAINT "inv_adj_bounds_chk" CHECK ("inventory_adjustments"."qty" > 0 AND "inventory_adjustments"."unit_cost_inr" >= 0 AND "inventory_adjustments"."extended_cost_inr" >= 0 AND length(btrim("inventory_adjustments"."reason_notes")) >= 5),
	CONSTRAINT "inv_adj_state_chk" CHECK (("inventory_adjustments"."status" = 'POSTED' AND "inventory_adjustments"."reversed_by_user_id" IS NULL AND "inventory_adjustments"."reversed_at" IS NULL) OR ("inventory_adjustments"."status" = 'REVERSED' AND "inventory_adjustments"."reversed_by_user_id" IS NOT NULL AND "inventory_adjustments"."reversed_at" IS NOT NULL AND "inventory_adjustments"."reversal_reason" IS NOT NULL AND length(btrim("inventory_adjustments"."reversal_reason")) >= 3))
);
--> statement-breakpoint
CREATE TABLE "inventory_issue_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"issue_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"reservation_allocation_id" uuid,
	"fifo_sequence" integer NOT NULL,
	"issued_qty" numeric(14, 4) NOT NULL,
	"reversed_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"returned_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"unit_cost_inr" numeric(16, 4) NOT NULL,
	"extended_cost_inr" numeric(18, 4) NOT NULL,
	"reversed_cost_inr" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_iss_alloc_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_iss_alloc_seq_uq" UNIQUE("issue_id","fifo_sequence"),
	CONSTRAINT "inv_iss_alloc_issue_lot_uq" UNIQUE("issue_id","lot_id"),
	CONSTRAINT "inv_iss_alloc_bounds_chk" CHECK ("inventory_issue_allocations"."fifo_sequence" >= 1 AND "inventory_issue_allocations"."issued_qty" > 0 AND "inventory_issue_allocations"."reversed_qty" >= 0 AND "inventory_issue_allocations"."returned_qty" >= 0 AND ("inventory_issue_allocations"."reversed_qty" + "inventory_issue_allocations"."returned_qty") <= "inventory_issue_allocations"."issued_qty" AND "inventory_issue_allocations"."unit_cost_inr" >= 0 AND "inventory_issue_allocations"."extended_cost_inr" >= 0 AND "inventory_issue_allocations"."reversed_cost_inr" >= 0 AND "inventory_issue_allocations"."reversed_cost_inr" <= "inventory_issue_allocations"."extended_cost_inr")
);
--> statement-breakpoint
CREATE TABLE "inventory_issue_reversal_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"issue_reversal_id" uuid NOT NULL,
	"issue_allocation_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"restored_bucket" "inv_stock_bucket" NOT NULL,
	"reversed_qty" numeric(14, 4) NOT NULL,
	"unit_cost_inr" numeric(16, 4) NOT NULL,
	"extended_cost_inr" numeric(18, 4) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_iss_rev_alloc_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_iss_rev_alloc_rev_alloc_uq" UNIQUE("issue_reversal_id","issue_allocation_id"),
	CONSTRAINT "inv_iss_rev_alloc_bucket_chk" CHECK ("inventory_issue_reversal_allocations"."restored_bucket" IN ('AVAILABLE', 'QUARANTINED')),
	CONSTRAINT "inv_iss_rev_alloc_bounds_chk" CHECK ("inventory_issue_reversal_allocations"."reversed_qty" > 0 AND "inventory_issue_reversal_allocations"."unit_cost_inr" >= 0 AND "inventory_issue_reversal_allocations"."extended_cost_inr" >= 0)
);
--> statement-breakpoint
CREATE TABLE "inventory_issue_reversals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"reversal_number" varchar(64) NOT NULL,
	"issue_id" uuid NOT NULL,
	"uom" varchar(30) NOT NULL,
	"total_reversed_qty" numeric(14, 4) NOT NULL,
	"total_reversed_cost_inr" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"reason" text NOT NULL,
	"idempotency_key" varchar(120),
	"reversed_by_user_id" uuid NOT NULL,
	"reversed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_iss_rev_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_iss_rev_org_number_uq" UNIQUE("organization_id","reversal_number"),
	CONSTRAINT "inv_iss_rev_bounds_chk" CHECK ("inventory_issue_reversals"."uom" = upper(btrim("inventory_issue_reversals"."uom")) AND "inventory_issue_reversals"."total_reversed_qty" > 0 AND "inventory_issue_reversals"."total_reversed_cost_inr" >= 0 AND length(btrim("inventory_issue_reversals"."reason")) >= 3)
);
--> statement-breakpoint
CREATE TABLE "inventory_issues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"issue_number" varchar(64) NOT NULL,
	"item_config_id" uuid NOT NULL,
	"issue_type" "inv_issue_type" NOT NULL,
	"reservation_id" uuid,
	"work_order_id" uuid,
	"status" "inv_issue_status" DEFAULT 'POSTED' NOT NULL,
	"uom" varchar(30) NOT NULL,
	"allow_partial_fulfillment" boolean DEFAULT false NOT NULL,
	"requested_qty" numeric(14, 4) NOT NULL,
	"issued_qty" numeric(14, 4) NOT NULL,
	"shortfall_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"reversed_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"returned_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"total_cost_inr" numeric(18, 4) NOT NULL,
	"reversed_cost_inr" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"reason" text NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"idempotency_key" varchar(120),
	"issued_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_iss_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_iss_org_number_uq" UNIQUE("organization_id","issue_number"),
	CONSTRAINT "inv_iss_uom_chk" CHECK ("inventory_issues"."uom" = upper(btrim("inventory_issues"."uom"))),
	CONSTRAINT "inv_iss_qty_bounds_chk" CHECK ("inventory_issues"."requested_qty" > 0 AND "inventory_issues"."issued_qty" > 0 AND "inventory_issues"."issued_qty" <= "inventory_issues"."requested_qty" AND "inventory_issues"."shortfall_qty" = ("inventory_issues"."requested_qty" - "inventory_issues"."issued_qty") AND ("inventory_issues"."allow_partial_fulfillment" = true OR "inventory_issues"."issued_qty" = "inventory_issues"."requested_qty") AND "inventory_issues"."reversed_qty" >= 0 AND "inventory_issues"."returned_qty" >= 0 AND ("inventory_issues"."reversed_qty" + "inventory_issues"."returned_qty") <= "inventory_issues"."issued_qty"),
	CONSTRAINT "inv_iss_cost_bounds_chk" CHECK ("inventory_issues"."total_cost_inr" >= 0 AND "inventory_issues"."reversed_cost_inr" >= 0 AND "inventory_issues"."reversed_cost_inr" <= "inventory_issues"."total_cost_inr")
);
--> statement-breakpoint
CREATE TABLE "inventory_item_configs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"item_kind" "inv_item_kind" NOT NULL,
	"part_id" uuid,
	"raw_material_id" uuid,
	"raw_material_size_id" uuid,
	"item_key" varchar(80) NOT NULL,
	"base_uom" varchar(30) NOT NULL,
	"allow_fractional_qty" boolean DEFAULT false NOT NULL,
	"is_inventory_managed" boolean DEFAULT true NOT NULL,
	"requires_qc_on_receipt" boolean DEFAULT false NOT NULL,
	"reorder_point_qty" numeric(14, 4),
	"safety_stock_qty" numeric(14, 4),
	"default_storage_bin" varchar(64),
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_cfg_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_cfg_org_key_uq" UNIQUE("organization_id","item_key"),
	CONSTRAINT "inv_cfg_item_xor_chk" CHECK (("inventory_item_configs"."item_kind" = 'PART' AND "inventory_item_configs"."part_id" IS NOT NULL AND "inventory_item_configs"."raw_material_id" IS NULL AND "inventory_item_configs"."raw_material_size_id" IS NULL) OR ("inventory_item_configs"."item_kind" = 'RAW_MATERIAL_SIZE' AND "inventory_item_configs"."part_id" IS NULL AND "inventory_item_configs"."raw_material_id" IS NOT NULL AND "inventory_item_configs"."raw_material_size_id" IS NOT NULL)),
	CONSTRAINT "inv_cfg_base_uom_chk" CHECK (char_length(btrim("inventory_item_configs"."base_uom")) > 0 AND "inventory_item_configs"."base_uom" = upper(btrim("inventory_item_configs"."base_uom"))),
	CONSTRAINT "inv_cfg_reorder_nonneg_chk" CHECK (("inventory_item_configs"."reorder_point_qty" IS NULL OR "inventory_item_configs"."reorder_point_qty" >= 0) AND ("inventory_item_configs"."safety_stock_qty" IS NULL OR "inventory_item_configs"."safety_stock_qty" >= 0))
);
--> statement-breakpoint
CREATE TABLE "inventory_lot_qc_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"action_type" "inv_qc_app_action" NOT NULL,
	"quality_inspection_id" uuid,
	"qc_eligibility_id" uuid,
	"accepted_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"quarantined_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"rejected_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"supplier_returned_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"reason" text,
	"idempotency_key" varchar(120),
	"applied_by_user_id" uuid NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_lot_qc_apps_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_lot_qc_apps_qtys_chk" CHECK ("inventory_lot_qc_applications"."accepted_qty" >= 0 AND "inventory_lot_qc_applications"."quarantined_qty" >= 0 AND "inventory_lot_qc_applications"."rejected_qty" >= 0 AND "inventory_lot_qc_applications"."supplier_returned_qty" >= 0 AND ("inventory_lot_qc_applications"."accepted_qty" + "inventory_lot_qc_applications"."quarantined_qty" + "inventory_lot_qc_applications"."rejected_qty" + "inventory_lot_qc_applications"."supplier_returned_qty") > 0)
);
--> statement-breakpoint
CREATE TABLE "inventory_lots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"item_config_id" uuid NOT NULL,
	"receipt_id" uuid,
	"lot_number" varchar(64) NOT NULL,
	"stock_stage" "inv_stock_stage" NOT NULL,
	"vendor_id" uuid,
	"supplier_batch_number" varchar(80),
	"heat_number" varchar(80),
	"mill_certificate_doc_id" uuid,
	"latest_inspection_id" uuid,
	"has_qc_hold" boolean DEFAULT false NOT NULL,
	"has_expiry_hold" boolean DEFAULT false NOT NULL,
	"quality_status" "inv_lot_qc_status" DEFAULT 'ACCEPTED' NOT NULL,
	"uom" varchar(30) NOT NULL,
	"unit_cost_inr" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"received_qty" numeric(14, 4) NOT NULL,
	"available_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"reserved_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"consumed_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"quarantined_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"rejected_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"supplier_returned_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"receipt_reversed_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"return_reversed_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"returned_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"adjusted_net_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"storage_bin_ref" varchar(64),
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expiry_date" date,
	"notes" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_lots_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_lots_org_number_uq" UNIQUE("organization_id","lot_number"),
	CONSTRAINT "inv_lots_uom_chk" CHECK (char_length(btrim("inventory_lots"."uom")) > 0 AND "inventory_lots"."uom" = upper(btrim("inventory_lots"."uom"))),
	CONSTRAINT "inv_lots_nonneg_buckets_chk" CHECK ("inventory_lots"."received_qty" > 0 AND "inventory_lots"."available_qty" >= 0 AND "inventory_lots"."reserved_qty" >= 0 AND "inventory_lots"."consumed_qty" >= 0 AND "inventory_lots"."quarantined_qty" >= 0 AND "inventory_lots"."rejected_qty" >= 0 AND "inventory_lots"."supplier_returned_qty" >= 0 AND "inventory_lots"."receipt_reversed_qty" >= 0 AND "inventory_lots"."return_reversed_qty" >= 0 AND "inventory_lots"."returned_qty" >= 0 AND "inventory_lots"."unit_cost_inr" >= 0),
	CONSTRAINT "inv_lots_conservation_chk" CHECK (("inventory_lots"."available_qty" + "inventory_lots"."reserved_qty" + "inventory_lots"."consumed_qty" + "inventory_lots"."quarantined_qty" + "inventory_lots"."rejected_qty" + "inventory_lots"."supplier_returned_qty" + "inventory_lots"."receipt_reversed_qty" + "inventory_lots"."return_reversed_qty") = ("inventory_lots"."received_qty" + "inventory_lots"."returned_qty" + "inventory_lots"."adjusted_net_qty")),
	CONSTRAINT "inv_lots_qc_status_chk" CHECK (("inventory_lots"."quality_status" = 'REJECTED' AND "inventory_lots"."quarantined_qty" = 0 AND ("inventory_lots"."available_qty" + "inventory_lots"."reserved_qty") = 0 AND "inventory_lots"."consumed_qty" = 0 AND ("inventory_lots"."rejected_qty" + "inventory_lots"."supplier_returned_qty") > 0 AND "inventory_lots"."has_qc_hold" = false AND "inventory_lots"."has_expiry_hold" = false) OR ("inventory_lots"."quality_status" = 'ACCEPTED' AND "inventory_lots"."quarantined_qty" = 0 AND "inventory_lots"."has_qc_hold" = false AND "inventory_lots"."has_expiry_hold" = false AND NOT (("inventory_lots"."available_qty" + "inventory_lots"."reserved_qty") = 0 AND "inventory_lots"."consumed_qty" = 0 AND ("inventory_lots"."rejected_qty" + "inventory_lots"."supplier_returned_qty") > 0)) OR ("inventory_lots"."quality_status" = 'PARTIALLY_ACCEPTED' AND "inventory_lots"."quarantined_qty" > 0 AND ("inventory_lots"."available_qty" + "inventory_lots"."reserved_qty") > 0) OR ("inventory_lots"."quality_status" = 'QUARANTINED' AND "inventory_lots"."quarantined_qty" > 0 AND ("inventory_lots"."available_qty" + "inventory_lots"."reserved_qty") = 0 AND ("inventory_lots"."has_qc_hold" = true OR "inventory_lots"."has_expiry_hold" = true)) OR ("inventory_lots"."quality_status" = 'PENDING_QC' AND "inventory_lots"."quarantined_qty" > 0 AND ("inventory_lots"."available_qty" + "inventory_lots"."reserved_qty") = 0 AND "inventory_lots"."has_qc_hold" = false AND "inventory_lots"."has_expiry_hold" = false))
);
--> statement-breakpoint
CREATE TABLE "inventory_receipt_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"receipt_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"item_config_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"stock_stage" "inv_stock_stage" NOT NULL,
	"entered_uom" varchar(30) NOT NULL,
	"entered_qty" numeric(14, 4) NOT NULL,
	"uom_conversion_factor" numeric(16, 6) DEFAULT '1.000000' NOT NULL,
	"base_uom" varchar(30) NOT NULL,
	"base_qty" numeric(14, 4) NOT NULL,
	"reversed_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"unit_cost_inr" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"extended_cost_inr" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"reversed_cost_inr" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"requires_qc" boolean DEFAULT false NOT NULL,
	"supplier_batch_number" varchar(80),
	"heat_number" varchar(80),
	"mill_certificate_doc_id" uuid,
	"qc_eligibility_id" uuid,
	"storage_bin_ref" varchar(64),
	"expiry_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_rcpt_lines_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_rcpt_lines_rcpt_line_uq" UNIQUE("receipt_id","line_number"),
	CONSTRAINT "inv_rcpt_lines_lot_uq" UNIQUE("lot_id"),
	CONSTRAINT "inv_rcpt_lines_uom_chk" CHECK ("inventory_receipt_lines"."entered_uom" = upper(btrim("inventory_receipt_lines"."entered_uom")) AND "inventory_receipt_lines"."base_uom" = upper(btrim("inventory_receipt_lines"."base_uom"))),
	CONSTRAINT "inv_rcpt_lines_bounds_chk" CHECK ("inventory_receipt_lines"."line_number" >= 1 AND "inventory_receipt_lines"."entered_qty" > 0 AND "inventory_receipt_lines"."uom_conversion_factor" > 0 AND "inventory_receipt_lines"."base_qty" > 0 AND "inventory_receipt_lines"."reversed_qty" >= 0 AND "inventory_receipt_lines"."reversed_qty" <= "inventory_receipt_lines"."base_qty" AND "inventory_receipt_lines"."unit_cost_inr" >= 0 AND "inventory_receipt_lines"."extended_cost_inr" >= 0 AND "inventory_receipt_lines"."reversed_cost_inr" >= 0 AND "inventory_receipt_lines"."reversed_cost_inr" <= "inventory_receipt_lines"."extended_cost_inr")
);
--> statement-breakpoint
CREATE TABLE "inventory_receipt_reversal_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"receipt_reversal_id" uuid NOT NULL,
	"receipt_line_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"source_bucket" "inv_stock_bucket" NOT NULL,
	"reversed_qty" numeric(14, 4) NOT NULL,
	"unit_cost_inr" numeric(16, 4) NOT NULL,
	"extended_cost_inr" numeric(18, 4) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_rcpt_rev_lines_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_rcpt_rev_lines_rev_line_uq" UNIQUE("receipt_reversal_id","receipt_line_id"),
	CONSTRAINT "inv_rcpt_rev_lines_bucket_chk" CHECK ("inventory_receipt_reversal_lines"."source_bucket" IN ('AVAILABLE', 'QUARANTINED')),
	CONSTRAINT "inv_rcpt_rev_lines_bounds_chk" CHECK ("inventory_receipt_reversal_lines"."reversed_qty" > 0 AND "inventory_receipt_reversal_lines"."unit_cost_inr" >= 0 AND "inventory_receipt_reversal_lines"."extended_cost_inr" >= 0)
);
--> statement-breakpoint
CREATE TABLE "inventory_receipt_reversals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"reversal_number" varchar(64) NOT NULL,
	"receipt_id" uuid NOT NULL,
	"total_reversed_qty" numeric(14, 4) NOT NULL,
	"total_reversed_cost_inr" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"reason" text NOT NULL,
	"idempotency_key" varchar(120),
	"reversed_by_user_id" uuid NOT NULL,
	"reversed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_rcpt_rev_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_rcpt_rev_org_number_uq" UNIQUE("organization_id","reversal_number"),
	CONSTRAINT "inv_rcpt_rev_bounds_chk" CHECK ("inventory_receipt_reversals"."total_reversed_qty" > 0 AND "inventory_receipt_reversals"."total_reversed_cost_inr" >= 0 AND length(btrim("inventory_receipt_reversals"."reason")) >= 3)
);
--> statement-breakpoint
CREATE TABLE "inventory_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"receipt_number" varchar(64) NOT NULL,
	"receipt_type" "inv_receipt_type" NOT NULL,
	"status" "inv_receipt_status" DEFAULT 'POSTED' NOT NULL,
	"vendor_id" uuid,
	"work_order_id" uuid,
	"source_reference" varchar(120),
	"external_source_id" uuid,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notes" text,
	"idempotency_key" varchar(120),
	"received_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_rcpt_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_rcpt_org_number_uq" UNIQUE("organization_id","receipt_number")
);
--> statement-breakpoint
CREATE TABLE "inventory_reservation_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"reservation_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"allocated_qty" numeric(14, 4) NOT NULL,
	"consumed_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"released_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_res_alloc_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_res_alloc_res_lot_uq" UNIQUE("reservation_id","lot_id"),
	CONSTRAINT "inv_res_alloc_bounds_chk" CHECK ("inventory_reservation_allocations"."allocated_qty" > 0 AND "inventory_reservation_allocations"."consumed_qty" >= 0 AND "inventory_reservation_allocations"."released_qty" >= 0 AND ("inventory_reservation_allocations"."consumed_qty" + "inventory_reservation_allocations"."released_qty") <= "inventory_reservation_allocations"."allocated_qty")
);
--> statement-breakpoint
CREATE TABLE "inventory_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"reservation_number" varchar(64) NOT NULL,
	"item_config_id" uuid NOT NULL,
	"source_type" "inv_reservation_source_type" NOT NULL,
	"source_id" uuid,
	"work_order_id" uuid,
	"sales_order_id" uuid,
	"source_reference" varchar(120),
	"status" "inv_reservation_status" DEFAULT 'ACTIVE' NOT NULL,
	"uom" varchar(30) NOT NULL,
	"requested_qty" numeric(14, 4) NOT NULL,
	"reserved_qty" numeric(14, 4) NOT NULL,
	"consumed_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"released_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"expires_at" timestamp with time zone,
	"notes" text,
	"cancel_reason" text,
	"idempotency_key" varchar(120),
	"created_by" uuid NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_res_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_res_org_number_uq" UNIQUE("organization_id","reservation_number"),
	CONSTRAINT "inv_res_uom_chk" CHECK ("inventory_reservations"."uom" = upper(btrim("inventory_reservations"."uom"))),
	CONSTRAINT "inv_res_qty_bounds_chk" CHECK ("inventory_reservations"."requested_qty" > 0 AND "inventory_reservations"."reserved_qty" = "inventory_reservations"."requested_qty" AND "inventory_reservations"."consumed_qty" >= 0 AND "inventory_reservations"."released_qty" >= 0 AND ("inventory_reservations"."consumed_qty" + "inventory_reservations"."released_qty") <= "inventory_reservations"."reserved_qty")
);
--> statement-breakpoint
CREATE TABLE "inventory_return_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"return_id" uuid NOT NULL,
	"issue_allocation_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"restored_bucket" "inv_stock_bucket" NOT NULL,
	"returned_qty" numeric(14, 4) NOT NULL,
	"reversed_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"unit_cost_inr" numeric(16, 4) NOT NULL,
	"extended_cost_inr" numeric(18, 4) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_ret_alloc_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_ret_alloc_ret_ialloc_uq" UNIQUE("return_id","issue_allocation_id"),
	CONSTRAINT "inv_ret_alloc_bucket_chk" CHECK ("inventory_return_allocations"."restored_bucket" IN ('AVAILABLE', 'QUARANTINED')),
	CONSTRAINT "inv_ret_alloc_bounds_chk" CHECK ("inventory_return_allocations"."returned_qty" > 0 AND "inventory_return_allocations"."reversed_qty" >= 0 AND "inventory_return_allocations"."reversed_qty" <= "inventory_return_allocations"."returned_qty" AND "inventory_return_allocations"."unit_cost_inr" >= 0 AND "inventory_return_allocations"."extended_cost_inr" >= 0)
);
--> statement-breakpoint
CREATE TABLE "inventory_return_reversal_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"return_reversal_id" uuid NOT NULL,
	"return_allocation_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"source_bucket" "inv_stock_bucket" NOT NULL,
	"reversed_qty" numeric(14, 4) NOT NULL,
	"unit_cost_inr" numeric(16, 4) NOT NULL,
	"extended_cost_inr" numeric(18, 4) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_ret_rev_alloc_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_ret_rev_alloc_rev_ralloc_uq" UNIQUE("return_reversal_id","return_allocation_id"),
	CONSTRAINT "inv_ret_rev_alloc_bucket_chk" CHECK ("inventory_return_reversal_allocations"."source_bucket" IN ('AVAILABLE', 'QUARANTINED')),
	CONSTRAINT "inv_ret_rev_alloc_bounds_chk" CHECK ("inventory_return_reversal_allocations"."reversed_qty" > 0 AND "inventory_return_reversal_allocations"."unit_cost_inr" >= 0 AND "inventory_return_reversal_allocations"."extended_cost_inr" >= 0)
);
--> statement-breakpoint
CREATE TABLE "inventory_return_reversals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"reversal_number" varchar(64) NOT NULL,
	"return_id" uuid NOT NULL,
	"uom" varchar(30) NOT NULL,
	"total_reversed_qty" numeric(14, 4) NOT NULL,
	"total_reversed_cost_inr" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"reason" text NOT NULL,
	"idempotency_key" varchar(120),
	"reversed_by_user_id" uuid NOT NULL,
	"reversed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_ret_rev_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_ret_rev_org_number_uq" UNIQUE("organization_id","reversal_number"),
	CONSTRAINT "inv_ret_rev_bounds_chk" CHECK ("inventory_return_reversals"."uom" = upper(btrim("inventory_return_reversals"."uom")) AND "inventory_return_reversals"."total_reversed_qty" > 0 AND "inventory_return_reversals"."total_reversed_cost_inr" >= 0 AND length(btrim("inventory_return_reversals"."reason")) >= 3)
);
--> statement-breakpoint
CREATE TABLE "inventory_returns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"return_number" varchar(64) NOT NULL,
	"item_config_id" uuid NOT NULL,
	"issue_id" uuid NOT NULL,
	"work_order_id" uuid,
	"status" "inv_return_status" DEFAULT 'POSTED' NOT NULL,
	"requires_qc" boolean DEFAULT false NOT NULL,
	"uom" varchar(30) NOT NULL,
	"returned_qty" numeric(14, 4) NOT NULL,
	"reversed_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"total_cost_inr" numeric(18, 4) NOT NULL,
	"reason" text NOT NULL,
	"idempotency_key" varchar(120),
	"returned_by_user_id" uuid NOT NULL,
	"returned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_ret_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_ret_org_number_uq" UNIQUE("organization_id","return_number"),
	CONSTRAINT "inv_ret_bounds_chk" CHECK ("inventory_returns"."uom" = upper(btrim("inventory_returns"."uom")) AND "inventory_returns"."returned_qty" > 0 AND "inventory_returns"."reversed_qty" >= 0 AND "inventory_returns"."reversed_qty" <= "inventory_returns"."returned_qty" AND "inventory_returns"."total_cost_inr" >= 0 AND length(btrim("inventory_returns"."reason")) >= 3)
);
--> statement-breakpoint
CREATE TABLE "inventory_stock_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"ledger_number" varchar(64) NOT NULL,
	"item_config_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"movement_type" "inv_ledger_movement_type" NOT NULL,
	"bucket_affected" "inv_stock_bucket" NOT NULL,
	"qty_delta" numeric(14, 4) NOT NULL,
	"uom" varchar(30) NOT NULL,
	"unit_cost_inr" numeric(16, 4) NOT NULL,
	"extended_cost_inr" numeric(18, 4) NOT NULL,
	"balance_after_lot_json" jsonb NOT NULL,
	"source_type" varchar(64) NOT NULL,
	"source_id" uuid,
	"source_reference" varchar(120),
	"receipt_id" uuid,
	"receipt_reversal_id" uuid,
	"reservation_id" uuid,
	"issue_id" uuid,
	"issue_reversal_id" uuid,
	"return_id" uuid,
	"return_reversal_id" uuid,
	"supplier_return_id" uuid,
	"adjustment_id" uuid,
	"qc_application_id" uuid,
	"reverses_ledger_id" uuid,
	"reason" text,
	"actor_user_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_ledger_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_ledger_org_number_uq" UNIQUE("organization_id","ledger_number"),
	CONSTRAINT "inv_ledger_uom_chk" CHECK ("inventory_stock_ledger"."uom" = upper(btrim("inventory_stock_ledger"."uom"))),
	CONSTRAINT "inv_ledger_qty_nonzero_chk" CHECK ("inventory_stock_ledger"."qty_delta" <> 0 AND "inventory_stock_ledger"."unit_cost_inr" >= 0 AND "inventory_stock_ledger"."extended_cost_inr" >= 0),
	CONSTRAINT "inv_ledger_snapshot_keys_chk" CHECK (jsonb_typeof("inventory_stock_ledger"."balance_after_lot_json") = 'object' AND ("inventory_stock_ledger"."balance_after_lot_json" ?& array['lotNumber','qualityStatus','availableQty','reservedQty','quarantinedQty','consumedQty','rejectedQty','supplierReturnedQty','receiptReversedQty','returnReversedQty','receivedQty','returnedQty','adjustedNetQty','onHandQty']))
);
--> statement-breakpoint
CREATE TABLE "inventory_supplier_return_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"supplier_return_id" uuid NOT NULL,
	"lot_id" uuid NOT NULL,
	"source_bucket" "inv_stock_bucket" NOT NULL,
	"returned_qty" numeric(14, 4) NOT NULL,
	"unit_cost_inr" numeric(16, 4) NOT NULL,
	"extended_cost_inr" numeric(18, 4) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_sup_ret_lines_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_sup_ret_lines_ret_lot_uq" UNIQUE("supplier_return_id","lot_id"),
	CONSTRAINT "inv_sup_ret_lines_bucket_chk" CHECK ("inventory_supplier_return_lines"."source_bucket" IN ('AVAILABLE', 'QUARANTINED')),
	CONSTRAINT "inv_sup_ret_lines_bounds_chk" CHECK ("inventory_supplier_return_lines"."returned_qty" > 0 AND "inventory_supplier_return_lines"."unit_cost_inr" >= 0 AND "inventory_supplier_return_lines"."extended_cost_inr" >= 0)
);
--> statement-breakpoint
CREATE TABLE "inventory_supplier_returns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"supplier_return_number" varchar(64) NOT NULL,
	"vendor_id" uuid NOT NULL,
	"receipt_id" uuid,
	"quality_rejection_id" uuid,
	"total_returned_qty" numeric(14, 4) NOT NULL,
	"total_cost_inr" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"reason" text NOT NULL,
	"idempotency_key" varchar(120),
	"returned_by_user_id" uuid NOT NULL,
	"returned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_sup_ret_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_sup_ret_org_number_uq" UNIQUE("organization_id","supplier_return_number"),
	CONSTRAINT "inv_sup_ret_bounds_chk" CHECK ("inventory_supplier_returns"."total_returned_qty" > 0 AND "inventory_supplier_returns"."total_cost_inr" >= 0 AND length(btrim("inventory_supplier_returns"."reason")) >= 3)
);
--> statement-breakpoint
CREATE TABLE "inventory_uom_conversions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"item_config_id" uuid NOT NULL,
	"from_uom" varchar(30) NOT NULL,
	"to_base_factor" numeric(16, 6) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inv_uom_conv_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "inv_uom_conv_from_uom_chk" CHECK (char_length(btrim("inventory_uom_conversions"."from_uom")) > 0 AND "inventory_uom_conversions"."from_uom" = upper(btrim("inventory_uom_conversions"."from_uom"))),
	CONSTRAINT "inv_uom_conv_factor_pos_chk" CHECK ("inventory_uom_conversions"."to_base_factor" > 0)
);
--> statement-breakpoint
ALTER TABLE "qc_finished_goods_eligibility" ADD CONSTRAINT "qc_fg_elig_org_id_uq" UNIQUE("organization_id","id");--> statement-breakpoint
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_org_id_uq" UNIQUE("organization_id","id");--> statement-breakpoint
ALTER TABLE "quality_rejections" ADD CONSTRAINT "quality_rejections_org_id_uq" UNIQUE("organization_id","id");--> statement-breakpoint
ALTER TABLE "production_work_orders" ADD CONSTRAINT "prod_wo_org_id_uq" UNIQUE("organization_id","id");--> statement-breakpoint
ALTER TABLE "inventory_adjustments" ADD CONSTRAINT "inventory_adjustments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_adjustments" ADD CONSTRAINT "inventory_adjustments_reversed_by_user_id_users_id_fk" FOREIGN KEY ("reversed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_adjustments" ADD CONSTRAINT "inventory_adjustments_adjusted_by_user_id_users_id_fk" FOREIGN KEY ("adjusted_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_adjustments" ADD CONSTRAINT "inv_adj_org_cfg_fk" FOREIGN KEY ("organization_id","item_config_id") REFERENCES "public"."inventory_item_configs"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_adjustments" ADD CONSTRAINT "inv_adj_org_lot_fk" FOREIGN KEY ("organization_id","lot_id") REFERENCES "public"."inventory_lots"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issue_allocations" ADD CONSTRAINT "inventory_issue_allocations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issue_allocations" ADD CONSTRAINT "inv_iss_alloc_org_iss_fk" FOREIGN KEY ("organization_id","issue_id") REFERENCES "public"."inventory_issues"("organization_id","id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issue_allocations" ADD CONSTRAINT "inv_iss_alloc_org_lot_fk" FOREIGN KEY ("organization_id","lot_id") REFERENCES "public"."inventory_lots"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issue_allocations" ADD CONSTRAINT "inv_iss_alloc_org_res_alloc_fk" FOREIGN KEY ("organization_id","reservation_allocation_id") REFERENCES "public"."inventory_reservation_allocations"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issue_reversal_allocations" ADD CONSTRAINT "inventory_issue_reversal_allocations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issue_reversal_allocations" ADD CONSTRAINT "inv_iss_rev_alloc_org_rev_fk" FOREIGN KEY ("organization_id","issue_reversal_id") REFERENCES "public"."inventory_issue_reversals"("organization_id","id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issue_reversal_allocations" ADD CONSTRAINT "inv_iss_rev_alloc_org_ialloc_fk" FOREIGN KEY ("organization_id","issue_allocation_id") REFERENCES "public"."inventory_issue_allocations"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issue_reversal_allocations" ADD CONSTRAINT "inv_iss_rev_alloc_org_lot_fk" FOREIGN KEY ("organization_id","lot_id") REFERENCES "public"."inventory_lots"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issue_reversals" ADD CONSTRAINT "inventory_issue_reversals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issue_reversals" ADD CONSTRAINT "inventory_issue_reversals_reversed_by_user_id_users_id_fk" FOREIGN KEY ("reversed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issue_reversals" ADD CONSTRAINT "inv_iss_rev_org_iss_fk" FOREIGN KEY ("organization_id","issue_id") REFERENCES "public"."inventory_issues"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issues" ADD CONSTRAINT "inventory_issues_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issues" ADD CONSTRAINT "inventory_issues_issued_by_user_id_users_id_fk" FOREIGN KEY ("issued_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issues" ADD CONSTRAINT "inv_iss_org_cfg_fk" FOREIGN KEY ("organization_id","item_config_id") REFERENCES "public"."inventory_item_configs"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issues" ADD CONSTRAINT "inv_iss_org_res_fk" FOREIGN KEY ("organization_id","reservation_id") REFERENCES "public"."inventory_reservations"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_issues" ADD CONSTRAINT "inv_iss_org_wo_fk" FOREIGN KEY ("organization_id","work_order_id") REFERENCES "public"."production_work_orders"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_item_configs" ADD CONSTRAINT "inventory_item_configs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_item_configs" ADD CONSTRAINT "inventory_item_configs_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_item_configs" ADD CONSTRAINT "inventory_item_configs_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_item_configs" ADD CONSTRAINT "inventory_item_configs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_item_configs" ADD CONSTRAINT "inventory_item_configs_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_item_configs" ADD CONSTRAINT "inv_cfg_size_material_fk" FOREIGN KEY ("raw_material_size_id","raw_material_id") REFERENCES "public"."raw_material_sizes"("id","raw_material_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_lot_qc_applications" ADD CONSTRAINT "inventory_lot_qc_applications_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_lot_qc_applications" ADD CONSTRAINT "inventory_lot_qc_applications_applied_by_user_id_users_id_fk" FOREIGN KEY ("applied_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_lot_qc_applications" ADD CONSTRAINT "inv_lot_qc_apps_org_lot_fk" FOREIGN KEY ("organization_id","lot_id") REFERENCES "public"."inventory_lots"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_lot_qc_applications" ADD CONSTRAINT "inv_lot_qc_apps_org_insp_fk" FOREIGN KEY ("organization_id","quality_inspection_id") REFERENCES "public"."quality_inspections"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_lot_qc_applications" ADD CONSTRAINT "inv_lot_qc_apps_org_fg_elig_fk" FOREIGN KEY ("organization_id","qc_eligibility_id") REFERENCES "public"."qc_finished_goods_eligibility"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_mill_certificate_doc_id_documents_id_fk" FOREIGN KEY ("mill_certificate_doc_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inventory_lots_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inv_lots_org_cfg_fk" FOREIGN KEY ("organization_id","item_config_id") REFERENCES "public"."inventory_item_configs"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inv_lots_org_rcpt_fk" FOREIGN KEY ("organization_id","receipt_id") REFERENCES "public"."inventory_receipts"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inv_lots_org_insp_fk" FOREIGN KEY ("organization_id","latest_inspection_id") REFERENCES "public"."quality_inspections"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipt_lines" ADD CONSTRAINT "inventory_receipt_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipt_lines" ADD CONSTRAINT "inventory_receipt_lines_mill_certificate_doc_id_documents_id_fk" FOREIGN KEY ("mill_certificate_doc_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipt_lines" ADD CONSTRAINT "inv_rcpt_lines_org_rcpt_fk" FOREIGN KEY ("organization_id","receipt_id") REFERENCES "public"."inventory_receipts"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipt_lines" ADD CONSTRAINT "inv_rcpt_lines_org_cfg_fk" FOREIGN KEY ("organization_id","item_config_id") REFERENCES "public"."inventory_item_configs"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipt_lines" ADD CONSTRAINT "inv_rcpt_lines_org_lot_fk" FOREIGN KEY ("organization_id","lot_id") REFERENCES "public"."inventory_lots"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipt_lines" ADD CONSTRAINT "inv_rcpt_lines_org_fg_elig_fk" FOREIGN KEY ("organization_id","qc_eligibility_id") REFERENCES "public"."qc_finished_goods_eligibility"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipt_reversal_lines" ADD CONSTRAINT "inventory_receipt_reversal_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipt_reversal_lines" ADD CONSTRAINT "inv_rcpt_rev_lines_org_rev_fk" FOREIGN KEY ("organization_id","receipt_reversal_id") REFERENCES "public"."inventory_receipt_reversals"("organization_id","id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipt_reversal_lines" ADD CONSTRAINT "inv_rcpt_rev_lines_org_rline_fk" FOREIGN KEY ("organization_id","receipt_line_id") REFERENCES "public"."inventory_receipt_lines"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipt_reversal_lines" ADD CONSTRAINT "inv_rcpt_rev_lines_org_lot_fk" FOREIGN KEY ("organization_id","lot_id") REFERENCES "public"."inventory_lots"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipt_reversals" ADD CONSTRAINT "inventory_receipt_reversals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipt_reversals" ADD CONSTRAINT "inventory_receipt_reversals_reversed_by_user_id_users_id_fk" FOREIGN KEY ("reversed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipt_reversals" ADD CONSTRAINT "inv_rcpt_rev_org_rcpt_fk" FOREIGN KEY ("organization_id","receipt_id") REFERENCES "public"."inventory_receipts"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipts" ADD CONSTRAINT "inventory_receipts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipts" ADD CONSTRAINT "inventory_receipts_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipts" ADD CONSTRAINT "inventory_receipts_received_by_user_id_users_id_fk" FOREIGN KEY ("received_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_receipts" ADD CONSTRAINT "inv_rcpt_org_wo_fk" FOREIGN KEY ("organization_id","work_order_id") REFERENCES "public"."production_work_orders"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_reservation_allocations" ADD CONSTRAINT "inventory_reservation_allocations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_reservation_allocations" ADD CONSTRAINT "inv_res_alloc_org_res_fk" FOREIGN KEY ("organization_id","reservation_id") REFERENCES "public"."inventory_reservations"("organization_id","id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_reservation_allocations" ADD CONSTRAINT "inv_res_alloc_org_lot_fk" FOREIGN KEY ("organization_id","lot_id") REFERENCES "public"."inventory_lots"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inventory_reservations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inventory_reservations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inventory_reservations_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inv_res_org_cfg_fk" FOREIGN KEY ("organization_id","item_config_id") REFERENCES "public"."inventory_item_configs"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inv_res_org_wo_fk" FOREIGN KEY ("organization_id","work_order_id") REFERENCES "public"."production_work_orders"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_reservations" ADD CONSTRAINT "inv_res_org_so_fk" FOREIGN KEY ("sales_order_id","organization_id") REFERENCES "public"."sales_order_headers"("id","organization_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_return_allocations" ADD CONSTRAINT "inventory_return_allocations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_return_allocations" ADD CONSTRAINT "inv_ret_alloc_org_ret_fk" FOREIGN KEY ("organization_id","return_id") REFERENCES "public"."inventory_returns"("organization_id","id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_return_allocations" ADD CONSTRAINT "inv_ret_alloc_org_ialloc_fk" FOREIGN KEY ("organization_id","issue_allocation_id") REFERENCES "public"."inventory_issue_allocations"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_return_allocations" ADD CONSTRAINT "inv_ret_alloc_org_lot_fk" FOREIGN KEY ("organization_id","lot_id") REFERENCES "public"."inventory_lots"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_return_reversal_allocations" ADD CONSTRAINT "inventory_return_reversal_allocations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_return_reversal_allocations" ADD CONSTRAINT "inv_ret_rev_alloc_org_rev_fk" FOREIGN KEY ("organization_id","return_reversal_id") REFERENCES "public"."inventory_return_reversals"("organization_id","id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_return_reversal_allocations" ADD CONSTRAINT "inv_ret_rev_alloc_org_ralloc_fk" FOREIGN KEY ("organization_id","return_allocation_id") REFERENCES "public"."inventory_return_allocations"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_return_reversal_allocations" ADD CONSTRAINT "inv_ret_rev_alloc_org_lot_fk" FOREIGN KEY ("organization_id","lot_id") REFERENCES "public"."inventory_lots"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_return_reversals" ADD CONSTRAINT "inventory_return_reversals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_return_reversals" ADD CONSTRAINT "inventory_return_reversals_reversed_by_user_id_users_id_fk" FOREIGN KEY ("reversed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_return_reversals" ADD CONSTRAINT "inv_ret_rev_org_ret_fk" FOREIGN KEY ("organization_id","return_id") REFERENCES "public"."inventory_returns"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_returns" ADD CONSTRAINT "inventory_returns_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_returns" ADD CONSTRAINT "inventory_returns_returned_by_user_id_users_id_fk" FOREIGN KEY ("returned_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_returns" ADD CONSTRAINT "inv_ret_org_cfg_fk" FOREIGN KEY ("organization_id","item_config_id") REFERENCES "public"."inventory_item_configs"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_returns" ADD CONSTRAINT "inv_ret_org_iss_fk" FOREIGN KEY ("organization_id","issue_id") REFERENCES "public"."inventory_issues"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_returns" ADD CONSTRAINT "inv_ret_org_wo_fk" FOREIGN KEY ("organization_id","work_order_id") REFERENCES "public"."production_work_orders"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inventory_stock_ledger_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inventory_stock_ledger_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inv_ledger_org_cfg_fk" FOREIGN KEY ("organization_id","item_config_id") REFERENCES "public"."inventory_item_configs"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inv_ledger_org_lot_fk" FOREIGN KEY ("organization_id","lot_id") REFERENCES "public"."inventory_lots"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inv_ledger_org_rcpt_fk" FOREIGN KEY ("organization_id","receipt_id") REFERENCES "public"."inventory_receipts"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inv_ledger_org_rcpt_rev_fk" FOREIGN KEY ("organization_id","receipt_reversal_id") REFERENCES "public"."inventory_receipt_reversals"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inv_ledger_org_res_fk" FOREIGN KEY ("organization_id","reservation_id") REFERENCES "public"."inventory_reservations"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inv_ledger_org_iss_fk" FOREIGN KEY ("organization_id","issue_id") REFERENCES "public"."inventory_issues"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inv_ledger_org_iss_rev_fk" FOREIGN KEY ("organization_id","issue_reversal_id") REFERENCES "public"."inventory_issue_reversals"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inv_ledger_org_ret_fk" FOREIGN KEY ("organization_id","return_id") REFERENCES "public"."inventory_returns"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inv_ledger_org_ret_rev_fk" FOREIGN KEY ("organization_id","return_reversal_id") REFERENCES "public"."inventory_return_reversals"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inv_ledger_org_sup_ret_fk" FOREIGN KEY ("organization_id","supplier_return_id") REFERENCES "public"."inventory_supplier_returns"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inv_ledger_org_adj_fk" FOREIGN KEY ("organization_id","adjustment_id") REFERENCES "public"."inventory_adjustments"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inv_ledger_org_qc_app_fk" FOREIGN KEY ("organization_id","qc_application_id") REFERENCES "public"."inventory_lot_qc_applications"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD CONSTRAINT "inv_ledger_org_reverses_fk" FOREIGN KEY ("organization_id","reverses_ledger_id") REFERENCES "public"."inventory_stock_ledger"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_supplier_return_lines" ADD CONSTRAINT "inventory_supplier_return_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_supplier_return_lines" ADD CONSTRAINT "inv_sup_ret_lines_org_ret_fk" FOREIGN KEY ("organization_id","supplier_return_id") REFERENCES "public"."inventory_supplier_returns"("organization_id","id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_supplier_return_lines" ADD CONSTRAINT "inv_sup_ret_lines_org_lot_fk" FOREIGN KEY ("organization_id","lot_id") REFERENCES "public"."inventory_lots"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_supplier_returns" ADD CONSTRAINT "inventory_supplier_returns_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_supplier_returns" ADD CONSTRAINT "inventory_supplier_returns_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_supplier_returns" ADD CONSTRAINT "inventory_supplier_returns_returned_by_user_id_users_id_fk" FOREIGN KEY ("returned_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_supplier_returns" ADD CONSTRAINT "inv_sup_ret_org_rcpt_fk" FOREIGN KEY ("organization_id","receipt_id") REFERENCES "public"."inventory_receipts"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_supplier_returns" ADD CONSTRAINT "inv_sup_ret_org_qrej_fk" FOREIGN KEY ("organization_id","quality_rejection_id") REFERENCES "public"."quality_rejections"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_uom_conversions" ADD CONSTRAINT "inventory_uom_conversions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_uom_conversions" ADD CONSTRAINT "inventory_uom_conversions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_uom_conversions" ADD CONSTRAINT "inventory_uom_conversions_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "inventory_uom_conversions" ADD CONSTRAINT "inv_uom_conv_org_cfg_fk" FOREIGN KEY ("organization_id","item_config_id") REFERENCES "public"."inventory_item_configs"("organization_id","id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "inv_adj_org_idem_uq" ON "inventory_adjustments" USING btree ("organization_id","idempotency_key") WHERE "inventory_adjustments"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "inv_adj_org_rev_idem_uq" ON "inventory_adjustments" USING btree ("organization_id","reversal_idempotency_key") WHERE "inventory_adjustments"."reversal_idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inv_adj_org_lot_date_idx" ON "inventory_adjustments" USING btree ("organization_id","lot_id","adjusted_at");--> statement-breakpoint
CREATE INDEX "inv_iss_alloc_lot_idx" ON "inventory_issue_allocations" USING btree ("organization_id","lot_id","issue_id");--> statement-breakpoint
CREATE INDEX "inv_iss_rev_alloc_lot_idx" ON "inventory_issue_reversal_allocations" USING btree ("organization_id","lot_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_iss_rev_org_idem_uq" ON "inventory_issue_reversals" USING btree ("organization_id","idempotency_key") WHERE "inventory_issue_reversals"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inv_iss_rev_iss_idx" ON "inventory_issue_reversals" USING btree ("organization_id","issue_id","reversed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_iss_org_idem_uq" ON "inventory_issues" USING btree ("organization_id","idempotency_key") WHERE "inventory_issues"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inv_iss_org_cfg_date_idx" ON "inventory_issues" USING btree ("organization_id","item_config_id","issued_at");--> statement-breakpoint
CREATE INDEX "inv_iss_org_wo_idx" ON "inventory_issues" USING btree ("organization_id","work_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_cfg_org_part_uq" ON "inventory_item_configs" USING btree ("organization_id","part_id") WHERE "inventory_item_configs"."part_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "inv_cfg_org_rms_uq" ON "inventory_item_configs" USING btree ("organization_id","raw_material_id","raw_material_size_id") WHERE "inventory_item_configs"."raw_material_size_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inv_cfg_org_active_idx" ON "inventory_item_configs" USING btree ("organization_id","is_active","is_inventory_managed");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_lot_qc_apps_initial_insp_uq" ON "inventory_lot_qc_applications" USING btree ("organization_id","quality_inspection_id","lot_id") WHERE "inventory_lot_qc_applications"."quality_inspection_id" IS NOT NULL AND "inventory_lot_qc_applications"."action_type" = 'INITIAL_INSPECTION_DISPOSITION';--> statement-breakpoint
CREATE UNIQUE INDEX "inv_lot_qc_apps_org_idem_uq" ON "inventory_lot_qc_applications" USING btree ("organization_id","idempotency_key") WHERE "inventory_lot_qc_applications"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inv_lot_qc_apps_lot_date_idx" ON "inventory_lot_qc_applications" USING btree ("organization_id","lot_id","applied_at");--> statement-breakpoint
CREATE INDEX "inv_lots_fifo_elig_idx" ON "inventory_lots" USING btree ("organization_id","item_config_id","received_at","created_at","id") WHERE "inventory_lots"."available_qty" > 0;--> statement-breakpoint
CREATE INDEX "inv_lots_org_cfg_status_idx" ON "inventory_lots" USING btree ("organization_id","item_config_id","quality_status");--> statement-breakpoint
CREATE INDEX "inv_lots_org_expiry_idx" ON "inventory_lots" USING btree ("organization_id","expiry_date") WHERE "inventory_lots"."expiry_date" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inv_lots_org_heat_idx" ON "inventory_lots" USING btree ("organization_id","heat_number");--> statement-breakpoint
CREATE INDEX "inv_rcpt_lines_cfg_idx" ON "inventory_receipt_lines" USING btree ("organization_id","item_config_id");--> statement-breakpoint
CREATE INDEX "inv_rcpt_lines_fg_elig_idx" ON "inventory_receipt_lines" USING btree ("organization_id","qc_eligibility_id") WHERE "inventory_receipt_lines"."qc_eligibility_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inv_rcpt_rev_lines_lot_idx" ON "inventory_receipt_reversal_lines" USING btree ("organization_id","lot_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_rcpt_rev_org_idem_uq" ON "inventory_receipt_reversals" USING btree ("organization_id","idempotency_key") WHERE "inventory_receipt_reversals"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inv_rcpt_rev_rcpt_idx" ON "inventory_receipt_reversals" USING btree ("organization_id","receipt_id","reversed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_rcpt_org_idem_uq" ON "inventory_receipts" USING btree ("organization_id","idempotency_key") WHERE "inventory_receipts"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inv_rcpt_org_type_date_idx" ON "inventory_receipts" USING btree ("organization_id","receipt_type","received_at");--> statement-breakpoint
CREATE INDEX "inv_rcpt_org_vendor_idx" ON "inventory_receipts" USING btree ("organization_id","vendor_id");--> statement-breakpoint
CREATE INDEX "inv_rcpt_org_wo_idx" ON "inventory_receipts" USING btree ("organization_id","work_order_id");--> statement-breakpoint
CREATE INDEX "inv_res_alloc_lot_idx" ON "inventory_reservation_allocations" USING btree ("organization_id","lot_id","reservation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_res_org_idem_uq" ON "inventory_reservations" USING btree ("organization_id","idempotency_key") WHERE "inventory_reservations"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inv_res_org_cfg_status_idx" ON "inventory_reservations" USING btree ("organization_id","item_config_id","status");--> statement-breakpoint
CREATE INDEX "inv_res_org_source_idx" ON "inventory_reservations" USING btree ("organization_id","source_type","source_id");--> statement-breakpoint
CREATE INDEX "inv_ret_alloc_lot_idx" ON "inventory_return_allocations" USING btree ("organization_id","lot_id");--> statement-breakpoint
CREATE INDEX "inv_ret_rev_alloc_lot_idx" ON "inventory_return_reversal_allocations" USING btree ("organization_id","lot_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_ret_rev_org_idem_uq" ON "inventory_return_reversals" USING btree ("organization_id","idempotency_key") WHERE "inventory_return_reversals"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inv_ret_rev_ret_idx" ON "inventory_return_reversals" USING btree ("organization_id","return_id","reversed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_ret_org_idem_uq" ON "inventory_returns" USING btree ("organization_id","idempotency_key") WHERE "inventory_returns"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inv_ret_org_iss_idx" ON "inventory_returns" USING btree ("organization_id","issue_id","returned_at");--> statement-breakpoint
CREATE INDEX "inv_ledger_org_cfg_date_idx" ON "inventory_stock_ledger" USING btree ("organization_id","item_config_id","occurred_at");--> statement-breakpoint
CREATE INDEX "inv_ledger_lot_date_idx" ON "inventory_stock_ledger" USING btree ("lot_id","occurred_at");--> statement-breakpoint
CREATE INDEX "inv_ledger_reverses_idx" ON "inventory_stock_ledger" USING btree ("reverses_ledger_id") WHERE "inventory_stock_ledger"."reverses_ledger_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inv_ledger_org_type_date_idx" ON "inventory_stock_ledger" USING btree ("organization_id","movement_type","occurred_at");--> statement-breakpoint
CREATE INDEX "inv_sup_ret_lines_lot_idx" ON "inventory_supplier_return_lines" USING btree ("organization_id","lot_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_sup_ret_org_idem_uq" ON "inventory_supplier_returns" USING btree ("organization_id","idempotency_key") WHERE "inventory_supplier_returns"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "inv_sup_ret_org_vendor_idx" ON "inventory_supplier_returns" USING btree ("organization_id","vendor_id","returned_at");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_uom_conv_cfg_from_uq" ON "inventory_uom_conversions" USING btree ("organization_id","item_config_id",upper(btrim("from_uom")));--> statement-breakpoint
CREATE INDEX "inv_uom_conv_cfg_idx" ON "inventory_uom_conversions" USING btree ("organization_id","item_config_id","is_active");