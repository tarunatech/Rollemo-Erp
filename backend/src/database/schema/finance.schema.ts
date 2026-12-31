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
import { customers } from './customers.schema.js';
import { documents } from './documents.schema.js';
import {
  exportTaxTreatmentEnum,
  financeGstSupplyTypeEnum,
  financePaymentMethodEnum,
  financePaymentStatusEnum,
  purchaseInvoiceStatusEnum,
  purchaseMatchStatusEnum,
  salesInvoiceStatusEnum,
  salesInvoiceTypeEnum,
} from './enums.js';
import { organizations } from './organization.schema.js';
import {
  goodsReceiptNoteLines,
  goodsReceiptNotes,
  purchaseOrderLines,
  purchaseOrders,
} from './procurement.schema.js';
import { salesOrderHeaders, salesOrderItems } from './salesOrders.schema.js';
import { users } from './users.schema.js';
import { vendors } from './vendors.schema.js';

export interface FinanceAddressSnapshot {
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
}

export interface FinanceBankDetailsSnapshot {
  bankName: string | null;
  accountName: string | null;
  accountNumber: string | null;
  ifscCode: string | null;
  branchName: string | null;
  swiftCode: string | null;
}

/**
 * 1. Sales Invoices (`INVOICE`, prefix `INV`).
 * Supports Domestic GST Tax Invoices (INR) and Export Commercial Invoices (USD).
 * Dispatch Challan reference is nullable and isolated behind an adapter until Module 20 is implemented.
 */
export const salesInvoices = pgTable(
  'sales_invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    invoiceNumber: varchar('invoice_number', { length: 64 }).notNull(),
    invoiceType: salesInvoiceTypeEnum('invoice_type').default('DOMESTIC_GST').notNull(),
    exportTaxTreatment: exportTaxTreatmentEnum('export_tax_treatment'),
    status: salesInvoiceStatusEnum('status').default('DRAFT').notNull(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    salesOrderId: uuid('sales_order_id').notNull(),
    dispatchChallanId: uuid('dispatch_challan_id'),
    dispatchReference: varchar('dispatch_reference', { length: 80 }),
    invoiceDate: date('invoice_date').notNull(),
    dueDate: date('due_date'),
    currencyCode: varchar('currency_code', { length: 3 }).default('INR').notNull(),
    exchangeRateToInr: numeric('exchange_rate_to_inr', { precision: 14, scale: 6 })
      .default('1.000000')
      .notNull(),
    placeOfSupplyState: varchar('place_of_supply_state', { length: 100 }),
    gstSupplyType: financeGstSupplyTypeEnum('gst_supply_type').notNull(),
    customerNameSnapshot: varchar('customer_name_snapshot', { length: 200 }).notNull(),
    customerGstinSnapshot: varchar('customer_gstin_snapshot', { length: 30 }),
    billingAddressSnapshot: jsonb('billing_address_snapshot').$type<FinanceAddressSnapshot | null>(),
    shippingAddressSnapshot: jsonb('shipping_address_snapshot').$type<FinanceAddressSnapshot | null>(),
    issuerLegalNameSnapshot: varchar('issuer_legal_name_snapshot', { length: 255 }).notNull(),
    issuerGstinSnapshot: varchar('issuer_gstin_snapshot', { length: 30 }),
    issuerStateSnapshot: varchar('issuer_state_snapshot', { length: 100 }),
    issuerAddressSnapshot: jsonb('issuer_address_snapshot').$type<FinanceAddressSnapshot | null>(),
    bankDetailsSnapshot: jsonb('bank_details_snapshot').$type<FinanceBankDetailsSnapshot | null>(),
    subtotalAmount: numeric('subtotal_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    discountAmount: numeric('discount_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    taxableAmount: numeric('taxable_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    cgstAmount: numeric('cgst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    sgstAmount: numeric('sgst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    igstAmount: numeric('igst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    taxAmount: numeric('tax_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    roundingAdjustment: numeric('rounding_adjustment', { precision: 10, scale: 4 })
      .default('0.0000')
      .notNull(),
    grandTotal: numeric('grand_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    paidAmount: numeric('paid_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    outstandingAmount: numeric('outstanding_amount', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    calculationHash: varchar('calculation_hash', { length: 64 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    notes: text('notes'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    sentBy: uuid('sent_by').references(() => users.id, { onDelete: 'set null', onUpdate: 'cascade' }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    cancellationReason: text('cancellation_reason'),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('sales_invoices_org_id_uq').on(table.organizationId, table.id),
    unique('sales_invoices_org_num_uq').on(table.organizationId, table.invoiceNumber),
    uniqueIndex('sales_invoices_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'sales_invoices_org_so_fk',
      columns: [table.salesOrderId, table.organizationId],
      foreignColumns: [salesOrderHeaders.id, salesOrderHeaders.organizationId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('sales_invoices_fx_chk', sql`${table.exchangeRateToInr} > 0`),
    check(
      'sales_invoices_totals_nonneg_chk',
      sql`${table.subtotalAmount} >= 0 AND ${table.discountAmount} >= 0 AND ${table.taxableAmount} >= 0 AND ${table.cgstAmount} >= 0 AND ${table.sgstAmount} >= 0 AND ${table.igstAmount} >= 0 AND ${table.taxAmount} >= 0 AND ${table.grandTotal} >= 0 AND ${table.paidAmount} >= 0 AND ${table.outstandingAmount} >= 0`,
    ),
    check(
      'sales_invoices_balance_chk',
      sql`(${table.paidAmount} + ${table.outstandingAmount}) = ${table.grandTotal}`,
    ),
    check(
      'sales_invoices_gst_split_chk',
      sql`NOT ((${table.cgstAmount} > 0 OR ${table.sgstAmount} > 0) AND ${table.igstAmount} > 0)`,
    ),
    index('sales_invoices_org_status_idx').on(table.organizationId, table.status, table.invoiceDate),
    index('sales_invoices_org_cust_idx').on(table.organizationId, table.customerId),
    index('sales_invoices_org_so_idx').on(table.organizationId, table.salesOrderId),
  ],
);

/**
 * 2. Sales Invoice Lines.
 */
export const salesInvoiceLines = pgTable(
  'sales_invoice_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    salesInvoiceId: uuid('sales_invoice_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    salesOrderItemId: uuid('sales_order_item_id')
      .notNull()
      .references(() => salesOrderItems.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    dispatchChallanLineId: uuid('dispatch_challan_line_id'),
    itemDescription: varchar('item_description', { length: 255 }).notNull(),
    hsnSacCode: varchar('hsn_sac_code', { length: 20 }),
    uom: varchar('uom', { length: 30 }).default('NOS').notNull(),
    quantity: numeric('quantity', { precision: 14, scale: 3 }).notNull(),
    unitPrice: numeric('unit_price', { precision: 16, scale: 4 }).notNull(),
    discountPct: numeric('discount_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    discountAmount: numeric('discount_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    taxableAmount: numeric('taxable_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    gstRatePct: numeric('gst_rate_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    cgstRatePct: numeric('cgst_rate_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    sgstRatePct: numeric('sgst_rate_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    igstRatePct: numeric('igst_rate_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    cgstAmount: numeric('cgst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    sgstAmount: numeric('sgst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    igstAmount: numeric('igst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    taxAmount: numeric('tax_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    lineTotal: numeric('line_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('sales_invoice_lines_inv_line_uq').on(table.salesInvoiceId, table.lineNumber),
    foreignKey({
      name: 'sales_invoice_lines_org_inv_fk',
      columns: [table.organizationId, table.salesInvoiceId],
      foreignColumns: [salesInvoices.organizationId, salesInvoices.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
    check('sales_invoice_lines_qty_pos_chk', sql`${table.quantity} > 0`),
    check(
      'sales_invoice_lines_nonneg_chk',
      sql`${table.unitPrice} >= 0 AND ${table.discountPct} >= 0 AND ${table.discountPct} <= 100 AND ${table.taxableAmount} >= 0 AND ${table.lineTotal} >= 0`,
    ),
    index('sales_invoice_lines_inv_idx').on(table.salesInvoiceId),
    index('sales_invoice_lines_so_item_idx').on(table.salesOrderItemId),
  ],
);

/**
 * 3. Customer Sales Payments (`CUSTOMER_PAYMENT`, prefix `RCPT`).
 */
export const salesPayments = pgTable(
  'sales_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    paymentNumber: varchar('payment_number', { length: 64 }).notNull(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    paymentDate: date('payment_date').notNull(),
    currencyCode: varchar('currency_code', { length: 3 }).default('INR').notNull(),
    exchangeRateToInr: numeric('exchange_rate_to_inr', { precision: 14, scale: 6 })
      .default('1.000000')
      .notNull(),
    totalAmount: numeric('total_amount', { precision: 18, scale: 4 }).notNull(),
    allocatedAmount: numeric('allocated_amount', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    paymentMethod: financePaymentMethodEnum('payment_method').notNull(),
    referenceNumber: varchar('reference_number', { length: 120 }).notNull(),
    bankAccountLabel: varchar('bank_account_label', { length: 160 }),
    notes: text('notes'),
    status: financePaymentStatusEnum('status').default('ACTIVE').notNull(),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedBy: uuid('reversed_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    reversalReason: text('reversal_reason'),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('sales_payments_org_id_uq').on(table.organizationId, table.id),
    unique('sales_payments_org_num_uq').on(table.organizationId, table.paymentNumber),
    uniqueIndex('sales_payments_org_party_method_ref_uq')
      .on(
        table.organizationId,
        table.customerId,
        table.paymentMethod,
        sql`lower(btrim(${table.referenceNumber}))`,
      )
      .where(sql`${table.status} = 'ACTIVE'`),
    uniqueIndex('sales_payments_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    check(
      'sales_payments_amt_chk',
      sql`${table.totalAmount} > 0 AND ${table.allocatedAmount} >= 0 AND ${table.allocatedAmount} <= ${table.totalAmount}`,
    ),
    index('sales_payments_org_cust_idx').on(table.organizationId, table.customerId, table.paymentDate),
  ],
);

/**
 * 4. Sales Payment Allocations.
 */
export const salesPaymentAllocations = pgTable(
  'sales_payment_allocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    salesPaymentId: uuid('sales_payment_id').notNull(),
    salesInvoiceId: uuid('sales_invoice_id').notNull(),
    allocatedAmount: numeric('allocated_amount', { precision: 18, scale: 4 }).notNull(),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('sales_pay_alloc_pay_inv_uq').on(table.salesPaymentId, table.salesInvoiceId),
    foreignKey({
      name: 'sales_pay_alloc_org_pay_fk',
      columns: [table.organizationId, table.salesPaymentId],
      foreignColumns: [salesPayments.organizationId, salesPayments.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'sales_pay_alloc_org_inv_fk',
      columns: [table.organizationId, table.salesInvoiceId],
      foreignColumns: [salesInvoices.organizationId, salesInvoices.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('sales_pay_alloc_amt_pos_chk', sql`${table.allocatedAmount} > 0`),
    index('sales_pay_alloc_inv_idx').on(table.salesInvoiceId),
  ],
);

/**
 * 5. Purchase Invoices (`PURCHASE_INVOICE`, prefix `PINV`).
 * Links Vendor, Purchase Order, and optional primary GRN, with line-level PO/GRN matching.
 */
export const purchaseInvoices = pgTable(
  'purchase_invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    internalInvoiceNumber: varchar('internal_invoice_number', { length: 64 }).notNull(),
    vendorInvoiceNumber: varchar('vendor_invoice_number', { length: 80 }).notNull(),
    vendorInvoiceDate: date('vendor_invoice_date').notNull(),
    dueDate: date('due_date'),
    status: purchaseInvoiceStatusEnum('status').default('DRAFT').notNull(),
    matchStatus: purchaseMatchStatusEnum('match_status').default('MATCHED').notNull(),
    mismatchNotes: text('mismatch_notes'),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    purchaseOrderId: uuid('purchase_order_id').notNull(),
    grnId: uuid('grn_id'),
    vendorCodeSnapshot: varchar('vendor_code_snapshot', { length: 64 }).notNull(),
    vendorNameSnapshot: varchar('vendor_name_snapshot', { length: 255 }).notNull(),
    vendorGstinSnapshot: varchar('vendor_gstin_snapshot', { length: 20 }),
    currencyCode: varchar('currency_code', { length: 3 }).default('INR').notNull(),
    exchangeRateToInr: numeric('exchange_rate_to_inr', { precision: 14, scale: 6 })
      .default('1.000000')
      .notNull(),
    placeOfSupplyState: varchar('place_of_supply_state', { length: 100 }),
    gstSupplyType: financeGstSupplyTypeEnum('gst_supply_type').notNull(),
    subtotalAmount: numeric('subtotal_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    discountAmount: numeric('discount_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    taxableAmount: numeric('taxable_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    cgstAmount: numeric('cgst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    sgstAmount: numeric('sgst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    igstAmount: numeric('igst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    taxAmount: numeric('tax_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    roundingAdjustment: numeric('rounding_adjustment', { precision: 10, scale: 4 })
      .default('0.0000')
      .notNull(),
    grandTotal: numeric('grand_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    paidAmount: numeric('paid_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    outstandingAmount: numeric('outstanding_amount', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    calculationHash: varchar('calculation_hash', { length: 64 }).notNull(),
    supportingDocumentId: uuid('supporting_document_id').references(() => documents.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    notes: text('notes'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    submittedBy: uuid('submitted_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvedBy: uuid('approved_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    varianceApprovedBy: uuid('variance_approved_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    cancellationReason: text('cancellation_reason'),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('purchase_invoices_org_id_uq').on(table.organizationId, table.id),
    unique('purchase_invoices_org_num_uq').on(table.organizationId, table.internalInvoiceNumber),
    uniqueIndex('purchase_invoices_org_vendor_bill_uq')
      .on(table.organizationId, table.vendorId, sql`lower(btrim(${table.vendorInvoiceNumber}))`)
      .where(sql`${table.status} <> 'CANCELLED'`),
    uniqueIndex('purchase_invoices_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'purchase_invoices_org_po_fk',
      columns: [table.organizationId, table.purchaseOrderId],
      foreignColumns: [purchaseOrders.organizationId, purchaseOrders.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'purchase_invoices_org_grn_fk',
      columns: [table.organizationId, table.grnId],
      foreignColumns: [goodsReceiptNotes.organizationId, goodsReceiptNotes.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('purchase_invoices_fx_chk', sql`${table.exchangeRateToInr} > 0`),
    check(
      'purchase_invoices_totals_nonneg_chk',
      sql`${table.subtotalAmount} >= 0 AND ${table.discountAmount} >= 0 AND ${table.taxableAmount} >= 0 AND ${table.cgstAmount} >= 0 AND ${table.sgstAmount} >= 0 AND ${table.igstAmount} >= 0 AND ${table.taxAmount} >= 0 AND ${table.grandTotal} >= 0 AND ${table.paidAmount} >= 0 AND ${table.outstandingAmount} >= 0`,
    ),
    check(
      'purchase_invoices_balance_chk',
      sql`(${table.paidAmount} + ${table.outstandingAmount}) = ${table.grandTotal}`,
    ),
    check(
      'purchase_invoices_gst_split_chk',
      sql`NOT ((${table.cgstAmount} > 0 OR ${table.sgstAmount} > 0) AND ${table.igstAmount} > 0)`,
    ),
    index('purchase_invoices_org_status_idx').on(
      table.organizationId,
      table.status,
      table.vendorInvoiceDate,
    ),
    index('purchase_invoices_org_vendor_idx').on(table.organizationId, table.vendorId),
    index('purchase_invoices_org_po_idx').on(table.organizationId, table.purchaseOrderId),
  ],
);

/**
 * 6. Purchase Invoice Lines (PO line + GRN line matching).
 */
export const purchaseInvoiceLines = pgTable(
  'purchase_invoice_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    purchaseInvoiceId: uuid('purchase_invoice_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    purchaseOrderLineId: uuid('purchase_order_line_id').notNull(),
    grnLineId: uuid('grn_line_id').notNull(),
    itemDescription: varchar('item_description', { length: 255 }).notNull(),
    hsnSacCode: varchar('hsn_sac_code', { length: 20 }),
    uom: varchar('uom', { length: 30 }).default('NOS').notNull(),
    quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
    unitRate: numeric('unit_rate', { precision: 16, scale: 4 }).notNull(),
    discountPct: numeric('discount_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    discountAmount: numeric('discount_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    taxableAmount: numeric('taxable_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    gstRatePct: numeric('gst_rate_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    cgstRatePct: numeric('cgst_rate_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    sgstRatePct: numeric('sgst_rate_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    igstRatePct: numeric('igst_rate_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    cgstAmount: numeric('cgst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    sgstAmount: numeric('sgst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    igstAmount: numeric('igst_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    taxAmount: numeric('tax_amount', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    lineTotal: numeric('line_total', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    poRateSnapshot: numeric('po_rate_snapshot', { precision: 16, scale: 4 }).notNull(),
    grnAcceptedQtySnapshot: numeric('grn_accepted_qty_snapshot', { precision: 14, scale: 4 }).notNull(),
    hasRateMismatch: boolean('has_rate_mismatch').default(false).notNull(),
    hasQtyMismatch: boolean('has_qty_mismatch').default(false).notNull(),
    hasTaxMismatch: boolean('has_tax_mismatch').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('purchase_invoice_lines_inv_line_uq').on(table.purchaseInvoiceId, table.lineNumber),
    foreignKey({
      name: 'purchase_invoice_lines_org_inv_fk',
      columns: [table.organizationId, table.purchaseInvoiceId],
      foreignColumns: [purchaseInvoices.organizationId, purchaseInvoices.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
    foreignKey({
      name: 'purchase_invoice_lines_org_po_line_fk',
      columns: [table.organizationId, table.purchaseOrderLineId],
      foreignColumns: [purchaseOrderLines.organizationId, purchaseOrderLines.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'purchase_invoice_lines_org_grn_line_fk',
      columns: [table.organizationId, table.grnLineId],
      foreignColumns: [goodsReceiptNoteLines.organizationId, goodsReceiptNoteLines.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('purchase_invoice_lines_qty_pos_chk', sql`${table.quantity} > 0`),
    check(
      'purchase_invoice_lines_nonneg_chk',
      sql`${table.unitRate} >= 0 AND ${table.discountPct} >= 0 AND ${table.discountPct} <= 100 AND ${table.taxableAmount} >= 0 AND ${table.lineTotal} >= 0`,
    ),
    index('purchase_invoice_lines_inv_idx').on(table.purchaseInvoiceId),
    index('purchase_invoice_lines_grn_line_idx').on(table.grnLineId),
  ],
);

/**
 * 7. Vendor Payments (`VENDOR_PAYMENT`, prefix `VPAY`).
 */
export const vendorPayments = pgTable(
  'vendor_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    paymentNumber: varchar('payment_number', { length: 64 }).notNull(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    paymentDate: date('payment_date').notNull(),
    currencyCode: varchar('currency_code', { length: 3 }).default('INR').notNull(),
    exchangeRateToInr: numeric('exchange_rate_to_inr', { precision: 14, scale: 6 })
      .default('1.000000')
      .notNull(),
    totalAmount: numeric('total_amount', { precision: 18, scale: 4 }).notNull(),
    allocatedAmount: numeric('allocated_amount', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    paymentMethod: financePaymentMethodEnum('payment_method').notNull(),
    referenceNumber: varchar('reference_number', { length: 120 }).notNull(),
    bankAccountLabel: varchar('bank_account_label', { length: 160 }),
    notes: text('notes'),
    status: financePaymentStatusEnum('status').default('ACTIVE').notNull(),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedBy: uuid('reversed_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    reversalReason: text('reversal_reason'),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('vendor_payments_org_id_uq').on(table.organizationId, table.id),
    unique('vendor_payments_org_num_uq').on(table.organizationId, table.paymentNumber),
    uniqueIndex('vendor_payments_org_party_method_ref_uq')
      .on(
        table.organizationId,
        table.vendorId,
        table.paymentMethod,
        sql`lower(btrim(${table.referenceNumber}))`,
      )
      .where(sql`${table.status} = 'ACTIVE'`),
    uniqueIndex('vendor_payments_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    check(
      'vendor_payments_amt_chk',
      sql`${table.totalAmount} > 0 AND ${table.allocatedAmount} >= 0 AND ${table.allocatedAmount} <= ${table.totalAmount}`,
    ),
    index('vendor_payments_org_vendor_idx').on(table.organizationId, table.vendorId, table.paymentDate),
  ],
);

/**
 * 8. Vendor Payment Allocations.
 */
export const vendorPaymentAllocations = pgTable(
  'vendor_payment_allocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    vendorPaymentId: uuid('vendor_payment_id').notNull(),
    purchaseInvoiceId: uuid('purchase_invoice_id').notNull(),
    allocatedAmount: numeric('allocated_amount', { precision: 18, scale: 4 }).notNull(),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('vendor_pay_alloc_pay_inv_uq').on(table.vendorPaymentId, table.purchaseInvoiceId),
    foreignKey({
      name: 'vendor_pay_alloc_org_pay_fk',
      columns: [table.organizationId, table.vendorPaymentId],
      foreignColumns: [vendorPayments.organizationId, vendorPayments.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'vendor_pay_alloc_org_inv_fk',
      columns: [table.organizationId, table.purchaseInvoiceId],
      foreignColumns: [purchaseInvoices.organizationId, purchaseInvoices.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('vendor_pay_alloc_amt_pos_chk', sql`${table.allocatedAmount} > 0`),
    index('vendor_pay_alloc_inv_idx').on(table.purchaseInvoiceId),
  ],
);

/**
 * 9. Append-Only Finance Invoice & Payment History.
 */
export const financeInvoiceHistory = pgTable(
  'finance_invoice_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    invoiceScope: varchar('invoice_scope', { length: 16 }).notNull(),
    invoiceId: uuid('invoice_id').notNull(),
    fromStatus: varchar('from_status', { length: 40 }),
    toStatus: varchar('to_status', { length: 40 }).notNull(),
    action: varchar('action', { length: 64 }).notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    notes: text('notes'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('finance_hist_scope_chk', sql`${table.invoiceScope} IN ('SALES', 'PURCHASE')`),
    index('finance_hist_org_inv_idx').on(table.organizationId, table.invoiceScope, table.invoiceId, table.createdAt),
  ],
);
