CREATE TYPE "public"."commercial_activity_type" AS ENUM('CALL', 'EMAIL', 'MEETING', 'NOTE', 'STATUS_CHANGE');--> statement-breakpoint
CREATE TYPE "public"."customer_type" AS ENUM('PROSPECT', 'ACTIVE_CUSTOMER');--> statement-breakpoint
CREATE TYPE "public"."enquiry_priority" AS ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT');--> statement-breakpoint
CREATE TYPE "public"."enquiry_source" AS ENUM('EMAIL', 'PHONE', 'WEBSITE', 'EXHIBITION', 'REFERRAL', 'DIRECT', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."enquiry_status" AS ENUM('NEW', 'IN_REVIEW', 'RFQ_CREATED', 'DFM_PENDING', 'COSTING_PENDING', 'QUOTED', 'WON', 'LOST', 'CLOSED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."follow_up_status" AS ENUM('PENDING', 'COMPLETED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."rfq_item_status" AS ENUM('PENDING_REVIEW', 'DFM_IN_PROGRESS', 'DFM_APPROVED', 'COSTED', 'QUOTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."rfq_status" AS ENUM('DRAFT', 'RECEIVED', 'UNDER_REVIEW', 'FEASIBILITY_PENDING', 'COSTING_READY', 'QUOTED', 'CLOSED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "customer_contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"name" varchar(150) NOT NULL,
	"designation" varchar(120),
	"email" varchar(255),
	"phone" varchar(40),
	"is_primary" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_contacts_id_customer_uq" UNIQUE("id","customer_id")
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_code" varchar(50) NOT NULL,
	"name" varchar(200) NOT NULL,
	"legal_name" varchar(255),
	"customer_type" "customer_type" DEFAULT 'PROSPECT' NOT NULL,
	"gstin" varchar(30),
	"tax_registration_number" varchar(60),
	"pan" varchar(20),
	"billing_address" text,
	"billing_city" varchar(100),
	"billing_state" varchar(100),
	"billing_country" varchar(100) DEFAULT 'India' NOT NULL,
	"billing_postal_code" varchar(20),
	"shipping_address" text,
	"shipping_city" varchar(100),
	"shipping_state" varchar(100),
	"shipping_country" varchar(100),
	"shipping_postal_code" varchar(20),
	"currency" varchar(10) DEFAULT 'INR' NOT NULL,
	"payment_terms" varchar(120),
	"credit_days" integer,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_credit_days_chk" CHECK ("customers"."credit_days" IS NULL OR "customers"."credit_days" >= 0)
);
--> statement-breakpoint
CREATE TABLE "commercial_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"enquiry_id" uuid,
	"rfq_id" uuid,
	"activity_type" "commercial_activity_type" NOT NULL,
	"summary" varchar(500) NOT NULL,
	"details" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commercial_activities_target_chk" CHECK (num_nonnulls("commercial_activities"."enquiry_id", "commercial_activities"."rfq_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "commercial_followups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"enquiry_id" uuid,
	"rfq_id" uuid,
	"assigned_to_user_id" uuid NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"status" "follow_up_status" DEFAULT 'PENDING' NOT NULL,
	"notes" text,
	"completed_at" timestamp with time zone,
	"completed_by_user_id" uuid,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commercial_followups_target_chk" CHECK (num_nonnulls("commercial_followups"."enquiry_id", "commercial_followups"."rfq_id") = 1),
	CONSTRAINT "commercial_followups_completion_chk" CHECK ((("commercial_followups"."status" = 'COMPLETED' AND "commercial_followups"."completed_at" IS NOT NULL) OR ("commercial_followups"."status" <> 'COMPLETED' AND "commercial_followups"."completed_at" IS NULL AND "commercial_followups"."completed_by_user_id" IS NULL)))
);
--> statement-breakpoint
CREATE TABLE "enquiries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"enquiry_number" varchar(64) NOT NULL,
	"customer_id" uuid NOT NULL,
	"contact_id" uuid,
	"subject" varchar(255) NOT NULL,
	"description" text,
	"source" "enquiry_source" DEFAULT 'DIRECT' NOT NULL,
	"priority" "enquiry_priority" DEFAULT 'MEDIUM' NOT NULL,
	"status" "enquiry_status" DEFAULT 'NEW' NOT NULL,
	"assigned_to_user_id" uuid,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"target_quote_date" timestamp with time zone,
	"closure_reason" text,
	"closed_at" timestamp with time zone,
	"closed_by_user_id" uuid,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquiries_enquiry_number_uq" UNIQUE("enquiry_number"),
	CONSTRAINT "enquiries_id_customer_uq" UNIQUE("id","customer_id"),
	CONSTRAINT "enquiries_closure_consistency_chk" CHECK ((("enquiries"."status" IN ('WON', 'LOST', 'CLOSED', 'CANCELLED') AND "enquiries"."closed_at" IS NOT NULL) OR ("enquiries"."status" NOT IN ('WON', 'LOST', 'CLOSED', 'CANCELLED') AND "enquiries"."closed_at" IS NULL AND "enquiries"."closed_by_user_id" IS NULL)))
);
--> statement-breakpoint
CREATE TABLE "rfq_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rfq_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"customer_part_number" varchar(120) NOT NULL,
	"part_name" varchar(200) NOT NULL,
	"description" text,
	"material_spec" varchar(200),
	"quantity" numeric(14, 3) NOT NULL,
	"uom" varchar(30) DEFAULT 'NOS' NOT NULL,
	"target_price" numeric(14, 4),
	"tooling_type" varchar(120),
	"technical_notes" text,
	"status" "rfq_item_status" DEFAULT 'PENDING_REVIEW' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rfq_items_rfq_line_uq" UNIQUE("rfq_id","line_number"),
	CONSTRAINT "rfq_items_line_number_chk" CHECK ("rfq_items"."line_number" >= 1),
	CONSTRAINT "rfq_items_quantity_pos_chk" CHECK ("rfq_items"."quantity" > 0),
	CONSTRAINT "rfq_items_target_price_chk" CHECK ("rfq_items"."target_price" IS NULL OR "rfq_items"."target_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "rfqs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rfq_number" varchar(64) NOT NULL,
	"customer_rfq_ref" varchar(120),
	"customer_id" uuid NOT NULL,
	"enquiry_id" uuid,
	"contact_id" uuid,
	"rfq_date" timestamp with time zone DEFAULT now() NOT NULL,
	"submission_deadline" timestamp with time zone,
	"status" "rfq_status" DEFAULT 'DRAFT' NOT NULL,
	"assigned_to_user_id" uuid,
	"commercial_terms" text,
	"delivery_expectations" text,
	"currency" varchar(10) DEFAULT 'INR' NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rfqs_rfq_number_uq" UNIQUE("rfq_number"),
	CONSTRAINT "rfqs_deadline_after_date_chk" CHECK ("rfqs"."submission_deadline" IS NULL OR "rfqs"."submission_deadline" >= "rfqs"."rfq_date")
);
--> statement-breakpoint
CREATE TABLE "commercial_document_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"customer_id" uuid,
	"enquiry_id" uuid,
	"rfq_id" uuid,
	"rfq_item_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commercial_document_links_single_owner_chk" CHECK (num_nonnulls("commercial_document_links"."customer_id", "commercial_document_links"."enquiry_id", "commercial_document_links"."rfq_id", "commercial_document_links"."rfq_item_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"original_filename" varchar(255) NOT NULL,
	"storage_key" varchar(500) NOT NULL,
	"mime_type" varchar(127) NOT NULL,
	"file_size_bytes" bigint NOT NULL,
	"sha256_checksum" varchar(64) NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "documents_storage_key_uq" UNIQUE("storage_key"),
	CONSTRAINT "documents_file_size_pos_chk" CHECK ("documents"."file_size_bytes" > 0),
	CONSTRAINT "documents_sha256_hex_chk" CHECK ("documents"."sha256_checksum" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "customer_contacts" ADD CONSTRAINT "customer_contacts_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "customer_contacts" ADD CONSTRAINT "customer_contacts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "customer_contacts" ADD CONSTRAINT "customer_contacts_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "commercial_activities" ADD CONSTRAINT "commercial_activities_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "commercial_activities" ADD CONSTRAINT "commercial_activities_rfq_id_rfqs_id_fk" FOREIGN KEY ("rfq_id") REFERENCES "public"."rfqs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "commercial_activities" ADD CONSTRAINT "commercial_activities_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "commercial_followups" ADD CONSTRAINT "commercial_followups_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "commercial_followups" ADD CONSTRAINT "commercial_followups_rfq_id_rfqs_id_fk" FOREIGN KEY ("rfq_id") REFERENCES "public"."rfqs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "commercial_followups" ADD CONSTRAINT "commercial_followups_assigned_to_user_id_users_id_fk" FOREIGN KEY ("assigned_to_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "commercial_followups" ADD CONSTRAINT "commercial_followups_completed_by_user_id_users_id_fk" FOREIGN KEY ("completed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "commercial_followups" ADD CONSTRAINT "commercial_followups_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_assigned_to_user_id_users_id_fk" FOREIGN KEY ("assigned_to_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_closed_by_user_id_users_id_fk" FOREIGN KEY ("closed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_contact_customer_fk" FOREIGN KEY ("contact_id","customer_id") REFERENCES "public"."customer_contacts"("id","customer_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "rfq_items" ADD CONSTRAINT "rfq_items_rfq_id_rfqs_id_fk" FOREIGN KEY ("rfq_id") REFERENCES "public"."rfqs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_assigned_to_user_id_users_id_fk" FOREIGN KEY ("assigned_to_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_enquiry_customer_fk" FOREIGN KEY ("enquiry_id","customer_id") REFERENCES "public"."enquiries"("id","customer_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "rfqs" ADD CONSTRAINT "rfqs_contact_customer_fk" FOREIGN KEY ("contact_id","customer_id") REFERENCES "public"."customer_contacts"("id","customer_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "commercial_document_links" ADD CONSTRAINT "commercial_document_links_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "commercial_document_links" ADD CONSTRAINT "commercial_document_links_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "commercial_document_links" ADD CONSTRAINT "commercial_document_links_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "commercial_document_links" ADD CONSTRAINT "commercial_document_links_rfq_id_rfqs_id_fk" FOREIGN KEY ("rfq_id") REFERENCES "public"."rfqs"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "commercial_document_links" ADD CONSTRAINT "commercial_document_links_rfq_item_id_rfq_items_id_fk" FOREIGN KEY ("rfq_item_id") REFERENCES "public"."rfq_items"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "commercial_document_links" ADD CONSTRAINT "commercial_document_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_contacts_primary_active_uq" ON "customer_contacts" USING btree ("customer_id") WHERE "customer_contacts"."is_primary" = true AND "customer_contacts"."is_active" = true;--> statement-breakpoint
CREATE INDEX "customer_contacts_customer_id_idx" ON "customer_contacts" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "customer_contacts_email_lower_idx" ON "customer_contacts" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "customer_contacts_is_active_idx" ON "customer_contacts" USING btree ("is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "customers_code_lower_uq" ON "customers" USING btree (lower("customer_code"));--> statement-breakpoint
CREATE INDEX "customers_name_idx" ON "customers" USING btree ("name");--> statement-breakpoint
CREATE INDEX "customers_type_idx" ON "customers" USING btree ("customer_type");--> statement-breakpoint
CREATE INDEX "customers_is_active_idx" ON "customers" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "customers_gstin_idx" ON "customers" USING btree ("gstin");--> statement-breakpoint
CREATE INDEX "commercial_activities_enquiry_idx" ON "commercial_activities" USING btree ("enquiry_id","occurred_at");--> statement-breakpoint
CREATE INDEX "commercial_activities_rfq_idx" ON "commercial_activities" USING btree ("rfq_id","occurred_at");--> statement-breakpoint
CREATE INDEX "commercial_activities_type_idx" ON "commercial_activities" USING btree ("activity_type");--> statement-breakpoint
CREATE INDEX "commercial_followups_assigned_status_due_idx" ON "commercial_followups" USING btree ("assigned_to_user_id","status","due_at");--> statement-breakpoint
CREATE INDEX "commercial_followups_status_due_idx" ON "commercial_followups" USING btree ("status","due_at");--> statement-breakpoint
CREATE INDEX "commercial_followups_enquiry_idx" ON "commercial_followups" USING btree ("enquiry_id");--> statement-breakpoint
CREATE INDEX "commercial_followups_rfq_idx" ON "commercial_followups" USING btree ("rfq_id");--> statement-breakpoint
CREATE INDEX "enquiries_customer_id_idx" ON "enquiries" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "enquiries_contact_id_idx" ON "enquiries" USING btree ("contact_id");--> statement-breakpoint
CREATE INDEX "enquiries_status_idx" ON "enquiries" USING btree ("status");--> statement-breakpoint
CREATE INDEX "enquiries_priority_idx" ON "enquiries" USING btree ("priority");--> statement-breakpoint
CREATE INDEX "enquiries_assigned_to_idx" ON "enquiries" USING btree ("assigned_to_user_id");--> statement-breakpoint
CREATE INDEX "enquiries_received_at_idx" ON "enquiries" USING btree ("received_at");--> statement-breakpoint
CREATE INDEX "enquiries_target_quote_date_idx" ON "enquiries" USING btree ("target_quote_date");--> statement-breakpoint
CREATE INDEX "rfq_items_rfq_id_idx" ON "rfq_items" USING btree ("rfq_id");--> statement-breakpoint
CREATE INDEX "rfq_items_part_number_idx" ON "rfq_items" USING btree ("customer_part_number");--> statement-breakpoint
CREATE INDEX "rfq_items_status_idx" ON "rfq_items" USING btree ("status");--> statement-breakpoint
CREATE INDEX "rfqs_customer_id_idx" ON "rfqs" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "rfqs_enquiry_id_idx" ON "rfqs" USING btree ("enquiry_id");--> statement-breakpoint
CREATE INDEX "rfqs_contact_id_idx" ON "rfqs" USING btree ("contact_id");--> statement-breakpoint
CREATE INDEX "rfqs_status_idx" ON "rfqs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "rfqs_assigned_to_idx" ON "rfqs" USING btree ("assigned_to_user_id");--> statement-breakpoint
CREATE INDEX "rfqs_deadline_idx" ON "rfqs" USING btree ("submission_deadline");--> statement-breakpoint
CREATE INDEX "rfqs_customer_ref_idx" ON "rfqs" USING btree ("customer_rfq_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "commercial_doc_links_doc_customer_uq" ON "commercial_document_links" USING btree ("document_id","customer_id") WHERE "commercial_document_links"."customer_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "commercial_doc_links_doc_enquiry_uq" ON "commercial_document_links" USING btree ("document_id","enquiry_id") WHERE "commercial_document_links"."enquiry_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "commercial_doc_links_doc_rfq_uq" ON "commercial_document_links" USING btree ("document_id","rfq_id") WHERE "commercial_document_links"."rfq_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "commercial_doc_links_doc_rfq_item_uq" ON "commercial_document_links" USING btree ("document_id","rfq_item_id") WHERE "commercial_document_links"."rfq_item_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "commercial_doc_links_document_idx" ON "commercial_document_links" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "commercial_doc_links_customer_idx" ON "commercial_document_links" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "commercial_doc_links_enquiry_idx" ON "commercial_document_links" USING btree ("enquiry_id");--> statement-breakpoint
CREATE INDEX "commercial_doc_links_rfq_idx" ON "commercial_document_links" USING btree ("rfq_id");--> statement-breakpoint
CREATE INDEX "commercial_doc_links_rfq_item_idx" ON "commercial_document_links" USING btree ("rfq_item_id");--> statement-breakpoint
CREATE INDEX "documents_uploaded_by_idx" ON "documents" USING btree ("uploaded_by");--> statement-breakpoint
CREATE INDEX "documents_sha256_idx" ON "documents" USING btree ("sha256_checksum");--> statement-breakpoint
CREATE INDEX "documents_is_active_idx" ON "documents" USING btree ("is_active");