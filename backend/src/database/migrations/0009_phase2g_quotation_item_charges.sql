CREATE TYPE "public"."quotation_charge_category" AS ENUM('TOOLING', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."quotation_tax_treatment" AS ENUM('TAXABLE', 'EXEMPT', 'EXPORT_ZERO_RATED');--> statement-breakpoint
CREATE TABLE "quotation_item_charges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quotation_id" uuid NOT NULL,
	"quotation_item_id" uuid NOT NULL,
	"charge_order" integer NOT NULL,
	"charge_category" "quotation_charge_category" NOT NULL,
	"description" varchar(240) NOT NULL,
	"amount" numeric(16, 4) NOT NULL,
	"hsn_sac_code" varchar(16),
	"tax_treatment" "quotation_tax_treatment" NOT NULL,
	"gst_rate_pct" numeric(7, 4) DEFAULT '0.0000' NOT NULL,
	"discount_eligible" boolean DEFAULT false NOT NULL,
	"allocated_header_discount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"taxable_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"cgst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"sgst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"igst_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"tax_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"charge_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quotation_item_charges_order_chk" CHECK ("quotation_item_charges"."charge_order" >= 1),
	CONSTRAINT "quotation_item_charges_gst_pct_chk" CHECK ("quotation_item_charges"."gst_rate_pct" >= 0 AND "quotation_item_charges"."gst_rate_pct" <= 100),
	CONSTRAINT "quotation_item_charges_tax_treat_chk" CHECK ("quotation_item_charges"."tax_treatment" = 'TAXABLE' OR "quotation_item_charges"."gst_rate_pct" = 0),
	CONSTRAINT "quotation_item_charges_amounts_nonneg_chk" CHECK ("quotation_item_charges"."amount" >= 0 AND "quotation_item_charges"."allocated_header_discount" >= 0 AND "quotation_item_charges"."taxable_amount" >= 0 AND "quotation_item_charges"."cgst_amount" >= 0 AND "quotation_item_charges"."sgst_amount" >= 0 AND "quotation_item_charges"."igst_amount" >= 0 AND "quotation_item_charges"."tax_amount" >= 0 AND "quotation_item_charges"."charge_total" >= 0),
	CONSTRAINT "quotation_item_charges_disc_bound_chk" CHECK ("quotation_item_charges"."allocated_header_discount" <= "quotation_item_charges"."amount"),
	CONSTRAINT "quotation_item_charges_gst_split_chk" CHECK (NOT ("quotation_item_charges"."cgst_amount" > 0 AND "quotation_item_charges"."igst_amount" > 0) AND NOT ("quotation_item_charges"."sgst_amount" > 0 AND "quotation_item_charges"."igst_amount" > 0))
);
--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_id_quote_uq" UNIQUE("id","quotation_id");--> statement-breakpoint
ALTER TABLE "quotation_item_charges" ADD CONSTRAINT "quotation_item_charges_quotation_id_quotation_headers_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotation_headers"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_item_charges" ADD CONSTRAINT "quotation_item_charges_quotation_item_id_quotation_items_id_fk" FOREIGN KEY ("quotation_item_id") REFERENCES "public"."quotation_items"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "quotation_item_charges" ADD CONSTRAINT "quotation_item_charges_item_quote_fk" FOREIGN KEY ("quotation_item_id","quotation_id") REFERENCES "public"."quotation_items"("id","quotation_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "quotation_item_charges_item_order_uq" ON "quotation_item_charges" USING btree ("quotation_item_id","charge_order");--> statement-breakpoint
CREATE INDEX "quotation_item_charges_quote_idx" ON "quotation_item_charges" USING btree ("quotation_id");--> statement-breakpoint
CREATE INDEX "quotation_item_charges_item_idx" ON "quotation_item_charges" USING btree ("quotation_item_id");--> statement-breakpoint
CREATE INDEX "quotation_item_charges_cat_idx" ON "quotation_item_charges" USING btree ("quotation_id","charge_category");