ALTER TABLE "inventory_adjustments" ADD COLUMN "approved_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "inventory_adjustments" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "inventory_stock_ledger" ADD COLUMN "request_idempotency_key" varchar(120);--> statement-breakpoint
ALTER TABLE "inventory_adjustments" ADD CONSTRAINT "inventory_adjustments_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "inv_ledger_res_req_idem_idx" ON "inventory_stock_ledger" USING btree ("organization_id","reservation_id","request_idempotency_key") WHERE "inventory_stock_ledger"."reservation_id" IS NOT NULL AND "inventory_stock_ledger"."request_idempotency_key" IS NOT NULL;
--> statement-breakpoint

-- Module 13 Remediation Hardening (M13-16 & M13-17): Locking Ceiling Triggers, Document Immutability & Adjustment Approval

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

  IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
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
    RAISE EXCEPTION 'Inventory adjustment % posted figures cannot be altered.', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."status" = 'POSTED' THEN
    IF OLD."approved_by_user_id" IS NOT NULL AND (
      NEW."approved_by_user_id" IS DISTINCT FROM OLD."approved_by_user_id"
      OR NEW."approved_at" IS DISTINCT FROM OLD."approved_at"
    ) THEN
      RAISE EXCEPTION 'Inventory adjustment % approval metadata is already recorded and immutable.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."approved_by_user_id" IS NULL OR NEW."approved_at" IS NULL THEN
      RAISE EXCEPTION 'Inventory adjustment % POSTED update can only record non-null approval metadata.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW."status" IS DISTINCT FROM 'REVERSED' THEN
    RAISE EXCEPTION 'Inventory adjustment % can only transition from POSTED to REVERSED.', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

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
    OR NEW."item_key" IS DISTINCT FROM OLD."item_key"
    OR NEW."base_uom" IS DISTINCT FROM OLD."base_uom"
  ) THEN
    RAISE EXCEPTION 'Inventory item configuration % base_uom, item_key, and item identity are immutable once stock lots or ledger rows exist.', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_inv_lot_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  cfg_uom varchar(30);
  ist_today date := (NOW() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Inventory lot % cannot be deleted.', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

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

  IF TG_OP = 'UPDATE' THEN
    IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."item_config_id" IS DISTINCT FROM OLD."item_config_id"
       OR NEW."lot_number" IS DISTINCT FROM OLD."lot_number"
       OR NEW."receipt_id" IS DISTINCT FROM OLD."receipt_id"
       OR NEW."received_qty" IS DISTINCT FROM OLD."received_qty"
       OR NEW."unit_cost_inr" IS DISTINCT FROM OLD."unit_cost_inr"
       OR NEW."uom" IS DISTINCT FROM OLD."uom"
       OR NEW."received_at" IS DISTINCT FROM OLD."received_at" THEN
      RAISE EXCEPTION 'Inventory lot % core identity, received_qty, and unit_cost_inr are immutable.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD."has_expiry_hold" = true AND NEW."has_expiry_hold" = false THEN
      IF NEW."expiry_date" IS NOT NULL AND NEW."expiry_date" < ist_today THEN
        RAISE EXCEPTION 'Cannot clear has_expiry_hold on lot % while expiry_date (%) is before Asia/Kolkata date (%).',
          NEW."lot_number", NEW."expiry_date", ist_today
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  IF NEW."expiry_date" IS NOT NULL AND NEW."expiry_date" < ist_today AND NEW."available_qty" > 0 THEN
    RAISE EXCEPTION 'Lot % with past expiry_date (%) cannot hold positive available_qty (%).',
      NEW."lot_number", NEW."expiry_date", NEW."available_qty"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_lot_integrity" ON "public"."inventory_lots";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_lot_integrity"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."inventory_lots"
FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_lot_integrity"();--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_inv_tx_doc_immutable"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Inventory transaction document %.% cannot be deleted.', TG_TABLE_NAME, OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_TABLE_NAME = 'inventory_receipts' THEN
    IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."receipt_number" IS DISTINCT FROM OLD."receipt_number"
       OR NEW."receipt_type" IS DISTINCT FROM OLD."receipt_type"
       OR NEW."vendor_id" IS DISTINCT FROM OLD."vendor_id"
       OR NEW."work_order_id" IS DISTINCT FROM OLD."work_order_id"
       OR NEW."source_reference" IS DISTINCT FROM OLD."source_reference"
       OR NEW."notes" IS DISTINCT FROM OLD."notes"
       OR NEW."received_at" IS DISTINCT FROM OLD."received_at"
       OR NEW."received_by_user_id" IS DISTINCT FROM OLD."received_by_user_id" THEN
      RAISE EXCEPTION 'Inventory receipt % identity and header fields are immutable.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF TG_TABLE_NAME = 'inventory_receipt_lines' THEN
    IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."receipt_id" IS DISTINCT FROM OLD."receipt_id"
       OR NEW."line_number" IS DISTINCT FROM OLD."line_number"
       OR NEW."item_config_id" IS DISTINCT FROM OLD."item_config_id"
       OR NEW."lot_id" IS DISTINCT FROM OLD."lot_id"
       OR NEW."entered_uom" IS DISTINCT FROM OLD."entered_uom"
       OR NEW."entered_qty" IS DISTINCT FROM OLD."entered_qty"
       OR NEW."uom_conversion_factor" IS DISTINCT FROM OLD."uom_conversion_factor"
       OR NEW."base_uom" IS DISTINCT FROM OLD."base_uom"
       OR NEW."base_qty" IS DISTINCT FROM OLD."base_qty"
       OR NEW."unit_cost_inr" IS DISTINCT FROM OLD."unit_cost_inr"
       OR NEW."extended_cost_inr" IS DISTINCT FROM OLD."extended_cost_inr"
       OR NEW."qc_eligibility_id" IS DISTINCT FROM OLD."qc_eligibility_id" THEN
      RAISE EXCEPTION 'Inventory receipt line % original quantities and costs are immutable.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF TG_TABLE_NAME = 'inventory_reservations' THEN
    IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."reservation_number" IS DISTINCT FROM OLD."reservation_number"
       OR NEW."item_config_id" IS DISTINCT FROM OLD."item_config_id"
       OR NEW."source_type" IS DISTINCT FROM OLD."source_type"
       OR NEW."uom" IS DISTINCT FROM OLD."uom"
       OR NEW."requested_qty" IS DISTINCT FROM OLD."requested_qty"
       OR NEW."reserved_qty" IS DISTINCT FROM OLD."reserved_qty"
       OR NEW."created_by" IS DISTINCT FROM OLD."created_by" THEN
      RAISE EXCEPTION 'Inventory reservation % identity and reserved_qty are immutable.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF TG_TABLE_NAME = 'inventory_reservation_allocations' THEN
    IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."reservation_id" IS DISTINCT FROM OLD."reservation_id"
       OR NEW."lot_id" IS DISTINCT FROM OLD."lot_id"
       OR NEW."allocated_qty" IS DISTINCT FROM OLD."allocated_qty" THEN
      RAISE EXCEPTION 'Inventory reservation allocation % identity and allocated_qty are immutable.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF TG_TABLE_NAME = 'inventory_issues' THEN
    IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."issue_number" IS DISTINCT FROM OLD."issue_number"
       OR NEW."item_config_id" IS DISTINCT FROM OLD."item_config_id"
       OR NEW."issue_type" IS DISTINCT FROM OLD."issue_type"
       OR NEW."reservation_id" IS DISTINCT FROM OLD."reservation_id"
       OR NEW."work_order_id" IS DISTINCT FROM OLD."work_order_id"
       OR NEW."uom" IS DISTINCT FROM OLD."uom"
       OR NEW."requested_qty" IS DISTINCT FROM OLD."requested_qty"
       OR NEW."issued_qty" IS DISTINCT FROM OLD."issued_qty"
       OR NEW."shortfall_qty" IS DISTINCT FROM OLD."shortfall_qty"
       OR NEW."total_cost_inr" IS DISTINCT FROM OLD."total_cost_inr"
       OR NEW."issued_by_user_id" IS DISTINCT FROM OLD."issued_by_user_id" THEN
      RAISE EXCEPTION 'Inventory issue % original quantities and cost are immutable.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF TG_TABLE_NAME = 'inventory_issue_allocations' THEN
    IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."issue_id" IS DISTINCT FROM OLD."issue_id"
       OR NEW."lot_id" IS DISTINCT FROM OLD."lot_id"
       OR NEW."reservation_allocation_id" IS DISTINCT FROM OLD."reservation_allocation_id"
       OR NEW."fifo_sequence" IS DISTINCT FROM OLD."fifo_sequence"
       OR NEW."issued_qty" IS DISTINCT FROM OLD."issued_qty"
       OR NEW."unit_cost_inr" IS DISTINCT FROM OLD."unit_cost_inr"
       OR NEW."extended_cost_inr" IS DISTINCT FROM OLD."extended_cost_inr" THEN
      RAISE EXCEPTION 'Inventory issue allocation % original quantities and cost are immutable.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF TG_TABLE_NAME = 'inventory_returns' THEN
    IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."return_number" IS DISTINCT FROM OLD."return_number"
       OR NEW."item_config_id" IS DISTINCT FROM OLD."item_config_id"
       OR NEW."issue_id" IS DISTINCT FROM OLD."issue_id"
       OR NEW."work_order_id" IS DISTINCT FROM OLD."work_order_id"
       OR NEW."requires_qc" IS DISTINCT FROM OLD."requires_qc"
       OR NEW."uom" IS DISTINCT FROM OLD."uom"
       OR NEW."returned_qty" IS DISTINCT FROM OLD."returned_qty"
       OR NEW."total_cost_inr" IS DISTINCT FROM OLD."total_cost_inr"
       OR NEW."returned_by_user_id" IS DISTINCT FROM OLD."returned_by_user_id" THEN
      RAISE EXCEPTION 'Inventory return % original quantities and cost are immutable.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF TG_TABLE_NAME = 'inventory_return_allocations' THEN
    IF NEW."organization_id" IS DISTINCT FROM OLD."organization_id"
       OR NEW."return_id" IS DISTINCT FROM OLD."return_id"
       OR NEW."issue_allocation_id" IS DISTINCT FROM OLD."issue_allocation_id"
       OR NEW."lot_id" IS DISTINCT FROM OLD."lot_id"
       OR NEW."restored_bucket" IS DISTINCT FROM OLD."restored_bucket"
       OR NEW."returned_qty" IS DISTINCT FROM OLD."returned_qty"
       OR NEW."unit_cost_inr" IS DISTINCT FROM OLD."unit_cost_inr"
       OR NEW."extended_cost_inr" IS DISTINCT FROM OLD."extended_cost_inr" THEN
      RAISE EXCEPTION 'Inventory return allocation % original quantities and cost are immutable.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

DROP TRIGGER IF EXISTS "trg_guard_inv_receipts_immutable" ON "public"."inventory_receipts";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_receipts_immutable" BEFORE UPDATE OR DELETE ON "public"."inventory_receipts" FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_tx_doc_immutable"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_inv_rcpt_lines_immutable" ON "public"."inventory_receipt_lines";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_rcpt_lines_immutable" BEFORE UPDATE OR DELETE ON "public"."inventory_receipt_lines" FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_tx_doc_immutable"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_inv_res_immutable" ON "public"."inventory_reservations";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_res_immutable" BEFORE UPDATE OR DELETE ON "public"."inventory_reservations" FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_tx_doc_immutable"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_inv_res_allocs_immutable" ON "public"."inventory_reservation_allocations";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_res_allocs_immutable" BEFORE UPDATE OR DELETE ON "public"."inventory_reservation_allocations" FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_tx_doc_immutable"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_inv_issues_immutable" ON "public"."inventory_issues";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_issues_immutable" BEFORE UPDATE OR DELETE ON "public"."inventory_issues" FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_tx_doc_immutable"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_inv_iss_allocs_immutable" ON "public"."inventory_issue_allocations";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_iss_allocs_immutable" BEFORE UPDATE OR DELETE ON "public"."inventory_issue_allocations" FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_tx_doc_immutable"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_inv_returns_immutable" ON "public"."inventory_returns";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_returns_immutable" BEFORE UPDATE OR DELETE ON "public"."inventory_returns" FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_tx_doc_immutable"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_inv_ret_allocs_immutable" ON "public"."inventory_return_allocations";--> statement-breakpoint
CREATE TRIGGER "trg_guard_inv_ret_allocs_immutable" BEFORE UPDATE OR DELETE ON "public"."inventory_return_allocations" FOR EACH ROW EXECUTE FUNCTION "public"."fn_guard_inv_tx_doc_immutable"();--> statement-breakpoint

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
     AND rl."id" = NEW."receipt_line_id"
     FOR UPDATE;

  IF NOT FOUND OR rline_lot IS DISTINCT FROM NEW."lot_id" THEN
    RAISE EXCEPTION 'Receipt reversal line % does not match receipt line % and lot %.', NEW."id", NEW."receipt_line_id", NEW."lot_id"
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT l."adjusted_net_qty"
    INTO lot_has_adj
    FROM "public"."inventory_lots" l
   WHERE l."organization_id" = NEW."organization_id"
     AND l."id" = NEW."lot_id"
     FOR UPDATE;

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
     AND ia."id" = NEW."issue_allocation_id"
     FOR UPDATE;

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
     AND ia."id" = NEW."issue_allocation_id"
     FOR UPDATE;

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
  lot_exp_date date;
  ist_today date := (NOW() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  SELECT ra."returned_qty", ra."lot_id"
    INTO ra_returned, ra_lot
    FROM "public"."inventory_return_allocations" ra
   WHERE ra."organization_id" = NEW."organization_id"
     AND ra."id" = NEW."return_allocation_id"
     FOR UPDATE;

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

  SELECT l."has_qc_hold", l."has_expiry_hold", l."expiry_date"
    INTO lot_qc_hold, lot_exp_hold, lot_exp_date
    FROM "public"."inventory_lots" l
   WHERE l."organization_id" = NEW."organization_id"
     AND l."id" = NEW."lot_id";

  IF (lot_qc_hold = true OR lot_exp_hold = true OR (lot_exp_date IS NOT NULL AND lot_exp_date < ist_today))
     AND NEW."source_bucket" IS DISTINCT FROM 'QUARANTINED' THEN
    RAISE EXCEPTION 'Return reversal on held/expired lot % must draw from QUARANTINED.', NEW."lot_id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."fn_guard_inv_ledger_consistency"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  lot_uom varchar(30);
  rev_lot uuid;
  rev_cfg uuid;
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

  IF NEW."reverses_ledger_id" IS NOT NULL THEN
    SELECT sl."lot_id", sl."item_config_id"
      INTO rev_lot, rev_cfg
      FROM "public"."inventory_stock_ledger" sl
     WHERE sl."organization_id" = NEW."organization_id"
       AND sl."id" = NEW."reverses_ledger_id";
    IF NOT FOUND OR rev_lot IS DISTINCT FROM NEW."lot_id" OR rev_cfg IS DISTINCT FROM NEW."item_config_id" THEN
      RAISE EXCEPTION 'Ledger reverses_ledger_id % must belong to the same organization, item, and lot.',
        NEW."reverses_ledger_id"
        USING ERRCODE = 'check_violation';
    END IF;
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
$$;
