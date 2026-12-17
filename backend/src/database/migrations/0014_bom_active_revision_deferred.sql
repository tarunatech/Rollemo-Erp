-- Replace immediate active_revision_id trigger with DEFERRABLE INITIALLY DEFERRED constraint triggers
-- so multi-step revision activation (Supersede old -> Activate new -> Update active_revision_id -> COMMIT)
-- executes cleanly while guaranteeing final commit-time consistency between bom_headers and bom_revisions.

DROP TRIGGER IF EXISTS "trg_guard_bom_header_active_revision" ON "public"."bom_headers";--> statement-breakpoint
DROP FUNCTION IF EXISTS "public"."fn_guard_bom_header_active_revision"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_check_bom_active_revision_consistency"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_bom_id uuid;
  v_header_active_rev_id uuid;
  v_actual_active_rev_id uuid;
  v_active_count integer;
BEGIN
  IF TG_TABLE_NAME = 'bom_headers' THEN
    v_bom_id := NEW.id;
  ELSE
    v_bom_id := COALESCE(NEW.bom_id, OLD.bom_id);
  END IF;

  SELECT "active_revision_id"
  INTO v_header_active_rev_id
  FROM "public"."bom_headers"
  WHERE "id" = v_bom_id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT COUNT(*)::integer, MAX("id"::text)::uuid
  INTO v_active_count, v_actual_active_rev_id
  FROM "public"."bom_revisions"
  WHERE "bom_id" = v_bom_id AND "status" = 'ACTIVE';

  IF v_active_count > 1 THEN
    RAISE EXCEPTION 'BOM % has multiple ACTIVE revisions', v_bom_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_header_active_rev_id IS DISTINCT FROM v_actual_active_rev_id THEN
    RAISE EXCEPTION 'bom_headers.active_revision_id (%) must match the single ACTIVE revision (%) for BOM %',
      v_header_active_rev_id, v_actual_active_rev_id, v_bom_id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_check_bom_header_active_revision_deferred" ON "public"."bom_headers";--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "trg_check_bom_header_active_revision_deferred"
AFTER INSERT OR UPDATE OF "active_revision_id" ON "public"."bom_headers"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_check_bom_active_revision_consistency"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_check_bom_revision_active_pointer_deferred" ON "public"."bom_revisions";--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "trg_check_bom_revision_active_pointer_deferred"
AFTER INSERT OR UPDATE OF "status" OR DELETE ON "public"."bom_revisions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_check_bom_active_revision_consistency"();
