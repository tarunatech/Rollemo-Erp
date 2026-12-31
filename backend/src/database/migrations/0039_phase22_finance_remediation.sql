CREATE TYPE "public"."finance_payment_status" AS ENUM('ACTIVE', 'REVERSED');--> statement-breakpoint
ALTER TABLE "sales_payments" ADD COLUMN "status" "finance_payment_status" DEFAULT 'ACTIVE' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_payments" ADD COLUMN "reversed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sales_payments" ADD COLUMN "reversed_by" uuid;--> statement-breakpoint
ALTER TABLE "sales_payments" ADD COLUMN "reversal_reason" text;--> statement-breakpoint
ALTER TABLE "vendor_payments" ADD COLUMN "status" "finance_payment_status" DEFAULT 'ACTIVE' NOT NULL;--> statement-breakpoint
ALTER TABLE "vendor_payments" ADD COLUMN "reversed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "vendor_payments" ADD COLUMN "reversed_by" uuid;--> statement-breakpoint
ALTER TABLE "vendor_payments" ADD COLUMN "reversal_reason" text;--> statement-breakpoint
ALTER TABLE "sales_payments" ADD CONSTRAINT "sales_payments_reversed_by_users_id_fk" FOREIGN KEY ("reversed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "vendor_payments" ADD CONSTRAINT "vendor_payments_reversed_by_users_id_fk" FOREIGN KEY ("reversed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_payments_org_party_method_ref_uq" ON "sales_payments" USING btree ("organization_id","customer_id","payment_method",lower(btrim("reference_number"))) WHERE "sales_payments"."status" = 'ACTIVE';--> statement-breakpoint
CREATE UNIQUE INDEX "vendor_payments_org_party_method_ref_uq" ON "vendor_payments" USING btree ("organization_id","vendor_id","payment_method",lower(btrim("reference_number"))) WHERE "vendor_payments"."status" = 'ACTIVE';

--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_sales_invoice_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_pay_ctx text := current_setting('rollamo.fin_payment_ctx', true);
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Sales invoice in status % cannot be deleted', OLD.status
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'Sales invoice in terminal status % is immutable', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status = 'PAID' AND NOT (COALESCE(v_pay_ctx, '') = 'PAYMENT_ALLOCATION' AND NEW.status IN ('SENT', 'PARTIALLY_PAID')) THEN
    RAISE EXCEPTION 'Sales invoice in terminal status % is immutable', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status <> 'DRAFT' THEN
    IF NEW.invoice_number IS DISTINCT FROM OLD.invoice_number
      OR NEW.invoice_type IS DISTINCT FROM OLD.invoice_type
      OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
      OR NEW.sales_order_id IS DISTINCT FROM OLD.sales_order_id
      OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
      OR NEW.exchange_rate_to_inr IS DISTINCT FROM OLD.exchange_rate_to_inr
      OR NEW.gst_supply_type IS DISTINCT FROM OLD.gst_supply_type
      OR NEW.subtotal_amount IS DISTINCT FROM OLD.subtotal_amount
      OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
      OR NEW.taxable_amount IS DISTINCT FROM OLD.taxable_amount
      OR NEW.cgst_amount IS DISTINCT FROM OLD.cgst_amount
      OR NEW.sgst_amount IS DISTINCT FROM OLD.sgst_amount
      OR NEW.igst_amount IS DISTINCT FROM OLD.igst_amount
      OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount
      OR NEW.grand_total IS DISTINCT FROM OLD.grand_total
      OR NEW.calculation_hash IS DISTINCT FROM OLD.calculation_hash THEN
      RAISE EXCEPTION 'Finalized sales invoice commercial values cannot be modified'
        USING ERRCODE = 'check_violation';
    END IF;

    IF (NEW.paid_amount IS DISTINCT FROM OLD.paid_amount OR NEW.outstanding_amount IS DISTINCT FROM OLD.outstanding_amount)
      AND COALESCE(v_pay_ctx, '') <> 'PAYMENT_ALLOCATION' THEN
      RAISE EXCEPTION 'Sales invoice payment balances require authorized payment allocation context'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_purchase_invoice_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_pay_ctx text := current_setting('rollamo.fin_payment_ctx', true);
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Purchase invoice in status % cannot be deleted', OLD.status
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'Purchase invoice in terminal status % is immutable', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status = 'PAID' AND NOT (COALESCE(v_pay_ctx, '') = 'PAYMENT_ALLOCATION' AND NEW.status IN ('APPROVED', 'PARTIALLY_PAID')) THEN
    RAISE EXCEPTION 'Purchase invoice in terminal status % is immutable', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status <> 'DRAFT' THEN
    IF NEW.internal_invoice_number IS DISTINCT FROM OLD.internal_invoice_number
      OR NEW.vendor_invoice_number IS DISTINCT FROM OLD.vendor_invoice_number
      OR NEW.vendor_id IS DISTINCT FROM OLD.vendor_id
      OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
      OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
      OR NEW.exchange_rate_to_inr IS DISTINCT FROM OLD.exchange_rate_to_inr
      OR NEW.gst_supply_type IS DISTINCT FROM OLD.gst_supply_type
      OR NEW.subtotal_amount IS DISTINCT FROM OLD.subtotal_amount
      OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
      OR NEW.taxable_amount IS DISTINCT FROM OLD.taxable_amount
      OR NEW.cgst_amount IS DISTINCT FROM OLD.cgst_amount
      OR NEW.sgst_amount IS DISTINCT FROM OLD.sgst_amount
      OR NEW.igst_amount IS DISTINCT FROM OLD.igst_amount
      OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount
      OR NEW.grand_total IS DISTINCT FROM OLD.grand_total
      OR NEW.calculation_hash IS DISTINCT FROM OLD.calculation_hash THEN
      RAISE EXCEPTION 'Submitted/Approved purchase invoice commercial values cannot be modified'
        USING ERRCODE = 'check_violation';
    END IF;

    IF (NEW.paid_amount IS DISTINCT FROM OLD.paid_amount OR NEW.outstanding_amount IS DISTINCT FROM OLD.outstanding_amount)
      AND COALESCE(v_pay_ctx, '') <> 'PAYMENT_ALLOCATION' THEN
      RAISE EXCEPTION 'Purchase invoice payment balances require authorized payment allocation context'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_sales_invoice_lines_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_status text;
BEGIN
  SELECT status::text INTO v_status FROM "public"."sales_invoices" WHERE id = OLD.sales_invoice_id;
  IF v_status IS NOT NULL AND v_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Sales invoice lines cannot be modified or deleted when invoice status is %', v_status
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_sales_invoice_lines_immutability" ON "public"."sales_invoice_lines";--> statement-breakpoint
CREATE TRIGGER "trg_guard_sales_invoice_lines_immutability"
BEFORE UPDATE OR DELETE ON "public"."sales_invoice_lines"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_sales_invoice_lines_immutability"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_purchase_invoice_lines_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_status text;
BEGIN
  SELECT status::text INTO v_status FROM "public"."purchase_invoices" WHERE id = OLD.purchase_invoice_id;
  IF v_status IS NOT NULL AND v_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Purchase invoice lines cannot be modified or deleted when invoice status is %', v_status
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_purchase_invoice_lines_immutability" ON "public"."purchase_invoice_lines";--> statement-breakpoint
CREATE TRIGGER "trg_guard_purchase_invoice_lines_immutability"
BEFORE UPDATE OR DELETE ON "public"."purchase_invoice_lines"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_purchase_invoice_lines_immutability"();
