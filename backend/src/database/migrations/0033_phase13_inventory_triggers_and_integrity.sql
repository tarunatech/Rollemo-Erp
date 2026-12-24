ALTER TABLE "inventory_lots" DROP CONSTRAINT "inv_lots_qc_status_chk";--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inv_lots_hold_no_avail_chk" CHECK (("inventory_lots"."has_qc_hold" = false AND "inventory_lots"."has_expiry_hold" = false) OR "inventory_lots"."available_qty" = 0);--> statement-breakpoint
ALTER TABLE "inventory_lots" ADD CONSTRAINT "inv_lots_qc_status_chk" CHECK (("inventory_lots"."quality_status" = 'REJECTED' AND "inventory_lots"."quarantined_qty" = 0 AND "inventory_lots"."available_qty" = 0 AND "inventory_lots"."reserved_qty" = 0 AND "inventory_lots"."consumed_qty" = 0 AND ("inventory_lots"."rejected_qty" + "inventory_lots"."supplier_returned_qty") > 0) OR ("inventory_lots"."quality_status" = 'ACCEPTED' AND "inventory_lots"."quarantined_qty" = 0 AND "inventory_lots"."has_qc_hold" = false AND "inventory_lots"."has_expiry_hold" = false AND NOT ("inventory_lots"."available_qty" = 0 AND "inventory_lots"."reserved_qty" = 0 AND "inventory_lots"."consumed_qty" = 0 AND ("inventory_lots"."rejected_qty" + "inventory_lots"."supplier_returned_qty") > 0)) OR ("inventory_lots"."quality_status" = 'PARTIALLY_ACCEPTED' AND "inventory_lots"."quarantined_qty" > 0 AND ("inventory_lots"."available_qty" + "inventory_lots"."reserved_qty") > 0) OR ("inventory_lots"."quality_status" = 'QUARANTINED' AND "inventory_lots"."available_qty" = 0 AND ("inventory_lots"."has_qc_hold" = true OR "inventory_lots"."has_expiry_hold" = true) AND ("inventory_lots"."quarantined_qty" > 0 OR "inventory_lots"."reserved_qty" > 0 OR (("inventory_lots"."available_qty" + "inventory_lots"."reserved_qty" + "inventory_lots"."quarantined_qty") = 0 AND NOT ("inventory_lots"."consumed_qty" = 0 AND ("inventory_lots"."rejected_qty" + "inventory_lots"."supplier_returned_qty") > 0)))) OR ("inventory_lots"."quality_status" = 'PENDING_QC' AND "inventory_lots"."quarantined_qty" > 0 AND "inventory_lots"."available_qty" = 0 AND "inventory_lots"."reserved_qty" = 0 AND "inventory_lots"."has_qc_hold" = false AND "inventory_lots"."has_expiry_hold" = false));
--> statement-breakpoint

-- Module 13 Inventory & FIFO — Database-Level Immutability, Conservation & Ceiling Triggers

CREATE OR REPLACE FUNCTION "public"."fn_guard_inv_append_only"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Audit-controlled inventory record %.% is append-only and cannot be %.',
    TG_TABLE_NAME, OLD."id", TG_OP
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_ledger_immutable" ON "public"."inventory_stock_ledger";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_ledger_immutable"
BEFORE UPDATE OR DELETE ON "public"."inventory_stock_ledger"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_append_only"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_qc_apps_immutable" ON "public"."inventory_lot_qc_applications";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_qc_apps_immutable"
BEFORE UPDATE OR DELETE ON "public"."inventory_lot_qc_applications"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_append_only"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_rcpt_rev_lines_immutable" ON "public"."inventory_receipt_reversal_lines";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_rcpt_rev_lines_immutable"
BEFORE UPDATE OR DELETE ON "public"."inventory_receipt_reversal_lines"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_append_only"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_iss_rev_allocs_immutable" ON "public"."inventory_issue_reversal_allocations";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_iss_rev_allocs_immutable"
BEFORE UPDATE OR DELETE ON "public"."inventory_issue_reversal_allocations"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_append_only"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_ret_rev_allocs_immutable" ON "public"."inventory_return_reversal_allocations";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_ret_rev_allocs_immutable"
BEFORE UPDATE OR DELETE ON "public"."inventory_return_reversal_allocations"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_append_only"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_sup_ret_lines_immutable" ON "public"."inventory_supplier_return_lines";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_sup_ret_lines_immutable"
BEFORE UPDATE OR DELETE ON "public"."inventory_supplier_return_lines"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_append_only"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_rcpt_revs_immutable" ON "public"."inventory_receipt_reversals";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_rcpt_revs_immutable"
BEFORE UPDATE OR DELETE ON "public"."inventory_receipt_reversals"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_append_only"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_iss_revs_immutable" ON "public"."inventory_issue_reversals";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_iss_revs_immutable"
BEFORE UPDATE OR DELETE ON "public"."inventory_issue_reversals"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_append_only"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_ret_revs_immutable" ON "public"."inventory_return_reversals";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_ret_revs_immutable"
BEFORE UPDATE OR DELETE ON "public"."inventory_return_reversals"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_append_only"();--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_sup_rets_immutable" ON "public"."inventory_supplier_returns";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_sup_rets_immutable"
BEFORE UPDATE OR DELETE ON "public"."inventory_supplier_returns"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_append_only"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_inv_adjustment_lifecycle"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Inventory adjustment % cannot be deleted.', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD."status" = 'REVERSED' THEN
    RAISE EXCEPTION 'Reversed inventory adjustment % is immutable.', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."status" IS DISTINCT FROM 'REVERSED'
     OR NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
     OR NEW."adjustment_number" IS DISTINCT FROM OLD."adjustment_number"
     OR NEW."item_config_id" IS DISTINCT FROM OLD."item_config_id"
     OR NEW."lot_id" IS DISTINCT FROM OLD."lot_id"
     OR NEW."adjustment_type" IS DISTINCT FROM OLD."adjustment_type"
     OR NEW."uom" IS DISTINCT FROM OLD."uom"
     OR NEW."qty" IS DISTINCT FROM OLD."qty"
     OR NEW."unit_cost_inr" IS DISTINCT FROM OLD."unit_cost_inr"
     OR NEW."extended_cost_inr" IS DISTINCT FROM OLD."extended_cost_inr"
     OR NEW."reason_code" IS DISTINCT FROM OLD."reason_code"
     OR NEW."reason_notes" IS DISTINCT FROM OLD."reason_notes"
     OR NEW."adjusted_by_user_id" IS DISTINCT FROM OLD."adjusted_by_user_id"
     OR NEW."adjusted_at" IS DISTINCT FROM OLD."adjusted_at" THEN
    RAISE EXCEPTION 'Inventory adjustment % can only transition from POSTED to REVERSED without altering posted figures.', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_adjustment_lifecycle" ON "public"."inventory_adjustments";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_adjustment_lifecycle"
BEFORE UPDATE OR DELETE ON "public"."inventory_adjustments"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_adjustment_lifecycle"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_inv_item_config_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  has_tx boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM "public"."inventory_lots" WHERE "item_config_id" = OLD."id")
       OR EXISTS (SELECT 1 FROM "public"."inventory_receipt_lines" WHERE "item_config_id" = OLD."id")
       OR EXISTS (SELECT 1 FROM "public"."inventory_stock_ledger" WHERE "item_config_id" = OLD."id") THEN
      RAISE EXCEPTION 'Inventory item configuration % has stock history and cannot be deleted.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  SELECT EXISTS (SELECT 1 FROM "public"."inventory_lots" WHERE "item_config_id" = OLD."id")
      OR EXISTS (SELECT 1 FROM "public"."inventory_receipt_lines" WHERE "item_config_id" = OLD."id")
      OR EXISTS (SELECT 1 FROM "public"."inventory_stock_ledger" WHERE "item_config_id" = OLD."id")
    INTO has_tx;

  IF has_tx AND (
    NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
    OR NEW."item_kind" IS DISTINCT FROM OLD."item_kind"
    OR NEW."part_id" IS DISTINCT FROM OLD."part_id"
    OR NEW."raw_material_id" IS DISTINCT FROM OLD."raw_material_id"
    OR NEW."raw_material_size_id" IS DISTINCT FROM OLD."raw_material_size_id"
    OR NEW."base_uom" IS DISTINCT FROM OLD."base_uom"
  ) THEN
    RAISE EXCEPTION 'Inventory item configuration % base_uom and item identity are immutable once stock lots or ledger rows exist.', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_item_config_integrity" ON "public"."inventory_item_configs";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_item_config_integrity"
BEFORE UPDATE OR DELETE ON "public"."inventory_item_configs"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_item_config_integrity"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_inv_uom_conversion_immutable"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  is_used boolean := false;
BEGIN
  SELECT EXISTS (
    SELECT 1
      FROM "public"."inventory_receipt_lines" rl
     WHERE rl."organization_id" = OLD."organization_id"
       AND rl."item_config_id" = OLD."item_config_id"
       AND upper(btrim(rl."entered_uom")) = upper(btrim(OLD."from_uom"))
  ) INTO is_used;

  IF TG_OP = 'DELETE' THEN
    IF is_used THEN
      RAISE EXCEPTION 'UOM conversion % (%) is referenced by historical receipts and cannot be deleted.', OLD."id", OLD."from_uom"
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF is_used AND (
    NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
    OR NEW."item_config_id" IS DISTINCT FROM OLD."item_config_id"
    OR upper(btrim(NEW."from_uom")) IS DISTINCT FROM upper(btrim(OLD."from_uom"))
    OR NEW."to_base_factor" IS DISTINCT FROM OLD."to_base_factor"
  ) THEN
    RAISE EXCEPTION 'UOM conversion % (%) is referenced by historical receipts; deactivate it instead of mutating factor or UOM.', OLD."id", OLD."from_uom"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_uom_conversion_immutable" ON "public"."inventory_uom_conversions";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_uom_conversion_immutable"
BEFORE UPDATE OR DELETE ON "public"."inventory_uom_conversions"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_uom_conversion_immutable"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_inv_lot_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  cfg_uom varchar(30);
  ist_today date := (NOW() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  SELECT c."base_uom"
    INTO cfg_uom
    FROM "public"."inventory_item_configs" c
   WHERE c."organization_id" = NEW."organization_id"
     AND c."id" = NEW."item_config_id";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory item config % not found for organization %.', NEW."item_config_id", NEW."organization_id"
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF NEW."uom" IS DISTINCT FROM cfg_uom THEN
    RAISE EXCEPTION 'Lot UOM (%) must equal configured item base_uom (%).', NEW."uom", cfg_uom
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD."has_expiry_hold" = true AND NEW."has_expiry_hold" = false THEN
    IF NEW."expiry_date" IS NOT NULL AND NEW."expiry_date" < ist_today THEN
      RAISE EXCEPTION 'Cannot clear has_expiry_hold on lot % while expiry_date (%) is before Asia/Kolkata date (%).',
        NEW."lot_number", NEW."expiry_date", ist_today
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_lot_integrity" ON "public"."inventory_lots";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_lot_integrity"
BEFORE INSERT OR UPDATE ON "public"."inventory_lots"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_lot_integrity"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_inv_rcpt_rev_line_ceiling"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  rline_base numeric(14, 4);
  rline_lot uuid;
  already_rev numeric(14, 4);
  lot_has_adj numeric(14, 4);
BEGIN
  SELECT rl."base_qty", rl."lot_id"
    INTO rline_base, rline_lot
    FROM "public"."inventory_receipt_lines" rl
   WHERE rl."organization_id" = NEW."organization_id"
     AND rl."id" = NEW."receipt_line_id";

  IF NOT FOUND OR rline_lot IS DISTINCT FROM NEW."lot_id" THEN
    RAISE EXCEPTION 'Receipt reversal line % does not match receipt line % and lot %.', NEW."id", NEW."receipt_line_id", NEW."lot_id"
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT l."adjusted_net_qty"
    INTO lot_has_adj
    FROM "public"."inventory_lots" l
   WHERE l."organization_id" = NEW."organization_id"
     AND l."id" = NEW."lot_id";

  IF lot_has_adj IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'Cannot reverse receipt line % while lot % has non-zero net adjustments (%).', NEW."receipt_line_id", NEW."lot_id", lot_has_adj
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(SUM("reversed_qty"), 0)
    INTO already_rev
    FROM "public"."inventory_receipt_reversal_lines"
   WHERE "receipt_line_id" = NEW."receipt_line_id";

  IF (already_rev + NEW."reversed_qty") > rline_base THEN
    RAISE EXCEPTION 'Receipt reversal total (%) exceeds original receipt line base_qty (%).',
      (already_rev + NEW."reversed_qty"), rline_base
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_rcpt_rev_line_ceiling" ON "public"."inventory_receipt_reversal_lines";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_rcpt_rev_line_ceiling"
BEFORE INSERT ON "public"."inventory_receipt_reversal_lines"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_rcpt_rev_line_ceiling"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_inv_iss_rev_alloc_ceiling"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  ia_issued numeric(14, 4);
  ia_returned numeric(14, 4);
  ia_lot uuid;
  already_rev numeric(14, 4);
  lot_qc_hold boolean;
  lot_exp_hold boolean;
  lot_exp_date date;
  ist_today date := (NOW() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  SELECT ia."issued_qty", ia."returned_qty", ia."lot_id"
    INTO ia_issued, ia_returned, ia_lot
    FROM "public"."inventory_issue_allocations" ia
   WHERE ia."organization_id" = NEW."organization_id"
     AND ia."id" = NEW."issue_allocation_id";

  IF NOT FOUND OR ia_lot IS DISTINCT FROM NEW."lot_id" THEN
    RAISE EXCEPTION 'Issue reversal allocation does not match issue_allocation_id % and lot_id %.',
      NEW."issue_allocation_id", NEW."lot_id"
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(SUM("reversed_qty"), 0)
    INTO already_rev
    FROM "public"."inventory_issue_reversal_allocations"
   WHERE "issue_allocation_id" = NEW."issue_allocation_id";

  IF (already_rev + NEW."reversed_qty" + ia_returned) > ia_issued THEN
    RAISE EXCEPTION 'Issue reversal (%) + returned (%) exceeds issued_qty (%).',
      (already_rev + NEW."reversed_qty"), ia_returned, ia_issued
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT l."has_qc_hold", l."has_expiry_hold", l."expiry_date"
    INTO lot_qc_hold, lot_exp_hold, lot_exp_date
    FROM "public"."inventory_lots" l
   WHERE l."organization_id" = NEW."organization_id"
     AND l."id" = NEW."lot_id";

  IF (lot_qc_hold = true OR lot_exp_hold = true OR (lot_exp_date IS NOT NULL AND lot_exp_date < ist_today))
     AND NEW."restored_bucket" IS DISTINCT FROM 'QUARANTINED' THEN
    RAISE EXCEPTION 'Issue reversal on held or expired lot % must restore into QUARANTINED.', NEW."lot_id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_iss_rev_alloc_ceiling" ON "public"."inventory_issue_reversal_allocations";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_iss_rev_alloc_ceiling"
BEFORE INSERT ON "public"."inventory_issue_reversal_allocations"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_iss_rev_alloc_ceiling"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_inv_ret_alloc_ceiling"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  ia_issued numeric(14, 4);
  ia_reversed numeric(14, 4);
  ia_lot uuid;
  already_ret numeric(14, 4);
  ret_req_qc boolean;
  lot_qc_hold boolean;
  lot_exp_hold boolean;
  lot_qc_status text;
  lot_exp_date date;
  ist_today date := (NOW() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  SELECT r."requires_qc"
    INTO ret_req_qc
    FROM "public"."inventory_returns" r
   WHERE r."organization_id" = NEW."organization_id"
     AND r."id" = NEW."return_id";

  SELECT ia."issued_qty", ia."reversed_qty", ia."lot_id"
    INTO ia_issued, ia_reversed, ia_lot
    FROM "public"."inventory_issue_allocations" ia
   WHERE ia."organization_id" = NEW."organization_id"
     AND ia."id" = NEW."issue_allocation_id";

  IF NOT FOUND OR ia_lot IS DISTINCT FROM NEW."lot_id" THEN
    RAISE EXCEPTION 'Return allocation does not match issue_allocation_id % and lot_id %.',
      NEW."issue_allocation_id", NEW."lot_id"
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(SUM("returned_qty"), 0)
    INTO already_ret
    FROM "public"."inventory_return_allocations"
   WHERE "issue_allocation_id" = NEW."issue_allocation_id";

  IF (already_ret + NEW."returned_qty" + ia_reversed) > ia_issued THEN
    RAISE EXCEPTION 'Shop-floor return (%) + reversed (%) exceeds issued_qty (%).',
      (already_ret + NEW."returned_qty"), ia_reversed, ia_issued
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT l."has_qc_hold", l."has_expiry_hold", l."quality_status"::text, l."expiry_date"
    INTO lot_qc_hold, lot_exp_hold, lot_qc_status, lot_exp_date
    FROM "public"."inventory_lots" l
   WHERE l."organization_id" = NEW."organization_id"
     AND l."id" = NEW."lot_id";

  IF (
    ret_req_qc = true
    OR lot_qc_hold = true
    OR lot_exp_hold = true
    OR lot_qc_status = 'PENDING_QC'
    OR (lot_exp_date IS NOT NULL AND lot_exp_date < ist_today)
  ) AND NEW."restored_bucket" IS DISTINCT FROM 'QUARANTINED' THEN
    RAISE EXCEPTION 'Shop-floor return requiring QC or on held/expired lot % must restore into QUARANTINED.', NEW."lot_id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_ret_alloc_ceiling" ON "public"."inventory_return_allocations";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_ret_alloc_ceiling"
BEFORE INSERT ON "public"."inventory_return_allocations"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_ret_alloc_ceiling"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_inv_ret_rev_alloc_ceiling"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  ra_returned numeric(14, 4);
  ra_lot uuid;
  already_rev numeric(14, 4);
  lot_qc_hold boolean;
  lot_exp_hold boolean;
BEGIN
  SELECT ra."returned_qty", ra."lot_id"
    INTO ra_returned, ra_lot
    FROM "public"."inventory_return_allocations" ra
   WHERE ra."organization_id" = NEW."organization_id"
     AND ra."id" = NEW."return_allocation_id";

  IF NOT FOUND OR ra_lot IS DISTINCT FROM NEW."lot_id" THEN
    RAISE EXCEPTION 'Return reversal allocation does not match return_allocation_id % and lot_id %.',
      NEW."return_allocation_id", NEW."lot_id"
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(SUM("reversed_qty"), 0)
    INTO already_rev
    FROM "public"."inventory_return_reversal_allocations"
   WHERE "return_allocation_id" = NEW."return_allocation_id";

  IF (already_rev + NEW."reversed_qty") > ra_returned THEN
    RAISE EXCEPTION 'Return reversal (%) exceeds return allocation returned_qty (%).',
      (already_rev + NEW."reversed_qty"), ra_returned
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT l."has_qc_hold", l."has_expiry_hold"
    INTO lot_qc_hold, lot_exp_hold
    FROM "public"."inventory_lots" l
   WHERE l."organization_id" = NEW."organization_id"
     AND l."id" = NEW."lot_id";

  IF (lot_qc_hold = true OR lot_exp_hold = true)
     AND NEW."source_bucket" IS DISTINCT FROM 'QUARANTINED' THEN
    RAISE EXCEPTION 'Return reversal on held/expired lot % must draw from QUARANTINED.', NEW."lot_id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_ret_rev_alloc_ceiling" ON "public"."inventory_return_reversal_allocations";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_ret_rev_alloc_ceiling"
BEFORE INSERT ON "public"."inventory_return_reversal_allocations"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_ret_rev_alloc_ceiling"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_inv_ledger_consistency"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  lot_uom varchar(30);
  j jsonb := NEW."balance_after_lot_json";
  lhs numeric(18, 4);
  rhs numeric(18, 4);
  on_hand numeric(18, 4);
BEGIN
  SELECT l."uom"
    INTO lot_uom
    FROM "public"."inventory_lots" l
   WHERE l."organization_id" = NEW."organization_id"
     AND l."id" = NEW."lot_id"
     AND l."item_config_id" = NEW."item_config_id";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ledger entry references missing lot % for item % in organization %.',
      NEW."lot_id", NEW."item_config_id", NEW."organization_id"
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF NEW."uom" IS DISTINCT FROM lot_uom THEN
    RAISE EXCEPTION 'Ledger UOM (%) must equal lot UOM (%).', NEW."uom", lot_uom
      USING ERRCODE = 'check_violation';
  END IF;

  lhs := (j->>'availableQty')::numeric + (j->>'reservedQty')::numeric + (j->>'consumedQty')::numeric
       + (j->>'quarantinedQty')::numeric + (j->>'rejectedQty')::numeric
       + (j->>'supplierReturnedQty')::numeric + (j->>'receiptReversedQty')::numeric
       + (j->>'returnReversedQty')::numeric;
  rhs := (j->>'receivedQty')::numeric + (j->>'returnedQty')::numeric + (j->>'adjustedNetQty')::numeric;
  on_hand := (j->>'availableQty')::numeric + (j->>'reservedQty')::numeric + (j->>'quarantinedQty')::numeric;

  IF lhs <> rhs OR (j->>'onHandQty')::numeric <> on_hand THEN
    RAISE EXCEPTION 'Ledger balance_after_lot_json fails quantity conservation (% <> % or onHand % <> %).',
      lhs, rhs, (j->>'onHandQty')::numeric, on_hand
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_ledger_consistency" ON "public"."inventory_stock_ledger";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_ledger_consistency"
BEFORE INSERT ON "public"."inventory_stock_ledger"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_ledger_consistency"();
