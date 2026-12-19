CREATE TYPE "public"."routing_expected_output_basis" AS ENUM('PER_PIECE', 'PER_CYCLE', 'PER_BATCH');--> statement-breakpoint
CREATE TYPE "public"."routing_revision_status" AS ENUM('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ACTIVE', 'SUPERSEDED', 'INACTIVE');--> statement-breakpoint
CREATE TYPE "public"."routing_time_unit" AS ENUM('SECONDS', 'MINUTES', 'HOURS');--> statement-breakpoint
CREATE TABLE "routing_headers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"routing_code" varchar(64) NOT NULL,
	"routing_name" varchar(200) NOT NULL,
	"part_id" uuid NOT NULL,
	"bom_id" uuid,
	"description" text,
	"manufacturing_instructions" text,
	"is_default_for_part" boolean DEFAULT false NOT NULL,
	"active_revision_id" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "routing_headers_org_code_uq" UNIQUE("organization_id","routing_code"),
	CONSTRAINT "routing_headers_code_upper_chk" CHECK (char_length(btrim("routing_headers"."routing_code")) >= 2 AND "routing_headers"."routing_code" = upper(btrim("routing_headers"."routing_code"))),
	CONSTRAINT "routing_headers_name_nonempty_chk" CHECK (char_length(btrim("routing_headers"."routing_name")) >= 2)
);
--> statement-breakpoint
CREATE TABLE "routing_operation_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"routing_revision_id" uuid NOT NULL,
	"routing_operation_id" uuid,
	"document_id" uuid NOT NULL,
	"drawing_revision_id" uuid,
	"document_role" varchar(40) DEFAULT 'WORK_INSTRUCTION' NOT NULL,
	"notes" text,
	"attached_by" uuid,
	"attached_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "routing_operation_eligible_machines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"routing_operation_id" uuid NOT NULL,
	"machine_id" uuid NOT NULL,
	"is_preferred" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "routing_op_machines_uq" UNIQUE("routing_operation_id","machine_id")
);
--> statement-breakpoint
CREATE TABLE "routing_operation_skills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"routing_operation_id" uuid NOT NULL,
	"skill_id" uuid NOT NULL,
	"minimum_level_id" uuid,
	"is_mandatory" boolean DEFAULT true NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "routing_op_skills_uq" UNIQUE("routing_operation_id","skill_id")
);
--> statement-breakpoint
CREATE TABLE "routing_operations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"routing_revision_id" uuid NOT NULL,
	"operation_sequence" integer NOT NULL,
	"operation_code" varchar(64) NOT NULL,
	"operation_name" varchar(160) NOT NULL,
	"work_instructions" text,
	"machine_category_id" uuid,
	"setup_time" numeric(12, 3),
	"cycle_time" numeric(12, 3),
	"time_unit" "routing_time_unit" DEFAULT 'MINUTES' NOT NULL,
	"expected_output_basis" "routing_expected_output_basis" DEFAULT 'PER_PIECE' NOT NULL,
	"expected_output_qty" numeric(14, 3) DEFAULT '1.000' NOT NULL,
	"input_output_ratio" numeric(12, 4) DEFAULT '1.0000' NOT NULL,
	"depends_on_operation_sequence" integer,
	"is_qc_required" boolean DEFAULT true NOT NULL,
	"checkpoint_type" "qc_checkpoint_type" DEFAULT 'IN_PROCESS_PHASE' NOT NULL,
	"quality_gate_id" uuid,
	"inspection_plan_id" uuid,
	"operation_notes" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "routing_ops_rev_seq_uq" UNIQUE("routing_revision_id","operation_sequence"),
	CONSTRAINT "routing_ops_rev_code_uq" UNIQUE("routing_revision_id","operation_code"),
	CONSTRAINT "routing_ops_seq_pos_chk" CHECK ("routing_operations"."operation_sequence" >= 1),
	CONSTRAINT "routing_ops_code_upper_chk" CHECK (char_length(btrim("routing_operations"."operation_code")) >= 2 AND "routing_operations"."operation_code" = upper(btrim("routing_operations"."operation_code"))),
	CONSTRAINT "routing_ops_times_nonneg_chk" CHECK (("routing_operations"."setup_time" IS NULL OR "routing_operations"."setup_time" >= 0) AND ("routing_operations"."cycle_time" IS NULL OR "routing_operations"."cycle_time" >= 0)),
	CONSTRAINT "routing_ops_output_pos_chk" CHECK ("routing_operations"."expected_output_qty" > 0 AND "routing_operations"."input_output_ratio" > 0),
	CONSTRAINT "routing_ops_dep_lt_seq_chk" CHECK ("routing_operations"."depends_on_operation_sequence" IS NULL OR "routing_operations"."depends_on_operation_sequence" < "routing_operations"."operation_sequence")
);
--> statement-breakpoint
CREATE TABLE "routing_production_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"work_order_id" uuid NOT NULL,
	"routing_id" uuid NOT NULL,
	"routing_revision_id" uuid NOT NULL,
	"part_id" uuid NOT NULL,
	"bom_revision_id" uuid,
	"routing_code_snapshot" varchar(64) NOT NULL,
	"routing_name_snapshot" varchar(200) NOT NULL,
	"revision_number_snapshot" integer NOT NULL,
	"frozen_operations_json" jsonb NOT NULL,
	"captured_by_user_id" uuid NOT NULL,
	"captured_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "routing_prod_snap_wo_uq" UNIQUE("work_order_id")
);
--> statement-breakpoint
CREATE TABLE "routing_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"routing_id" uuid NOT NULL,
	"revision_number" integer NOT NULL,
	"bom_revision_id" uuid,
	"status" "routing_revision_status" DEFAULT 'DRAFT' NOT NULL,
	"effective_from" date,
	"effective_to" date,
	"notes" text,
	"change_summary" text,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"activated_by" uuid,
	"activated_at" timestamp with time zone,
	"superseded_at" timestamp with time zone,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "routing_revisions_id_routing_uq" UNIQUE("id","routing_id"),
	CONSTRAINT "routing_revisions_rev_num_chk" CHECK ("routing_revisions"."revision_number" >= 1),
	CONSTRAINT "routing_revisions_dates_chk" CHECK ("routing_revisions"."effective_to" IS NULL OR "routing_revisions"."effective_from" IS NULL OR "routing_revisions"."effective_to" >= "routing_revisions"."effective_from"),
	CONSTRAINT "routing_revisions_approved_meta_chk" CHECK ("routing_revisions"."status" NOT IN ('APPROVED', 'ACTIVE') OR ("routing_revisions"."approved_at" IS NOT NULL AND "routing_revisions"."approved_by" IS NOT NULL)),
	CONSTRAINT "routing_revisions_active_meta_chk" CHECK ("routing_revisions"."status" <> 'ACTIVE' OR ("routing_revisions"."activated_at" IS NOT NULL AND "routing_revisions"."activated_by" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "qc_production_phases" ADD COLUMN "is_qc_required" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "routing_headers" ADD CONSTRAINT "routing_headers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_headers" ADD CONSTRAINT "routing_headers_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_headers" ADD CONSTRAINT "routing_headers_bom_id_bom_headers_id_fk" FOREIGN KEY ("bom_id") REFERENCES "public"."bom_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_headers" ADD CONSTRAINT "routing_headers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_headers" ADD CONSTRAINT "routing_headers_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operation_documents" ADD CONSTRAINT "routing_operation_documents_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operation_documents" ADD CONSTRAINT "routing_operation_documents_routing_revision_id_routing_revisions_id_fk" FOREIGN KEY ("routing_revision_id") REFERENCES "public"."routing_revisions"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operation_documents" ADD CONSTRAINT "routing_operation_documents_routing_operation_id_routing_operations_id_fk" FOREIGN KEY ("routing_operation_id") REFERENCES "public"."routing_operations"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operation_documents" ADD CONSTRAINT "routing_operation_documents_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operation_documents" ADD CONSTRAINT "routing_operation_documents_drawing_revision_id_engineering_drawing_revisions_id_fk" FOREIGN KEY ("drawing_revision_id") REFERENCES "public"."engineering_drawing_revisions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operation_documents" ADD CONSTRAINT "routing_operation_documents_attached_by_users_id_fk" FOREIGN KEY ("attached_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operation_eligible_machines" ADD CONSTRAINT "routing_operation_eligible_machines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operation_eligible_machines" ADD CONSTRAINT "routing_operation_eligible_machines_routing_operation_id_routing_operations_id_fk" FOREIGN KEY ("routing_operation_id") REFERENCES "public"."routing_operations"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operation_eligible_machines" ADD CONSTRAINT "routing_operation_eligible_machines_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operation_skills" ADD CONSTRAINT "routing_operation_skills_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operation_skills" ADD CONSTRAINT "routing_operation_skills_routing_operation_id_routing_operations_id_fk" FOREIGN KEY ("routing_operation_id") REFERENCES "public"."routing_operations"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operation_skills" ADD CONSTRAINT "routing_operation_skills_skill_id_skill_definitions_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skill_definitions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operation_skills" ADD CONSTRAINT "routing_operation_skills_minimum_level_id_skill_proficiency_levels_id_fk" FOREIGN KEY ("minimum_level_id") REFERENCES "public"."skill_proficiency_levels"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operations" ADD CONSTRAINT "routing_operations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operations" ADD CONSTRAINT "routing_operations_routing_revision_id_routing_revisions_id_fk" FOREIGN KEY ("routing_revision_id") REFERENCES "public"."routing_revisions"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operations" ADD CONSTRAINT "routing_operations_machine_category_id_machine_categories_id_fk" FOREIGN KEY ("machine_category_id") REFERENCES "public"."machine_categories"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operations" ADD CONSTRAINT "routing_operations_quality_gate_id_quality_gates_id_fk" FOREIGN KEY ("quality_gate_id") REFERENCES "public"."quality_gates"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operations" ADD CONSTRAINT "routing_operations_inspection_plan_id_quality_inspection_plans_id_fk" FOREIGN KEY ("inspection_plan_id") REFERENCES "public"."quality_inspection_plans"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operations" ADD CONSTRAINT "routing_operations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_operations" ADD CONSTRAINT "routing_operations_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_production_snapshots" ADD CONSTRAINT "routing_production_snapshots_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_production_snapshots" ADD CONSTRAINT "routing_production_snapshots_work_order_id_qc_production_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."qc_production_work_orders"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_production_snapshots" ADD CONSTRAINT "routing_production_snapshots_routing_id_routing_headers_id_fk" FOREIGN KEY ("routing_id") REFERENCES "public"."routing_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_production_snapshots" ADD CONSTRAINT "routing_production_snapshots_routing_revision_id_routing_revisions_id_fk" FOREIGN KEY ("routing_revision_id") REFERENCES "public"."routing_revisions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_production_snapshots" ADD CONSTRAINT "routing_production_snapshots_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_production_snapshots" ADD CONSTRAINT "routing_production_snapshots_bom_revision_id_bom_revisions_id_fk" FOREIGN KEY ("bom_revision_id") REFERENCES "public"."bom_revisions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_production_snapshots" ADD CONSTRAINT "routing_production_snapshots_captured_by_user_id_users_id_fk" FOREIGN KEY ("captured_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_production_snapshots" ADD CONSTRAINT "routing_prod_snap_rev_routing_fk" FOREIGN KEY ("routing_revision_id","routing_id") REFERENCES "public"."routing_revisions"("id","routing_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_revisions" ADD CONSTRAINT "routing_revisions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_revisions" ADD CONSTRAINT "routing_revisions_routing_id_routing_headers_id_fk" FOREIGN KEY ("routing_id") REFERENCES "public"."routing_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_revisions" ADD CONSTRAINT "routing_revisions_bom_revision_id_bom_revisions_id_fk" FOREIGN KEY ("bom_revision_id") REFERENCES "public"."bom_revisions"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_revisions" ADD CONSTRAINT "routing_revisions_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_revisions" ADD CONSTRAINT "routing_revisions_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_revisions" ADD CONSTRAINT "routing_revisions_activated_by_users_id_fk" FOREIGN KEY ("activated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_revisions" ADD CONSTRAINT "routing_revisions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "routing_revisions" ADD CONSTRAINT "routing_revisions_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "routing_headers_one_active_default_uq" ON "routing_headers" USING btree ("organization_id","part_id") WHERE "routing_headers"."is_default_for_part" = true AND "routing_headers"."is_active" = true;--> statement-breakpoint
CREATE INDEX "routing_headers_org_part_idx" ON "routing_headers" USING btree ("organization_id","part_id","is_active");--> statement-breakpoint
CREATE INDEX "routing_headers_active_rev_idx" ON "routing_headers" USING btree ("active_revision_id");--> statement-breakpoint
CREATE INDEX "routing_op_docs_rev_idx" ON "routing_operation_documents" USING btree ("routing_revision_id","routing_operation_id");--> statement-breakpoint
CREATE INDEX "routing_op_docs_doc_idx" ON "routing_operation_documents" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "routing_op_machines_machine_idx" ON "routing_operation_eligible_machines" USING btree ("machine_id");--> statement-breakpoint
CREATE INDEX "routing_op_skills_skill_idx" ON "routing_operation_skills" USING btree ("skill_id");--> statement-breakpoint
CREATE INDEX "routing_ops_rev_order_idx" ON "routing_operations" USING btree ("routing_revision_id","operation_sequence");--> statement-breakpoint
CREATE INDEX "routing_ops_qc_idx" ON "routing_operations" USING btree ("organization_id","is_qc_required","quality_gate_id");--> statement-breakpoint
CREATE INDEX "routing_prod_snap_rev_idx" ON "routing_production_snapshots" USING btree ("routing_revision_id");--> statement-breakpoint
CREATE UNIQUE INDEX "routing_revisions_routing_rev_uq" ON "routing_revisions" USING btree ("routing_id","revision_number");--> statement-breakpoint
CREATE UNIQUE INDEX "routing_revisions_one_active_uq" ON "routing_revisions" USING btree ("routing_id") WHERE "routing_revisions"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "routing_revisions_org_status_idx" ON "routing_revisions" USING btree ("organization_id","routing_id","status");

--> statement-breakpoint

-- Module 8 Manufacturing Routing Plans: PostgreSQL Immutability & Governance Triggers

CREATE OR REPLACE FUNCTION "public"."fn_guard_routing_revision_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" IN ('APPROVED', 'ACTIVE', 'SUPERSEDED') THEN
      RAISE EXCEPTION 'Routing revision % cannot be deleted while in status %.', OLD."id", OLD."status"
        USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM "public"."routing_production_snapshots" s WHERE s."routing_revision_id" = OLD."id") THEN
      RAISE EXCEPTION 'Routing revision % is referenced by historical production snapshots and cannot be deleted.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD."status" IN ('ACTIVE', 'SUPERSEDED') THEN
    IF NEW."routing_id" IS DISTINCT FROM OLD."routing_id"
      OR NEW."revision_number" IS DISTINCT FROM OLD."revision_number"
      OR NEW."bom_revision_id" IS DISTINCT FROM OLD."bom_revision_id"
      OR NEW."effective_from" IS DISTINCT FROM OLD."effective_from" THEN
      RAISE EXCEPTION 'Active or superseded routing revision % header definition cannot be altered.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF OLD."status" = 'SUPERSEDED' AND NEW."status" IS DISTINCT FROM OLD."status" THEN
    RAISE EXCEPTION 'Superseded routing revision % is permanently historical and cannot change status to %.', OLD."id", NEW."status"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_routing_revision_immutability" ON "public"."routing_revisions";--> statement-breakpoint
CREATE TRIGGER "trg_guard_routing_revision_immutability"
BEFORE UPDATE OR DELETE ON "public"."routing_revisions"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_routing_revision_immutability"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_routing_operation_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  rev_status text;
  target_rev_id uuid;
BEGIN
  IF TG_TABLE_NAME = 'routing_operations' THEN
    target_rev_id := COALESCE(NEW."routing_revision_id", OLD."routing_revision_id");
  ELSE
    SELECT op."routing_revision_id"
      INTO target_rev_id
      FROM "public"."routing_operations" op
     WHERE op."id" = COALESCE(NEW."routing_operation_id", OLD."routing_operation_id");
  END IF;

  IF target_rev_id IS NOT NULL THEN
    SELECT r."status"::text INTO rev_status
      FROM "public"."routing_revisions" r
     WHERE r."id" = target_rev_id;

    IF rev_status IS DISTINCT FROM 'DRAFT' THEN
      RAISE EXCEPTION 'Routing operations and resources are immutable when revision % is in status %.', target_rev_id, rev_status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_routing_operations_draft_only" ON "public"."routing_operations";--> statement-breakpoint
CREATE TRIGGER "trg_guard_routing_operations_draft_only"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."routing_operations"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_routing_operation_mutation"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_routing_op_machines_draft_only" ON "public"."routing_operation_eligible_machines";--> statement-breakpoint
CREATE TRIGGER "trg_guard_routing_op_machines_draft_only"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."routing_operation_eligible_machines"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_routing_operation_mutation"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_routing_op_skills_draft_only" ON "public"."routing_operation_skills";--> statement-breakpoint
CREATE TRIGGER "trg_guard_routing_op_skills_draft_only"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."routing_operation_skills"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_routing_operation_mutation"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_routing_snapshot_immutable"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'routing_production_snapshots record % is immutable and cannot be modified or deleted.', OLD."id"
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_routing_snapshot_immutable" ON "public"."routing_production_snapshots";--> statement-breakpoint
CREATE TRIGGER "trg_guard_routing_snapshot_immutable"
BEFORE UPDATE OR DELETE ON "public"."routing_production_snapshots"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_routing_snapshot_immutable"();
