import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { rfqItems, rfqs } from './commercial.schema.js';
import { costingQuantityBreaks, costingSheets } from './costing.schema.js';
import { customerContacts, customers } from './customers.schema.js';
import { documents } from './documents.schema.js';
import { dfmReviews, engineeringDrawingRevisions } from './engineering.schema.js';
import {
  quotationChargeCategoryEnum,
  quotationDiscountTypeEnum,
  quotationGstSupplyTypeEnum,
  quotationTaxRegimeEnum,
  quotationTaxTreatmentEnum,
  quotationTermCategoryEnum,
  salesOrderAmendmentStatusEnum,
  salesOrderDocumentKindEnum,
  salesOrderScheduleStatusEnum,
  salesOrderStatusEnum,
} from './enums.js';
import { organizations } from './organization.schema.js';
import {
  quotationHeaders,
  quotationItemCharges,
  quotationItems,
  type QuotationAddressSnapshot,
} from './quotation.schema.js';
import { users } from './users.schema.js';

export type SalesOrderAddressSnapshot = QuotationAddressSnapshot;

export interface SalesOrderAmendmentProposedChanges {
  customerPoNumber?: string;
  customerPoDate?: string;
  customerReference?: string | null;
  customerInstructions?: string | null;
  commercialReference?: string | null;
  requestedDeliveryDate?: string | null;
  committedDeliveryDate?: string | null;
  items?: Array<{
    salesOrderItemId: string;
    orderedQuantity: string;
    deliveryCommitmentDate?: string | null;
    deliveryCommitmentRef?: string | null;
    commercialNotes?: string | null;
  }>;
  deliverySchedules?: Array<{
    salesOrderItemId: string;
    scheduleId?: string | null;
    scheduleNumber: number;
    scheduledQuantity: string;
    requestedDeliveryDate: string;
    committedDeliveryDate?: string | null;
    deliveryLocationName?: string | null;
    deliveryLocationSnapshot?: SalesOrderAddressSnapshot | null;
    status?: 'PENDING' | 'COMMITTED' | 'CANCELLED';
    remarks?: string | null;
  }>;
}

/**
 * Commercial Sales Orders converted from ACCEPTED customer quotations.
 * Preserves frozen commercial pricing, GST breakdown, and provenance without querying Product Master or Inventory.
 */
export const salesOrderHeaders = pgTable(
  'sales_order_headers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    contactId: uuid('contact_id'),
    quotationId: uuid('quotation_id')
      .notNull()
      .references(() => quotationHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    primaryRfqId: uuid('primary_rfq_id').references(() => rfqs.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    salesOrderNumber: varchar('sales_order_number', { length: 40 }).notNull(),
    currentRevisionNumber: integer('current_revision_number').default(1).notNull(),
    displayNumber: varchar('display_number', { length: 50 }).notNull(),
    status: salesOrderStatusEnum('status').default('DRAFT').notNull(),
    preHoldStatus: salesOrderStatusEnum('pre_hold_status'),

    // Customer PO & commercial references
    customerPoNumber: varchar('customer_po_number', { length: 120 }),
    customerPoDate: date('customer_po_date'),
    customerReference: varchar('customer_reference', { length: 160 }),
    customerInstructions: text('customer_instructions'),
    commercialReference: varchar('commercial_reference', { length: 160 }),
    orderDate: date('order_date').notNull(),
    requestedDeliveryDate: date('requested_delivery_date'),
    committedDeliveryDate: date('committed_delivery_date'),

    // Frozen quotation & customer snapshots
    quotationNumberSnapshot: varchar('quotation_number_snapshot', { length: 40 }).notNull(),
    quotationRevisionSnapshot: integer('quotation_revision_snapshot').notNull(),
    quotationDisplayNumberSnapshot: varchar('quotation_display_number_snapshot', {
      length: 50,
    }).notNull(),
    quotationCalculationHashSnapshot: varchar('quotation_calculation_hash_snapshot', {
      length: 64,
    }).notNull(),
    customerNameSnapshot: varchar('customer_name_snapshot', { length: 200 }).notNull(),
    customerGstinSnapshot: varchar('customer_gstin_snapshot', { length: 30 }),
    customerStateSnapshot: varchar('customer_state_snapshot', { length: 100 }),
    customerCountrySnapshot: varchar('customer_country_snapshot', { length: 100 }),
    billingAddressSnapshot: jsonb('billing_address_snapshot').$type<SalesOrderAddressSnapshot | null>(),
    shippingAddressSnapshot: jsonb('shipping_address_snapshot').$type<SalesOrderAddressSnapshot | null>(),
    contactNameSnapshot: varchar('contact_name_snapshot', { length: 150 }),
    contactEmailSnapshot: varchar('contact_email_snapshot', { length: 255 }),
    contactPhoneSnapshot: varchar('contact_phone_snapshot', { length: 40 }),

    // Frozen issuer snapshot
    issuerLegalNameSnapshot: varchar('issuer_legal_name_snapshot', { length: 255 }).notNull(),
    issuerGstinSnapshot: varchar('issuer_gstin_snapshot', { length: 30 }),
    issuerStateSnapshot: varchar('issuer_state_snapshot', { length: 100 }),
    issuerCountrySnapshot: varchar('issuer_country_snapshot', { length: 100 }),
    issuerAddressSnapshot: jsonb('issuer_address_snapshot').$type<SalesOrderAddressSnapshot | null>(),

    // Frozen commercial tax & financial configuration
    currencyCode: varchar('currency_code', { length: 3 }).default('INR').notNull(),
    exchangeRateToInr: numeric('exchange_rate_to_inr', { precision: 14, scale: 6 })
      .default('1.000000')
      .notNull(),
    taxRegime: quotationTaxRegimeEnum('tax_regime').default('GST').notNull(),
    gstSupplyType: quotationGstSupplyTypeEnum('gst_supply_type'),
    placeOfSupplyState: varchar('place_of_supply_state', { length: 100 }),
    headerDiscountType: quotationDiscountTypeEnum('header_discount_type')
      .default('NONE')
      .notNull(),
    headerDiscountValue: numeric('header_discount_value', { precision: 16, scale: 4 })
      .default('0.0000')
      .notNull(),
    roundingStep: numeric('rounding_step', { precision: 10, scale: 4 })
      .default('0.0100')
      .notNull(),
    paymentTermsSnapshot: text('payment_terms_snapshot'),
    deliveryTermsSnapshot: text('delivery_terms_snapshot'),

    // Frozen calculated financial totals
    linesSubtotal: numeric('lines_subtotal', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    oneTimeToolingSubtotal: numeric('one_time_tooling_subtotal', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    oneTimeChargesSubtotal: numeric('one_time_charges_subtotal', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    discountTotal: numeric('discount_total', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    taxableSubtotal: numeric('taxable_subtotal', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    cgstTotal: numeric('cgst_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    sgstTotal: numeric('sgst_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    igstTotal: numeric('igst_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    taxTotal: numeric('tax_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    roundingAdjustment: numeric('rounding_adjustment', { precision: 10, scale: 4 })
      .default('0.0000')
      .notNull(),
    grandTotal: numeric('grand_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    calculationHash: varchar('calculation_hash', { length: 64 }).notNull(),

    // Lifecycle & actor metadata
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    submittedBy: uuid('submitted_by').references(() => users.id, { onDelete: 'set null' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvalNotes: text('approval_notes'),
    rejectedBy: uuid('rejected_by').references(() => users.id, { onDelete: 'set null' }),
    rejectedAt: timestamp('rejected_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    confirmedBy: uuid('confirmed_by').references(() => users.id, { onDelete: 'set null' }),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    holdBy: uuid('hold_by').references(() => users.id, { onDelete: 'set null' }),
    holdAt: timestamp('hold_at', { withTimezone: true }),
    holdReason: text('hold_reason'),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'set null' }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancellationReason: text('cancellation_reason'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    internalNotes: text('internal_notes'),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('sales_order_headers_number_uq').on(table.salesOrderNumber),
    uniqueIndex('sales_order_headers_display_num_uq').on(table.displayNumber),
    uniqueIndex('sales_order_headers_org_cust_po_uq')
      .on(table.organizationId, table.customerId, sql`lower(btrim(${table.customerPoNumber}))`)
      .where(
        sql`${table.customerPoNumber} IS NOT NULL AND length(btrim(${table.customerPoNumber})) > 0 AND ${table.status} <> 'CANCELLED'`,
      ),
    unique('sales_order_headers_id_cust_uq').on(table.id, table.customerId),
    unique('sales_order_headers_id_org_uq').on(table.id, table.organizationId),
    foreignKey({
      columns: [table.contactId, table.customerId],
      foreignColumns: [customerContacts.id, customerContacts.customerId],
      name: 'sales_order_headers_contact_customer_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.quotationId, table.customerId],
      foreignColumns: [quotationHeaders.id, quotationHeaders.customerId],
      name: 'sales_order_headers_quotation_customer_fk',
    }).onDelete('restrict'),
    index('sales_order_headers_org_idx').on(table.organizationId),
    index('sales_order_headers_customer_idx').on(table.customerId),
    index('sales_order_headers_quotation_idx').on(table.quotationId),
    index('sales_order_headers_status_idx').on(table.status),
    index('sales_order_headers_order_date_idx').on(table.orderDate),
    index('sales_order_headers_created_at_idx').on(table.createdAt),
    check(
      'sales_order_headers_rev_chk',
      sql`${table.currentRevisionNumber} >= 1 AND ${table.quotationRevisionSnapshot} >= 1`,
    ),
    check('sales_order_headers_fx_chk', sql`${table.exchangeRateToInr} > 0`),
    check('sales_order_headers_rounding_step_chk', sql`${table.roundingStep} > 0`),
    check(
      'sales_order_headers_discount_chk',
      sql`${table.headerDiscountValue} >= 0 AND (${table.headerDiscountType} <> 'PERCENTAGE' OR ${table.headerDiscountValue} <= 100)`,
    ),
    check(
      'sales_order_headers_totals_nonneg_chk',
      sql`${table.linesSubtotal} >= 0 AND ${table.oneTimeToolingSubtotal} >= 0 AND ${table.oneTimeChargesSubtotal} >= 0 AND ${table.discountTotal} >= 0 AND ${table.taxableSubtotal} >= 0 AND ${table.cgstTotal} >= 0 AND ${table.sgstTotal} >= 0 AND ${table.igstTotal} >= 0 AND ${table.taxTotal} >= 0 AND ${table.grandTotal} >= 0`,
    ),
    check(
      'sales_order_headers_pre_hold_chk',
      sql`(${table.status} = 'ON_HOLD' AND ${table.preHoldStatus} IN ('CONFIRMED', 'PARTIALLY_COMPLETED')) OR (${table.status} <> 'ON_HOLD' AND ${table.preHoldStatus} IS NULL)`,
    ),
    check(
      'sales_order_headers_pending_meta_chk',
      sql`${table.status} <> 'PENDING_APPROVAL' OR ${table.submittedAt} IS NOT NULL`,
    ),
    check(
      'sales_order_headers_confirmed_meta_chk',
      sql`${table.status} NOT IN ('CONFIRMED', 'PARTIALLY_COMPLETED', 'COMPLETED') OR (${table.confirmedAt} IS NOT NULL AND ${table.approvedAt} IS NOT NULL AND ${table.submittedAt} IS NOT NULL AND ${table.customerPoNumber} IS NOT NULL AND length(btrim(${table.customerPoNumber})) > 0 AND ${table.customerPoDate} IS NOT NULL)`,
    ),
    check(
      'sales_order_headers_hold_meta_chk',
      sql`${table.status} <> 'ON_HOLD' OR (${table.holdAt} IS NOT NULL AND ${table.holdReason} IS NOT NULL AND ${table.confirmedAt} IS NOT NULL)`,
    ),
    check(
      'sales_order_headers_completed_meta_chk',
      sql`${table.status} <> 'COMPLETED' OR ${table.completedAt} IS NOT NULL`,
    ),
    check(
      'sales_order_headers_cancelled_meta_chk',
      sql`${table.status} <> 'CANCELLED' OR (${table.cancelledAt} IS NOT NULL AND ${table.cancellationReason} IS NOT NULL)`,
    ),
  ],
);

/**
 * Sales Order lines anchored strictly to accepted `quotation_items` without Product Master FK.
 */
export const salesOrderItems = pgTable(
  'sales_order_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    salesOrderId: uuid('sales_order_id')
      .notNull()
      .references(() => salesOrderHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    quotationId: uuid('quotation_id')
      .notNull()
      .references(() => quotationHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    quotationItemId: uuid('quotation_item_id')
      .notNull()
      .references(() => quotationItems.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    rfqId: uuid('rfq_id')
      .notNull()
      .references(() => rfqs.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    rfqItemId: uuid('rfq_item_id')
      .notNull()
      .references(() => rfqItems.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    costingSheetId: uuid('costing_sheet_id')
      .notNull()
      .references(() => costingSheets.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    costingQuantityBreakId: uuid('costing_quantity_break_id').references(
      () => costingQuantityBreaks.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    dfmReviewId: uuid('dfm_review_id')
      .notNull()
      .references(() => dfmReviews.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    drawingRevisionId: uuid('drawing_revision_id').references(
      () => engineeringDrawingRevisions.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),

    // Frozen part & engineering snapshot
    lineNumber: integer('line_number').notNull(),
    customerPartNumber: varchar('customer_part_number', { length: 120 }).notNull(),
    partName: varchar('part_name', { length: 200 }).notNull(),
    frozenDescription: text('frozen_description'),
    drawingReference: varchar('drawing_reference', { length: 160 }),
    drawingRevisionCode: varchar('drawing_revision_code', { length: 32 }),
    uom: varchar('uom', { length: 30 }).notNull(),
    dfmNumber: varchar('dfm_number', { length: 40 }).notNull(),
    sourceCostingNumber: varchar('source_costing_number', { length: 40 }).notNull(),
    sourceCostingVersion: integer('source_costing_version').notNull(),

    // Frozen accepted quotation commercial pricing values
    sourceQuotationQty: numeric('source_quotation_qty', { precision: 14, scale: 3 }).notNull(),
    orderedQuantity: numeric('ordered_quantity', { precision: 14, scale: 3 }).notNull(),
    dispatchedQuantity: numeric('dispatched_quantity', { precision: 14, scale: 3 })
      .default('0.000')
      .notNull(),
    fulfilledQuantity: numeric('fulfilled_quantity', { precision: 14, scale: 3 })
      .default('0.000')
      .notNull(),
    unitSellingPrice: numeric('unit_selling_price', { precision: 16, scale: 4 }).notNull(),
    lineDiscountPct: numeric('line_discount_pct', { precision: 7, scale: 4 })
      .default('0.0000')
      .notNull(),
    oneTimeToolingAmount: numeric('one_time_tooling_amount', { precision: 16, scale: 4 })
      .default('0.0000')
      .notNull(),
    oneTimeChargesAmount: numeric('one_time_charges_amount', { precision: 16, scale: 4 })
      .default('0.0000')
      .notNull(),
    allocatedHeaderDiscount: numeric('allocated_header_discount', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    hsnSacCode: varchar('hsn_sac_code', { length: 16 }),
    taxTreatment: quotationTaxTreatmentEnum('tax_treatment').default('TAXABLE').notNull(),
    gstRatePct: numeric('gst_rate_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    taxableAmount: numeric('taxable_amount', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    cgstAmount: numeric('cgst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    sgstAmount: numeric('sgst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    igstAmount: numeric('igst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    taxAmount: numeric('tax_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    lineTotal: numeric('line_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    deliveryCommitmentDate: date('delivery_commitment_date'),
    deliveryCommitmentRef: varchar('delivery_commitment_ref', { length: 120 }),
    commercialNotes: text('commercial_notes'),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('sales_order_items_so_line_uq').on(table.salesOrderId, table.lineNumber),
    uniqueIndex('sales_order_items_so_qitem_uq').on(table.salesOrderId, table.quotationItemId),
    unique('sales_order_items_id_so_uq').on(table.id, table.salesOrderId),
    index('sales_order_items_quotation_item_idx').on(table.quotationItemId),
    index('sales_order_items_rfq_item_idx').on(table.rfqItemId),
    foreignKey({
      columns: [table.quotationItemId, table.quotationId],
      foreignColumns: [quotationItems.id, quotationItems.quotationId],
      name: 'sales_order_items_quote_item_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.rfqItemId, table.rfqId],
      foreignColumns: [rfqItems.id, rfqItems.rfqId],
      name: 'sales_order_items_rfq_item_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.costingSheetId, table.rfqItemId],
      foreignColumns: [costingSheets.id, costingSheets.rfqItemId],
      name: 'sales_order_items_costing_item_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.dfmReviewId, table.rfqItemId],
      foreignColumns: [dfmReviews.id, dfmReviews.rfqItemId],
      name: 'sales_order_items_dfm_item_fk',
    }).onDelete('restrict'),
    check('sales_order_items_line_num_chk', sql`${table.lineNumber} >= 1`),
    check(
      'sales_order_items_qty_chk',
      sql`${table.sourceQuotationQty} > 0 AND ${table.orderedQuantity} > 0 AND ${table.orderedQuantity} <= ${table.sourceQuotationQty} AND ${table.dispatchedQuantity} >= 0 AND ${table.dispatchedQuantity} <= ${table.orderedQuantity} AND ${table.fulfilledQuantity} >= 0 AND ${table.fulfilledQuantity} <= ${table.dispatchedQuantity} AND ${table.fulfilledQuantity} <= ${table.orderedQuantity}`,
    ),
    check('sales_order_items_unit_price_chk', sql`${table.unitSellingPrice} >= 0`),
    check(
      'sales_order_items_disc_pct_chk',
      sql`${table.lineDiscountPct} >= 0 AND ${table.lineDiscountPct} <= 100`,
    ),
    check(
      'sales_order_items_gst_pct_chk',
      sql`${table.gstRatePct} >= 0 AND ${table.gstRatePct} <= 100`,
    ),
    check(
      'sales_order_items_amounts_nonneg_chk',
      sql`${table.oneTimeToolingAmount} >= 0 AND ${table.oneTimeChargesAmount} >= 0 AND ${table.allocatedHeaderDiscount} >= 0 AND ${table.taxableAmount} >= 0 AND ${table.cgstAmount} >= 0 AND ${table.sgstAmount} >= 0 AND ${table.igstAmount} >= 0 AND ${table.taxAmount} >= 0 AND ${table.lineTotal} >= 0`,
    ),
  ],
);

/**
 * Frozen one-time tooling / NRE charges copied from `quotation_item_charges`.
 */
export const salesOrderItemCharges = pgTable(
  'sales_order_item_charges',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    salesOrderId: uuid('sales_order_id')
      .notNull()
      .references(() => salesOrderHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    salesOrderItemId: uuid('sales_order_item_id')
      .notNull()
      .references(() => salesOrderItems.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    quotationItemChargeId: uuid('quotation_item_charge_id')
      .notNull()
      .references(() => quotationItemCharges.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    chargeOrder: integer('charge_order').notNull(),
    chargeCategory: quotationChargeCategoryEnum('charge_category').notNull(),
    description: varchar('description', { length: 240 }).notNull(),
    amount: numeric('amount', { precision: 16, scale: 4 }).notNull(),
    hsnSacCode: varchar('hsn_sac_code', { length: 16 }),
    taxTreatment: quotationTaxTreatmentEnum('tax_treatment').notNull(),
    gstRatePct: numeric('gst_rate_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    discountEligible: boolean('discount_eligible').default(false).notNull(),
    allocatedHeaderDiscount: numeric('allocated_header_discount', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    taxableAmount: numeric('taxable_amount', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    cgstAmount: numeric('cgst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    sgstAmount: numeric('sgst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    igstAmount: numeric('igst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    taxAmount: numeric('tax_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    chargeTotal: numeric('charge_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('sales_order_item_charges_item_order_uq').on(
      table.salesOrderItemId,
      table.chargeOrder,
    ),
    uniqueIndex('sales_order_item_charges_so_qcharge_uq').on(
      table.salesOrderId,
      table.quotationItemChargeId,
    ),
    index('sales_order_item_charges_so_idx').on(table.salesOrderId),
    index('sales_order_item_charges_qcharge_idx').on(table.quotationItemChargeId),
    foreignKey({
      columns: [table.salesOrderItemId, table.salesOrderId],
      foreignColumns: [salesOrderItems.id, salesOrderItems.salesOrderId],
      name: 'sales_order_item_charges_item_so_fk',
    }).onDelete('restrict'),
    check('sales_order_item_charges_order_chk', sql`${table.chargeOrder} >= 1`),
    check(
      'sales_order_item_charges_gst_pct_chk',
      sql`${table.gstRatePct} >= 0 AND ${table.gstRatePct} <= 100`,
    ),
    check(
      'sales_order_item_charges_tax_treat_chk',
      sql`${table.taxTreatment} = 'TAXABLE' OR ${table.gstRatePct} = 0`,
    ),
    check(
      'sales_order_item_charges_amounts_nonneg_chk',
      sql`${table.amount} >= 0 AND ${table.allocatedHeaderDiscount} >= 0 AND ${table.taxableAmount} >= 0 AND ${table.cgstAmount} >= 0 AND ${table.sgstAmount} >= 0 AND ${table.igstAmount} >= 0 AND ${table.taxAmount} >= 0 AND ${table.chargeTotal} >= 0`,
    ),
  ],
);

/**
 * Item-wise delivery schedules bounded by item ordered quantity for future partial dispatch integration.
 */
export const salesOrderDeliverySchedules = pgTable(
  'sales_order_delivery_schedules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    salesOrderId: uuid('sales_order_id')
      .notNull()
      .references(() => salesOrderHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    salesOrderItemId: uuid('sales_order_item_id')
      .notNull()
      .references(() => salesOrderItems.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    scheduleNumber: integer('schedule_number').notNull(),
    scheduledQuantity: numeric('scheduled_quantity', { precision: 14, scale: 3 }).notNull(),
    dispatchedQuantity: numeric('dispatched_quantity', { precision: 14, scale: 3 })
      .default('0.000')
      .notNull(),
    deliveredQuantity: numeric('delivered_quantity', { precision: 14, scale: 3 })
      .default('0.000')
      .notNull(),
    requestedDeliveryDate: date('requested_delivery_date').notNull(),
    committedDeliveryDate: date('committed_delivery_date'),
    deliveryLocationName: varchar('delivery_location_name', { length: 200 }),
    deliveryLocationSnapshot: jsonb('delivery_location_snapshot').$type<SalesOrderAddressSnapshot | null>(),
    status: salesOrderScheduleStatusEnum('status').default('PENDING').notNull(),
    remarks: text('remarks'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('sales_order_schedules_item_num_uq').on(
      table.salesOrderItemId,
      table.scheduleNumber,
    ),
    index('sales_order_schedules_so_idx').on(table.salesOrderId),
    index('sales_order_schedules_item_idx').on(table.salesOrderItemId),
    index('sales_order_schedules_req_date_idx').on(table.requestedDeliveryDate),
    foreignKey({
      columns: [table.salesOrderItemId, table.salesOrderId],
      foreignColumns: [salesOrderItems.id, salesOrderItems.salesOrderId],
      name: 'sales_order_schedules_item_so_fk',
    }).onDelete('restrict'),
    check('sales_order_schedules_num_chk', sql`${table.scheduleNumber} >= 1`),
    check(
      'sales_order_schedules_qty_chk',
      sql`${table.scheduledQuantity} > 0 AND ${table.dispatchedQuantity} >= 0 AND ${table.dispatchedQuantity} <= ${table.scheduledQuantity}`,
    ),
  ],
);

/**
 * Frozen commercial terms copied from the accepted quotation.
 */
export const salesOrderTerms = pgTable(
  'sales_order_terms',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    salesOrderId: uuid('sales_order_id')
      .notNull()
      .references(() => salesOrderHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    clauseOrder: integer('clause_order').notNull(),
    category: quotationTermCategoryEnum('category').notNull(),
    title: varchar('title', { length: 160 }).notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('sales_order_terms_so_order_uq').on(table.salesOrderId, table.clauseOrder),
    index('sales_order_terms_so_idx').on(table.salesOrderId),
    check('sales_order_terms_order_chk', sql`${table.clauseOrder} >= 1`),
  ],
);

/**
 * Controlled amendment request & approval workflow records for confirmed Sales Orders.
 */
export const salesOrderAmendments = pgTable(
  'sales_order_amendments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    salesOrderId: uuid('sales_order_id')
      .notNull()
      .references(() => salesOrderHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    fromRevisionNumber: integer('from_revision_number').notNull(),
    toRevisionNumber: integer('to_revision_number').notNull(),
    status: salesOrderAmendmentStatusEnum('status').default('PENDING_APPROVAL').notNull(),
    amendmentReason: text('amendment_reason').notNull(),
    proposedChangesJson: jsonb('proposed_changes_json')
      .$type<SalesOrderAmendmentProposedChanges>()
      .notNull(),
    previousGrandTotal: numeric('previous_grand_total', { precision: 18, scale: 4 }).notNull(),
    proposedGrandTotal: numeric('proposed_grand_total', { precision: 18, scale: 4 }).notNull(),
    previousCalculationHash: varchar('previous_calculation_hash', { length: 64 }).notNull(),
    proposedCalculationHash: varchar('proposed_calculation_hash', { length: 64 }).notNull(),
    requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
    requestedAt: timestamp('requested_at', { withTimezone: true }).defaultNow().notNull(),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNotes: text('review_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('sales_order_amendments_one_pending_uq')
      .on(table.salesOrderId)
      .where(sql`${table.status} = 'PENDING_APPROVAL'`),
    index('sales_order_amendments_so_idx').on(table.salesOrderId),
    index('sales_order_amendments_status_idx').on(table.status),
    check(
      'sales_order_amendments_rev_seq_chk',
      sql`${table.fromRevisionNumber} >= 1 AND ${table.toRevisionNumber} = ${table.fromRevisionNumber} + 1`,
    ),
    check(
      'sales_order_amendments_totals_chk',
      sql`${table.previousGrandTotal} >= 0 AND ${table.proposedGrandTotal} >= 0`,
    ),
    check(
      'sales_order_amendments_review_meta_chk',
      sql`${table.status} = 'PENDING_APPROVAL' OR ${table.reviewedAt} IS NOT NULL`,
    ),
  ],
);

/**
 * Append-only immutable revision snapshots capturing initial confirmed baseline and each approved amendment.
 */
export const salesOrderRevisions = pgTable(
  'sales_order_revisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    salesOrderId: uuid('sales_order_id')
      .notNull()
      .references(() => salesOrderHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    revisionNumber: integer('revision_number').notNull(),
    amendmentId: uuid('amendment_id').references(() => salesOrderAmendments.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    reason: text('reason').notNull(),
    requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    calculationHash: varchar('calculation_hash', { length: 64 }).notNull(),
    grandTotal: numeric('grand_total', { precision: 18, scale: 4 }).notNull(),
    headerSnapshotJson: jsonb('header_snapshot_json').$type<Record<string, unknown>>().notNull(),
    itemsSnapshotJson: jsonb('items_snapshot_json')
      .$type<Array<Record<string, unknown>>>()
      .notNull(),
    schedulesSnapshotJson: jsonb('schedules_snapshot_json')
      .$type<Array<Record<string, unknown>>>()
      .notNull(),
    termsSnapshotJson: jsonb('terms_snapshot_json')
      .$type<Array<Record<string, unknown>>>()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('sales_order_revisions_so_rev_uq').on(table.salesOrderId, table.revisionNumber),
    index('sales_order_revisions_so_idx').on(table.salesOrderId),
    check('sales_order_revisions_rev_chk', sql`${table.revisionNumber} >= 1`),
    check('sales_order_revisions_total_chk', sql`${table.grandTotal} >= 0`),
  ],
);

/**
 * Append-only lifecycle status transition timeline for Sales Orders.
 */
export const salesOrderStatusHistory = pgTable(
  'sales_order_status_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    salesOrderId: uuid('sales_order_id')
      .notNull()
      .references(() => salesOrderHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    fromStatus: salesOrderStatusEnum('from_status'),
    toStatus: salesOrderStatusEnum('to_status').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason'),
    remarks: text('remarks'),
    calculationHash: varchar('calculation_hash', { length: 64 }),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('sales_order_status_history_so_time_idx').on(table.salesOrderId, table.createdAt),
    index('sales_order_status_history_to_status_idx').on(table.toStatus),
  ],
);

/**
 * Reuses Phase 2C `documents` storage with RESTRICT foreign key protection.
 */
export const salesOrderDocuments = pgTable(
  'sales_order_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    salesOrderId: uuid('sales_order_id')
      .notNull()
      .references(() => salesOrderHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    documentKind: salesOrderDocumentKindEnum('document_kind').notNull(),
    revisionNumber: integer('revision_number').notNull(),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).defaultNow().notNull(),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    isOfficialConfirmation: boolean('is_official_confirmation').default(false).notNull(),
    remarks: text('remarks'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('sales_order_docs_so_doc_uq').on(table.salesOrderId, table.documentId),
    uniqueIndex('sales_order_docs_official_pdf_uq')
      .on(table.salesOrderId, table.revisionNumber)
      .where(
        sql`${table.documentKind} = 'SO_CONFIRMATION_PDF' AND ${table.isOfficialConfirmation} = true`,
      ),
    index('sales_order_docs_so_idx').on(table.salesOrderId),
    index('sales_order_docs_doc_idx').on(table.documentId),
    check('sales_order_docs_rev_chk', sql`${table.revisionNumber} >= 1`),
  ],
);

export type SalesOrderHeaderRow = typeof salesOrderHeaders.$inferSelect;
export type NewSalesOrderHeaderRow = typeof salesOrderHeaders.$inferInsert;
export type SalesOrderItemRow = typeof salesOrderItems.$inferSelect;
export type NewSalesOrderItemRow = typeof salesOrderItems.$inferInsert;
export type SalesOrderItemChargeRow = typeof salesOrderItemCharges.$inferSelect;
export type NewSalesOrderItemChargeRow = typeof salesOrderItemCharges.$inferInsert;
export type SalesOrderDeliveryScheduleRow = typeof salesOrderDeliverySchedules.$inferSelect;
export type SalesOrderTermRow = typeof salesOrderTerms.$inferSelect;
export type SalesOrderAmendmentRow = typeof salesOrderAmendments.$inferSelect;
export type SalesOrderRevisionRow = typeof salesOrderRevisions.$inferSelect;
export type SalesOrderStatusHistoryRow = typeof salesOrderStatusHistory.$inferSelect;
export type SalesOrderDocumentRow = typeof salesOrderDocuments.$inferSelect;
