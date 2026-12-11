CREATE TYPE "public"."document_reset_cycle" AS ENUM('FINANCIAL_YEAR', 'CALENDAR_YEAR', 'NONE');--> statement-breakpoint
CREATE TYPE "public"."employment_status" AS ENUM('ACTIVE', 'INACTIVE', 'ON_LEAVE', 'TERMINATED');--> statement-breakpoint
CREATE TYPE "public"."notification_category" AS ENUM('ADMIN', 'SECURITY', 'SYSTEM');--> statement-breakpoint
CREATE TYPE "public"."setting_category" AS ENUM('ORGANIZATION', 'OPERATIONAL', 'SECURITY', 'FINANCIAL');--> statement-breakpoint
ALTER TABLE "employee_profiles" ADD COLUMN "department" varchar(120);--> statement-breakpoint
ALTER TABLE "employee_profiles" ADD COLUMN "email" varchar(255);--> statement-breakpoint
ALTER TABLE "employee_profiles" ADD COLUMN "employment_status" "employment_status" DEFAULT 'ACTIVE' NOT NULL;--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(200) NOT NULL,
	"legal_name" varchar(255) NOT NULL,
	"code" varchar(50) NOT NULL,
	"gstin" varchar(30),
	"registered_address" text,
	"country" varchar(100) DEFAULT 'India' NOT NULL,
	"state" varchar(100),
	"city" varchar(100),
	"contact_email" varchar(255),
	"contact_number" varchar(40),
	"website" varchar(255),
	"default_currency" varchar(10) DEFAULT 'INR' NOT NULL,
	"timezone" varchar(80) DEFAULT 'Asia/Kolkata' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_code_uq" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "organization_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category" "setting_category" NOT NULL,
	"key" varchar(120) NOT NULL,
	"value" jsonb NOT NULL,
	"description" text,
	"is_public" boolean DEFAULT false NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_settings_key_uq" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "document_sequences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_type" varchar(64) NOT NULL,
	"prefix" varchar(20) NOT NULL,
	"padding" integer DEFAULT 6 NOT NULL,
	"reset_cycle" "document_reset_cycle" DEFAULT 'CALENDAR_YEAR' NOT NULL,
	"current_period" varchar(16) NOT NULL,
	"next_number" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_sequences_document_type_uq" UNIQUE("document_type"),
	CONSTRAINT "document_sequences_padding_chk" CHECK ("document_sequences"."padding" >= 1 AND "document_sequences"."padding" <= 12),
	CONSTRAINT "document_sequences_next_number_chk" CHECK ("document_sequences"."next_number" >= 1)
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid,
	"action" varchar(80) NOT NULL,
	"module" varchar(64) NOT NULL,
	"entity_type" varchar(80) NOT NULL,
	"entity_id" varchar(120),
	"previous_values" jsonb,
	"updated_values" jsonb,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ip_address" varchar(64),
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient_user_id" uuid NOT NULL,
	"category" "notification_category" DEFAULT 'ADMIN' NOT NULL,
	"title" varchar(200) NOT NULL,
	"message" text NOT NULL,
	"entity_type" varchar(80),
	"entity_id" varchar(120),
	"is_read" boolean DEFAULT false NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organization_settings" ADD CONSTRAINT "organization_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_user_id_users_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "employee_profiles_department_idx" ON "employee_profiles" USING btree ("department");--> statement-breakpoint
CREATE INDEX "employee_profiles_employment_status_idx" ON "employee_profiles" USING btree ("employment_status");--> statement-breakpoint
CREATE INDEX "organizations_is_active_idx" ON "organizations" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "organization_settings_category_idx" ON "organization_settings" USING btree ("category");--> statement-breakpoint
CREATE INDEX "document_sequences_is_active_idx" ON "document_sequences" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_created_at_idx" ON "audit_logs" USING btree ("actor_user_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_module_created_at_idx" ON "audit_logs" USING btree ("module","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs" USING btree ("action","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_entity_idx" ON "audit_logs" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "notifications_recipient_read_created_idx" ON "notifications" USING btree ("recipient_user_id","is_read","created_at");--> statement-breakpoint
CREATE INDEX "notifications_recipient_created_idx" ON "notifications" USING btree ("recipient_user_id","created_at");
