CREATE TYPE "public"."supplier_match_status" AS ENUM('VERIFIED', 'NEEDS_REVIEW');--> statement-breakpoint
CREATE TABLE "parts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"serial_number" varchar(40),
	"part_number" varchar(120) NOT NULL,
	"drawing_revision" varchar(32),
	"drawing_revision_date" date,
	"code_number" varchar(64),
	"part_description" varchar(255) NOT NULL,
	"raw_material_id" uuid NOT NULL,
	"raw_material_size_id" uuid NOT NULL,
	"weight_per_piece_kg" numeric(12, 4) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "parts_part_number_nonempty_chk" CHECK (char_length(btrim("parts"."part_number")) > 0),
	CONSTRAINT "parts_description_nonempty_chk" CHECK (char_length(btrim("parts"."part_description")) > 0),
	CONSTRAINT "parts_weight_pos_chk" CHECK ("parts"."weight_per_piece_kg" > 0)
);
--> statement-breakpoint
CREATE TABLE "raw_material_sizes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"raw_material_id" uuid NOT NULL,
	"size_label" varchar(80) NOT NULL,
	"normalized_size" varchar(80) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "raw_material_sizes_id_material_uq" UNIQUE("id","raw_material_id"),
	CONSTRAINT "raw_material_sizes_label_nonempty_chk" CHECK (char_length(btrim("raw_material_sizes"."size_label")) > 0),
	CONSTRAINT "raw_material_sizes_norm_nonempty_chk" CHECK (char_length(btrim("raw_material_sizes"."normalized_size")) > 0)
);
--> statement-breakpoint
CREATE TABLE "raw_material_suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"raw_material_id" uuid NOT NULL,
	"raw_material_size_id" uuid,
	"vendor_id" uuid,
	"raw_supplier_text" text,
	"match_status" "supplier_match_status" DEFAULT 'VERIFIED' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "raw_material_suppliers_vendor_or_text_chk" CHECK ("raw_material_suppliers"."vendor_id" IS NOT NULL OR ("raw_material_suppliers"."raw_supplier_text" IS NOT NULL AND char_length(btrim("raw_material_suppliers"."raw_supplier_text")) > 0)),
	CONSTRAINT "raw_material_suppliers_verified_vendor_chk" CHECK ("raw_material_suppliers"."match_status" <> 'VERIFIED' OR "raw_material_suppliers"."vendor_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "raw_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"material_grade" varchar(120) NOT NULL,
	"material_number" varchar(64),
	"description" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "raw_materials_grade_nonempty_chk" CHECK (char_length(btrim("raw_materials"."material_grade")) > 0)
);
--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_raw_material_size_id_raw_material_sizes_id_fk" FOREIGN KEY ("raw_material_size_id") REFERENCES "public"."raw_material_sizes"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_size_material_fk" FOREIGN KEY ("raw_material_size_id","raw_material_id") REFERENCES "public"."raw_material_sizes"("id","raw_material_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "raw_material_sizes" ADD CONSTRAINT "raw_material_sizes_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "raw_material_sizes" ADD CONSTRAINT "raw_material_sizes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "raw_material_sizes" ADD CONSTRAINT "raw_material_sizes_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "raw_material_suppliers" ADD CONSTRAINT "raw_material_suppliers_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "raw_material_suppliers" ADD CONSTRAINT "raw_material_suppliers_raw_material_size_id_raw_material_sizes_id_fk" FOREIGN KEY ("raw_material_size_id") REFERENCES "public"."raw_material_sizes"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "raw_material_suppliers" ADD CONSTRAINT "raw_material_suppliers_vendor_id_vendors_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."vendors"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "raw_material_suppliers" ADD CONSTRAINT "raw_material_suppliers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "raw_material_suppliers" ADD CONSTRAINT "raw_material_suppliers_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "raw_material_suppliers" ADD CONSTRAINT "raw_material_suppliers_size_material_fk" FOREIGN KEY ("raw_material_size_id","raw_material_id") REFERENCES "public"."raw_material_sizes"("id","raw_material_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "raw_materials" ADD CONSTRAINT "raw_materials_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "raw_materials" ADD CONSTRAINT "raw_materials_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "parts_part_number_lower_uq" ON "parts" USING btree (lower(btrim("part_number")));--> statement-breakpoint
CREATE INDEX "parts_raw_material_idx" ON "parts" USING btree ("raw_material_id");--> statement-breakpoint
CREATE INDEX "parts_raw_material_size_idx" ON "parts" USING btree ("raw_material_size_id");--> statement-breakpoint
CREATE INDEX "parts_drawing_revision_idx" ON "parts" USING btree ("drawing_revision");--> statement-breakpoint
CREATE INDEX "parts_code_number_idx" ON "parts" USING btree ("code_number");--> statement-breakpoint
CREATE INDEX "parts_is_active_idx" ON "parts" USING btree ("is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "raw_material_sizes_material_norm_uq" ON "raw_material_sizes" USING btree ("raw_material_id",lower(btrim("normalized_size")));--> statement-breakpoint
CREATE INDEX "raw_material_sizes_raw_material_idx" ON "raw_material_sizes" USING btree ("raw_material_id");--> statement-breakpoint
CREATE INDEX "raw_material_sizes_is_active_idx" ON "raw_material_sizes" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "raw_material_suppliers_material_idx" ON "raw_material_suppliers" USING btree ("raw_material_id");--> statement-breakpoint
CREATE INDEX "raw_material_suppliers_size_idx" ON "raw_material_suppliers" USING btree ("raw_material_size_id");--> statement-breakpoint
CREATE INDEX "raw_material_suppliers_vendor_idx" ON "raw_material_suppliers" USING btree ("vendor_id");--> statement-breakpoint
CREATE INDEX "raw_material_suppliers_status_idx" ON "raw_material_suppliers" USING btree ("match_status");--> statement-breakpoint
CREATE INDEX "raw_material_suppliers_is_active_idx" ON "raw_material_suppliers" USING btree ("is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "raw_materials_grade_lower_uq" ON "raw_materials" USING btree (lower(btrim("material_grade")));--> statement-breakpoint
CREATE INDEX "raw_materials_material_number_idx" ON "raw_materials" USING btree ("material_number");--> statement-breakpoint
CREATE INDEX "raw_materials_is_active_idx" ON "raw_materials" USING btree ("is_active");