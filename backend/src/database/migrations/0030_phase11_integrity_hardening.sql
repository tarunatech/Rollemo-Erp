-- Module 11 Work Orders & Shop Floor — Forward-Only Database Integrity & Tenant Hardening (0030)
-- Enforces strict cross-table organization_id isolation, direct-SQL WO completion bounds,
-- authoritative Module 11 <-> Module 18 linkage, and phantom qc_accepted_qty rejection.

CREATE OR REPLACE FUNCTION "public"."fn_guard_prod_wo_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  so_org_id uuid;
  soi_so_id uuid;
  rtg_org_id uuid;
  rev_org_id uuid;
  rev_rtg_id uuid;
  snap_org_id uuid;
  qc_org_id uuid;
  qc_mode text;
  qc_auth_wo_id uuid;
  qc_status text;
  qc_released numeric;
BEGIN
  IF NEW."sales_order_id" IS NOT NULL THEN
    SELECT s."organization_id"
      INTO so_org_id
      FROM "public"."sales_order_headers" s
     WHERE s."id" = NEW."sales_order_id";

    IF NOT FOUND OR so_org_id IS DISTINCT FROM NEW."organization_id" THEN
      RAISE EXCEPTION 'Production work order sales_order_id % violates organization isolation (%).',
        NEW."sales_order_id", NEW."organization_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."sales_order_item_id" IS NOT NULL THEN
    SELECT si."sales_order_id"
      INTO soi_so_id
      FROM "public"."sales_order_items" si
     WHERE si."id" = NEW."sales_order_item_id";

    IF NOT FOUND OR soi_so_id IS DISTINCT FROM NEW."sales_order_id" THEN
      RAISE EXCEPTION 'Production work order sales_order_item_id % does not belong to sales_order_id %.',
        NEW."sales_order_item_id", NEW."sales_order_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  SELECT r."organization_id"
    INTO rtg_org_id
    FROM "public"."routing_headers" r
   WHERE r."id" = NEW."routing_id";

  IF NOT FOUND OR rtg_org_id IS DISTINCT FROM NEW."organization_id" THEN
    RAISE EXCEPTION 'Production work order routing_id % violates organization isolation (%).',
      NEW."routing_id", NEW."organization_id"
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT rr."organization_id", rr."routing_id"
    INTO rev_org_id, rev_rtg_id
    FROM "public"."routing_revisions" rr
   WHERE rr."id" = NEW."routing_revision_id";

  IF NOT FOUND OR rev_org_id IS DISTINCT FROM NEW."organization_id" OR rev_rtg_id IS DISTINCT FROM NEW."routing_id" THEN
    RAISE EXCEPTION 'Production work order routing_revision_id % does not match routing % in organization %.',
      NEW."routing_revision_id", NEW."routing_id", NEW."organization_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."routing_snapshot_id" IS NOT NULL THEN
    SELECT rs."organization_id"
      INTO snap_org_id
      FROM "public"."routing_production_snapshots" rs
     WHERE rs."id" = NEW."routing_snapshot_id";

    IF NOT FOUND OR snap_org_id IS DISTINCT FROM NEW."organization_id" THEN
      RAISE EXCEPTION 'Production work order routing_snapshot_id % violates organization isolation.',
        NEW."routing_snapshot_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."qc_work_order_id" IS NOT NULL THEN
    SELECT qwo."organization_id", qwo."ownership_mode"::text, qwo."authoritative_work_order_id", qwo."status"::text, qwo."released_good_qty"
      INTO qc_org_id, qc_mode, qc_auth_wo_id, qc_status, qc_released
      FROM "public"."qc_production_work_orders" qwo
     WHERE qwo."id" = NEW."qc_work_order_id";

    IF NOT FOUND
       OR qc_org_id IS DISTINCT FROM NEW."organization_id"
       OR qc_mode IS DISTINCT FROM 'MODULE_11_AUTHORITATIVE'
       OR qc_auth_wo_id IS DISTINCT FROM NEW."id" THEN
      RAISE EXCEPTION 'Production work order qc_work_order_id % must be an authoritative Module 18 link in the same organization.',
        NEW."qc_work_order_id"
        USING ERRCODE = 'check_violation';
    END IF;

    IF COALESCE(NEW."completed_good_qty", 0) > COALESCE(qc_released, 0) + 0.0005 THEN
      RAISE EXCEPTION 'Work order completed_good_qty (%) exceeds QC released_good_qty (%).',
        NEW."completed_good_qty", COALESCE(qc_released, 0)
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."status" = 'COMPLETED' THEN
    IF NEW."qc_work_order_id" IS NULL OR qc_status IS DISTINCT FROM 'COMPLETED' THEN
      RAISE EXCEPTION 'Production work order % cannot enter COMPLETED status unless linked QC work order is COMPLETED.',
        NEW."work_order_number"
        USING ERRCODE = 'check_violation';
    END IF;
    IF COALESCE(NEW."rework_qty", 0) > 0.0005
       OR (COALESCE(NEW."completed_good_qty", 0) + COALESCE(NEW."scrap_qty", 0)) < (NEW."planned_qty" - 0.0005) THEN
      RAISE EXCEPTION 'Production work order % cannot complete with unresolved rework (%) or unaccounted planned qty (% vs %).',
        NEW."work_order_number",
        NEW."rework_qty",
        (COALESCE(NEW."completed_good_qty", 0) + COALESCE(NEW."scrap_qty", 0)),
        NEW."planned_qty"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_prod_wo_integrity" ON "public"."production_work_orders";--> statement-breakpoint
CREATE TRIGGER "trg_guard_prod_wo_integrity"
BEFORE INSERT OR UPDATE ON "public"."production_work_orders"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_prod_wo_integrity"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_wo_operation_qc_and_org"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  wo_org_id uuid;
  wo_qc_wo_id uuid;
  qp_org_id uuid;
  qp_wo_id uuid;
  qp_released numeric;
  qp_rework numeric;
  qp_scrap numeric;
  qp_held numeric;
  qwo_auth_id uuid;
BEGIN
  SELECT pwo."organization_id", pwo."qc_work_order_id"
    INTO wo_org_id, wo_qc_wo_id
    FROM "public"."production_work_orders" pwo
   WHERE pwo."id" = NEW."work_order_id";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent production work order % not found.', NEW."work_order_id"
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF NEW."organization_id" IS DISTINCT FROM wo_org_id THEN
    RAISE EXCEPTION 'Work order operation % organization_id % must match parent work order organization %.',
      NEW."operation_code", NEW."organization_id", wo_org_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."qc_phase_id" IS NOT NULL THEN
    SELECT qp."organization_id", qp."work_order_id", qp."qc_released_qty", qp."qc_rework_qty", qp."qc_scrap_qty", qp."qc_held_qty"
      INTO qp_org_id, qp_wo_id, qp_released, qp_rework, qp_scrap, qp_held
      FROM "public"."qc_production_phases" qp
     WHERE qp."id" = NEW."qc_phase_id";

    IF NOT FOUND OR qp_org_id IS DISTINCT FROM NEW."organization_id" THEN
      RAISE EXCEPTION 'Operation % qc_phase_id % violates organization isolation.',
        NEW."operation_code", NEW."qc_phase_id"
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT qwo."authoritative_work_order_id"
      INTO qwo_auth_id
      FROM "public"."qc_production_work_orders" qwo
     WHERE qwo."id" = qp_wo_id;

    IF qwo_auth_id IS DISTINCT FROM NEW."work_order_id"
       OR (wo_qc_wo_id IS NOT NULL AND qp_wo_id IS DISTINCT FROM wo_qc_wo_id) THEN
      RAISE EXCEPTION 'Operation % qc_phase_id % does not belong to work order %.',
        NEW."operation_code", NEW."qc_phase_id", NEW."work_order_id"
        USING ERRCODE = 'check_violation';
    END IF;

    IF COALESCE(NEW."qc_accepted_qty", 0) > COALESCE(qp_released, 0) + 0.0005 THEN
      RAISE EXCEPTION 'Operation % qc_accepted_qty (%) exceeds QC phase released_qty (%).',
        NEW."operation_code", NEW."qc_accepted_qty", COALESCE(qp_released, 0)
        USING ERRCODE = 'check_violation';
    END IF;

    IF (COALESCE(NEW."qc_accepted_qty", 0) + COALESCE(NEW."qc_rework_qty", 0) + COALESCE(NEW."qc_rejected_qty", 0) + COALESCE(NEW."qc_held_qty", 0))
       > (COALESCE(qp_released, 0) + COALESCE(qp_rework, 0) + COALESCE(qp_scrap, 0) + COALESCE(qp_held, 0) + 0.0005) THEN
      RAISE EXCEPTION 'Operation % QC outcome ledger exceeds linked QC phase ledger.',
        NEW."operation_code"
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF COALESCE(NEW."qc_accepted_qty", 0) > 0 THEN
    RAISE EXCEPTION 'Operation % cannot record qc_accepted_qty without linked mandatory QC phase.',
      NEW."operation_code"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_wo_operation_qc_and_org" ON "public"."work_order_operations";--> statement-breakpoint
CREATE TRIGGER "trg_guard_wo_operation_qc_and_org"
BEFORE INSERT OR UPDATE ON "public"."work_order_operations"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_wo_operation_qc_and_org"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_prod_child_org"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  wo_org_id uuid;
  op_wo_id uuid;
  op_org_id uuid;
BEGIN
  SELECT pwo."organization_id"
    INTO wo_org_id
    FROM "public"."production_work_orders" pwo
   WHERE pwo."id" = NEW."work_order_id";

  IF NOT FOUND OR NEW."organization_id" IS DISTINCT FROM wo_org_id THEN
    RAISE EXCEPTION 'Work order child record violates organization isolation for work_order_id %.',
      NEW."work_order_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."operation_id" IS NOT NULL THEN
    SELECT op."work_order_id", op."organization_id"
      INTO op_wo_id, op_org_id
      FROM "public"."work_order_operations" op
     WHERE op."id" = NEW."operation_id";

    IF NOT FOUND OR op_wo_id IS DISTINCT FROM NEW."work_order_id" OR op_org_id IS DISTINCT FROM NEW."organization_id" THEN
      RAISE EXCEPTION 'Work order child operation_id % does not belong to work_order_id %.',
        NEW."operation_id", NEW."work_order_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_wo_entries_org" ON "public"."work_order_production_entries";--> statement-breakpoint
CREATE TRIGGER "trg_guard_wo_entries_org"
BEFORE INSERT OR UPDATE ON "public"."work_order_production_entries"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_prod_child_org"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_wo_history_org" ON "public"."work_order_status_history";--> statement-breakpoint
CREATE TRIGGER "trg_guard_wo_history_org"
BEFORE INSERT ON "public"."work_order_status_history"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_prod_child_org"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_wo_docs_org" ON "public"."work_order_documents";--> statement-breakpoint
CREATE TRIGGER "trg_guard_wo_docs_org"
BEFORE INSERT OR UPDATE ON "public"."work_order_documents"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_prod_child_org"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_qc_wo_authoritative_link"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  pwo_org_id uuid;
  rtg_org_id uuid;
BEGIN
  IF NEW."ownership_mode"::text = 'MODULE_11_AUTHORITATIVE' THEN
    IF NEW."authoritative_work_order_id" IS NULL THEN
      RAISE EXCEPTION 'MODULE_11_AUTHORITATIVE QC work order % requires authoritative_work_order_id.',
        NEW."work_order_number"
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT pwo."organization_id"
      INTO pwo_org_id
      FROM "public"."production_work_orders" pwo
     WHERE pwo."id" = NEW."authoritative_work_order_id";

    IF NOT FOUND OR pwo_org_id IS DISTINCT FROM NEW."organization_id" THEN
      RAISE EXCEPTION 'QC work order % authoritative_work_order_id % violates organization isolation.',
        NEW."work_order_number", NEW."authoritative_work_order_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."authoritative_routing_id" IS NOT NULL THEN
    SELECT r."organization_id"
      INTO rtg_org_id
      FROM "public"."routing_headers" r
     WHERE r."id" = NEW."authoritative_routing_id";

    IF NOT FOUND OR rtg_org_id IS DISTINCT FROM NEW."organization_id" THEN
      RAISE EXCEPTION 'QC work order % authoritative_routing_id % violates organization isolation.',
        NEW."work_order_number", NEW."authoritative_routing_id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_qc_wo_authoritative_link" ON "public"."qc_production_work_orders";--> statement-breakpoint
CREATE TRIGGER "trg_guard_qc_wo_authoritative_link"
BEFORE INSERT OR UPDATE ON "public"."qc_production_work_orders"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_qc_wo_authoritative_link"();
