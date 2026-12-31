CREATE TYPE "public"."delivery_challan_status" AS ENUM('DRAFT', 'DISPATCHED', 'PARTIALLY_DELIVERED', 'DELIVERED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "delivery_challan_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"delivery_challan_id" uuid NOT NULL,
	"from_status" varchar(40),
	"to_status" varchar(40) NOT NULL,
	"action" varchar(64) NOT NULL,
	"actor_user_id" uuid,
	"notes" text,
	"metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "delivery_challan_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"delivery_challan_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"sales_order_item_id" uuid NOT NULL,
	"sales_order_schedule_id" uuid,
	"item_config_id" uuid NOT NULL,
	"requested_lot_id" uuid,
	"qc_eligibility_id" uuid,
	"inventory_issue_id" uuid,
	"item_description" varchar(255) NOT NULL,
	"uom" varchar(30) DEFAULT 'NOS' NOT NULL,
	"dispatched_qty" numeric(14, 3) NOT NULL,
	"delivered_qty" numeric(14, 3) DEFAULT '0.000' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_challan_lines_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "delivery_challan_lines_ch_line_uq" UNIQUE("delivery_challan_id","line_number"),
	CONSTRAINT "delivery_challan_lines_qty_chk" CHECK ("delivery_challan_lines"."dispatched_qty" > 0 AND "delivery_challan_lines"."delivered_qty" >= 0 AND "delivery_challan_lines"."delivered_qty" <= "delivery_challan_lines"."dispatched_qty")
);
--> statement-breakpoint
CREATE TABLE "delivery_challan_lot_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"delivery_challan_line_id" uuid NOT NULL,
	"inventory_lot_id" uuid NOT NULL,
	"inventory_issue_allocation_id" uuid,
	"lot_number_snapshot" varchar(80) NOT NULL,
	"allocated_qty" numeric(14, 4) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dc_lot_alloc_qty_pos_chk" CHECK ("delivery_challan_lot_allocations"."allocated_qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "delivery_challans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"challan_number" varchar(64) NOT NULL,
	"status" "delivery_challan_status" DEFAULT 'DRAFT' NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"challan_date" date NOT NULL,
	"dispatched_at" timestamp with time zone,
	"dispatched_by" uuid,
	"delivered_at" timestamp with time zone,
	"delivered_by" uuid,
	"delivery_confirmation_notes" text,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancellation_reason" text,
	"vehicle_number" varchar(60),
	"transporter_name" varchar(160),
	"lr_number" varchar(100),
	"delivery_address_snapshot" jsonb,
	"notes" text,
	"idempotency_key" varchar(120),
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "delivery_challans_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "delivery_challans_org_num_uq" UNIQUE("organization_id","challan_number")
);
--> statement-breakpoint
ALTER TABLE "sales_order_items" DROP CONSTRAINT "sales_order_items_qty_chk";--> statement-breakpoint
ALTER TABLE "sales_order_delivery_schedules" ADD COLUMN "delivered_quantity" numeric(14, 3) DEFAULT '0.000' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD COLUMN "dispatched_quantity" numeric(14, 3) DEFAULT '0.000' NOT NULL;--> statement-breakpoint
ALTER TABLE "delivery_challan_history" ADD CONSTRAINT "delivery_challan_history_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challan_history" ADD CONSTRAINT "delivery_challan_history_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challan_history" ADD CONSTRAINT "dc_history_org_ch_fk" FOREIGN KEY ("organization_id","delivery_challan_id") REFERENCES "public"."delivery_challans"("organization_id","id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challan_lines" ADD CONSTRAINT "delivery_challan_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challan_lines" ADD CONSTRAINT "delivery_challan_lines_sales_order_item_id_sales_order_items_id_fk" FOREIGN KEY ("sales_order_item_id") REFERENCES "public"."sales_order_items"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challan_lines" ADD CONSTRAINT "delivery_challan_lines_sales_order_schedule_id_sales_order_delivery_schedules_id_fk" FOREIGN KEY ("sales_order_schedule_id") REFERENCES "public"."sales_order_delivery_schedules"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challan_lines" ADD CONSTRAINT "delivery_challan_lines_org_ch_fk" FOREIGN KEY ("organization_id","delivery_challan_id") REFERENCES "public"."delivery_challans"("organization_id","id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challan_lines" ADD CONSTRAINT "delivery_challan_lines_org_item_cfg_fk" FOREIGN KEY ("organization_id","item_config_id") REFERENCES "public"."inventory_item_configs"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challan_lines" ADD CONSTRAINT "delivery_challan_lines_org_req_lot_fk" FOREIGN KEY ("organization_id","requested_lot_id") REFERENCES "public"."inventory_lots"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challan_lines" ADD CONSTRAINT "delivery_challan_lines_org_qc_elig_fk" FOREIGN KEY ("organization_id","qc_eligibility_id") REFERENCES "public"."qc_finished_goods_eligibility"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challan_lines" ADD CONSTRAINT "delivery_challan_lines_org_issue_fk" FOREIGN KEY ("organization_id","inventory_issue_id") REFERENCES "public"."inventory_issues"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challan_lot_allocations" ADD CONSTRAINT "delivery_challan_lot_allocations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challan_lot_allocations" ADD CONSTRAINT "delivery_challan_lot_allocations_inventory_issue_allocation_id_inventory_issue_allocations_id_fk" FOREIGN KEY ("inventory_issue_allocation_id") REFERENCES "public"."inventory_issue_allocations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challan_lot_allocations" ADD CONSTRAINT "dc_lot_alloc_org_line_fk" FOREIGN KEY ("organization_id","delivery_challan_line_id") REFERENCES "public"."delivery_challan_lines"("organization_id","id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challan_lot_allocations" ADD CONSTRAINT "dc_lot_alloc_org_lot_fk" FOREIGN KEY ("organization_id","inventory_lot_id") REFERENCES "public"."inventory_lots"("organization_id","id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_dispatched_by_users_id_fk" FOREIGN KEY ("dispatched_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_delivered_by_users_id_fk" FOREIGN KEY ("delivered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_org_so_fk" FOREIGN KEY ("sales_order_id","organization_id") REFERENCES "public"."sales_order_headers"("id","organization_id") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "dc_history_org_ch_idx" ON "delivery_challan_history" USING btree ("organization_id","delivery_challan_id","created_at");--> statement-breakpoint
CREATE INDEX "delivery_challan_lines_ch_idx" ON "delivery_challan_lines" USING btree ("delivery_challan_id");--> statement-breakpoint
CREATE INDEX "delivery_challan_lines_so_item_idx" ON "delivery_challan_lines" USING btree ("sales_order_item_id");--> statement-breakpoint
CREATE INDEX "dc_lot_alloc_line_idx" ON "delivery_challan_lot_allocations" USING btree ("delivery_challan_line_id");--> statement-breakpoint
CREATE INDEX "dc_lot_alloc_lot_idx" ON "delivery_challan_lot_allocations" USING btree ("inventory_lot_id");--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_challans_org_idem_uq" ON "delivery_challans" USING btree ("organization_id","idempotency_key") WHERE "delivery_challans"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "delivery_challans_org_status_idx" ON "delivery_challans" USING btree ("organization_id","status","challan_date");--> statement-breakpoint
CREATE INDEX "delivery_challans_org_so_idx" ON "delivery_challans" USING btree ("organization_id","sales_order_id");--> statement-breakpoint
CREATE INDEX "delivery_challans_org_cust_idx" ON "delivery_challans" USING btree ("organization_id","customer_id");--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_qty_chk" CHECK ("sales_order_items"."source_quotation_qty" > 0 AND "sales_order_items"."ordered_quantity" > 0 AND "sales_order_items"."ordered_quantity" <= "sales_order_items"."source_quotation_qty" AND "sales_order_items"."dispatched_quantity" >= 0 AND "sales_order_items"."dispatched_quantity" <= "sales_order_items"."ordered_quantity" AND "sales_order_items"."fulfilled_quantity" >= 0 AND "sales_order_items"."fulfilled_quantity" <= "sales_order_items"."dispatched_quantity" AND "sales_order_items"."fulfilled_quantity" <= "sales_order_items"."ordered_quantity");

--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_delivery_challan_history_append_only"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'delivery_challan_history is append-only and cannot be updated or deleted'
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS "trg_guard_delivery_challan_history_append_only" ON "public"."delivery_challan_history";--> statement-breakpoint
CREATE TRIGGER "trg_guard_delivery_challan_history_append_only"
BEFORE UPDATE OR DELETE ON "public"."delivery_challan_history"
FOR EACH ROW
EXECUTE FUNCTION "public"."fn_guard_delivery_challan_history_append_only"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_sales_order_header_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_amend_ctx text := current_setting('rollamo.so_amendment_ctx', true);
  v_fulfill_ctx text := current_setting('rollamo.so_fulfillment_ctx', true);
  v_transition_allowed boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Sales order in status % cannot be deleted', OLD.status
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status IN ('COMPLETED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Sales order in terminal status % is immutable', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_transition_allowed := CASE OLD.status
      WHEN 'DRAFT' THEN NEW.status IN ('PENDING_APPROVAL', 'CANCELLED')
      WHEN 'PENDING_APPROVAL' THEN NEW.status IN ('CONFIRMED', 'DRAFT', 'CANCELLED')
      WHEN 'CONFIRMED' THEN NEW.status IN ('ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED', 'CANCELLED')
      WHEN 'ON_HOLD' THEN NEW.status IN ('CONFIRMED', 'PARTIALLY_COMPLETED', 'CANCELLED')
      WHEN 'PARTIALLY_COMPLETED' THEN NEW.status IN ('ON_HOLD', 'CONFIRMED', 'COMPLETED', 'CANCELLED')
      ELSE false
    END;

    IF NOT v_transition_allowed THEN
      RAISE EXCEPTION 'Sales order status transition from % to % is prohibited', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.status = 'ON_HOLD' AND NEW.status IN ('CONFIRMED', 'PARTIALLY_COMPLETED')
      AND NEW.status IS DISTINCT FROM OLD.pre_hold_status THEN
      RAISE EXCEPTION 'Resuming sales order from ON_HOLD must restore pre_hold_status (%)', OLD.pre_hold_status
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.status IN ('PARTIALLY_COMPLETED', 'COMPLETED')
      AND OLD.status <> 'ON_HOLD'
      AND COALESCE(v_fulfill_ctx, '') <> 'FULFILLMENT_UPDATE' THEN
      RAISE EXCEPTION 'Transition to % requires authorized fulfillment integration context', NEW.status
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.status = 'PARTIALLY_COMPLETED' AND NEW.status = 'CONFIRMED'
      AND COALESCE(v_fulfill_ctx, '') <> 'FULFILLMENT_UPDATE' THEN
      RAISE EXCEPTION 'Reverting PARTIALLY_COMPLETED to CONFIRMED requires authorized fulfillment integration context'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD.status = 'PENDING_APPROVAL' THEN
    IF NOT (OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL AND NEW.approved_by IS NOT NULL) THEN
      RAISE EXCEPTION 'Sales order in PENDING_APPROVAL cannot be directly updated except recording internal approval'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.customer_po_number IS DISTINCT FROM OLD.customer_po_number
      OR NEW.customer_po_date IS DISTINCT FROM OLD.customer_po_date
      OR NEW.lines_subtotal IS DISTINCT FROM OLD.lines_subtotal
      OR NEW.grand_total IS DISTINCT FROM OLD.grand_total
      OR NEW.calculation_hash IS DISTINCT FROM OLD.calculation_hash
      OR NEW.current_revision_number IS DISTINCT FROM OLD.current_revision_number THEN
      RAISE EXCEPTION 'Commercial values and PO fields cannot mutate while PENDING_APPROVAL'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD.status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED') THEN
    IF COALESCE(v_amend_ctx, '') = 'APPROVED_APPLY' THEN
      IF NEW.current_revision_number <> OLD.current_revision_number + 1 THEN
        RAISE EXCEPTION 'Amendment application must increment current_revision_number by exactly 1'
          USING ERRCODE = 'check_violation';
      END IF;
    ELSIF COALESCE(v_fulfill_ctx, '') = 'FULFILLMENT_UPDATE' THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'Sales order in status % cannot be modified directly outside controlled amendment approval', OLD.status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF OLD.status <> 'DRAFT' AND COALESCE(v_amend_ctx, '') <> 'APPROVED_APPLY' THEN
    IF NEW.customer_po_number IS DISTINCT FROM OLD.customer_po_number
      OR NEW.customer_po_date IS DISTINCT FROM OLD.customer_po_date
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
      OR NEW.header_discount_value IS DISTINCT FROM OLD.header_discount_value THEN
      RAISE EXCEPTION 'Confirmed sales order commercial snapshot and totals cannot be altered outside approved amendment'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_sales_order_child_immutability"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_so_id uuid;
  v_status public.sales_order_status;
  v_amend_ctx text := current_setting('rollamo.so_amendment_ctx', true);
  v_fulfill_ctx text := current_setting('rollamo.so_fulfillment_ctx', true);
BEGIN
  v_so_id := COALESCE(NEW.sales_order_id, OLD.sales_order_id);
  SELECT status INTO v_status
  FROM public.sales_order_headers
  WHERE id = v_so_id;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'Parent sales order % does not exist', v_so_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_status = 'DRAFT' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_TABLE_NAME IN ('sales_order_items', 'sales_order_item_charges')
    AND v_status IN ('CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED')
    AND COALESCE(v_amend_ctx, '') = 'APPROVED_APPLY' THEN
    IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'sales_order_items' THEN
      IF NEW.unit_selling_price IS DISTINCT FROM OLD.unit_selling_price
        OR NEW.line_discount_pct IS DISTINCT FROM OLD.line_discount_pct
        OR NEW.tax_treatment IS DISTINCT FROM OLD.tax_treatment
        OR NEW.gst_rate_pct IS DISTINCT FROM OLD.gst_rate_pct
        OR NEW.hsn_sac_code IS DISTINCT FROM OLD.hsn_sac_code
        OR NEW.quotation_item_id IS DISTINCT FROM OLD.quotation_item_id THEN
        RAISE EXCEPTION 'Frozen accepted quotation pricing and tax rates on sales_order_items cannot be altered by amendment'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_TABLE_NAME = 'sales_order_items'
    AND TG_OP = 'UPDATE'
    AND v_status IN ('CONFIRMED', 'PARTIALLY_COMPLETED')
    AND COALESCE(v_fulfill_ctx, '') = 'FULFILLMENT_UPDATE' THEN
    IF NEW.ordered_quantity IS DISTINCT FROM OLD.ordered_quantity
      OR NEW.unit_selling_price IS DISTINCT FROM OLD.unit_selling_price
      OR NEW.line_discount_pct IS DISTINCT FROM OLD.line_discount_pct
      OR NEW.tax_treatment IS DISTINCT FROM OLD.tax_treatment
      OR NEW.gst_rate_pct IS DISTINCT FROM OLD.gst_rate_pct
      OR NEW.hsn_sac_code IS DISTINCT FROM OLD.hsn_sac_code
      OR NEW.quotation_item_id IS DISTINCT FROM OLD.quotation_item_id
      OR NEW.customer_part_number IS DISTINCT FROM OLD.customer_part_number
      OR NEW.part_name IS DISTINCT FROM OLD.part_name
      OR NEW.taxable_amount IS DISTINCT FROM OLD.taxable_amount
      OR NEW.cgst_amount IS DISTINCT FROM OLD.cgst_amount
      OR NEW.sgst_amount IS DISTINCT FROM OLD.sgst_amount
      OR NEW.igst_amount IS DISTINCT FROM OLD.igst_amount
      OR NEW.tax_amount IS DISTINCT FROM OLD.tax_amount
      OR NEW.line_total IS DISTINCT FROM OLD.line_total THEN
      RAISE EXCEPTION 'Commercial fields on sales_order_items cannot be modified during FULFILLMENT_UPDATE'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION '% rows are immutable when parent sales order status is %', TG_TABLE_NAME, v_status
    USING ERRCODE = 'check_violation';
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."fn_guard_sales_order_schedules_integrity"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_so_id uuid;
  v_item_id uuid;
  v_so_status public.sales_order_status;
  v_ordered_qty numeric(14, 3);
  v_existing_scheduled numeric(14, 3);
  v_fulfill_ctx text := current_setting('rollamo.so_fulfillment_ctx', true);
BEGIN
  v_so_id := COALESCE(NEW.sales_order_id, OLD.sales_order_id);
  v_item_id := COALESCE(NEW.sales_order_item_id, OLD.sales_order_item_id);

  SELECT status INTO v_so_status
  FROM public.sales_order_headers
  WHERE id = v_so_id;

  IF v_so_status IS NULL OR v_so_status IN ('COMPLETED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Delivery schedules cannot be modified when sales order status is %', COALESCE(v_so_status::text, '<missing>')
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.dispatched_quantity > 0 OR v_so_status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Cannot delete delivery schedule once sales order leaves DRAFT or has dispatched quantity'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE'
    AND (NEW.dispatched_quantity IS DISTINCT FROM OLD.dispatched_quantity
      OR NEW.delivered_quantity IS DISTINCT FROM OLD.delivered_quantity)
    AND COALESCE(v_fulfill_ctx, '') <> 'FULFILLMENT_UPDATE' THEN
    RAISE EXCEPTION 'Delivery schedule dispatch/delivery quantities require authorized fulfillment context'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status <> 'CANCELLED' THEN
    SELECT ordered_quantity INTO v_ordered_qty
    FROM public.sales_order_items
    WHERE id = v_item_id AND sales_order_id = v_so_id
    FOR UPDATE;

    IF v_ordered_qty IS NULL THEN
      RAISE EXCEPTION 'Target sales order item % does not belong to sales order %', v_item_id, v_so_id
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    SELECT COALESCE(SUM(scheduled_quantity), 0) INTO v_existing_scheduled
    FROM public.sales_order_delivery_schedules
    WHERE sales_order_item_id = v_item_id
      AND status <> 'CANCELLED'
      AND id <> NEW.id;

    IF (v_existing_scheduled + NEW.scheduled_quantity) > v_ordered_qty THEN
      RAISE EXCEPTION 'Cumulative scheduled quantity (% + % = %) exceeds sales order item ordered quantity (%)', v_existing_scheduled, NEW.scheduled_quantity, (v_existing_scheduled + NEW.scheduled_quantity), v_ordered_qty
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
