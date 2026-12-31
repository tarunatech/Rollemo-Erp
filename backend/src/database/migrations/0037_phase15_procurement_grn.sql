CREATE TYPE "public"."grn_qc_status" AS ENUM('PENDING_QC', 'PARTIALLY_ACCEPTED', 'ACCEPTED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."grn_status" AS ENUM('QC_PENDING', 'PARTIALLY_ACCEPTED', 'ACCEPTED', 'REJECTED', 'REVERSED');--> statement-breakpoint
CREATE TYPE "public"."purchase_order_line_status" AS ENUM('OPEN', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."purchase_order_source_type" AS ENUM('MANUAL', 'MATERIAL_REQUEST');--> statement-breakpoint
CREATE TYPE "public"."purchase_order_status" AS ENUM('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED', 'CLOSED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "goods_receipt_note_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"grn_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"purchase_order_line_id" uuid NOT NULL,
	"item_kind" "inv_item_kind" NOT NULL,
	"item_config_id" uuid,
	"item_key" varchar(80) NOT NULL,
	"item_code_snapshot" varchar(120) NOT NULL,
	"item_name_snapshot" varchar(255) NOT NULL,
	"uom" varchar(30) NOT NULL,
	"received_qty" numeric(14, 4) NOT NULL,
	"accepted_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"rejected_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"quarantined_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"unit_cost_snapshot" numeric(14, 4) NOT NULL,
	"supplier_batch_number" varchar(120),
	"heat_number" varchar(120),
	"storage_bin_ref" varchar(120),
	"expiry_date" date,
	"qc_status" "grn_qc_status" DEFAULT 'PENDING_QC' NOT NULL,
	"qc_inspection_id" uuid,
	"inventory_receipt_line_id" uuid,
	"inventory_lot_id" uuid,
	"remarks" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "grn_lines_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "grn_lines_grn_num_uq" UNIQUE("grn_id","line_number"),
	CONSTRAINT "grn_lines_num_pos_chk" CHECK ("goods_receipt_note_lines"."line_number" >= 1),
	CONSTRAINT "grn_lines_qty_bounds_chk" CHECK ("goods_receipt_note_lines"."received_qty" > 0 AND "goods_receipt_note_lines"."accepted_qty" >= 0 AND "goods_receipt_note_lines"."rejected_qty" >= 0 AND "goods_receipt_note_lines"."quarantined_qty" >= 0 AND ("goods_receipt_note_lines"."accepted_qty" + "goods_receipt_note_lines"."rejected_qty" + "goods_receipt_note_lines"."quarantined_qty") <= "goods_receipt_note_lines"."received_qty"),
	CONSTRAINT "grn_lines_cost_nonneg_chk" CHECK ("goods_receipt_note_lines"."unit_cost_snapshot" >= 0)
);
--> statement-breakpoint
CREATE TABLE "goods_receipt_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"grn_number" varchar(64) NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"vendor_id" uuid NOT NULL,
	"vendor_code_snapshot" varchar(64) NOT NULL,
	"vendor_name_snapshot" varchar(255) NOT NULL,
	"status" "grn_status" DEFAULT 'QC_PENDING' NOT NULL,
	"qc_overall_status" "grn_qc_status" DEFAULT 'PENDING_QC' NOT NULL,
	"received_date" date NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"challan_number" varchar(80),
	"challan_date" date,
	"vehicle_number" varchar(40),
	"supplier_invoice_number" varchar(80),
	"supplier_invoice_date" date,
	"inventory_receipt_id" uuid,
	"idempotency_key" varchar(120),
	"notes" text,
	"received_by_user_id" uuid NOT NULL,
	"reversed_by_user_id" uuid,
	"reversed_at" timestamp with time zone,
	"reversal_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "grn_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "grn_org_number_uq" UNIQUE("organization_id","grn_number")
);
--> statement-breakpoint
CREATE TABLE "purchase_order_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"action" varchar(64) NOT NULL,
	"from_status" "purchase_order_status",
	"to_status" "purchase_order_status" NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"notes" text,
	"metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_order_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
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
	"material_request_id" uuid,
	"material_request_line_id" uuid,
	"ordered_qty" numeric(14, 4) NOT NULL,
	"received_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"cancelled_qty" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"unit_price" numeric(14, 4) NOT NULL,
	"discount_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"tax_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"line_subtotal" numeric(16, 4) NOT NULL,
	"line_discount" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"line_taxable" numeric(16, 4) NOT NULL,
	"line_tax" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"line_total" numeric(16, 4) NOT NULL,
	"requires_incoming_qc" boolean DEFAULT true NOT NULL,
	"expected_delivery_date" date,
	"line_status" "purchase_order_line_status" DEFAULT 'OPEN' NOT NULL,
	"remarks" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "po_lines_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "po_lines_po_num_uq" UNIQUE("purchase_order_id","line_number"),
	CONSTRAINT "po_lines_num_pos_chk" CHECK ("purchase_order_lines"."line_number" >= 1),
	CONSTRAINT "po_lines_qty_bounds_chk" CHECK ("purchase_order_lines"."ordered_qty" > 0 AND "purchase_order_lines"."received_qty" >= 0 AND "purchase_order_lines"."cancelled_qty" >= 0 AND ("purchase_order_lines"."received_qty" + "purchase_order_lines"."cancelled_qty") <= "purchase_order_lines"."ordered_qty"),
	CONSTRAINT "po_lines_price_pct_chk" CHECK ("purchase_order_lines"."unit_price" >= 0 AND "purchase_order_lines"."discount_pct" >= 0 AND "purchase_order_lines"."discount_pct" <= 100 AND "purchase_order_lines"."tax_pct" >= 0 AND "purchase_order_lines"."tax_pct" <= 100),
	CONSTRAINT "po_lines_amounts_nonneg_chk" CHECK ("purchase_order_lines"."line_subtotal" >= 0 AND "purchase_order_lines"."line_discount" >= 0 AND "purchase_order_lines"."line_taxable" >= 0 AND "purchase_order_lines"."line_tax" >= 0 AND "purchase_order_lines"."line_total" >= 0),
	CONSTRAINT "po_lines_item_xor_chk" CHECK (("purchase_order_lines"."item_kind" = 'PART' AND "purchase_order_lines"."part_id" IS NOT NULL AND "purchase_order_lines"."raw_material_id" IS NULL AND "purchase_order_lines"."raw_material_size_id" IS NULL) OR ("purchase_order_lines"."item_kind" = 'RAW_MATERIAL_SIZE' AND "purchase_order_lines"."part_id" IS NULL AND "purchase_order_lines"."raw_material_id" IS NOT NULL AND "purchase_order_lines"."raw_material_size_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"po_number" varchar(64) NOT NULL,
	"source_type" "purchase_order_source_type" DEFAULT 'MANUAL' NOT NULL,
	"status" "purchase_order_status" DEFAULT 'DRAFT' NOT NULL,
	"revision_number" integer DEFAULT 1 NOT NULL,
	"vendor_id" uuid NOT NULL,
	"vendor_code_snapshot" varchar(64) NOT NULL,
	"vendor_name_snapshot" varchar(255) NOT NULL,
	"vendor_gstin_snapshot" varchar(20),
	"vendor_pan_snapshot" varchar(20),
	"payment_terms_snapshot" varchar(120),
	"credit_period_days_snapshot" integer DEFAULT 0 NOT NULL,
	"currency_code" varchar(10) DEFAULT 'INR' NOT NULL,
	"material_request_id" uuid,
	"order_date" date NOT NULL,
	"expected_delivery_date" date,
	"delivery_address" text,
	"subtotal_amount" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"discount_amount" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"taxable_amount" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"tax_amount" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"other_charges_amount" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"grand_total_amount" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"notes" text,
	"remarks" text,
	"idempotency_key" varchar(120),
	"submitted_by_user_id" uuid,
	"submitted_at" timestamp with time zone,
	"approved_by_user_id" uuid,
	"approved_at" timestamp with time zone,
	"approval_notes" text,
	"rejected_by_user_id" uuid,
	"rejected_at" timestamp with time zone,
	"rejection_reason" text,
	"cancelled_by_user_id" uuid,
	"cancelled_at" timestamp with time zone,
	"cancellation_reason" text,
	"closed_by_user_id" uuid,
	"closed_at" timestamp with time zone,
	"closure_reason" text,
	"created_by" uuid NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "po_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "po_org_number_uq" UNIQUE("organization_id","po_number"),
	CONSTRAINT "po_rev_pos_chk" CHECK ("purchase_orders"."revision_number" >= 1),
	CONSTRAINT "po_credit_nonneg_chk" CHECK ("purchase_orders"."credit_period_days_snapshot" >= 0),
	CONSTRAINT "po_totals_nonneg_chk" CHECK ("purchase_orders"."subtotal_amount" >= 0 AND "purchase_orders"."discount_amount" >= 0 AND "purchase_orders"."taxable_amount" >= 0 AND "purchase_orders"."tax_amount" >= 0 AND "purchase_orders"."other_charges_amount" >= 0 AND "purchase_orders"."grand_total_amount" >= 0),
	CONSTRAINT "po_delivery_date_chk" CHECK ("purchase_orders"."expected_delivery_date" IS NULL OR "purchase_orders"."expected_delivery_date" >= "purchase_orders"."order_date")
);
--> statement-breakpoint
ALTER TABLE "goods_receipt_note_lines" ADD CONSTRAINT "goods_receipt_note_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "goods_receipt_note_lines" ADD CONSTRAINT "goods_receipt_note_lines_item_config_id_inventory_item_configs_id_fk" FOREIGN KEY ("item_config_id") REFERENCES "public"."inventory_item_configs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "goods_receipt_note_lines" ADD CONSTRAINT "goods_receipt_note_lines_qc_inspection_id_quality_inspections_id_fk" FOREIGN KEY ("qc_inspection_id") REFERENCES "public"."quality_inspections"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "goods_receipt_note_lines" ADD CONSTRAINT "goods_receipt_note_lines_inventory_receipt_line_id_inventory_receipt_lines_id_fk" FOREIGN KEY ("inventory_receipt_line_id") REFERENCES "public"."inventory_receipt_lines"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "goods_receipt_note_lines" ADD CONSTRAINT "goods_receipt_note_lines_inventory_lot_id_inventory_lots_id_fk" FOREIGN KEY ("inventory_lot_id") REFERENCES "public"."inventory_lots"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "goods_receipt_note_lines" ADD CONSTRAINT "grn_lines_org_grn_fk" FOREIGN KEY ("organization_id","grn_id") REFERENCES "public"."goods_receipt_notes"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "goods_receipt_note_lines" ADD CONSTRAINT "grn_lines_org_po_line_fk" FOREIGN KEY ("organization_id","purchase_order_line_id") REFERENCES "public"."purchase_order_lines"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "goods_receipt_notes" ADD CONSTRAINT "goods_receipt_notes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "goods_receipt_notes" ADD CONSTRAINT "goods_receipt_notes_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "goods_receipt_notes" ADD CONSTRAINT "goods_receipt_notes_inventory_receipt_id_inventory_receipts_id_fk" FOREIGN KEY ("inventory_receipt_id") REFERENCES "public"."inventory_receipts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "goods_receipt_notes" ADD CONSTRAINT "goods_receipt_notes_received_by_user_id_users_id_fk" FOREIGN KEY ("received_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "goods_receipt_notes" ADD CONSTRAINT "goods_receipt_notes_reversed_by_user_id_users_id_fk" FOREIGN KEY ("reversed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "goods_receipt_notes" ADD CONSTRAINT "grn_org_po_fk" FOREIGN KEY ("organization_id","purchase_order_id") REFERENCES "public"."purchase_orders"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_order_history" ADD CONSTRAINT "purchase_order_history_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_order_history" ADD CONSTRAINT "purchase_order_history_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_order_history" ADD CONSTRAINT "po_hist_org_po_fk" FOREIGN KEY ("organization_id","purchase_order_id") REFERENCES "public"."purchase_orders"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_item_config_id_inventory_item_configs_id_fk" FOREIGN KEY ("item_config_id") REFERENCES "public"."inventory_item_configs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_raw_material_size_id_raw_material_sizes_id_fk" FOREIGN KEY ("raw_material_size_id") REFERENCES "public"."raw_material_sizes"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_material_request_id_material_requests_id_fk" FOREIGN KEY ("material_request_id") REFERENCES "public"."material_requests"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_material_request_line_id_material_request_lines_id_fk" FOREIGN KEY ("material_request_line_id") REFERENCES "public"."material_request_lines"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "po_lines_org_po_fk" FOREIGN KEY ("organization_id","purchase_order_id") REFERENCES "public"."purchase_orders"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_material_request_id_material_requests_id_fk" FOREIGN KEY ("material_request_id") REFERENCES "public"."material_requests"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_submitted_by_user_id_users_id_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_rejected_by_user_id_users_id_fk" FOREIGN KEY ("rejected_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_cancelled_by_user_id_users_id_fk" FOREIGN KEY ("cancelled_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_closed_by_user_id_users_id_fk" FOREIGN KEY ("closed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "grn_lines_org_grn_idx" ON "goods_receipt_note_lines" USING btree ("organization_id","grn_id");--> statement-breakpoint
CREATE INDEX "grn_lines_org_po_line_idx" ON "goods_receipt_note_lines" USING btree ("organization_id","purchase_order_line_id");--> statement-breakpoint
CREATE UNIQUE INDEX "grn_org_idem_uq" ON "goods_receipt_notes" USING btree ("organization_id","idempotency_key") WHERE "goods_receipt_notes"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "grn_org_po_idx" ON "goods_receipt_notes" USING btree ("organization_id","purchase_order_id");--> statement-breakpoint
CREATE INDEX "grn_org_status_date_idx" ON "goods_receipt_notes" USING btree ("organization_id","status","received_date");--> statement-breakpoint
CREATE INDEX "po_hist_org_po_idx" ON "purchase_order_history" USING btree ("organization_id","purchase_order_id","created_at");--> statement-breakpoint
CREATE INDEX "po_lines_org_po_idx" ON "purchase_order_lines" USING btree ("organization_id","purchase_order_id");--> statement-breakpoint
CREATE INDEX "po_lines_org_mr_line_idx" ON "purchase_order_lines" USING btree ("organization_id","material_request_line_id");--> statement-breakpoint
CREATE UNIQUE INDEX "po_org_idem_uq" ON "purchase_orders" USING btree ("organization_id","idempotency_key") WHERE "purchase_orders"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "po_org_status_date_idx" ON "purchase_orders" USING btree ("organization_id","status","order_date");--> statement-breakpoint
CREATE INDEX "po_org_vendor_idx" ON "purchase_orders" USING btree ("organization_id","vendor_id");--> statement-breakpoint
CREATE INDEX "po_org_mr_idx" ON "purchase_orders" USING btree ("organization_id","material_request_id");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION fn_guard_po_history_append_only()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'purchase_order_history is append-only; UPDATE and DELETE are forbidden';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER trg_po_history_append_only
BEFORE UPDATE OR DELETE ON purchase_order_history
FOR EACH ROW EXECUTE FUNCTION fn_guard_po_history_append_only();
