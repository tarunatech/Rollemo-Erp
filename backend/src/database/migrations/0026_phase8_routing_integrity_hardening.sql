CREATE INDEX "qc_phases_auth_routing_op_idx" ON "qc_production_phases" USING btree ("authoritative_routing_operation_id");--> statement-breakpoint
CREATE INDEX "qc_work_orders_auth_routing_idx" ON "qc_production_work_orders" USING btree ("authoritative_routing_id");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_routing_revision_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" IN ('APPROVED', 'ACTIVE', 'SUPERSEDED', 'INACTIVE') THEN
      RAISE EXCEPTION 'Cannot delete routing revision % once approved/activated (status: %).', OLD."id", OLD."status"
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD."status" IN ('APPROVED', 'ACTIVE', 'SUPERSEDED') THEN
    IF NEW."routing_id" IS DISTINCT FROM OLD."routing_id"
      OR NEW."revision_number" IS DISTINCT FROM OLD."revision_number"
      OR NEW."bom_revision_id" IS DISTINCT FROM OLD."bom_revision_id"
      OR NEW."effective_from" IS DISTINCT FROM OLD."effective_from" THEN
      RAISE EXCEPTION 'Approved, active, or superseded routing revision % header definition cannot be altered.', OLD."id"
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
CREATE OR REPLACE FUNCTION "public"."fn_guard_routing_operation_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  rev_status text;
  target_rev_id uuid;
BEGIN
  IF TG_TABLE_NAME IN ('routing_operations', 'routing_operation_documents') THEN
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
      RAISE EXCEPTION 'Routing operations, resources, and controlled documents are immutable when revision % is in status %.', target_rev_id, rev_status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_routing_op_docs_draft_only" ON "public"."routing_operation_documents";--> statement-breakpoint
CREATE TRIGGER "trg_guard_routing_op_docs_draft_only"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."routing_operation_documents"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_routing_operation_mutation"();
