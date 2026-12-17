CREATE TYPE "public"."bom_component_type" AS ENUM('PART', 'RAW_MATERIAL_SIZE');--> statement-breakpoint
CREATE TYPE "public"."bom_make_buy" AS ENUM('MAKE', 'BUY');--> statement-breakpoint
CREATE TYPE "public"."bom_revision_status" AS ENUM('DRAFT', 'ACTIVE', 'SUPERSEDED');--> statement-breakpoint
CREATE TYPE "public"."part_item_type" AS ENUM('MANUFACTURED', 'BOUGHT_OUT', 'ASSEMBLY', 'SUBASSEMBLY', 'FINISHED_GOOD');--> statement-breakpoint
CREATE TABLE "bom_headers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bom_number" varchar(40) NOT NULL,
	"parent_part_id" uuid NOT NULL,
	"description" text,
	"active_revision_id" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bom_headers_number_nonempty_chk" CHECK (char_length(btrim("bom_headers"."bom_number")) > 0)
);
--> statement-breakpoint
CREATE TABLE "bom_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bom_id" uuid NOT NULL,
	"revision_number" integer NOT NULL,
	"status" "bom_revision_status" DEFAULT 'DRAFT' NOT NULL,
	"effective_from" date,
	"notes" text,
	"activated_by" uuid,
	"activated_at" timestamp with time zone,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bom_revisions_id_bom_uq" UNIQUE("id","bom_id"),
	CONSTRAINT "bom_revisions_rev_num_chk" CHECK ("bom_revisions"."revision_number" >= 1),
	CONSTRAINT "bom_revisions_active_meta_chk" CHECK ("bom_revisions"."status" <> 'ACTIVE' OR ("bom_revisions"."activated_at" IS NOT NULL AND "bom_revisions"."activated_by" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "bom_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"bom_revision_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"component_type" "bom_component_type" NOT NULL,
	"component_part_id" uuid,
	"raw_material_id" uuid,
	"raw_material_size_id" uuid,
	"quantity_per_parent" numeric(14, 4) NOT NULL,
	"uom" varchar(30) DEFAULT 'NOS' NOT NULL,
	"scrap_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"make_buy" "bom_make_buy" NOT NULL,
	"notes" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bom_lines_line_num_chk" CHECK ("bom_lines"."line_number" >= 1),
	CONSTRAINT "bom_lines_qty_pos_chk" CHECK ("bom_lines"."quantity_per_parent" > 0),
	CONSTRAINT "bom_lines_scrap_range_chk" CHECK ("bom_lines"."scrap_pct" >= 0 AND "bom_lines"."scrap_pct" <= 100),
	CONSTRAINT "bom_lines_uom_nonempty_chk" CHECK (char_length(btrim("bom_lines"."uom")) > 0),
	CONSTRAINT "bom_lines_component_xor_chk" CHECK (("bom_lines"."component_type" = 'PART' AND "bom_lines"."component_part_id" IS NOT NULL AND "bom_lines"."raw_material_id" IS NULL AND "bom_lines"."raw_material_size_id" IS NULL) OR ("bom_lines"."component_type" = 'RAW_MATERIAL_SIZE' AND "bom_lines"."component_part_id" IS NULL AND "bom_lines"."raw_material_id" IS NOT NULL AND "bom_lines"."raw_material_size_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "parts" DROP CONSTRAINT "parts_weight_pos_chk";--> statement-breakpoint
ALTER TABLE "parts" ALTER COLUMN "raw_material_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "parts" ALTER COLUMN "raw_material_size_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "parts" ALTER COLUMN "weight_per_piece_kg" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "item_type" "part_item_type" DEFAULT 'MANUFACTURED' NOT NULL;--> statement-breakpoint
ALTER TABLE "parts" ADD COLUMN "uom" varchar(30) DEFAULT 'NOS' NOT NULL;--> statement-breakpoint
ALTER TABLE "bom_headers" ADD CONSTRAINT "bom_headers_parent_part_id_parts_id_fk" FOREIGN KEY ("parent_part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_headers" ADD CONSTRAINT "bom_headers_active_revision_id_bom_revisions_id_fk" FOREIGN KEY ("active_revision_id") REFERENCES "public"."bom_revisions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_headers" ADD CONSTRAINT "bom_headers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_headers" ADD CONSTRAINT "bom_headers_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_headers" ADD CONSTRAINT "bom_headers_active_revision_fk" FOREIGN KEY ("active_revision_id","id") REFERENCES "public"."bom_revisions"("id","bom_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_revisions" ADD CONSTRAINT "bom_revisions_bom_id_bom_headers_id_fk" FOREIGN KEY ("bom_id") REFERENCES "public"."bom_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_revisions" ADD CONSTRAINT "bom_revisions_activated_by_users_id_fk" FOREIGN KEY ("activated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_revisions" ADD CONSTRAINT "bom_revisions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_revisions" ADD CONSTRAINT "bom_revisions_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_bom_revision_id_bom_revisions_id_fk" FOREIGN KEY ("bom_revision_id") REFERENCES "public"."bom_revisions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_component_part_id_parts_id_fk" FOREIGN KEY ("component_part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_raw_material_id_raw_materials_id_fk" FOREIGN KEY ("raw_material_id") REFERENCES "public"."raw_materials"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_raw_material_size_id_raw_material_sizes_id_fk" FOREIGN KEY ("raw_material_size_id") REFERENCES "public"."raw_material_sizes"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_size_material_fk" FOREIGN KEY ("raw_material_size_id","raw_material_id") REFERENCES "public"."raw_material_sizes"("id","raw_material_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "bom_headers_number_uq" ON "bom_headers" USING btree ("bom_number");--> statement-breakpoint
CREATE UNIQUE INDEX "bom_headers_parent_part_uq" ON "bom_headers" USING btree ("parent_part_id");--> statement-breakpoint
CREATE INDEX "bom_headers_active_revision_idx" ON "bom_headers" USING btree ("active_revision_id");--> statement-breakpoint
CREATE INDEX "bom_headers_is_active_idx" ON "bom_headers" USING btree ("is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "bom_revisions_bom_rev_uq" ON "bom_revisions" USING btree ("bom_id","revision_number");--> statement-breakpoint
CREATE UNIQUE INDEX "bom_revisions_one_active_uq" ON "bom_revisions" USING btree ("bom_id") WHERE "bom_revisions"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "bom_revisions_bom_status_idx" ON "bom_revisions" USING btree ("bom_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "bom_lines_rev_line_num_uq" ON "bom_lines" USING btree ("bom_revision_id","line_number");--> statement-breakpoint
CREATE INDEX "bom_lines_revision_idx" ON "bom_lines" USING btree ("bom_revision_id");--> statement-breakpoint
CREATE INDEX "bom_lines_component_part_idx" ON "bom_lines" USING btree ("component_part_id");--> statement-breakpoint
CREATE INDEX "bom_lines_raw_material_size_idx" ON "bom_lines" USING btree ("raw_material_size_id");--> statement-breakpoint
CREATE INDEX "parts_item_type_idx" ON "parts" USING btree ("item_type");--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_uom_nonempty_chk" CHECK (char_length(btrim("parts"."uom")) > 0);--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_material_pair_chk" CHECK (("parts"."raw_material_id" IS NULL AND "parts"."raw_material_size_id" IS NULL) OR ("parts"."raw_material_id" IS NOT NULL AND "parts"."raw_material_size_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_manufactured_fields_chk" CHECK ("parts"."item_type" <> 'MANUFACTURED' OR ("parts"."raw_material_id" IS NOT NULL AND "parts"."raw_material_size_id" IS NOT NULL AND "parts"."weight_per_piece_kg" IS NOT NULL AND "parts"."weight_per_piece_kg" > 0));--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_weight_pos_chk" CHECK ("parts"."weight_per_piece_kg" IS NULL OR "parts"."weight_per_piece_kg" > 0);--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_bom_header_no_delete"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'bom_headers uses soft-deactivation only and cannot be deleted'
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_bom_header_no_delete" ON "public"."bom_headers";--> statement-breakpoint
CREATE TRIGGER "trg_guard_bom_header_no_delete"
BEFORE DELETE ON "public"."bom_headers"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_bom_header_no_delete"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_bom_header_active_revision"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_rev_status "public"."bom_revision_status";
BEGIN
  IF NEW.active_revision_id IS NOT NULL THEN
    SELECT "status" INTO v_rev_status
    FROM "public"."bom_revisions"
    WHERE "id" = NEW.active_revision_id AND "bom_id" = NEW.id;

    IF NOT FOUND OR v_rev_status <> 'ACTIVE' THEN
      RAISE EXCEPTION 'bom_headers.active_revision_id must reference an ACTIVE revision of the same BOM'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_bom_header_active_revision" ON "public"."bom_headers";--> statement-breakpoint
CREATE TRIGGER "trg_guard_bom_header_active_revision"
BEFORE INSERT OR UPDATE OF "active_revision_id" ON "public"."bom_headers"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_bom_header_active_revision"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_bom_revision_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_transition_allowed boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'bom_revisions cannot be deleted; historical revisions must be preserved'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.bom_id IS DISTINCT FROM OLD.bom_id
    OR NEW.revision_number IS DISTINCT FROM OLD.revision_number
    OR NEW.created_by IS DISTINCT FROM OLD.created_by
    OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'BOM revision identity and lineage columns are immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status = 'SUPERSEDED' THEN
    RAISE EXCEPTION 'BOM revision in SUPERSEDED status is immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_transition_allowed := CASE OLD.status
      WHEN 'DRAFT' THEN NEW.status = 'ACTIVE'
      WHEN 'ACTIVE' THEN NEW.status = 'SUPERSEDED'
      ELSE false
    END;

    IF NOT v_transition_allowed THEN
      RAISE EXCEPTION 'BOM revision status transition from % to % is prohibited', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Direct non-transition update on BOM revision in status % is prohibited', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status = 'ACTIVE' AND NEW.status = 'SUPERSEDED' THEN
    IF NEW.effective_from IS DISTINCT FROM OLD.effective_from
      OR NEW.notes IS DISTINCT FROM OLD.notes
      OR NEW.activated_by IS DISTINCT FROM OLD.activated_by
      OR NEW.activated_at IS DISTINCT FROM OLD.activated_at THEN
      RAISE EXCEPTION 'Cannot modify revision content when superseding an ACTIVE BOM revision'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_bom_revision_immutability" ON "public"."bom_revisions";--> statement-breakpoint
CREATE TRIGGER "trg_guard_bom_revision_immutability"
BEFORE UPDATE OR DELETE ON "public"."bom_revisions"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_bom_revision_immutability"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_bom_line_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_rev_id uuid;
  v_rev_status "public"."bom_revision_status";
  v_parent_part_id uuid;
BEGIN
  v_rev_id := COALESCE(NEW.bom_revision_id, OLD.bom_revision_id);

  SELECT r."status", h."parent_part_id"
  INTO v_rev_status, v_parent_part_id
  FROM "public"."bom_revisions" r
  JOIN "public"."bom_headers" h ON h."id" = r."bom_id"
  WHERE r."id" = v_rev_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced BOM revision does not exist'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_rev_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'BOM lines under % revision cannot be modified or deleted', v_rev_status
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    IF TG_OP = 'UPDATE' AND NEW.bom_revision_id IS DISTINCT FROM OLD.bom_revision_id THEN
      RAISE EXCEPTION 'bom_lines.bom_revision_id is immutable'
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.component_type = 'PART' AND NEW.component_part_id = v_parent_part_id THEN
      RAISE EXCEPTION 'A BOM line cannot reference its own parent part'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_bom_line_immutability" ON "public"."bom_lines";--> statement-breakpoint
CREATE TRIGGER "trg_guard_bom_line_immutability"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."bom_lines"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_bom_line_immutability"();--> statement-breakpoint
INSERT INTO "public"."document_sequences" ("document_type", "prefix", "padding", "reset_cycle", "current_period", "next_number", "is_active")
VALUES ('BOM', 'BOM', 6, 'CALENDAR_YEAR', EXTRACT(YEAR FROM now())::text, 1, true)
ON CONFLICT ("document_type") DO NOTHING;
