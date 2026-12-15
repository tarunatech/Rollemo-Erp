CREATE TYPE "public"."sales_order_amendment_status" AS ENUM('PENDING_APPROVAL', 'APPROVED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."sales_order_document_kind" AS ENUM('CUSTOMER_PO', 'SO_CONFIRMATION_PDF', 'AMENDMENT_DOC', 'COMMERCIAL_ANNEXURE');--> statement-breakpoint
CREATE TYPE "public"."sales_order_schedule_status" AS ENUM('PENDING', 'COMMITTED', 'PARTIALLY_DISPATCHED', 'DISPATCHED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."sales_order_status" AS ENUM('DRAFT', 'PENDING_APPROVAL', 'CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "sales_order_amendments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"from_revision_number" integer NOT NULL,
	"to_revision_number" integer NOT NULL,
	"status" "sales_order_amendment_status" DEFAULT 'PENDING_APPROVAL' NOT NULL,
	"amendment_reason" text NOT NULL,
	"proposed_changes_json" jsonb NOT NULL,
	"previous_grand_total" numeric(18, 4) NOT NULL,
	"proposed_grand_total" numeric(18, 4) NOT NULL,
	"previous_calculation_hash" varchar(64) NOT NULL,
	"proposed_calculation_hash" varchar(64) NOT NULL,
	"requested_by" uuid,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_order_amendments_rev_seq_chk" CHECK ("sales_order_amendments"."from_revision_number" >= 1 AND "sales_order_amendments"."to_revision_number" = "sales_order_amendments"."from_revision_number" + 1),
	CONSTRAINT "sales_order_amendments_totals_chk" CHECK ("sales_order_amendments"."previous_grand_total" >= 0 AND "sales_order_amendments"."proposed_grand_total" >= 0),
	CONSTRAINT "sales_order_amendments_review_meta_chk" CHECK ("sales_order_amendments"."status" = 'PENDING_APPROVAL' OR "sales_order_amendments"."reviewed_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "sales_order_delivery_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"sales_order_item_id" uuid NOT NULL,
	"schedule_number" integer NOT NULL,
	"scheduled_quantity" numeric(14, 3) NOT NULL,
	"dispatched_quantity" numeric(14, 3) DEFAULT '0.000' NOT NULL,
	"requested_delivery_date" date NOT NULL,
	"committed_delivery_date" date,
	"delivery_location_name" varchar(200),
	"delivery_location_snapshot" jsonb,
	"status" "sales_order_schedule_status" DEFAULT 'PENDING' NOT NULL,
	"remarks" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_order_schedules_num_chk" CHECK ("sales_order_delivery_schedules"."schedule_number" >= 1),
	CONSTRAINT "sales_order_schedules_qty_chk" CHECK ("sales_order_delivery_schedules"."scheduled_quantity" > 0 AND "sales_order_delivery_schedules"."dispatched_quantity" >= 0 AND "sales_order_delivery_schedules"."dispatched_quantity" <= "sales_order_delivery_schedules"."scheduled_quantity")
);
--> statement-breakpoint
CREATE TABLE "sales_order_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"document_kind" "sales_order_document_kind" NOT NULL,
	"revision_number" integer NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"uploaded_by" uuid,
	"is_official_confirmation" boolean DEFAULT false NOT NULL,
	"remarks" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_order_docs_rev_chk" CHECK ("sales_order_documents"."revision_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "sales_order_headers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"contact_id" uuid,
	"quotation_id" uuid NOT NULL,
	"primary_rfq_id" uuid,
	"sales_order_number" varchar(40) NOT NULL,
	"current_revision_number" integer DEFAULT 1 NOT NULL,
	"display_number" varchar(50) NOT NULL,
	"status" "sales_order_status" DEFAULT 'DRAFT' NOT NULL,
	"pre_hold_status" "sales_order_status",
	"customer_po_number" varchar(120),
	"customer_po_date" date,
	"customer_reference" varchar(160),
	"customer_instructions" text,
	"commercial_reference" varchar(160),
	"order_date" date NOT NULL,
	"requested_delivery_date" date,
	"committed_delivery_date" date,
	"quotation_number_snapshot" varchar(40) NOT NULL,
	"quotation_revision_snapshot" integer NOT NULL,
	"quotation_display_number_snapshot" varchar(50) NOT NULL,
	"quotation_calculation_hash_snapshot" varchar(64) NOT NULL,
	"customer_name_snapshot" varchar(200) NOT NULL,
	"customer_gstin_snapshot" varchar(30),
	"customer_state_snapshot" varchar(100),
	"customer_country_snapshot" varchar(100),
	"billing_address_snapshot" jsonb,
	"shipping_address_snapshot" jsonb,
	"contact_name_snapshot" varchar(150),
	"contact_email_snapshot" varchar(255),
	"contact_phone_snapshot" varchar(40),
	"issuer_legal_name_snapshot" varchar(255) NOT NULL,
	"issuer_gstin_snapshot" varchar(30),
	"issuer_state_snapshot" varchar(100),
	"issuer_country_snapshot" varchar(100),
	"issuer_address_snapshot" jsonb,
	"currency_code" varchar(3) DEFAULT 'INR' NOT NULL,
	"exchange_rate_to_inr" numeric(14, 6) DEFAULT '1.000000' NOT NULL,
	"tax_regime" "quotation_tax_regime" DEFAULT 'GST' NOT NULL,
	"gst_supply_type" "quotation_gst_supply_type",
	"place_of_supply_state" varchar(100),
	"header_discount_type" "quotation_discount_type" DEFAULT 'NONE' NOT NULL,
	"header_discount_value" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"rounding_step" numeric(10, 4) DEFAULT '0.0100' NOT NULL,
	"payment_terms_snapshot" text,
	"delivery_terms_snapshot" text,
	"lines_subtotal" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"one_time_tooling_subtotal" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"one_time_charges_subtotal" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"discount_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"taxable_subtotal" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"cgst_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"sgst_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"igst_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"tax_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"rounding_adjustment" numeric(10, 4) DEFAULT '0.0000' NOT NULL,
	"grand_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"calculation_hash" varchar(64) NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"approval_notes" text,
	"rejected_by" uuid,
	"rejected_at" timestamp with time zone,
	"rejection_reason" text,
	"confirmed_by" uuid,
	"confirmed_at" timestamp with time zone,
	"hold_by" uuid,
	"hold_at" timestamp with time zone,
	"hold_reason" text,
	"cancelled_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancellation_reason" text,
	"completed_at" timestamp with time zone,
	"internal_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_order_headers_id_cust_uq" UNIQUE("id","customer_id"),
	CONSTRAINT "sales_order_headers_id_org_uq" UNIQUE("id","organization_id"),
	CONSTRAINT "sales_order_headers_rev_chk" CHECK ("sales_order_headers"."current_revision_number" >= 1 AND "sales_order_headers"."quotation_revision_snapshot" >= 1),
	CONSTRAINT "sales_order_headers_fx_chk" CHECK ("sales_order_headers"."exchange_rate_to_inr" > 0),
	CONSTRAINT "sales_order_headers_rounding_step_chk" CHECK ("sales_order_headers"."rounding_step" > 0),
	CONSTRAINT "sales_order_headers_discount_chk" CHECK ("sales_order_headers"."header_discount_value" >= 0 AND ("sales_order_headers"."header_discount_type" <> 'PERCENTAGE' OR "sales_order_headers"."header_discount_value" <= 100)),
	CONSTRAINT "sales_order_headers_totals_nonneg_chk" CHECK ("sales_order_headers"."lines_subtotal" >= 0 AND "sales_order_headers"."one_time_tooling_subtotal" >= 0 AND "sales_order_headers"."one_time_charges_subtotal" >= 0 AND "sales_order_headers"."discount_total" >= 0 AND "sales_order_headers"."taxable_subtotal" >= 0 AND "sales_order_headers"."cgst_total" >= 0 AND "sales_order_headers"."sgst_total" >= 0 AND "sales_order_headers"."igst_total" >= 0 AND "sales_order_headers"."tax_total" >= 0 AND "sales_order_headers"."grand_total" >= 0),
	CONSTRAINT "sales_order_headers_pre_hold_chk" CHECK (("sales_order_headers"."status" = 'ON_HOLD' AND "sales_order_headers"."pre_hold_status" IN ('CONFIRMED', 'PARTIALLY_COMPLETED')) OR ("sales_order_headers"."status" <> 'ON_HOLD' AND "sales_order_headers"."pre_hold_status" IS NULL)),
	CONSTRAINT "sales_order_headers_pending_meta_chk" CHECK ("sales_order_headers"."status" <> 'PENDING_APPROVAL' OR "sales_order_headers"."submitted_at" IS NOT NULL),
	CONSTRAINT "sales_order_headers_confirmed_meta_chk" CHECK ("sales_order_headers"."status" NOT IN ('CONFIRMED', 'PARTIALLY_COMPLETED', 'COMPLETED') OR ("sales_order_headers"."confirmed_at" IS NOT NULL AND "sales_order_headers"."approved_at" IS NOT NULL AND "sales_order_headers"."submitted_at" IS NOT NULL AND "sales_order_headers"."customer_po_number" IS NOT NULL AND length(btrim("sales_order_headers"."customer_po_number")) > 0 AND "sales_order_headers"."customer_po_date" IS NOT NULL)),
	CONSTRAINT "sales_order_headers_hold_meta_chk" CHECK ("sales_order_headers"."status" <> 'ON_HOLD' OR ("sales_order_headers"."hold_at" IS NOT NULL AND "sales_order_headers"."hold_reason" IS NOT NULL AND "sales_order_headers"."confirmed_at" IS NOT NULL)),
	CONSTRAINT "sales_order_headers_completed_meta_chk" CHECK ("sales_order_headers"."status" <> 'COMPLETED' OR "sales_order_headers"."completed_at" IS NOT NULL),
	CONSTRAINT "sales_order_headers_cancelled_meta_chk" CHECK ("sales_order_headers"."status" <> 'CANCELLED' OR ("sales_order_headers"."cancelled_at" IS NOT NULL AND "sales_order_headers"."cancellation_reason" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "sales_order_item_charges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"sales_order_item_id" uuid NOT NULL,
	"quotation_item_charge_id" uuid NOT NULL,
	"charge_order" integer NOT NULL,
	"charge_category" "quotation_charge_category" NOT NULL,
	"description" varchar(240) NOT NULL,
	"amount" numeric(16, 4) NOT NULL,
	"hsn_sac_code" varchar(16),
	"tax_treatment" "quotation_tax_treatment" NOT NULL,
	"gst_rate_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"discount_eligible" boolean DEFAULT false NOT NULL,
	"allocated_header_discount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"taxable_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"cgst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"sgst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"igst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"tax_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"charge_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_order_item_charges_order_chk" CHECK ("sales_order_item_charges"."charge_order" >= 1),
	CONSTRAINT "sales_order_item_charges_gst_pct_chk" CHECK ("sales_order_item_charges"."gst_rate_pct" >= 0 AND "sales_order_item_charges"."gst_rate_pct" <= 100),
	CONSTRAINT "sales_order_item_charges_tax_treat_chk" CHECK ("sales_order_item_charges"."tax_treatment" = 'TAXABLE' OR "sales_order_item_charges"."gst_rate_pct" = 0),
	CONSTRAINT "sales_order_item_charges_amounts_nonneg_chk" CHECK ("sales_order_item_charges"."amount" >= 0 AND "sales_order_item_charges"."allocated_header_discount" >= 0 AND "sales_order_item_charges"."taxable_amount" >= 0 AND "sales_order_item_charges"."cgst_amount" >= 0 AND "sales_order_item_charges"."sgst_amount" >= 0 AND "sales_order_item_charges"."igst_amount" >= 0 AND "sales_order_item_charges"."tax_amount" >= 0 AND "sales_order_item_charges"."charge_total" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sales_order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"quotation_id" uuid NOT NULL,
	"quotation_item_id" uuid NOT NULL,
	"rfq_id" uuid NOT NULL,
	"rfq_item_id" uuid NOT NULL,
	"costing_sheet_id" uuid NOT NULL,
	"costing_quantity_break_id" uuid,
	"dfm_review_id" uuid NOT NULL,
	"drawing_revision_id" uuid,
	"line_number" integer NOT NULL,
	"customer_part_number" varchar(120) NOT NULL,
	"part_name" varchar(200) NOT NULL,
	"frozen_description" text,
	"drawing_reference" varchar(160),
	"drawing_revision_code" varchar(32),
	"uom" varchar(30) NOT NULL,
	"dfm_number" varchar(40) NOT NULL,
	"source_costing_number" varchar(40) NOT NULL,
	"source_costing_version" integer NOT NULL,
	"source_quotation_qty" numeric(14, 3) NOT NULL,
	"ordered_quantity" numeric(14, 3) NOT NULL,
	"fulfilled_quantity" numeric(14, 3) DEFAULT '0.000' NOT NULL,
	"unit_selling_price" numeric(16, 4) NOT NULL,
	"line_discount_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"one_time_tooling_amount" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"one_time_charges_amount" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"allocated_header_discount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"hsn_sac_code" varchar(16),
	"tax_treatment" "quotation_tax_treatment" DEFAULT 'TAXABLE' NOT NULL,
	"gst_rate_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"taxable_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"cgst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"sgst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"igst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"tax_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"line_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"delivery_commitment_date" date,
	"delivery_commitment_ref" varchar(120),
	"commercial_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_order_items_id_so_uq" UNIQUE("id","sales_order_id"),
	CONSTRAINT "sales_order_items_line_num_chk" CHECK ("sales_order_items"."line_number" >= 1),
	CONSTRAINT "sales_order_items_qty_chk" CHECK ("sales_order_items"."source_quotation_qty" > 0 AND "sales_order_items"."ordered_quantity" > 0 AND "sales_order_items"."ordered_quantity" <= "sales_order_items"."source_quotation_qty" AND "sales_order_items"."fulfilled_quantity" >= 0 AND "sales_order_items"."fulfilled_quantity" <= "sales_order_items"."ordered_quantity"),
	CONSTRAINT "sales_order_items_unit_price_chk" CHECK ("sales_order_items"."unit_selling_price" >= 0),
	CONSTRAINT "sales_order_items_disc_pct_chk" CHECK ("sales_order_items"."line_discount_pct" >= 0 AND "sales_order_items"."line_discount_pct" <= 100),
	CONSTRAINT "sales_order_items_gst_pct_chk" CHECK ("sales_order_items"."gst_rate_pct" >= 0 AND "sales_order_items"."gst_rate_pct" <= 100),
	CONSTRAINT "sales_order_items_amounts_nonneg_chk" CHECK ("sales_order_items"."one_time_tooling_amount" >= 0 AND "sales_order_items"."one_time_charges_amount" >= 0 AND "sales_order_items"."allocated_header_discount" >= 0 AND "sales_order_items"."taxable_amount" >= 0 AND "sales_order_items"."cgst_amount" >= 0 AND "sales_order_items"."sgst_amount" >= 0 AND "sales_order_items"."igst_amount" >= 0 AND "sales_order_items"."tax_amount" >= 0 AND "sales_order_items"."line_total" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sales_order_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"revision_number" integer NOT NULL,
	"amendment_id" uuid,
	"reason" text NOT NULL,
	"requested_by" uuid,
	"approved_by" uuid,
	"calculation_hash" varchar(64) NOT NULL,
	"grand_total" numeric(18, 4) NOT NULL,
	"header_snapshot_json" jsonb NOT NULL,
	"items_snapshot_json" jsonb NOT NULL,
	"schedules_snapshot_json" jsonb NOT NULL,
	"terms_snapshot_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_order_revisions_rev_chk" CHECK ("sales_order_revisions"."revision_number" >= 1),
	CONSTRAINT "sales_order_revisions_total_chk" CHECK ("sales_order_revisions"."grand_total" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sales_order_status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"from_status" "sales_order_status",
	"to_status" "sales_order_status" NOT NULL,
	"actor_user_id" uuid,
	"reason" text,
	"remarks" text,
	"calculation_hash" varchar(64),
	"metadata_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_order_terms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"clause_order" integer NOT NULL,
	"category" "quotation_term_category" NOT NULL,
	"title" varchar(160) NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_order_terms_order_chk" CHECK ("sales_order_terms"."clause_order" >= 1)
);
--> statement-breakpoint
ALTER TABLE "sales_order_amendments" ADD CONSTRAINT "sales_order_amendments_sales_order_id_sales_order_headers_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "public"."sales_order_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_amendments" ADD CONSTRAINT "sales_order_amendments_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_amendments" ADD CONSTRAINT "sales_order_amendments_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_delivery_schedules" ADD CONSTRAINT "sales_order_delivery_schedules_sales_order_id_sales_order_headers_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "public"."sales_order_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_delivery_schedules" ADD CONSTRAINT "sales_order_delivery_schedules_sales_order_item_id_sales_order_items_id_fk" FOREIGN KEY ("sales_order_item_id") REFERENCES "public"."sales_order_items"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_delivery_schedules" ADD CONSTRAINT "sales_order_delivery_schedules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_delivery_schedules" ADD CONSTRAINT "sales_order_delivery_schedules_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_delivery_schedules" ADD CONSTRAINT "sales_order_schedules_item_so_fk" FOREIGN KEY ("sales_order_item_id","sales_order_id") REFERENCES "public"."sales_order_items"("id","sales_order_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_documents" ADD CONSTRAINT "sales_order_documents_sales_order_id_sales_order_headers_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "public"."sales_order_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_documents" ADD CONSTRAINT "sales_order_documents_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_documents" ADD CONSTRAINT "sales_order_documents_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_headers" ADD CONSTRAINT "sales_order_headers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_headers" ADD CONSTRAINT "sales_order_headers_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_headers" ADD CONSTRAINT "sales_order_headers_quotation_id_quotation_headers_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotation_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_headers" ADD CONSTRAINT "sales_order_headers_primary_rfq_id_rfqs_id_fk" FOREIGN KEY ("primary_rfq_id") REFERENCES "public"."rfqs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_headers" ADD CONSTRAINT "sales_order_headers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_headers" ADD CONSTRAINT "sales_order_headers_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_headers" ADD CONSTRAINT "sales_order_headers_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_headers" ADD CONSTRAINT "sales_order_headers_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_headers" ADD CONSTRAINT "sales_order_headers_rejected_by_users_id_fk" FOREIGN KEY ("rejected_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_headers" ADD CONSTRAINT "sales_order_headers_confirmed_by_users_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_headers" ADD CONSTRAINT "sales_order_headers_hold_by_users_id_fk" FOREIGN KEY ("hold_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_headers" ADD CONSTRAINT "sales_order_headers_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_headers" ADD CONSTRAINT "sales_order_headers_contact_customer_fk" FOREIGN KEY ("contact_id","customer_id") REFERENCES "public"."customer_contacts"("id","customer_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_headers" ADD CONSTRAINT "sales_order_headers_quotation_customer_fk" FOREIGN KEY ("quotation_id","customer_id") REFERENCES "public"."quotation_headers"("id","customer_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_item_charges" ADD CONSTRAINT "sales_order_item_charges_sales_order_id_sales_order_headers_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "public"."sales_order_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_item_charges" ADD CONSTRAINT "sales_order_item_charges_sales_order_item_id_sales_order_items_id_fk" FOREIGN KEY ("sales_order_item_id") REFERENCES "public"."sales_order_items"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_item_charges" ADD CONSTRAINT "sales_order_item_charges_quotation_item_charge_id_quotation_item_charges_id_fk" FOREIGN KEY ("quotation_item_charge_id") REFERENCES "public"."quotation_item_charges"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_item_charges" ADD CONSTRAINT "sales_order_item_charges_item_so_fk" FOREIGN KEY ("sales_order_item_id","sales_order_id") REFERENCES "public"."sales_order_items"("id","sales_order_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_sales_order_id_sales_order_headers_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "public"."sales_order_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_quotation_id_quotation_headers_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotation_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_quotation_item_id_quotation_items_id_fk" FOREIGN KEY ("quotation_item_id") REFERENCES "public"."quotation_items"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_rfq_id_rfqs_id_fk" FOREIGN KEY ("rfq_id") REFERENCES "public"."rfqs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_rfq_item_id_rfq_items_id_fk" FOREIGN KEY ("rfq_item_id") REFERENCES "public"."rfq_items"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_costing_sheet_id_costing_sheets_id_fk" FOREIGN KEY ("costing_sheet_id") REFERENCES "public"."costing_sheets"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_costing_quantity_break_id_costing_quantity_breaks_id_fk" FOREIGN KEY ("costing_quantity_break_id") REFERENCES "public"."costing_quantity_breaks"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_dfm_review_id_dfm_reviews_id_fk" FOREIGN KEY ("dfm_review_id") REFERENCES "public"."dfm_reviews"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_drawing_revision_id_engineering_drawing_revisions_id_fk" FOREIGN KEY ("drawing_revision_id") REFERENCES "public"."engineering_drawing_revisions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_quote_item_fk" FOREIGN KEY ("quotation_item_id","quotation_id") REFERENCES "public"."quotation_items"("id","quotation_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_rfq_item_fk" FOREIGN KEY ("rfq_item_id","rfq_id") REFERENCES "public"."rfq_items"("id","rfq_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_costing_item_fk" FOREIGN KEY ("costing_sheet_id","rfq_item_id") REFERENCES "public"."costing_sheets"("id","rfq_item_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_dfm_item_fk" FOREIGN KEY ("dfm_review_id","rfq_item_id") REFERENCES "public"."dfm_reviews"("id","rfq_item_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_revisions" ADD CONSTRAINT "sales_order_revisions_sales_order_id_sales_order_headers_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "public"."sales_order_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_revisions" ADD CONSTRAINT "sales_order_revisions_amendment_id_sales_order_amendments_id_fk" FOREIGN KEY ("amendment_id") REFERENCES "public"."sales_order_amendments"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_revisions" ADD CONSTRAINT "sales_order_revisions_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_revisions" ADD CONSTRAINT "sales_order_revisions_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_status_history" ADD CONSTRAINT "sales_order_status_history_sales_order_id_sales_order_headers_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "public"."sales_order_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "sales_order_status_history" ADD CONSTRAINT "sales_order_status_history_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_terms" ADD CONSTRAINT "sales_order_terms_sales_order_id_sales_order_headers_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "public"."sales_order_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_amendments_one_pending_uq" ON "sales_order_amendments" USING btree ("sales_order_id") WHERE "sales_order_amendments"."status" = 'PENDING_APPROVAL';--> statement-breakpoint
CREATE INDEX "sales_order_amendments_so_idx" ON "sales_order_amendments" USING btree ("sales_order_id");--> statement-breakpoint
CREATE INDEX "sales_order_amendments_status_idx" ON "sales_order_amendments" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_schedules_item_num_uq" ON "sales_order_delivery_schedules" USING btree ("sales_order_item_id","schedule_number");--> statement-breakpoint
CREATE INDEX "sales_order_schedules_so_idx" ON "sales_order_delivery_schedules" USING btree ("sales_order_id");--> statement-breakpoint
CREATE INDEX "sales_order_schedules_item_idx" ON "sales_order_delivery_schedules" USING btree ("sales_order_item_id");--> statement-breakpoint
CREATE INDEX "sales_order_schedules_req_date_idx" ON "sales_order_delivery_schedules" USING btree ("requested_delivery_date");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_docs_so_doc_uq" ON "sales_order_documents" USING btree ("sales_order_id","document_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_docs_official_pdf_uq" ON "sales_order_documents" USING btree ("sales_order_id","revision_number") WHERE "sales_order_documents"."document_kind" = 'SO_CONFIRMATION_PDF' AND "sales_order_documents"."is_official_confirmation" = true;--> statement-breakpoint
CREATE INDEX "sales_order_docs_so_idx" ON "sales_order_documents" USING btree ("sales_order_id");--> statement-breakpoint
CREATE INDEX "sales_order_docs_doc_idx" ON "sales_order_documents" USING btree ("document_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_headers_number_uq" ON "sales_order_headers" USING btree ("sales_order_number");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_headers_display_num_uq" ON "sales_order_headers" USING btree ("display_number");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_headers_org_cust_po_uq" ON "sales_order_headers" USING btree ("organization_id","customer_id",lower(btrim("customer_po_number"))) WHERE "sales_order_headers"."customer_po_number" IS NOT NULL AND length(btrim("sales_order_headers"."customer_po_number")) > 0 AND "sales_order_headers"."status" <> 'CANCELLED';--> statement-breakpoint
CREATE INDEX "sales_order_headers_org_idx" ON "sales_order_headers" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "sales_order_headers_customer_idx" ON "sales_order_headers" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "sales_order_headers_quotation_idx" ON "sales_order_headers" USING btree ("quotation_id");--> statement-breakpoint
CREATE INDEX "sales_order_headers_status_idx" ON "sales_order_headers" USING btree ("status");--> statement-breakpoint
CREATE INDEX "sales_order_headers_order_date_idx" ON "sales_order_headers" USING btree ("order_date");--> statement-breakpoint
CREATE INDEX "sales_order_headers_created_at_idx" ON "sales_order_headers" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_item_charges_item_order_uq" ON "sales_order_item_charges" USING btree ("sales_order_item_id","charge_order");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_item_charges_so_qcharge_uq" ON "sales_order_item_charges" USING btree ("sales_order_id","quotation_item_charge_id");--> statement-breakpoint
CREATE INDEX "sales_order_item_charges_so_idx" ON "sales_order_item_charges" USING btree ("sales_order_id");--> statement-breakpoint
CREATE INDEX "sales_order_item_charges_qcharge_idx" ON "sales_order_item_charges" USING btree ("quotation_item_charge_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_items_so_line_uq" ON "sales_order_items" USING btree ("sales_order_id","line_number");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_items_so_qitem_uq" ON "sales_order_items" USING btree ("sales_order_id","quotation_item_id");--> statement-breakpoint
CREATE INDEX "sales_order_items_quotation_item_idx" ON "sales_order_items" USING btree ("quotation_item_id");--> statement-breakpoint
CREATE INDEX "sales_order_items_rfq_item_idx" ON "sales_order_items" USING btree ("rfq_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_revisions_so_rev_uq" ON "sales_order_revisions" USING btree ("sales_order_id","revision_number");--> statement-breakpoint
CREATE INDEX "sales_order_revisions_so_idx" ON "sales_order_revisions" USING btree ("sales_order_id");--> statement-breakpoint
CREATE INDEX "sales_order_status_history_so_time_idx" ON "sales_order_status_history" USING btree ("sales_order_id","created_at");--> statement-breakpoint
CREATE INDEX "sales_order_status_history_to_status_idx" ON "sales_order_status_history" USING btree ("to_status");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_order_terms_so_order_uq" ON "sales_order_terms" USING btree ("sales_order_id","clause_order");--> statement-breakpoint
CREATE INDEX "sales_order_terms_so_idx" ON "sales_order_terms" USING btree ("sales_order_id");--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_sales_order_status_history_append_only"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'sales_order_status_history is append-only and cannot be updated or deleted'
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_sales_order_status_history_append_only" ON "public"."sales_order_status_history";--> statement-breakpoint
CREATE TRIGGER "trg_guard_sales_order_status_history_append_only"
BEFORE UPDATE OR DELETE ON "public"."sales_order_status_history"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_sales_order_status_history_append_only"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_sales_order_revisions_append_only"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'sales_order_revisions is append-only and cannot be updated or deleted'
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_sales_order_revisions_append_only" ON "public"."sales_order_revisions";--> statement-breakpoint
CREATE TRIGGER "trg_guard_sales_order_revisions_append_only"
BEFORE UPDATE OR DELETE ON "public"."sales_order_revisions"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_sales_order_revisions_append_only"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_sales_order_header_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_transition_allowed boolean := false;
  v_amend_ctx text := current_setting('rollamo.so_amendment_ctx', true);
  v_fulfill_ctx text := current_setting('rollamo.so_fulfillment_ctx', true);
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Sales order in status % cannot be deleted', OLD.status
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
    OR NEW.quotation_id IS DISTINCT FROM OLD.quotation_id
    OR NEW.primary_rfq_id IS DISTINCT FROM OLD.primary_rfq_id
    OR NEW.sales_order_number IS DISTINCT FROM OLD.sales_order_number
    OR NEW.quotation_number_snapshot IS DISTINCT FROM OLD.quotation_number_snapshot
    OR NEW.quotation_revision_snapshot IS DISTINCT FROM OLD.quotation_revision_snapshot
    OR NEW.quotation_display_number_snapshot IS DISTINCT FROM OLD.quotation_display_number_snapshot
    OR NEW.quotation_calculation_hash_snapshot IS DISTINCT FROM OLD.quotation_calculation_hash_snapshot
    OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
    OR NEW.exchange_rate_to_inr IS DISTINCT FROM OLD.exchange_rate_to_inr
    OR NEW.tax_regime IS DISTINCT FROM OLD.tax_regime
    OR NEW.gst_supply_type IS DISTINCT FROM OLD.gst_supply_type
    OR NEW.place_of_supply_state IS DISTINCT FROM OLD.place_of_supply_state
    OR NEW.header_discount_type IS DISTINCT FROM OLD.header_discount_type
    OR NEW.rounding_step IS DISTINCT FROM OLD.rounding_step
    OR NEW.created_by IS DISTINCT FROM OLD.created_by
    OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Sales order identity, customer, quotation provenance, and currency/tax config are immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status IN ('COMPLETED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Sales order in terminal status % is immutable', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_transition_allowed := CASE OLD.status
      WHEN 'DRAFT' THEN NEW.status IN ('PENDING_APPROVAL', 'CANCELLED')
      WHEN 'PENDING_APPROVAL' THEN NEW.status IN ('CONFIRMED', 'DRAFT', 'CANCELLED')
      WHEN 'CONFIRMED' THEN NEW.status IN ('ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED', 'CANCELLED')
      WHEN 'ON_HOLD' THEN NEW.status IN ('CONFIRMED', 'PARTIALLY_COMPLETED', 'CANCELLED')
      WHEN 'PARTIALLY_COMPLETED' THEN NEW.status IN ('ON_HOLD', 'COMPLETED', 'CANCELLED')
      ELSE false
    END;

    IF NOT v_transition_allowed THEN
      RAISE EXCEPTION 'Sales order status transition from % to % is prohibited', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.status = 'ON_HOLD' AND NEW.status IN ('CONFIRMED', 'PARTIALLY_COMPLETED')
      AND NEW.status IS DISTINCT FROM OLD.pre_hold_status THEN
      RAISE EXCEPTION 'Resuming sales order from ON_HOLD must restore pre_hold_status (%)', OLD.pre_hold_status
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.status IN ('PARTIALLY_COMPLETED', 'COMPLETED')
      AND OLD.status <> 'ON_HOLD'
      AND COALESCE(v_fulfill_ctx, '') <> 'FULFILLMENT_UPDATE' THEN
      RAISE EXCEPTION 'Transition to % requires authorized fulfillment integration context', NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD.status = 'PENDING_APPROVAL' THEN
    IF NOT (OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL AND NEW.approved_by IS NOT NULL) THEN
      RAISE EXCEPTION 'Sales order in PENDING_APPROVAL cannot be directly updated except recording internal approval'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.customer_po_number IS DISTINCT FROM OLD.customer_po_number
      OR NEW.customer_po_date IS DISTINCT FROM OLD.customer_po_date
      OR NEW.lines_subtotal IS DISTINCT FROM OLD.lines_subtotal
      OR NEW.grand_total IS DISTINCT FROM OLD.grand_total
      OR NEW.calculation_hash IS DISTINCT FROM OLD.calculation_hash
      OR NEW.current_revision_number IS DISTINCT FROM OLD.current_revision_number THEN
      RAISE EXCEPTION 'Commercial values and PO fields cannot mutate while PENDING_APPROVAL'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD.status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED') THEN
    IF COALESCE(v_amend_ctx, '') = 'APPROVED_APPLY' THEN
      IF NEW.current_revision_number <> OLD.current_revision_number + 1 THEN
        RAISE EXCEPTION 'Amendment application must increment current_revision_number by exactly 1'
          USING ERRCODE = 'check_violation';
      END IF;
    ELSE
      RAISE EXCEPTION 'Sales order in status % cannot be modified directly outside controlled amendment approval', OLD.status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF OLD.status <> 'DRAFT' AND COALESCE(v_amend_ctx, '') <> 'APPROVED_APPLY' THEN
    IF NEW.customer_po_number IS DISTINCT FROM OLD.customer_po_number
      OR NEW.customer_po_date IS DISTINCT FROM OLD.customer_po_date
      OR NEW.lines_subtotal IS DISTINCT FROM OLD.lines_subtotal
      OR NEW.one_time_tooling_subtotal IS DISTINCT FROM OLD.one_time_tooling_subtotal
      OR NEW.one_time_charges_subtotal IS DISTINCT FROM OLD.one_time_charges_subtotal
      OR NEW.discount_total IS DISTINCT FROM OLD.discount_total
      OR NEW.taxable_subtotal IS DISTINCT FROM OLD.taxable_subtotal
      OR NEW.cgst_total IS DISTINCT FROM OLD.cgst_total
      OR NEW.sgst_total IS DISTINCT FROM OLD.sgst_total
      OR NEW.igst_total IS DISTINCT FROM OLD.igst_total
      OR NEW.tax_total IS DISTINCT FROM OLD.tax_total
      OR NEW.rounding_adjustment IS DISTINCT FROM OLD.rounding_adjustment
      OR NEW.grand_total IS DISTINCT FROM OLD.grand_total
      OR NEW.calculation_hash IS DISTINCT FROM OLD.calculation_hash
      OR NEW.header_discount_value IS DISTINCT FROM OLD.header_discount_value THEN
      RAISE EXCEPTION 'Confirmed sales order commercial snapshot and totals cannot be altered outside approved amendment'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_sales_order_header_immutability" ON "public"."sales_order_headers";--> statement-breakpoint
CREATE TRIGGER "trg_guard_sales_order_header_immutability"
BEFORE UPDATE OR DELETE ON "public"."sales_order_headers"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_sales_order_header_immutability"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_sales_order_child_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_so_id uuid;
  v_status public.sales_order_status;
  v_amend_ctx text := current_setting('rollamo.so_amendment_ctx', true);
  v_fulfill_ctx text := current_setting('rollamo.so_fulfillment_ctx', true);
BEGIN
  v_so_id := COALESCE(NEW.sales_order_id, OLD.sales_order_id);
  SELECT status INTO v_status
  FROM public.sales_order_headers
  WHERE id = v_so_id;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'Parent sales order % does not exist', v_so_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_status = 'DRAFT' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_TABLE_NAME IN ('sales_order_items', 'sales_order_item_charges')
    AND v_status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED')
    AND COALESCE(v_amend_ctx, '') = 'APPROVED_APPLY' THEN
    IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'sales_order_items' THEN
      IF NEW.unit_selling_price IS DISTINCT FROM OLD.unit_selling_price
        OR NEW.line_discount_pct IS DISTINCT FROM OLD.line_discount_pct
        OR NEW.tax_treatment IS DISTINCT FROM OLD.tax_treatment
        OR NEW.gst_rate_pct IS DISTINCT FROM OLD.gst_rate_pct
        OR NEW.hsn_sac_code IS DISTINCT FROM OLD.hsn_sac_code
        OR NEW.quotation_item_id IS DISTINCT FROM OLD.quotation_item_id THEN
        RAISE EXCEPTION 'Frozen accepted quotation pricing and tax rates on sales_order_items cannot be altered by amendment'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_TABLE_NAME = 'sales_order_items'
    AND TG_OP = 'UPDATE'
    AND v_status IN ('CONFIRMED', 'PARTIALLY_COMPLETED')
    AND COALESCE(v_fulfill_ctx, '') = 'FULFILLMENT_UPDATE' THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION '% rows are immutable when parent sales order status is %', TG_TABLE_NAME, v_status
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_sales_order_items_immutability" ON "public"."sales_order_items";--> statement-breakpoint
CREATE TRIGGER "trg_guard_sales_order_items_immutability"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."sales_order_items"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_sales_order_child_immutability"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_sales_order_item_charges_immutability" ON "public"."sales_order_item_charges";--> statement-breakpoint
CREATE TRIGGER "trg_guard_sales_order_item_charges_immutability"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."sales_order_item_charges"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_sales_order_child_immutability"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_sales_order_terms_immutability" ON "public"."sales_order_terms";--> statement-breakpoint
CREATE TRIGGER "trg_guard_sales_order_terms_immutability"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."sales_order_terms"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_sales_order_child_immutability"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_sales_order_item_conversion_quota"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_quoted_qty numeric(14, 3);
  v_quote_status public.quotation_status;
  v_existing_qty numeric(14, 3);
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT status INTO v_quote_status
    FROM public.quotation_headers
    WHERE id = NEW.quotation_id
    FOR SHARE;

    IF v_quote_status IS NULL OR v_quote_status <> 'ACCEPTED' THEN
      RAISE EXCEPTION 'Sales order items can only be created from an ACCEPTED quotation (current status: %)', COALESCE(v_quote_status::text, '<missing>')
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  SELECT quoted_quantity INTO v_quoted_qty
  FROM public.quotation_items
  WHERE id = NEW.quotation_item_id AND quotation_id = NEW.quotation_id
  FOR UPDATE;

  IF v_quoted_qty IS NULL THEN
    RAISE EXCEPTION 'Target quotation item % does not belong to quotation %', NEW.quotation_item_id, NEW.quotation_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  SELECT COALESCE(SUM(soi.ordered_quantity), 0) INTO v_existing_qty
  FROM public.sales_order_items soi
  INNER JOIN public.sales_order_headers soh ON soh.id = soi.sales_order_id
  WHERE soi.quotation_item_id = NEW.quotation_item_id
    AND soh.status <> 'CANCELLED'
    AND soi.id <> NEW.id;

  IF (v_existing_qty + NEW.ordered_quantity) > v_quoted_qty THEN
    RAISE EXCEPTION 'Cumulative ordered quantity (% + % = %) exceeds accepted quotation quantity (%)', v_existing_qty, NEW.ordered_quantity, (v_existing_qty + NEW.ordered_quantity), v_quoted_qty
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_sales_order_item_conversion_quota" ON "public"."sales_order_items";--> statement-breakpoint
CREATE TRIGGER "trg_guard_sales_order_item_conversion_quota"
BEFORE INSERT OR UPDATE OF ordered_quantity, quotation_item_id, quotation_id ON "public"."sales_order_items"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_sales_order_item_conversion_quota"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_sales_order_charge_nondup"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_conflict_exists boolean;
BEGIN
  PERFORM 1
  FROM public.quotation_item_charges
  WHERE id = NEW.quotation_item_charge_id
  FOR UPDATE;

  SELECT EXISTS (
    SELECT 1
    FROM public.sales_order_item_charges soic
    INNER JOIN public.sales_order_headers soh ON soh.id = soic.sales_order_id
    WHERE soic.quotation_item_charge_id = NEW.quotation_item_charge_id
      AND soh.status <> 'CANCELLED'
      AND soic.id <> NEW.id
  ) INTO v_conflict_exists;

  IF v_conflict_exists THEN
    RAISE EXCEPTION 'One-time quotation charge % is already included in an active sales order', NEW.quotation_item_charge_id
      USING ERRCODE = 'unique_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_sales_order_charge_nondup" ON "public"."sales_order_item_charges";--> statement-breakpoint
CREATE TRIGGER "trg_guard_sales_order_charge_nondup"
BEFORE INSERT ON "public"."sales_order_item_charges"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_sales_order_charge_nondup"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_sales_order_schedules_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_so_id uuid;
  v_item_id uuid;
  v_so_status public.sales_order_status;
  v_ordered_qty numeric(14, 3);
  v_existing_scheduled numeric(14, 3);
BEGIN
  v_so_id := COALESCE(NEW.sales_order_id, OLD.sales_order_id);
  v_item_id := COALESCE(NEW.sales_order_item_id, OLD.sales_order_item_id);

  SELECT status INTO v_so_status
  FROM public.sales_order_headers
  WHERE id = v_so_id;

  IF v_so_status IS NULL OR v_so_status IN ('COMPLETED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Delivery schedules cannot be modified when sales order status is %', COALESCE(v_so_status::text, '<missing>')
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.dispatched_quantity > 0 OR v_so_status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Cannot delete delivery schedule once sales order leaves DRAFT or has dispatched quantity'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.status <> 'CANCELLED' THEN
    SELECT ordered_quantity INTO v_ordered_qty
    FROM public.sales_order_items
    WHERE id = v_item_id AND sales_order_id = v_so_id
    FOR UPDATE;

    IF v_ordered_qty IS NULL THEN
      RAISE EXCEPTION 'Target sales order item % does not belong to sales order %', v_item_id, v_so_id
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    SELECT COALESCE(SUM(scheduled_quantity), 0) INTO v_existing_scheduled
    FROM public.sales_order_delivery_schedules
    WHERE sales_order_item_id = v_item_id
      AND status <> 'CANCELLED'
      AND id <> NEW.id;

    IF (v_existing_scheduled + NEW.scheduled_quantity) > v_ordered_qty THEN
      RAISE EXCEPTION 'Cumulative scheduled quantity (% + % = %) exceeds sales order item ordered quantity (%)', v_existing_scheduled, NEW.scheduled_quantity, (v_existing_scheduled + NEW.scheduled_quantity), v_ordered_qty
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_sales_order_schedules_integrity" ON "public"."sales_order_delivery_schedules";--> statement-breakpoint
CREATE TRIGGER "trg_guard_sales_order_schedules_integrity"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."sales_order_delivery_schedules"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_sales_order_schedules_integrity"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_sales_order_documents_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_status public.sales_order_status;
  v_rev integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT status, current_revision_number INTO v_status, v_rev
    FROM public.sales_order_headers
    WHERE id = NEW.sales_order_id;

    IF v_status IS NULL THEN
      RAISE EXCEPTION 'Target sales order % does not exist', NEW.sales_order_id
        USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF v_status IN ('COMPLETED', 'CANCELLED') THEN
      RAISE EXCEPTION 'Cannot attach documents to sales order in terminal status %', v_status
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.revision_number > v_rev THEN
      RAISE EXCEPTION 'Document revision_number (%) cannot exceed current sales order revision (%)', NEW.revision_number, v_rev
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.is_official_confirmation AND (NEW.document_kind <> 'SO_CONFIRMATION_PDF' OR v_status NOT IN ('PENDING_APPROVAL', 'CONFIRMED')) THEN
      RAISE EXCEPTION 'Official confirmation PDF cannot be attached for kind % in status %', NEW.document_kind, v_status
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.is_official_confirmation
      OR NEW.sales_order_id IS DISTINCT FROM OLD.sales_order_id
      OR NEW.document_id IS DISTINCT FROM OLD.document_id
      OR NEW.document_kind IS DISTINCT FROM OLD.document_kind
      OR NEW.revision_number IS DISTINCT FROM OLD.revision_number THEN
      RAISE EXCEPTION 'Existing or official sales order document references are immutable'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  SELECT status, current_revision_number INTO v_status, v_rev
  FROM public.sales_order_headers
  WHERE id = OLD.sales_order_id;

  IF OLD.is_official_confirmation OR OLD.revision_number < v_rev OR v_status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Cannot delete sales order document for official confirmation, prior revision, or order in status %', v_status
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN OLD;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_sales_order_documents_integrity" ON "public"."sales_order_documents";--> statement-breakpoint
CREATE TRIGGER "trg_guard_sales_order_documents_integrity"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."sales_order_documents"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_sales_order_documents_integrity"();