CREATE TYPE "public"."shift_category" AS ENUM('GENERAL', 'MORNING', 'EVENING', 'CUSTOM');--> statement-breakpoint
CREATE TYPE "public"."shift_production_date_anchor" AS ENUM('SHIFT_START_DATE');--> statement-breakpoint
CREATE TYPE "public"."shift_revision_status" AS ENUM('ACTIVE', 'SUPERSEDED');--> statement-breakpoint
CREATE TABLE "shift_break_intervals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shift_revision_id" uuid NOT NULL,
	"break_name" varchar(100) NOT NULL,
	"start_time" time NOT NULL,
	"end_time" time NOT NULL,
	"start_offset_minutes" integer NOT NULL,
	"end_offset_minutes" integer NOT NULL,
	"duration_minutes" integer NOT NULL,
	"is_paid" boolean DEFAULT false NOT NULL,
	"display_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shift_breaks_name_nonempty_chk" CHECK (length(btrim("shift_break_intervals"."break_name")) >= 1),
	CONSTRAINT "shift_breaks_start_ne_end_chk" CHECK ("shift_break_intervals"."start_time" <> "shift_break_intervals"."end_time"),
	CONSTRAINT "shift_breaks_order_pos_chk" CHECK ("shift_break_intervals"."display_order" >= 1),
	CONSTRAINT "shift_breaks_offset_range_chk" CHECK ("shift_break_intervals"."start_offset_minutes" >= 0 AND "shift_break_intervals"."end_offset_minutes" > "shift_break_intervals"."start_offset_minutes" AND "shift_break_intervals"."end_offset_minutes" < 1440),
	CONSTRAINT "shift_breaks_duration_match_chk" CHECK ("shift_break_intervals"."duration_minutes" > 0 AND "shift_break_intervals"."duration_minutes" = ("shift_break_intervals"."end_offset_minutes" - "shift_break_intervals"."start_offset_minutes"))
);
--> statement-breakpoint
CREATE TABLE "shift_definition_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shift_definition_id" uuid NOT NULL,
	"revision_number" integer NOT NULL,
	"status" "shift_revision_status" DEFAULT 'ACTIVE' NOT NULL,
	"start_time" time NOT NULL,
	"end_time" time NOT NULL,
	"is_overnight" boolean NOT NULL,
	"timezone" varchar(80) NOT NULL,
	"production_date_anchor" "shift_production_date_anchor" DEFAULT 'SHIFT_START_DATE' NOT NULL,
	"gross_duration_minutes" integer NOT NULL,
	"paid_break_minutes" integer DEFAULT 0 NOT NULL,
	"unpaid_break_minutes" integer DEFAULT 0 NOT NULL,
	"net_working_minutes" integer NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"change_reason" text,
	"superseded_at" timestamp with time zone,
	"superseded_by" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shift_def_revs_id_shift_uq" UNIQUE("id","shift_definition_id"),
	CONSTRAINT "shift_def_revs_rev_pos_chk" CHECK ("shift_definition_revisions"."revision_number" >= 1),
	CONSTRAINT "shift_def_revs_start_ne_end_chk" CHECK ("shift_definition_revisions"."start_time" <> "shift_definition_revisions"."end_time"),
	CONSTRAINT "shift_def_revs_overnight_consistent_chk" CHECK (("shift_definition_revisions"."end_time" > "shift_definition_revisions"."start_time" AND "shift_definition_revisions"."is_overnight" = false) OR ("shift_definition_revisions"."end_time" < "shift_definition_revisions"."start_time" AND "shift_definition_revisions"."is_overnight" = true)),
	CONSTRAINT "shift_def_revs_tz_nonempty_chk" CHECK (length(btrim("shift_definition_revisions"."timezone")) >= 2),
	CONSTRAINT "shift_def_revs_gross_range_chk" CHECK ("shift_definition_revisions"."gross_duration_minutes" > 0 AND "shift_definition_revisions"."gross_duration_minutes" < 1440),
	CONSTRAINT "shift_def_revs_breaks_nonneg_chk" CHECK ("shift_definition_revisions"."paid_break_minutes" >= 0 AND "shift_definition_revisions"."unpaid_break_minutes" >= 0),
	CONSTRAINT "shift_def_revs_net_pos_chk" CHECK ("shift_definition_revisions"."net_working_minutes" > 0 AND "shift_definition_revisions"."net_working_minutes" = ("shift_definition_revisions"."gross_duration_minutes" - "shift_definition_revisions"."unpaid_break_minutes")),
	CONSTRAINT "shift_def_revs_total_breaks_lt_gross_chk" CHECK (("shift_definition_revisions"."paid_break_minutes" + "shift_definition_revisions"."unpaid_break_minutes") < "shift_definition_revisions"."gross_duration_minutes"),
	CONSTRAINT "shift_def_revs_effective_range_chk" CHECK ("shift_definition_revisions"."effective_to" IS NULL OR "shift_definition_revisions"."effective_to" >= "shift_definition_revisions"."effective_from"),
	CONSTRAINT "shift_def_revs_superseded_meta_chk" CHECK (("shift_definition_revisions"."status" = 'ACTIVE' AND "shift_definition_revisions"."superseded_at" IS NULL) OR ("shift_definition_revisions"."status" = 'SUPERSEDED' AND "shift_definition_revisions"."superseded_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "shift_definitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shift_code" varchar(32) NOT NULL,
	"shift_name" varchar(120) NOT NULL,
	"category" "shift_category" NOT NULL,
	"description" text,
	"current_revision_id" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	"deactivated_at" timestamp with time zone,
	"deactivated_by" uuid,
	"deactivation_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shift_definitions_code_nonempty_chk" CHECK (length(btrim("shift_definitions"."shift_code")) >= 2),
	CONSTRAINT "shift_definitions_code_upper_chk" CHECK ("shift_definitions"."shift_code" = upper(btrim("shift_definitions"."shift_code"))),
	CONSTRAINT "shift_definitions_name_nonempty_chk" CHECK (length(btrim("shift_definitions"."shift_name")) >= 2),
	CONSTRAINT "shift_definitions_deactivated_meta_chk" CHECK (("shift_definitions"."is_active" = true AND "shift_definitions"."deactivated_at" IS NULL) OR ("shift_definitions"."is_active" = false AND "shift_definitions"."deactivated_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "shift_break_intervals" ADD CONSTRAINT "shift_break_intervals_shift_revision_id_shift_definition_revisions_id_fk" FOREIGN KEY ("shift_revision_id") REFERENCES "public"."shift_definition_revisions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_definition_revisions" ADD CONSTRAINT "shift_definition_revisions_shift_definition_id_shift_definitions_id_fk" FOREIGN KEY ("shift_definition_id") REFERENCES "public"."shift_definitions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_definition_revisions" ADD CONSTRAINT "shift_definition_revisions_superseded_by_users_id_fk" FOREIGN KEY ("superseded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_definition_revisions" ADD CONSTRAINT "shift_definition_revisions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_definitions" ADD CONSTRAINT "shift_definitions_current_revision_id_shift_definition_revisions_id_fk" FOREIGN KEY ("current_revision_id") REFERENCES "public"."shift_definition_revisions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_definitions" ADD CONSTRAINT "shift_definitions_deactivated_by_users_id_fk" FOREIGN KEY ("deactivated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_definitions" ADD CONSTRAINT "shift_definitions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_definitions" ADD CONSTRAINT "shift_definitions_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "shift_definitions" ADD CONSTRAINT "shift_definitions_current_revision_fk" FOREIGN KEY ("current_revision_id","id") REFERENCES "public"."shift_definition_revisions"("id","shift_definition_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "shift_breaks_rev_order_uq" ON "shift_break_intervals" USING btree ("shift_revision_id","display_order");--> statement-breakpoint
CREATE UNIQUE INDEX "shift_breaks_rev_name_lower_uq" ON "shift_break_intervals" USING btree ("shift_revision_id",lower("break_name"));--> statement-breakpoint
CREATE INDEX "shift_breaks_revision_idx" ON "shift_break_intervals" USING btree ("shift_revision_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shift_def_revs_shift_rev_uq" ON "shift_definition_revisions" USING btree ("shift_definition_id","revision_number");--> statement-breakpoint
CREATE UNIQUE INDEX "shift_def_revs_one_active_uq" ON "shift_definition_revisions" USING btree ("shift_definition_id") WHERE "shift_definition_revisions"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "shift_def_revs_shift_status_idx" ON "shift_definition_revisions" USING btree ("shift_definition_id","status");--> statement-breakpoint
CREATE INDEX "shift_def_revs_effective_idx" ON "shift_definition_revisions" USING btree ("effective_from","effective_to");--> statement-breakpoint
CREATE UNIQUE INDEX "shift_definitions_code_lower_uq" ON "shift_definitions" USING btree (lower("shift_code"));--> statement-breakpoint
CREATE INDEX "shift_definitions_category_idx" ON "shift_definitions" USING btree ("category");--> statement-breakpoint
CREATE INDEX "shift_definitions_is_active_idx" ON "shift_definitions" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "shift_definitions_current_revision_idx" ON "shift_definitions" USING btree ("current_revision_id");