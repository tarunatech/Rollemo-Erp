ALTER TABLE "quotation_documents" DROP CONSTRAINT "quotation_documents_quotation_id_quotation_headers_id_fk";
--> statement-breakpoint
ALTER TABLE "quotation_item_charges" DROP CONSTRAINT "quotation_item_charges_quotation_id_quotation_headers_id_fk";
--> statement-breakpoint
ALTER TABLE "quotation_items" DROP CONSTRAINT "quotation_items_quotation_id_quotation_headers_id_fk";
--> statement-breakpoint
ALTER TABLE "quotation_status_history" DROP CONSTRAINT "quotation_status_history_quotation_id_quotation_headers_id_fk";
--> statement-breakpoint
ALTER TABLE "quotation_terms" DROP CONSTRAINT "quotation_terms_quotation_id_quotation_headers_id_fk";
--> statement-breakpoint
ALTER TABLE "quotation_documents" ADD CONSTRAINT "quotation_documents_quotation_id_quotation_headers_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotation_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_item_charges" ADD CONSTRAINT "quotation_item_charges_quotation_id_quotation_headers_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotation_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_quotation_id_quotation_headers_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotation_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_status_history" ADD CONSTRAINT "quotation_status_history_quotation_id_quotation_headers_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotation_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_terms" ADD CONSTRAINT "quotation_terms_quotation_id_quotation_headers_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotation_headers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_quotation_status_history_append_only"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'quotation_status_history is append-only and cannot be updated or deleted'
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_quotation_status_history_append_only" ON "public"."quotation_status_history";--> statement-breakpoint
CREATE TRIGGER "trg_guard_quotation_status_history_append_only"
BEFORE UPDATE OR DELETE ON "public"."quotation_status_history"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_quotation_status_history_append_only"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_quotation_header_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_transition_allowed boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Quotation header in status % cannot be deleted', OLD.status
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
    OR NEW.quotation_number IS DISTINCT FROM OLD.quotation_number
    OR NEW.revision_number IS DISTINCT FROM OLD.revision_number
    OR NEW.display_number IS DISTINCT FROM OLD.display_number
    OR NEW.supersedes_quotation_id IS DISTINCT FROM OLD.supersedes_quotation_id
    OR NEW.created_by IS DISTINCT FROM OLD.created_by
    OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Quotation header identity and lineage columns are immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status IN ('ACCEPTED', 'CANCELLED', 'SUPERSEDED') THEN
    RAISE EXCEPTION 'Quotation header in terminal status % is immutable', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_transition_allowed := CASE OLD.status
      WHEN 'DRAFT' THEN NEW.status IN ('SUBMITTED_FOR_APPROVAL', 'CANCELLED')
      WHEN 'SUBMITTED_FOR_APPROVAL' THEN NEW.status IN ('APPROVED', 'REJECTED', 'DRAFT', 'CANCELLED')
      WHEN 'APPROVED' THEN NEW.status IN ('ISSUED', 'DRAFT', 'CANCELLED')
      WHEN 'REJECTED' THEN NEW.status IN ('DRAFT', 'CANCELLED', 'SUPERSEDED')
      WHEN 'ISSUED' THEN NEW.status IN ('SENT', 'ACCEPTED', 'EXPIRED', 'CANCELLED', 'SUPERSEDED')
      WHEN 'SENT' THEN NEW.status IN ('ACCEPTED', 'EXPIRED', 'CANCELLED', 'SUPERSEDED')
      WHEN 'EXPIRED' THEN NEW.status IN ('SUPERSEDED')
      ELSE false
    END;

    IF NOT v_transition_allowed THEN
      RAISE EXCEPTION 'Quotation status transition from % to % is prohibited', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Direct non-transition update on quotation header in status % is prohibited', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status <> 'DRAFT' OR NEW.status <> 'DRAFT' THEN
    IF NEW.contact_id IS DISTINCT FROM OLD.contact_id
      OR NEW.primary_rfq_id IS DISTINCT FROM OLD.primary_rfq_id
      OR NEW.customer_name_snapshot IS DISTINCT FROM OLD.customer_name_snapshot
      OR NEW.customer_gstin_snapshot IS DISTINCT FROM OLD.customer_gstin_snapshot
      OR NEW.customer_state_snapshot IS DISTINCT FROM OLD.customer_state_snapshot
      OR NEW.customer_country_snapshot IS DISTINCT FROM OLD.customer_country_snapshot
      OR NEW.billing_address_snapshot IS DISTINCT FROM OLD.billing_address_snapshot
      OR NEW.shipping_address_snapshot IS DISTINCT FROM OLD.shipping_address_snapshot
      OR NEW.contact_name_snapshot IS DISTINCT FROM OLD.contact_name_snapshot
      OR NEW.contact_email_snapshot IS DISTINCT FROM OLD.contact_email_snapshot
      OR NEW.contact_phone_snapshot IS DISTINCT FROM OLD.contact_phone_snapshot
      OR NEW.issuer_legal_name_snapshot IS DISTINCT FROM OLD.issuer_legal_name_snapshot
      OR NEW.issuer_gstin_snapshot IS DISTINCT FROM OLD.issuer_gstin_snapshot
      OR NEW.issuer_state_snapshot IS DISTINCT FROM OLD.issuer_state_snapshot
      OR NEW.issuer_country_snapshot IS DISTINCT FROM OLD.issuer_country_snapshot
      OR NEW.issuer_address_snapshot IS DISTINCT FROM OLD.issuer_address_snapshot
      OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
      OR NEW.exchange_rate_to_inr IS DISTINCT FROM OLD.exchange_rate_to_inr
      OR NEW.validity_days IS DISTINCT FROM OLD.validity_days
      OR NEW.tax_regime IS DISTINCT FROM OLD.tax_regime
      OR NEW.gst_supply_type IS DISTINCT FROM OLD.gst_supply_type
      OR NEW.place_of_supply_state IS DISTINCT FROM OLD.place_of_supply_state
      OR NEW.header_discount_type IS DISTINCT FROM OLD.header_discount_type
      OR NEW.header_discount_value IS DISTINCT FROM OLD.header_discount_value
      OR NEW.rounding_step IS DISTINCT FROM OLD.rounding_step
      OR NEW.lines_subtotal IS DISTINCT FROM OLD.lines_subtotal
      OR NEW.one_time_tooling_subtotal IS DISTINCT FROM OLD.one_time_tooling_subtotal
      OR NEW.one_time_charges_subtotal IS DISTINCT FROM OLD.one_time_charges_subtotal
      OR NEW.discount_total IS DISTINCT FROM OLD.discount_total
      OR NEW.taxable_subtotal IS DISTINCT FROM OLD.taxable_subtotal
      OR NEW.cgst_total IS DISTINCT FROM OLD.cgst_total
      OR NEW.sgst_total IS DISTINCT FROM OLD.sgst_total
      OR NEW.igst_total IS DISTINCT FROM OLD.igst_total
      OR NEW.tax_total IS DISTINCT FROM OLD.tax_total
      OR NEW.rounding_adjustment IS DISTINCT FROM OLD.rounding_adjustment
      OR NEW.grand_total IS DISTINCT FROM OLD.grand_total
      OR NEW.calculation_hash IS DISTINCT FROM OLD.calculation_hash
      OR NEW.calculated_at IS DISTINCT FROM OLD.calculated_at
      OR NEW.calculated_by IS DISTINCT FROM OLD.calculated_by
      OR NEW.revision_reason IS DISTINCT FROM OLD.revision_reason THEN
      RAISE EXCEPTION 'Frozen commercial snapshot and financial totals cannot change once leaving DRAFT'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF OLD.status IN ('ISSUED', 'SENT', 'EXPIRED') THEN
    IF NEW.issue_date IS DISTINCT FROM OLD.issue_date
      OR NEW.valid_until IS DISTINCT FROM OLD.valid_until
      OR NEW.submitted_by IS DISTINCT FROM OLD.submitted_by
      OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
      OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
      OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
      OR NEW.approval_notes IS DISTINCT FROM OLD.approval_notes
      OR NEW.rejected_by IS DISTINCT FROM OLD.rejected_by
      OR NEW.rejected_at IS DISTINCT FROM OLD.rejected_at
      OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
      OR NEW.issued_by IS DISTINCT FROM OLD.issued_by
      OR NEW.issued_at IS DISTINCT FROM OLD.issued_at
      OR NEW.internal_notes IS DISTINCT FROM OLD.internal_notes THEN
      RAISE EXCEPTION 'Issued quotation dates, approvals, and notes are immutable'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_quotation_header_immutability" ON "public"."quotation_headers";--> statement-breakpoint
CREATE TRIGGER "trg_guard_quotation_header_immutability"
BEFORE UPDATE OR DELETE ON "public"."quotation_headers"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_quotation_header_immutability"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_quotation_child_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_quotation_id uuid;
  v_status public.quotation_status;
BEGIN
  v_quotation_id := COALESCE(NEW.quotation_id, OLD.quotation_id);
  SELECT status INTO v_status
  FROM public.quotation_headers
  WHERE id = v_quotation_id;

  IF v_status IS NULL OR v_status <> 'DRAFT' THEN
    RAISE EXCEPTION '% rows are immutable when parent quotation status is %', TG_TABLE_NAME, COALESCE(v_status::text, '<missing>')
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_quotation_items_immutability" ON "public"."quotation_items";--> statement-breakpoint
CREATE TRIGGER "trg_guard_quotation_items_immutability"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."quotation_items"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_quotation_child_immutability"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_quotation_item_charges_immutability" ON "public"."quotation_item_charges";--> statement-breakpoint
CREATE TRIGGER "trg_guard_quotation_item_charges_immutability"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."quotation_item_charges"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_quotation_child_immutability"();--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_quotation_terms_immutability" ON "public"."quotation_terms";--> statement-breakpoint
CREATE TRIGGER "trg_guard_quotation_terms_immutability"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."quotation_terms"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_quotation_child_immutability"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_quotation_documents_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_status public.quotation_status;
  v_rev integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT status, revision_number INTO v_status, v_rev
    FROM public.quotation_headers
    WHERE id = NEW.quotation_id;

    IF v_status IS NULL THEN
      RAISE EXCEPTION 'Target quotation header % does not exist', NEW.quotation_id
        USING ERRCODE = 'foreign_key_violation';
    END IF;
    IF NEW.revision_number <> v_rev THEN
      RAISE EXCEPTION 'Document revision_number (%) does not match quotation revision_number (%)', NEW.revision_number, v_rev
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.is_official_issued_copy AND v_status NOT IN ('APPROVED', 'ISSUED', 'SENT') THEN
      RAISE EXCEPTION 'Official issued PDF cannot be attached when quotation status is %', v_status
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.is_official_issued_copy
      OR NEW.quotation_id IS DISTINCT FROM OLD.quotation_id
      OR NEW.document_id IS DISTINCT FROM OLD.document_id
      OR NEW.document_kind IS DISTINCT FROM OLD.document_kind
      OR NEW.revision_number IS DISTINCT FROM OLD.revision_number THEN
      RAISE EXCEPTION 'Official or existing quotation document references are immutable'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  SELECT status INTO v_status
  FROM public.quotation_headers
  WHERE id = OLD.quotation_id;

  IF OLD.is_official_issued_copy OR v_status IN ('ISSUED', 'SENT', 'ACCEPTED', 'EXPIRED', 'CANCELLED', 'SUPERSEDED') THEN
    RAISE EXCEPTION 'Cannot delete quotation document link for official copy or quotation in status %', v_status
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN OLD;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_quotation_documents_integrity" ON "public"."quotation_documents";--> statement-breakpoint
CREATE TRIGGER "trg_guard_quotation_documents_integrity"
BEFORE INSERT OR UPDATE OR DELETE ON "public"."quotation_documents"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_quotation_documents_integrity"();