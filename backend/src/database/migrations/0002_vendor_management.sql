CREATE TYPE "public"."msme_category" AS ENUM('MICRO', 'SMALL', 'MEDIUM');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('NEFT', 'RTGS', 'IMPS', 'CHEQUE', 'UPI', 'WIRE', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."vendor_address_type" AS ENUM('REGISTERED', 'BILLING', 'OFFICE', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."vendor_status" AS ENUM('ACTIVE', 'INACTIVE');--> statement-breakpoint
CREATE TYPE "public"."vendor_type" AS ENUM('MANUFACTURER', 'DISTRIBUTOR', 'SERVICE_PROVIDER', 'JOB_WORK', 'TRADER', 'OTHER');--> statement-breakpoint
CREATE TABLE "stored_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"module" varchar(64) NOT NULL,
	"entity_type" varchar(64) NOT NULL,
	"entity_id" varchar(120) NOT NULL,
	"document_category" varchar(80) NOT NULL,
	"original_file_name" varchar(255) NOT NULL,
	"stored_file_name" varchar(255) NOT NULL,
	"storage_relative_path" varchar(500) NOT NULL,
	"mime_type" varchar(120) NOT NULL,
	"size_bytes" integer NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"uploaded_by" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(64) NOT NULL,
	"name" varchar(120) NOT NULL,
	"description" text,
	"is_system" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendor_categories_code_uq" UNIQUE("code"),
	CONSTRAINT "vendor_categories_code_upper_chk" CHECK ("vendor_categories"."code" = upper(btrim("vendor_categories"."code")))
);
--> statement-breakpoint
CREATE TABLE "vendors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_code" varchar(50) NOT NULL,
	"legal_name" varchar(255) NOT NULL,
	"display_name" varchar(255) NOT NULL,
	"category_id" uuid NOT NULL,
	"vendor_type" "vendor_type" DEFAULT 'MANUFACTURER' NOT NULL,
	"description" text,
	"website" varchar(255),
	"registration_date" timestamp with time zone,
	"status" "vendor_status" DEFAULT 'ACTIVE' NOT NULL,
	"status_reason" text,
	"remarks" text,
	"gstin" varchar(15),
	"pan" varchar(10),
	"cin" varchar(21),
	"msme_number" varchar(40),
	"msme_category" "msme_category",
	"other_registrations" text,
	"default_currency" varchar(10) DEFAULT 'INR' NOT NULL,
	"payment_terms" varchar(120),
	"credit_period_days" integer DEFAULT 0 NOT NULL,
	"preferred_payment_method" "payment_method",
	"tax_info" text,
	"tds_applicable" boolean DEFAULT false NOT NULL,
	"commercial_remarks" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendors_credit_period_chk" CHECK ("vendors"."credit_period_days" >= 0)
);
--> statement-breakpoint
CREATE TABLE "vendor_contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"name" varchar(150) NOT NULL,
	"designation" varchar(120),
	"department" varchar(120),
	"email" varchar(255),
	"mobile" varchar(30),
	"alternate_phone" varchar(30),
	"is_primary" boolean DEFAULT false NOT NULL,
	"remarks" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_addresses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"address_type" "vendor_address_type" DEFAULT 'REGISTERED' NOT NULL,
	"address_line1" varchar(255) NOT NULL,
	"address_line2" varchar(255),
	"country" varchar(100) DEFAULT 'India' NOT NULL,
	"state" varchar(100) NOT NULL,
	"city" varchar(100) NOT NULL,
	"district" varchar(100),
	"pin_code" varchar(20) NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vendor_bank_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_id" uuid NOT NULL,
	"bank_name" varchar(150) NOT NULL,
	"branch_name" varchar(150),
	"account_holder_name" varchar(150) NOT NULL,
	"account_number" varchar(64) NOT NULL,
	"ifsc_code" varchar(20) NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stored_documents" ADD CONSTRAINT "stored_documents_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_category_id_vendor_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."vendor_categories"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "vendor_contacts" ADD CONSTRAINT "vendor_contacts_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "vendor_addresses" ADD CONSTRAINT "vendor_addresses_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "vendor_bank_accounts" ADD CONSTRAINT "vendor_bank_accounts_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "stored_documents_entity_idx" ON "stored_documents" USING btree ("module","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "stored_documents_uploaded_by_idx" ON "stored_documents" USING btree ("uploaded_by");--> statement-breakpoint
CREATE INDEX "stored_documents_is_active_idx" ON "stored_documents" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "vendor_categories_is_active_idx" ON "vendor_categories" USING btree ("is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "vendors_code_lower_uq" ON "vendors" USING btree (lower("vendor_code"));--> statement-breakpoint
CREATE UNIQUE INDEX "vendors_gstin_lower_uq" ON "vendors" USING btree (lower("gstin")) WHERE "vendors"."gstin" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "vendors_pan_lower_uq" ON "vendors" USING btree (lower("pan")) WHERE "vendors"."pan" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "vendors_category_id_idx" ON "vendors" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "vendors_status_idx" ON "vendors" USING btree ("status");--> statement-breakpoint
CREATE INDEX "vendors_display_name_idx" ON "vendors" USING btree ("display_name");--> statement-breakpoint
CREATE INDEX "vendor_contacts_vendor_id_idx" ON "vendor_contacts" USING btree ("vendor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vendor_contacts_one_primary_uq" ON "vendor_contacts" USING btree ("vendor_id") WHERE "vendor_contacts"."is_primary" = true;--> statement-breakpoint
CREATE INDEX "vendor_addresses_vendor_id_idx" ON "vendor_addresses" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "vendor_addresses_city_state_idx" ON "vendor_addresses" USING btree ("city","state");--> statement-breakpoint
CREATE UNIQUE INDEX "vendor_addresses_one_default_per_type_uq" ON "vendor_addresses" USING btree ("vendor_id","address_type") WHERE "vendor_addresses"."is_default" = true;--> statement-breakpoint
CREATE INDEX "vendor_bank_accounts_vendor_id_idx" ON "vendor_bank_accounts" USING btree ("vendor_id");
