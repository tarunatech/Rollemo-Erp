CREATE TYPE "public"."machine_maintenance_document_kind" AS ENUM('BREAKDOWN_PHOTO', 'CHECKLIST_EVIDENCE', 'REPAIR_REPORT', 'VERIFICATION_EVIDENCE');--> statement-breakpoint
CREATE TYPE "public"."machine_maintenance_order_status" AS ENUM('SCHEDULED', 'DUE', 'OVERDUE', 'REPORTED', 'ASSIGNED', 'IN_PROGRESS', 'WORK_COMPLETED', 'VERIFIED', 'RELEASED', 'CLOSED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."machine_maintenance_severity" AS ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');--> statement-breakpoint
CREATE TYPE "public"."machine_maintenance_type" AS ENUM('PREVENTIVE', 'CORRECTIVE');--> statement-breakpoint
CREATE TYPE "public"."machine_pm_anchor_mode" AS ENUM('FIXED_CALENDAR');--> statement-breakpoint
CREATE TYPE "public"."machine_pm_recurrence_unit" AS ENUM('DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'SEMI_ANNUAL', 'ANNUAL', 'CUSTOM_DAYS');--> statement-breakpoint
CREATE TABLE "machine_maintenance_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"maintenance_order_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"document_kind" "machine_maintenance_document_kind" NOT NULL,
	"remarks" varchar(500),
	"uploaded_by_user_id" uuid,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "machine_maint_docs_order_doc_uq" UNIQUE("maintenance_order_id","document_id")
);
--> statement-breakpoint
CREATE TABLE "machine_maintenance_order_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"maintenance_order_id" uuid NOT NULL,
	"event_type" varchar(64) NOT NULL,
	"from_status" "machine_maintenance_order_status",
	"to_status" "machine_maintenance_order_status" NOT NULL,
	"machine_status_from" "machine_operational_status",
	"machine_status_to" "machine_operational_status",
	"summary" text,
	"actor_user_id" uuid,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "machine_maintenance_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ticket_number" varchar(40) NOT NULL,
	"machine_id" uuid NOT NULL,
	"plan_id" uuid,
	"maintenance_type" "machine_maintenance_type" NOT NULL,
	"severity" "machine_maintenance_severity" DEFAULT 'MEDIUM' NOT NULL,
	"status" "machine_maintenance_order_status" NOT NULL,
	"occurrence_key" varchar(120),
	"nominal_scheduled_date" date,
	"due_date" date,
	"title" varchar(200) NOT NULL,
	"problem_description" text,
	"requires_verification" boolean DEFAULT true NOT NULL,
	"blocking_hold_active" boolean DEFAULT false NOT NULL,
	"reported_by_user_id" uuid,
	"reported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"assigned_employee_id" uuid,
	"assigned_by_user_id" uuid,
	"assigned_at" timestamp with time zone,
	"started_by_user_id" uuid,
	"started_at" timestamp with time zone,
	"diagnosis_summary" text,
	"work_notes" text,
	"checklist_execution_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"downtime_started_at" timestamp with time zone,
	"downtime_ended_at" timestamp with time zone,
	"downtime_minutes" integer,
	"completed_by_user_id" uuid,
	"completed_at" timestamp with time zone,
	"verification_notes" text,
	"verified_by_user_id" uuid,
	"verified_at" timestamp with time zone,
	"released_by_user_id" uuid,
	"released_at" timestamp with time zone,
	"release_notes" text,
	"closed_by_user_id" uuid,
	"closed_at" timestamp with time zone,
	"closure_notes" text,
	"cancelled_by_user_id" uuid,
	"cancelled_at" timestamp with time zone,
	"cancellation_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "machine_maint_orders_ticket_number_uq" UNIQUE("ticket_number"),
	CONSTRAINT "machine_maint_orders_corrective_verify_chk" CHECK ("machine_maintenance_orders"."maintenance_type" <> 'CORRECTIVE' OR "machine_maintenance_orders"."requires_verification" = true),
	CONSTRAINT "machine_maint_orders_pm_fields_chk" CHECK ("machine_maintenance_orders"."maintenance_type" <> 'PREVENTIVE' OR ("machine_maintenance_orders"."plan_id" IS NOT NULL AND "machine_maintenance_orders"."nominal_scheduled_date" IS NOT NULL AND "machine_maintenance_orders"."occurrence_key" IS NOT NULL)),
	CONSTRAINT "machine_maint_orders_downtime_range_chk" CHECK ("machine_maintenance_orders"."downtime_ended_at" IS NULL OR "machine_maintenance_orders"."downtime_started_at" IS NULL OR "machine_maintenance_orders"."downtime_ended_at" >= "machine_maintenance_orders"."downtime_started_at"),
	CONSTRAINT "machine_maint_orders_downtime_mins_chk" CHECK ("machine_maintenance_orders"."downtime_minutes" IS NULL OR "machine_maintenance_orders"."downtime_minutes" >= 0),
	CONSTRAINT "machine_maint_orders_terminal_hold_chk" CHECK ("machine_maintenance_orders"."status" NOT IN ('RELEASED', 'CLOSED', 'CANCELLED') OR "machine_maintenance_orders"."blocking_hold_active" = false),
	CONSTRAINT "machine_maint_orders_self_verify_chk" CHECK ("machine_maintenance_orders"."verified_by_user_id" IS NULL OR "machine_maintenance_orders"."completed_by_user_id" IS NULL OR "machine_maintenance_orders"."verified_by_user_id" <> "machine_maintenance_orders"."completed_by_user_id"),
	CONSTRAINT "machine_maint_orders_self_release_chk" CHECK ("machine_maintenance_orders"."released_by_user_id" IS NULL OR "machine_maintenance_orders"."completed_by_user_id" IS NULL OR "machine_maintenance_orders"."released_by_user_id" <> "machine_maintenance_orders"."completed_by_user_id"),
	CONSTRAINT "machine_maint_orders_completed_actor_chk" CHECK ("machine_maintenance_orders"."status" NOT IN ('WORK_COMPLETED', 'VERIFIED', 'RELEASED', 'CLOSED') OR ("machine_maintenance_orders"."completed_by_user_id" IS NOT NULL AND "machine_maintenance_orders"."completed_at" IS NOT NULL)),
	CONSTRAINT "machine_maint_orders_verified_actor_chk" CHECK ("machine_maintenance_orders"."requires_verification" = false OR "machine_maintenance_orders"."status" NOT IN ('VERIFIED', 'RELEASED', 'CLOSED') OR ("machine_maintenance_orders"."verified_by_user_id" IS NOT NULL AND "machine_maintenance_orders"."verified_at" IS NOT NULL)),
	CONSTRAINT "machine_maint_orders_released_actor_chk" CHECK ("machine_maintenance_orders"."status" NOT IN ('RELEASED', 'CLOSED') OR ("machine_maintenance_orders"."released_by_user_id" IS NOT NULL AND "machine_maintenance_orders"."released_at" IS NOT NULL)),
	CONSTRAINT "machine_maint_orders_closed_actor_chk" CHECK ("machine_maintenance_orders"."status" <> 'CLOSED' OR ("machine_maintenance_orders"."closed_by_user_id" IS NOT NULL AND "machine_maintenance_orders"."closed_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "machine_maintenance_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"machine_id" uuid NOT NULL,
	"plan_code" varchar(64) NOT NULL,
	"plan_name" varchar(200) NOT NULL,
	"maintenance_category" varchar(80) NOT NULL,
	"description" text,
	"recurrence_unit" "machine_pm_recurrence_unit" NOT NULL,
	"interval_value" integer DEFAULT 1 NOT NULL,
	"recurrence_anchor_mode" "machine_pm_anchor_mode" DEFAULT 'FIXED_CALENDAR' NOT NULL,
	"anchor_date" date NOT NULL,
	"next_nominal_date" date NOT NULL,
	"next_due_date" date NOT NULL,
	"lead_time_days" integer DEFAULT 3 NOT NULL,
	"checklist_template_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"requires_verification" boolean DEFAULT true NOT NULL,
	"max_postponements_per_cycle" integer,
	"max_postponement_extension_days" integer,
	"is_active" boolean DEFAULT true NOT NULL,
	"deactivated_at" timestamp with time zone,
	"deactivated_by" uuid,
	"deactivation_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "machine_maint_plans_code_nonempty_chk" CHECK (length(btrim("machine_maintenance_plans"."plan_code")) >= 2),
	CONSTRAINT "machine_maint_plans_name_nonempty_chk" CHECK (length(btrim("machine_maintenance_plans"."plan_name")) >= 2),
	CONSTRAINT "machine_maint_plans_interval_pos_chk" CHECK ("machine_maintenance_plans"."interval_value" >= 1),
	CONSTRAINT "machine_maint_plans_lead_time_chk" CHECK ("machine_maintenance_plans"."lead_time_days" >= 0 AND "machine_maintenance_plans"."lead_time_days" <= 365),
	CONSTRAINT "machine_maint_plans_max_postpone_chk" CHECK ("machine_maintenance_plans"."max_postponements_per_cycle" IS NULL OR "machine_maintenance_plans"."max_postponements_per_cycle" >= 1),
	CONSTRAINT "machine_maint_plans_max_ext_days_chk" CHECK ("machine_maintenance_plans"."max_postponement_extension_days" IS NULL OR "machine_maintenance_plans"."max_postponement_extension_days" >= 1),
	CONSTRAINT "machine_maint_plans_deact_meta_chk" CHECK (("machine_maintenance_plans"."is_active" = true AND "machine_maintenance_plans"."deactivated_at" IS NULL) OR ("machine_maintenance_plans"."is_active" = false AND "machine_maintenance_plans"."deactivated_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "machine_pm_postponements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"maintenance_order_id" uuid,
	"nominal_scheduled_date" date NOT NULL,
	"occurrence_key" varchar(120),
	"previous_due_date" date NOT NULL,
	"revised_due_date" date NOT NULL,
	"reason" text NOT NULL,
	"requested_by_user_id" uuid NOT NULL,
	"approved_by_user_id" uuid NOT NULL,
	"approved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "machine_pm_postponements_revised_gt_prev_chk" CHECK ("machine_pm_postponements"."revised_due_date" > "machine_pm_postponements"."previous_due_date"),
	CONSTRAINT "machine_pm_postponements_reason_nonempty_chk" CHECK (length(btrim("machine_pm_postponements"."reason")) >= 3)
);
--> statement-breakpoint
ALTER TABLE "machine_maintenance_documents" ADD CONSTRAINT "machine_maintenance_documents_maintenance_order_id_machine_maintenance_orders_id_fk" FOREIGN KEY ("maintenance_order_id") REFERENCES "public"."machine_maintenance_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_documents" ADD CONSTRAINT "machine_maintenance_documents_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_documents" ADD CONSTRAINT "machine_maintenance_documents_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_order_events" ADD CONSTRAINT "machine_maintenance_order_events_maintenance_order_id_machine_maintenance_orders_id_fk" FOREIGN KEY ("maintenance_order_id") REFERENCES "public"."machine_maintenance_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_order_events" ADD CONSTRAINT "machine_maintenance_order_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_orders" ADD CONSTRAINT "machine_maintenance_orders_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_orders" ADD CONSTRAINT "machine_maintenance_orders_plan_id_machine_maintenance_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."machine_maintenance_plans"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_orders" ADD CONSTRAINT "machine_maintenance_orders_reported_by_user_id_users_id_fk" FOREIGN KEY ("reported_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_orders" ADD CONSTRAINT "machine_maintenance_orders_assigned_employee_id_employee_profiles_id_fk" FOREIGN KEY ("assigned_employee_id") REFERENCES "public"."employee_profiles"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_orders" ADD CONSTRAINT "machine_maintenance_orders_assigned_by_user_id_users_id_fk" FOREIGN KEY ("assigned_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_orders" ADD CONSTRAINT "machine_maintenance_orders_started_by_user_id_users_id_fk" FOREIGN KEY ("started_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_orders" ADD CONSTRAINT "machine_maintenance_orders_completed_by_user_id_users_id_fk" FOREIGN KEY ("completed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_orders" ADD CONSTRAINT "machine_maintenance_orders_verified_by_user_id_users_id_fk" FOREIGN KEY ("verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_orders" ADD CONSTRAINT "machine_maintenance_orders_released_by_user_id_users_id_fk" FOREIGN KEY ("released_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_orders" ADD CONSTRAINT "machine_maintenance_orders_closed_by_user_id_users_id_fk" FOREIGN KEY ("closed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_orders" ADD CONSTRAINT "machine_maintenance_orders_cancelled_by_user_id_users_id_fk" FOREIGN KEY ("cancelled_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_plans" ADD CONSTRAINT "machine_maintenance_plans_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_plans" ADD CONSTRAINT "machine_maintenance_plans_deactivated_by_users_id_fk" FOREIGN KEY ("deactivated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_plans" ADD CONSTRAINT "machine_maintenance_plans_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_maintenance_plans" ADD CONSTRAINT "machine_maintenance_plans_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_pm_postponements" ADD CONSTRAINT "machine_pm_postponements_plan_id_machine_maintenance_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."machine_maintenance_plans"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_pm_postponements" ADD CONSTRAINT "machine_pm_postponements_maintenance_order_id_machine_maintenance_orders_id_fk" FOREIGN KEY ("maintenance_order_id") REFERENCES "public"."machine_maintenance_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_pm_postponements" ADD CONSTRAINT "machine_pm_postponements_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_pm_postponements" ADD CONSTRAINT "machine_pm_postponements_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "machine_maint_docs_order_idx" ON "machine_maintenance_documents" USING btree ("maintenance_order_id");--> statement-breakpoint
CREATE INDEX "machine_maint_docs_doc_idx" ON "machine_maintenance_documents" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "machine_maint_events_order_occurred_idx" ON "machine_maintenance_order_events" USING btree ("maintenance_order_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "machine_maint_orders_active_occurrence_uq" ON "machine_maintenance_orders" USING btree ("plan_id","nominal_scheduled_date") WHERE "machine_maintenance_orders"."plan_id" IS NOT NULL AND "machine_maintenance_orders"."status" <> 'CANCELLED';--> statement-breakpoint
CREATE INDEX "machine_maint_orders_machine_hold_idx" ON "machine_maintenance_orders" USING btree ("machine_id","blocking_hold_active","status");--> statement-breakpoint
CREATE INDEX "machine_maint_orders_plan_due_idx" ON "machine_maintenance_orders" USING btree ("plan_id","nominal_scheduled_date");--> statement-breakpoint
CREATE INDEX "machine_maint_orders_assigned_emp_idx" ON "machine_maintenance_orders" USING btree ("assigned_employee_id");--> statement-breakpoint
CREATE INDEX "machine_maint_orders_due_date_idx" ON "machine_maintenance_orders" USING btree ("due_date");--> statement-breakpoint
CREATE INDEX "machine_maint_orders_type_status_idx" ON "machine_maintenance_orders" USING btree ("maintenance_type","status");--> statement-breakpoint
CREATE UNIQUE INDEX "machine_maint_plans_machine_code_lower_uq" ON "machine_maintenance_plans" USING btree ("machine_id",lower("plan_code"));--> statement-breakpoint
CREATE INDEX "machine_maint_plans_machine_idx" ON "machine_maintenance_plans" USING btree ("machine_id");--> statement-breakpoint
CREATE INDEX "machine_maint_plans_next_due_idx" ON "machine_maintenance_plans" USING btree ("next_due_date");--> statement-breakpoint
CREATE INDEX "machine_maint_plans_is_active_idx" ON "machine_maintenance_plans" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "machine_pm_postponements_plan_nominal_idx" ON "machine_pm_postponements" USING btree ("plan_id","nominal_scheduled_date");--> statement-breakpoint
CREATE INDEX "machine_pm_postponements_order_idx" ON "machine_pm_postponements" USING btree ("maintenance_order_id");