CREATE TYPE "public"."machine_operational_status" AS ENUM('RUNNING', 'IDLE', 'MAINTENANCE', 'BREAKDOWN', 'RETIRED');--> statement-breakpoint
CREATE TABLE "machine_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(64) NOT NULL,
	"name" varchar(120) NOT NULL,
	"description" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_system" boolean DEFAULT true NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "machine_categories_code_uq" UNIQUE("code"),
	CONSTRAINT "machine_categories_code_upper_chk" CHECK ("machine_categories"."code" = upper(btrim("machine_categories"."code"))),
	CONSTRAINT "machine_categories_name_nonempty_chk" CHECK (length(btrim("machine_categories"."name")) >= 2)
);
--> statement-breakpoint
CREATE TABLE "machine_status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"machine_id" uuid NOT NULL,
	"from_status" "machine_operational_status",
	"to_status" "machine_operational_status" NOT NULL,
	"reason" text,
	"changed_by" uuid,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "machine_status_history_diff_chk" CHECK ("machine_status_history"."from_status" IS NULL OR "machine_status_history"."from_status" <> "machine_status_history"."to_status")
);
--> statement-breakpoint
CREATE TABLE "machines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"machine_code" varchar(64) NOT NULL,
	"machine_name" varchar(200) NOT NULL,
	"category_id" uuid NOT NULL,
	"manufacturer" varchar(150),
	"model" varchar(150),
	"serial_number" varchar(120),
	"asset_tag" varchar(80),
	"commissioning_date" date,
	"location_description" varchar(200),
	"specifications_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" "machine_operational_status" DEFAULT 'IDLE' NOT NULL,
	"status_reason" text,
	"status_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status_updated_by" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	"deactivated_at" timestamp with time zone,
	"deactivated_by" uuid,
	"deactivation_reason" text,
	"notes" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "machines_code_nonempty_chk" CHECK (length(btrim("machines"."machine_code")) >= 1),
	CONSTRAINT "machines_name_nonempty_chk" CHECK (length(btrim("machines"."machine_name")) >= 2),
	CONSTRAINT "machines_retired_inactive_chk" CHECK ("machines"."status" <> 'RETIRED' OR "machines"."is_active" = false),
	CONSTRAINT "machines_deactivated_meta_chk" CHECK (("machines"."is_active" = true AND "machines"."deactivated_at" IS NULL) OR ("machines"."is_active" = false AND "machines"."deactivated_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "machine_status_history" ADD CONSTRAINT "machine_status_history_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machine_status_history" ADD CONSTRAINT "machine_status_history_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machines" ADD CONSTRAINT "machines_category_id_machine_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."machine_categories"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machines" ADD CONSTRAINT "machines_status_updated_by_users_id_fk" FOREIGN KEY ("status_updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machines" ADD CONSTRAINT "machines_deactivated_by_users_id_fk" FOREIGN KEY ("deactivated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machines" ADD CONSTRAINT "machines_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "machines" ADD CONSTRAINT "machines_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "machine_categories_name_lower_uq" ON "machine_categories" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "machine_categories_sort_order_idx" ON "machine_categories" USING btree ("sort_order");--> statement-breakpoint
CREATE INDEX "machine_categories_is_active_idx" ON "machine_categories" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "machine_status_history_machine_changed_idx" ON "machine_status_history" USING btree ("machine_id","changed_at");--> statement-breakpoint
CREATE INDEX "machine_status_history_to_status_idx" ON "machine_status_history" USING btree ("to_status");--> statement-breakpoint
CREATE UNIQUE INDEX "machines_code_lower_uq" ON "machines" USING btree (lower("machine_code"));--> statement-breakpoint
CREATE UNIQUE INDEX "machines_serial_lower_uq" ON "machines" USING btree (lower("serial_number")) WHERE "machines"."serial_number" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "machines_asset_tag_lower_uq" ON "machines" USING btree (lower("asset_tag")) WHERE "machines"."asset_tag" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "machines_category_id_idx" ON "machines" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "machines_status_idx" ON "machines" USING btree ("status");--> statement-breakpoint
CREATE INDEX "machines_is_active_idx" ON "machines" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "machines_name_idx" ON "machines" USING btree ("machine_name");--> statement-breakpoint
INSERT INTO "public"."machine_categories" ("code", "name", "sort_order", "is_system", "is_active") VALUES
  ('CNC_TURNING', 'CNC Turning', 1, true, true),
  ('CNC_MILLING', 'CNC Milling', 2, true, true),
  ('LASER_BANDSAW', 'Laser & Bandsaw', 3, true, true),
  ('INJECTION_MOULDING', 'Injection Moulding', 4, true, true),
  ('CENTRELESS_GRINDING', 'Centreless Grinding', 5, true, true),
  ('CNC_PRESS_BRAKE', 'CNC Press Brake', 6, true, true),
  ('SPARK_EROSION_EDM', 'Spark Erosion EDM', 7, true, true),
  ('CONVENTIONAL_MACHINES', 'Conventional Machines', 8, true, true)
ON CONFLICT ("code") DO NOTHING;