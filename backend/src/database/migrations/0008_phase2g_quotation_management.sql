CREATE TYPE "public"."quotation_discount_type" AS ENUM('NONE', 'PERCENTAGE', 'FIXED_AMOUNT');--> statement-breakpoint
CREATE TYPE "public"."quotation_document_kind" AS ENUM('QUOTATION_PDF', 'COMMERCIAL_ANNEXURE');--> statement-breakpoint
CREATE TYPE "public"."quotation_gst_supply_type" AS ENUM('INTRA_STATE', 'INTER_STATE', 'EXPORT_ZERO_RATED', 'EXEMPT');--> statement-breakpoint
CREATE TYPE "public"."quotation_status" AS ENUM('DRAFT', 'SUBMITTED_FOR_APPROVAL', 'APPROVED', 'REJECTED', 'ISSUED', 'SENT', 'ACCEPTED', 'EXPIRED', 'CANCELLED', 'SUPERSEDED');--> statement-breakpoint
CREATE TYPE "public"."quotation_tax_regime" AS ENUM('GST', 'VAT', 'NONE');--> statement-breakpoint
CREATE TYPE "public"."quotation_term_category" AS ENUM('PAYMENT', 'DELIVERY', 'WARRANTY', 'PACKING', 'INSPECTION', 'FREIGHT', 'VALIDITY', 'TAX_STATUTORY', 'GENERAL');--> statement-breakpoint
CREATE TABLE "quotation_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quotation_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"document_kind" "quotation_document_kind" NOT NULL,
	"revision_number" integer NOT NULL,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"generated_by" uuid,
	"is_official_issued_copy" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quotation_docs_rev_chk" CHECK ("quotation_documents"."revision_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "quotation_headers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"contact_id" uuid,
	"primary_rfq_id" uuid,
	"quotation_number" varchar(40) NOT NULL,
	"revision_number" integer DEFAULT 1 NOT NULL,
	"display_number" varchar(50) NOT NULL,
	"supersedes_quotation_id" uuid,
	"status" "quotation_status" DEFAULT 'DRAFT' NOT NULL,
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
	"issue_date" date,
	"validity_days" integer DEFAULT 30 NOT NULL,
	"valid_until" date,
	"tax_regime" "quotation_tax_regime" DEFAULT 'GST' NOT NULL,
	"gst_supply_type" "quotation_gst_supply_type",
	"place_of_supply_state" varchar(100),
	"header_discount_type" "quotation_discount_type" DEFAULT 'NONE' NOT NULL,
	"header_discount_value" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"rounding_step" numeric(10, 4) DEFAULT '0.0100' NOT NULL,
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
	"calculation_hash" varchar(64),
	"calculated_at" timestamp with time zone,
	"calculated_by" uuid,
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
	"issued_by" uuid,
	"issued_at" timestamp with time zone,
	"sent_by" uuid,
	"sent_at" timestamp with time zone,
	"sent_recipient_email" varchar(255),
	"sent_remarks" text,
	"accepted_by" uuid,
	"accepted_at" timestamp with time zone,
	"customer_po_reference" varchar(120),
	"customer_acceptance_date" date,
	"acceptance_remarks" text,
	"cancelled_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancellation_reason" text,
	"expired_at" timestamp with time zone,
	"superseded_by" uuid,
	"superseded_at" timestamp with time zone,
	"revision_reason" text,
	"internal_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quotation_headers_id_customer_uq" UNIQUE("id","customer_id"),
	CONSTRAINT "quotation_headers_id_cust_qnum_uq" UNIQUE("id","customer_id","quotation_number"),
	CONSTRAINT "quotation_headers_rev_chk" CHECK ("quotation_headers"."revision_number" >= 1),
	CONSTRAINT "quotation_headers_fx_chk" CHECK ("quotation_headers"."exchange_rate_to_inr" > 0),
	CONSTRAINT "quotation_headers_validity_chk" CHECK ("quotation_headers"."validity_days" > 0),
	CONSTRAINT "quotation_headers_rounding_step_chk" CHECK ("quotation_headers"."rounding_step" > 0),
	CONSTRAINT "quotation_headers_valid_dates_chk" CHECK ("quotation_headers"."valid_until" IS NULL OR "quotation_headers"."issue_date" IS NULL OR "quotation_headers"."valid_until" >= "quotation_headers"."issue_date"),
	CONSTRAINT "quotation_headers_discount_chk" CHECK ("quotation_headers"."header_discount_value" >= 0 AND ("quotation_headers"."header_discount_type" <> 'PERCENTAGE' OR "quotation_headers"."header_discount_value" <= 100)),
	CONSTRAINT "quotation_headers_totals_nonneg_chk" CHECK ("quotation_headers"."lines_subtotal" >= 0 AND "quotation_headers"."one_time_tooling_subtotal" >= 0 AND "quotation_headers"."one_time_charges_subtotal" >= 0 AND "quotation_headers"."discount_total" >= 0 AND "quotation_headers"."taxable_subtotal" >= 0 AND "quotation_headers"."cgst_total" >= 0 AND "quotation_headers"."sgst_total" >= 0 AND "quotation_headers"."igst_total" >= 0 AND "quotation_headers"."tax_total" >= 0 AND "quotation_headers"."grand_total" >= 0),
	CONSTRAINT "quotation_headers_submitted_meta_chk" CHECK ("quotation_headers"."status" <> 'SUBMITTED_FOR_APPROVAL' OR "quotation_headers"."submitted_at" IS NOT NULL),
	CONSTRAINT "quotation_headers_approved_meta_chk" CHECK ("quotation_headers"."status" <> 'APPROVED' OR ("quotation_headers"."approved_at" IS NOT NULL AND "quotation_headers"."submitted_at" IS NOT NULL AND "quotation_headers"."calculation_hash" IS NOT NULL)),
	CONSTRAINT "quotation_headers_rejected_meta_chk" CHECK ("quotation_headers"."status" <> 'REJECTED' OR ("quotation_headers"."rejected_at" IS NOT NULL AND "quotation_headers"."rejection_reason" IS NOT NULL)),
	CONSTRAINT "quotation_headers_issued_meta_chk" CHECK ("quotation_headers"."status" <> 'ISSUED' OR ("quotation_headers"."issued_at" IS NOT NULL AND "quotation_headers"."issue_date" IS NOT NULL AND "quotation_headers"."valid_until" IS NOT NULL AND "quotation_headers"."calculation_hash" IS NOT NULL)),
	CONSTRAINT "quotation_headers_sent_meta_chk" CHECK ("quotation_headers"."status" <> 'SENT' OR ("quotation_headers"."sent_at" IS NOT NULL AND "quotation_headers"."issued_at" IS NOT NULL)),
	CONSTRAINT "quotation_headers_accepted_meta_chk" CHECK ("quotation_headers"."status" <> 'ACCEPTED' OR ("quotation_headers"."accepted_at" IS NOT NULL AND "quotation_headers"."issued_at" IS NOT NULL)),
	CONSTRAINT "quotation_headers_expired_meta_chk" CHECK ("quotation_headers"."status" <> 'EXPIRED' OR ("quotation_headers"."expired_at" IS NOT NULL AND "quotation_headers"."issued_at" IS NOT NULL)),
	CONSTRAINT "quotation_headers_cancelled_meta_chk" CHECK ("quotation_headers"."status" <> 'CANCELLED' OR ("quotation_headers"."cancelled_at" IS NOT NULL AND "quotation_headers"."cancellation_reason" IS NOT NULL)),
	CONSTRAINT "quotation_headers_superseded_meta_chk" CHECK ("quotation_headers"."status" <> 'SUPERSEDED' OR "quotation_headers"."superseded_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "quotation_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quotation_id" uuid NOT NULL,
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
	"source_reference_qty" numeric(14, 3) NOT NULL,
	"source_calculation_hash" varchar(64) NOT NULL,
	"source_formula_version" varchar(24) NOT NULL,
	"source_engine_version" varchar(24) NOT NULL,
	"source_approved_by" uuid,
	"source_approved_at" timestamp with time zone NOT NULL,
	"quoted_quantity" numeric(14, 3) NOT NULL,
	"unit_selling_price" numeric(16, 4) NOT NULL,
	"line_discount_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"one_time_tooling_amount" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"one_time_charges_amount" numeric(16, 4) DEFAULT '0.0000' NOT NULL,
	"hsn_sac_code" varchar(16),
	"gst_rate_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"taxable_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"tax_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"line_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"commercial_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quotation_items_line_num_chk" CHECK ("quotation_items"."line_number" >= 1),
	CONSTRAINT "quotation_items_src_ver_chk" CHECK ("quotation_items"."source_costing_version" >= 1),
	CONSTRAINT "quotation_items_src_ref_qty_chk" CHECK ("quotation_items"."source_reference_qty" > 0),
	CONSTRAINT "quotation_items_quoted_qty_chk" CHECK ("quotation_items"."quoted_quantity" > 0),
	CONSTRAINT "quotation_items_unit_price_chk" CHECK ("quotation_items"."unit_selling_price" >= 0),
	CONSTRAINT "quotation_items_disc_pct_chk" CHECK ("quotation_items"."line_discount_pct" >= 0 AND "quotation_items"."line_discount_pct" <= 100),
	CONSTRAINT "quotation_items_gst_pct_chk" CHECK ("quotation_items"."gst_rate_pct" >= 0 AND "quotation_items"."gst_rate_pct" <= 100),
	CONSTRAINT "quotation_items_amounts_nonneg_chk" CHECK ("quotation_items"."one_time_tooling_amount" >= 0 AND "quotation_items"."one_time_charges_amount" >= 0 AND "quotation_items"."taxable_amount" >= 0 AND "quotation_items"."tax_amount" >= 0 AND "quotation_items"."line_total" >= 0)
);
--> statement-breakpoint
CREATE TABLE "quotation_status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quotation_id" uuid NOT NULL,
	"from_status" "quotation_status",
	"to_status" "quotation_status" NOT NULL,
	"actor_user_id" uuid,
	"reason" text,
	"remarks" text,
	"metadata_json" jsonb,
	"calculation_hash" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quotation_terms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quotation_id" uuid NOT NULL,
	"clause_order" integer NOT NULL,
	"category" "quotation_term_category" NOT NULL,
	"title" varchar(160) NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quotation_terms_order_chk" CHECK ("quotation_terms"."clause_order" >= 1)
);
--> statement-breakpoint
ALTER TABLE "costing_quantity_breaks" ADD CONSTRAINT "costing_qty_breaks_id_sheet_uq" UNIQUE("id","costing_sheet_id");--> statement-breakpoint
ALTER TABLE "quotation_documents" ADD CONSTRAINT "quotation_documents_quotation_id_quotation_headers_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotation_headers"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_documents" ADD CONSTRAINT "quotation_documents_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_documents" ADD CONSTRAINT "quotation_documents_generated_by_users_id_fk" FOREIGN KEY ("generated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_primary_rfq_id_rfqs_id_fk" FOREIGN KEY ("primary_rfq_id") REFERENCES "public"."rfqs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_supersedes_quotation_id_quotation_headers_id_fk" FOREIGN KEY ("supersedes_quotation_id") REFERENCES "public"."quotation_headers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_calculated_by_users_id_fk" FOREIGN KEY ("calculated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_rejected_by_users_id_fk" FOREIGN KEY ("rejected_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_issued_by_users_id_fk" FOREIGN KEY ("issued_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_accepted_by_users_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_superseded_by_users_id_fk" FOREIGN KEY ("superseded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_contact_customer_fk" FOREIGN KEY ("contact_id","customer_id") REFERENCES "public"."customer_contacts"("id","customer_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_headers" ADD CONSTRAINT "quotation_headers_supersedes_identity_fk" FOREIGN KEY ("supersedes_quotation_id","customer_id","quotation_number") REFERENCES "public"."quotation_headers"("id","customer_id","quotation_number") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_quotation_id_quotation_headers_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotation_headers"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_rfq_id_rfqs_id_fk" FOREIGN KEY ("rfq_id") REFERENCES "public"."rfqs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_rfq_item_id_rfq_items_id_fk" FOREIGN KEY ("rfq_item_id") REFERENCES "public"."rfq_items"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_costing_sheet_id_costing_sheets_id_fk" FOREIGN KEY ("costing_sheet_id") REFERENCES "public"."costing_sheets"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_costing_quantity_break_id_costing_quantity_breaks_id_fk" FOREIGN KEY ("costing_quantity_break_id") REFERENCES "public"."costing_quantity_breaks"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_dfm_review_id_dfm_reviews_id_fk" FOREIGN KEY ("dfm_review_id") REFERENCES "public"."dfm_reviews"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_drawing_revision_id_engineering_drawing_revisions_id_fk" FOREIGN KEY ("drawing_revision_id") REFERENCES "public"."engineering_drawing_revisions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_source_approved_by_users_id_fk" FOREIGN KEY ("source_approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_rfq_item_fk" FOREIGN KEY ("rfq_item_id","rfq_id") REFERENCES "public"."rfq_items"("id","rfq_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_costing_item_fk" FOREIGN KEY ("costing_sheet_id","rfq_item_id") REFERENCES "public"."costing_sheets"("id","rfq_item_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_costing_break_fk" FOREIGN KEY ("costing_quantity_break_id","costing_sheet_id") REFERENCES "public"."costing_quantity_breaks"("id","costing_sheet_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_dfm_item_fk" FOREIGN KEY ("dfm_review_id","rfq_item_id") REFERENCES "public"."dfm_reviews"("id","rfq_item_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_drawing_item_fk" FOREIGN KEY ("drawing_revision_id","rfq_item_id") REFERENCES "public"."engineering_drawing_revisions"("id","rfq_item_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_status_history" ADD CONSTRAINT "quotation_status_history_quotation_id_quotation_headers_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotation_headers"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_status_history" ADD CONSTRAINT "quotation_status_history_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_terms" ADD CONSTRAINT "quotation_terms_quotation_id_quotation_headers_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotation_headers"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "quotation_docs_quote_doc_uq" ON "quotation_documents" USING btree ("quotation_id","document_id");--> statement-breakpoint
CREATE UNIQUE INDEX "quotation_docs_official_pdf_uq" ON "quotation_documents" USING btree ("quotation_id","revision_number") WHERE "quotation_documents"."document_kind" = 'QUOTATION_PDF' AND "quotation_documents"."is_official_issued_copy" = true;--> statement-breakpoint
CREATE INDEX "quotation_docs_quote_idx" ON "quotation_documents" USING btree ("quotation_id");--> statement-breakpoint
CREATE INDEX "quotation_docs_document_idx" ON "quotation_documents" USING btree ("document_id");--> statement-breakpoint
CREATE UNIQUE INDEX "quotation_headers_num_rev_uq" ON "quotation_headers" USING btree ("quotation_number","revision_number");--> statement-breakpoint
CREATE UNIQUE INDEX "quotation_headers_display_num_uq" ON "quotation_headers" USING btree ("display_number");--> statement-breakpoint
CREATE INDEX "quotation_headers_customer_idx" ON "quotation_headers" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "quotation_headers_status_idx" ON "quotation_headers" USING btree ("status");--> statement-breakpoint
CREATE INDEX "quotation_headers_number_idx" ON "quotation_headers" USING btree ("quotation_number");--> statement-breakpoint
CREATE INDEX "quotation_headers_primary_rfq_idx" ON "quotation_headers" USING btree ("primary_rfq_id");--> statement-breakpoint
CREATE INDEX "quotation_headers_created_at_idx" ON "quotation_headers" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "quotation_items_quote_line_uq" ON "quotation_items" USING btree ("quotation_id","line_number");--> statement-breakpoint
CREATE UNIQUE INDEX "quotation_items_quote_rfq_item_uq" ON "quotation_items" USING btree ("quotation_id","rfq_item_id");--> statement-breakpoint
CREATE INDEX "quotation_items_rfq_item_idx" ON "quotation_items" USING btree ("rfq_item_id");--> statement-breakpoint
CREATE INDEX "quotation_items_costing_sheet_idx" ON "quotation_items" USING btree ("costing_sheet_id");--> statement-breakpoint
CREATE INDEX "quotation_status_history_quote_time_idx" ON "quotation_status_history" USING btree ("quotation_id","created_at");--> statement-breakpoint
CREATE INDEX "quotation_status_history_to_status_idx" ON "quotation_status_history" USING btree ("to_status");--> statement-breakpoint
CREATE UNIQUE INDEX "quotation_terms_quote_order_uq" ON "quotation_terms" USING btree ("quotation_id","clause_order");--> statement-breakpoint
CREATE INDEX "quotation_terms_quote_idx" ON "quotation_terms" USING btree ("quotation_id");