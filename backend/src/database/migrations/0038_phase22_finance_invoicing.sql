CREATE TYPE "public"."export_tax_treatment" AS ENUM('LUT_ZERO_RATED', 'IGST_PAID');--> statement-breakpoint
CREATE TYPE "public"."finance_gst_supply_type" AS ENUM('INTRA_STATE', 'INTER_STATE', 'EXPORT');--> statement-breakpoint
CREATE TYPE "public"."finance_payment_method" AS ENUM('RTGS', 'NEFT', 'IMPS', 'UPI', 'CHEQUE', 'WIRE_TRANSFER', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."purchase_invoice_status" AS ENUM('DRAFT', 'SUBMITTED', 'APPROVED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."purchase_match_status" AS ENUM('MATCHED', 'MISMATCH_BLOCKED', 'VARIANCE_APPROVED');--> statement-breakpoint
CREATE TYPE "public"."sales_invoice_status" AS ENUM('DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."sales_invoice_type" AS ENUM('DOMESTIC_GST', 'EXPORT_COMMERCIAL');--> statement-breakpoint
CREATE TABLE "finance_invoice_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"invoice_scope" varchar(16) NOT NULL,
	"invoice_id" uuid NOT NULL,
	"from_status" varchar(40),
	"to_status" varchar(40) NOT NULL,
	"action" varchar(64) NOT NULL,
	"actor_user_id" uuid,
	"notes" text,
	"metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finance_hist_scope_chk" CHECK ("finance_invoice_history"."invoice_scope" IN ('SALES', 'PURCHASE'))
);
--> statement-breakpoint
CREATE TABLE "purchase_invoice_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"purchase_invoice_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"purchase_order_line_id" uuid NOT NULL,
	"grn_line_id" uuid NOT NULL,
	"item_description" varchar(255) NOT NULL,
	"hsn_sac_code" varchar(20),
	"uom" varchar(30) DEFAULT 'NOS' NOT NULL,
	"quantity" numeric(14, 4) NOT NULL,
	"unit_rate" numeric(16, 4) NOT NULL,
	"discount_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"discount_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"taxable_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"gst_rate_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"cgst_rate_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"sgst_rate_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"igst_rate_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"cgst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"sgst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"igst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"tax_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"line_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"po_rate_snapshot" numeric(16, 4) NOT NULL,
	"grn_accepted_qty_snapshot" numeric(14, 4) NOT NULL,
	"has_rate_mismatch" boolean DEFAULT false NOT NULL,
	"has_qty_mismatch" boolean DEFAULT false NOT NULL,
	"has_tax_mismatch" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_invoice_lines_inv_line_uq" UNIQUE("purchase_invoice_id","line_number"),
	CONSTRAINT "purchase_invoice_lines_qty_pos_chk" CHECK ("purchase_invoice_lines"."quantity" > 0),
	CONSTRAINT "purchase_invoice_lines_nonneg_chk" CHECK ("purchase_invoice_lines"."unit_rate" >= 0 AND "purchase_invoice_lines"."discount_pct" >= 0 AND "purchase_invoice_lines"."discount_pct" <= 100 AND "purchase_invoice_lines"."taxable_amount" >= 0 AND "purchase_invoice_lines"."line_total" >= 0)
);
--> statement-breakpoint
CREATE TABLE "purchase_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"internal_invoice_number" varchar(64) NOT NULL,
	"vendor_invoice_number" varchar(80) NOT NULL,
	"vendor_invoice_date" date NOT NULL,
	"due_date" date,
	"status" "purchase_invoice_status" DEFAULT 'DRAFT' NOT NULL,
	"match_status" "purchase_match_status" DEFAULT 'MATCHED' NOT NULL,
	"mismatch_notes" text,
	"vendor_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"grn_id" uuid,
	"vendor_code_snapshot" varchar(64) NOT NULL,
	"vendor_name_snapshot" varchar(255) NOT NULL,
	"vendor_gstin_snapshot" varchar(20),
	"currency_code" varchar(3) DEFAULT 'INR' NOT NULL,
	"exchange_rate_to_inr" numeric(14, 6) DEFAULT '1.000000' NOT NULL,
	"place_of_supply_state" varchar(100),
	"gst_supply_type" "finance_gst_supply_type" NOT NULL,
	"subtotal_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"discount_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"taxable_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"cgst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"sgst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"igst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"tax_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"rounding_adjustment" numeric(10, 4) DEFAULT '0.0000' NOT NULL,
	"grand_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"paid_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"outstanding_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"calculation_hash" varchar(64) NOT NULL,
	"supporting_document_id" uuid,
	"idempotency_key" varchar(120),
	"notes" text,
	"submitted_at" timestamp with time zone,
	"submitted_by" uuid,
	"approved_at" timestamp with time zone,
	"approved_by" uuid,
	"variance_approved_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancellation_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_invoices_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "purchase_invoices_org_num_uq" UNIQUE("organization_id","internal_invoice_number"),
	CONSTRAINT "purchase_invoices_fx_chk" CHECK ("purchase_invoices"."exchange_rate_to_inr" > 0),
	CONSTRAINT "purchase_invoices_totals_nonneg_chk" CHECK ("purchase_invoices"."subtotal_amount" >= 0 AND "purchase_invoices"."discount_amount" >= 0 AND "purchase_invoices"."taxable_amount" >= 0 AND "purchase_invoices"."cgst_amount" >= 0 AND "purchase_invoices"."sgst_amount" >= 0 AND "purchase_invoices"."igst_amount" >= 0 AND "purchase_invoices"."tax_amount" >= 0 AND "purchase_invoices"."grand_total" >= 0 AND "purchase_invoices"."paid_amount" >= 0 AND "purchase_invoices"."outstanding_amount" >= 0),
	CONSTRAINT "purchase_invoices_balance_chk" CHECK (("purchase_invoices"."paid_amount" + "purchase_invoices"."outstanding_amount") = "purchase_invoices"."grand_total"),
	CONSTRAINT "purchase_invoices_gst_split_chk" CHECK (NOT (("purchase_invoices"."cgst_amount" > 0 OR "purchase_invoices"."sgst_amount" > 0) AND "purchase_invoices"."igst_amount" > 0))
);
--> statement-breakpoint
CREATE TABLE "sales_invoice_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"sales_invoice_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"sales_order_item_id" uuid NOT NULL,
	"dispatch_challan_line_id" uuid,
	"item_description" varchar(255) NOT NULL,
	"hsn_sac_code" varchar(20),
	"uom" varchar(30) DEFAULT 'NOS' NOT NULL,
	"quantity" numeric(14, 3) NOT NULL,
	"unit_price" numeric(16, 4) NOT NULL,
	"discount_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"discount_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"taxable_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"gst_rate_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"cgst_rate_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"sgst_rate_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"igst_rate_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"cgst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"sgst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"igst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"tax_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"line_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_invoice_lines_inv_line_uq" UNIQUE("sales_invoice_id","line_number"),
	CONSTRAINT "sales_invoice_lines_qty_pos_chk" CHECK ("sales_invoice_lines"."quantity" > 0),
	CONSTRAINT "sales_invoice_lines_nonneg_chk" CHECK ("sales_invoice_lines"."unit_price" >= 0 AND "sales_invoice_lines"."discount_pct" >= 0 AND "sales_invoice_lines"."discount_pct" <= 100 AND "sales_invoice_lines"."taxable_amount" >= 0 AND "sales_invoice_lines"."line_total" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sales_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"invoice_number" varchar(64) NOT NULL,
	"invoice_type" "sales_invoice_type" DEFAULT 'DOMESTIC_GST' NOT NULL,
	"export_tax_treatment" "export_tax_treatment",
	"status" "sales_invoice_status" DEFAULT 'DRAFT' NOT NULL,
	"customer_id" uuid NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"dispatch_challan_id" uuid,
	"dispatch_reference" varchar(80),
	"invoice_date" date NOT NULL,
	"due_date" date,
	"currency_code" varchar(3) DEFAULT 'INR' NOT NULL,
	"exchange_rate_to_inr" numeric(14, 6) DEFAULT '1.000000' NOT NULL,
	"place_of_supply_state" varchar(100),
	"gst_supply_type" "finance_gst_supply_type" NOT NULL,
	"customer_name_snapshot" varchar(200) NOT NULL,
	"customer_gstin_snapshot" varchar(30),
	"billing_address_snapshot" jsonb,
	"shipping_address_snapshot" jsonb,
	"issuer_legal_name_snapshot" varchar(255) NOT NULL,
	"issuer_gstin_snapshot" varchar(30),
	"issuer_state_snapshot" varchar(100),
	"issuer_address_snapshot" jsonb,
	"bank_details_snapshot" jsonb,
	"subtotal_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"discount_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"taxable_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"cgst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"sgst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"igst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"tax_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"rounding_adjustment" numeric(10, 4) DEFAULT '0.0000' NOT NULL,
	"grand_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"paid_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"outstanding_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"calculation_hash" varchar(64) NOT NULL,
	"idempotency_key" varchar(120),
	"notes" text,
	"sent_at" timestamp with time zone,
	"sent_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancellation_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_invoices_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "sales_invoices_org_num_uq" UNIQUE("organization_id","invoice_number"),
	CONSTRAINT "sales_invoices_fx_chk" CHECK ("sales_invoices"."exchange_rate_to_inr" > 0),
	CONSTRAINT "sales_invoices_totals_nonneg_chk" CHECK ("sales_invoices"."subtotal_amount" >= 0 AND "sales_invoices"."discount_amount" >= 0 AND "sales_invoices"."taxable_amount" >= 0 AND "sales_invoices"."cgst_amount" >= 0 AND "sales_invoices"."sgst_amount" >= 0 AND "sales_invoices"."igst_amount" >= 0 AND "sales_invoices"."tax_amount" >= 0 AND "sales_invoices"."grand_total" >= 0 AND "sales_invoices"."paid_amount" >= 0 AND "sales_invoices"."outstanding_amount" >= 0),
	CONSTRAINT "sales_invoices_balance_chk" CHECK (("sales_invoices"."paid_amount" + "sales_invoices"."outstanding_amount") = "sales_invoices"."grand_total"),
	CONSTRAINT "sales_invoices_gst_split_chk" CHECK (NOT (("sales_invoices"."cgst_amount" > 0 OR "sales_invoices"."sgst_amount" > 0) AND "sales_invoices"."igst_amount" > 0))
);
--> statement-breakpoint
CREATE TABLE "sales_payment_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"sales_payment_id" uuid NOT NULL,
	"sales_invoice_id" uuid NOT NULL,
	"allocated_amount" numeric(18, 4) NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_pay_alloc_pay_inv_uq" UNIQUE("sales_payment_id","sales_invoice_id"),
	CONSTRAINT "sales_pay_alloc_amt_pos_chk" CHECK ("sales_payment_allocations"."allocated_amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "sales_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"payment_number" varchar(64) NOT NULL,
	"customer_id" uuid NOT NULL,
	"payment_date" date NOT NULL,
	"currency_code" varchar(3) DEFAULT 'INR' NOT NULL,
	"exchange_rate_to_inr" numeric(14, 6) DEFAULT '1.000000' NOT NULL,
	"total_amount" numeric(18, 4) NOT NULL,
	"allocated_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"payment_method" "finance_payment_method" NOT NULL,
	"reference_number" varchar(120) NOT NULL,
	"bank_account_label" varchar(160),
	"notes" text,
	"idempotency_key" varchar(120),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_payments_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "sales_payments_org_num_uq" UNIQUE("organization_id","payment_number"),
	CONSTRAINT "sales_payments_amt_chk" CHECK ("sales_payments"."total_amount" > 0 AND "sales_payments"."allocated_amount" >= 0 AND "sales_payments"."allocated_amount" <= "sales_payments"."total_amount")
);
--> statement-breakpoint
CREATE TABLE "vendor_payment_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"vendor_payment_id" uuid NOT NULL,
	"purchase_invoice_id" uuid NOT NULL,
	"allocated_amount" numeric(18, 4) NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_pay_alloc_pay_inv_uq" UNIQUE("vendor_payment_id","purchase_invoice_id"),
	CONSTRAINT "vendor_pay_alloc_amt_pos_chk" CHECK ("vendor_payment_allocations"."allocated_amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "vendor_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"payment_number" varchar(64) NOT NULL,
	"vendor_id" uuid NOT NULL,
	"payment_date" date NOT NULL,
	"currency_code" varchar(3) DEFAULT 'INR' NOT NULL,
	"exchange_rate_to_inr" numeric(14, 6) DEFAULT '1.000000' NOT NULL,
	"total_amount" numeric(18, 4) NOT NULL,
	"allocated_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"payment_method" "finance_payment_method" NOT NULL,
	"reference_number" varchar(120) NOT NULL,
	"bank_account_label" varchar(160),
	"notes" text,
	"idempotency_key" varchar(120),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_payments_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "vendor_payments_org_num_uq" UNIQUE("organization_id","payment_number"),
	CONSTRAINT "vendor_payments_amt_chk" CHECK ("vendor_payments"."total_amount" > 0 AND "vendor_payments"."allocated_amount" >= 0 AND "vendor_payments"."allocated_amount" <= "vendor_payments"."total_amount")
);
--> statement-breakpoint
ALTER TABLE "finance_invoice_history" ADD CONSTRAINT "finance_invoice_history_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "finance_invoice_history" ADD CONSTRAINT "finance_invoice_history_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoice_lines" ADD CONSTRAINT "purchase_invoice_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoice_lines" ADD CONSTRAINT "purchase_invoice_lines_org_inv_fk" FOREIGN KEY ("organization_id","purchase_invoice_id") REFERENCES "public"."purchase_invoices"("organization_id","id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoice_lines" ADD CONSTRAINT "purchase_invoice_lines_org_po_line_fk" FOREIGN KEY ("organization_id","purchase_order_line_id") REFERENCES "public"."purchase_order_lines"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoice_lines" ADD CONSTRAINT "purchase_invoice_lines_org_grn_line_fk" FOREIGN KEY ("organization_id","grn_line_id") REFERENCES "public"."goods_receipt_note_lines"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_supporting_document_id_documents_id_fk" FOREIGN KEY ("supporting_document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_variance_approved_by_users_id_fk" FOREIGN KEY ("variance_approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_org_po_fk" FOREIGN KEY ("organization_id","purchase_order_id") REFERENCES "public"."purchase_orders"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_org_grn_fk" FOREIGN KEY ("organization_id","grn_id") REFERENCES "public"."goods_receipt_notes"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_sales_order_item_id_sales_order_items_id_fk" FOREIGN KEY ("sales_order_item_id") REFERENCES "public"."sales_order_items"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_org_inv_fk" FOREIGN KEY ("organization_id","sales_invoice_id") REFERENCES "public"."sales_invoices"("organization_id","id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_org_so_fk" FOREIGN KEY ("sales_order_id","organization_id") REFERENCES "public"."sales_order_headers"("id","organization_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_payment_allocations" ADD CONSTRAINT "sales_payment_allocations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_payment_allocations" ADD CONSTRAINT "sales_payment_allocations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_payment_allocations" ADD CONSTRAINT "sales_pay_alloc_org_pay_fk" FOREIGN KEY ("organization_id","sales_payment_id") REFERENCES "public"."sales_payments"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_payment_allocations" ADD CONSTRAINT "sales_pay_alloc_org_inv_fk" FOREIGN KEY ("organization_id","sales_invoice_id") REFERENCES "public"."sales_invoices"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_payments" ADD CONSTRAINT "sales_payments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_payments" ADD CONSTRAINT "sales_payments_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_payments" ADD CONSTRAINT "sales_payments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "vendor_payment_allocations" ADD CONSTRAINT "vendor_payment_allocations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "vendor_payment_allocations" ADD CONSTRAINT "vendor_payment_allocations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "vendor_payment_allocations" ADD CONSTRAINT "vendor_pay_alloc_org_pay_fk" FOREIGN KEY ("organization_id","vendor_payment_id") REFERENCES "public"."vendor_payments"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "vendor_payment_allocations" ADD CONSTRAINT "vendor_pay_alloc_org_inv_fk" FOREIGN KEY ("organization_id","purchase_invoice_id") REFERENCES "public"."purchase_invoices"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "vendor_payments" ADD CONSTRAINT "vendor_payments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "vendor_payments" ADD CONSTRAINT "vendor_payments_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "vendor_payments" ADD CONSTRAINT "vendor_payments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "finance_hist_org_inv_idx" ON "finance_invoice_history" USING btree ("organization_id","invoice_scope","invoice_id","created_at");--> statement-breakpoint
CREATE INDEX "purchase_invoice_lines_inv_idx" ON "purchase_invoice_lines" USING btree ("purchase_invoice_id");--> statement-breakpoint
CREATE INDEX "purchase_invoice_lines_grn_line_idx" ON "purchase_invoice_lines" USING btree ("grn_line_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_invoices_org_vendor_bill_uq" ON "purchase_invoices" USING btree ("organization_id","vendor_id",lower(btrim("vendor_invoice_number"))) WHERE "purchase_invoices"."status" <> 'CANCELLED';--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_invoices_org_idem_uq" ON "purchase_invoices" USING btree ("organization_id","idempotency_key") WHERE "purchase_invoices"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "purchase_invoices_org_status_idx" ON "purchase_invoices" USING btree ("organization_id","status","vendor_invoice_date");--> statement-breakpoint
CREATE INDEX "purchase_invoices_org_vendor_idx" ON "purchase_invoices" USING btree ("organization_id","vendor_id");--> statement-breakpoint
CREATE INDEX "purchase_invoices_org_po_idx" ON "purchase_invoices" USING btree ("organization_id","purchase_order_id");--> statement-breakpoint
CREATE INDEX "sales_invoice_lines_inv_idx" ON "sales_invoice_lines" USING btree ("sales_invoice_id");--> statement-breakpoint
CREATE INDEX "sales_invoice_lines_so_item_idx" ON "sales_invoice_lines" USING btree ("sales_order_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_invoices_org_idem_uq" ON "sales_invoices" USING btree ("organization_id","idempotency_key") WHERE "sales_invoices"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "sales_invoices_org_status_idx" ON "sales_invoices" USING btree ("organization_id","status","invoice_date");--> statement-breakpoint
CREATE INDEX "sales_invoices_org_cust_idx" ON "sales_invoices" USING btree ("organization_id","customer_id");--> statement-breakpoint
CREATE INDEX "sales_invoices_org_so_idx" ON "sales_invoices" USING btree ("organization_id","sales_order_id");--> statement-breakpoint
CREATE INDEX "sales_pay_alloc_inv_idx" ON "sales_payment_allocations" USING btree ("sales_invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_payments_org_idem_uq" ON "sales_payments" USING btree ("organization_id","idempotency_key") WHERE "sales_payments"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "sales_payments_org_cust_idx" ON "sales_payments" USING btree ("organization_id","customer_id","payment_date");--> statement-breakpoint
CREATE INDEX "vendor_pay_alloc_inv_idx" ON "vendor_payment_allocations" USING btree ("purchase_invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vendor_payments_org_idem_uq" ON "vendor_payments" USING btree ("organization_id","idempotency_key") WHERE "vendor_payments"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "vendor_payments_org_vendor_idx" ON "vendor_payments" USING btree ("organization_id","vendor_id","payment_date");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_finance_invoice_history_append_only"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'finance_invoice_history is append-only and cannot be updated or deleted'
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_finance_invoice_history_append_only" ON "public"."finance_invoice_history";--> statement-breakpoint
CREATE TRIGGER "trg_guard_finance_invoice_history_append_only"
BEFORE UPDATE OR DELETE ON "public"."finance_invoice_history"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_finance_invoice_history_append_only"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_sales_invoice_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_pay_ctx text := current_setting('rollamo.fin_payment_ctx', true);
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Sales invoice in status % cannot be deleted', OLD.status
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status IN ('PAID', 'CANCELLED') THEN
    RAISE EXCEPTION 'Sales invoice in terminal status % is immutable', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status <> 'DRAFT' THEN
    IF NEW.invoice_number IS DISTINCT FROM OLD.invoice_number
      OR NEW.invoice_type IS DISTINCT FROM OLD.invoice_type
      OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
      OR NEW.sales_order_id IS DISTINCT FROM OLD.sales_order_id
      OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
      OR NEW.exchange_rate_to_inr IS DISTINCT FROM OLD.exchange_rate_to_inr
      OR NEW.gst_supply_type IS DISTINCT FROM OLD.gst_supply_type
      OR NEW.subtotal_amount IS DISTINCT FROM OLD.subtotal_amount
      OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
      OR NEW.taxable_amount IS DISTINCT FROM OLD.taxable_amount
      OR NEW.cgst_amount IS DISTINCT FROM OLD.cgst_amount
      OR NEW.sgst_amount IS DISTINCT FROM OLD.sgst_amount
      OR NEW.igst_amount IS DISTINCT FROM OLD.igst_amount
      OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount
      OR NEW.grand_total IS DISTINCT FROM OLD.grand_total
      OR NEW.calculation_hash IS DISTINCT FROM OLD.calculation_hash THEN
      RAISE EXCEPTION 'Finalized sales invoice commercial values cannot be modified'
        USING ERRCODE = 'check_violation';
    END IF;

    IF (NEW.paid_amount IS DISTINCT FROM OLD.paid_amount OR NEW.outstanding_amount IS DISTINCT FROM OLD.outstanding_amount)
      AND COALESCE(v_pay_ctx, '') <> 'PAYMENT_ALLOCATION' THEN
      RAISE EXCEPTION 'Sales invoice payment balances require authorized payment allocation context'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_sales_invoice_immutability" ON "public"."sales_invoices";--> statement-breakpoint
CREATE TRIGGER "trg_guard_sales_invoice_immutability"
BEFORE UPDATE OR DELETE ON "public"."sales_invoices"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_sales_invoice_immutability"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_purchase_invoice_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_pay_ctx text := current_setting('rollamo.fin_payment_ctx', true);
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Purchase invoice in status % cannot be deleted', OLD.status
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status IN ('PAID', 'CANCELLED') THEN
    RAISE EXCEPTION 'Purchase invoice in terminal status % is immutable', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status <> 'DRAFT' THEN
    IF NEW.internal_invoice_number IS DISTINCT FROM OLD.internal_invoice_number
      OR NEW.vendor_invoice_number IS DISTINCT FROM OLD.vendor_invoice_number
      OR NEW.vendor_id IS DISTINCT FROM OLD.vendor_id
      OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
      OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
      OR NEW.exchange_rate_to_inr IS DISTINCT FROM OLD.exchange_rate_to_inr
      OR NEW.gst_supply_type IS DISTINCT FROM OLD.gst_supply_type
      OR NEW.subtotal_amount IS DISTINCT FROM OLD.subtotal_amount
      OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
      OR NEW.taxable_amount IS DISTINCT FROM OLD.taxable_amount
      OR NEW.cgst_amount IS DISTINCT FROM OLD.cgst_amount
      OR NEW.sgst_amount IS DISTINCT FROM OLD.sgst_amount
      OR NEW.igst_amount IS DISTINCT FROM OLD.igst_amount
      OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount
      OR NEW.grand_total IS DISTINCT FROM OLD.grand_total
      OR NEW.calculation_hash IS DISTINCT FROM OLD.calculation_hash THEN
      RAISE EXCEPTION 'Submitted/Approved purchase invoice commercial values cannot be modified'
        USING ERRCODE = 'check_violation';
    END IF;

    IF (NEW.paid_amount IS DISTINCT FROM OLD.paid_amount OR NEW.outstanding_amount IS DISTINCT FROM OLD.outstanding_amount)
      AND COALESCE(v_pay_ctx, '') <> 'PAYMENT_ALLOCATION' THEN
      RAISE EXCEPTION 'Purchase invoice payment balances require authorized payment allocation context'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_purchase_invoice_immutability" ON "public"."purchase_invoices";--> statement-breakpoint
CREATE TRIGGER "trg_guard_purchase_invoice_immutability"
BEFORE UPDATE OR DELETE ON "public"."purchase_invoices"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_purchase_invoice_immutability"();--> statement-breakpoint
INSERT INTO "public"."document_sequences" ("document_type", "prefix", "padding", "reset_cycle", "current_period", "next_number", "is_active")
VALUES
  ('PURCHASE_INVOICE', 'PINV', 6, 'CALENDAR_YEAR', EXTRACT(YEAR FROM now())::text, 1, true),
  ('CUSTOMER_PAYMENT', 'RCPT', 6, 'CALENDAR_YEAR', EXTRACT(YEAR FROM now())::text, 1, true),
  ('VENDOR_PAYMENT', 'VPAY', 6, 'CALENDAR_YEAR', EXTRACT(YEAR FROM now())::text, 1, true)
ON CONFLICT ("document_type") DO NOTHING;
