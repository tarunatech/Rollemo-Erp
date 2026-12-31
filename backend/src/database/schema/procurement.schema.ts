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
import {
  grnQcStatusEnum,
  grnStatusEnum,
  invItemKindEnum,
  purchaseOrderLineStatusEnum,
  purchaseOrderSourceTypeEnum,
  purchaseOrderStatusEnum,
} from './enums.js';
import {
  inventoryItemConfigs,
  inventoryLots,
  inventoryReceiptLines,
  inventoryReceipts,
} from './inventory.schema.js';
import { parts, rawMaterialSizes, rawMaterials } from './itemMaster.schema.js';
import { materialRequestLines, materialRequests } from './materialRequests.schema.js';
import { organizations } from './organization.schema.js';
import { qualityInspections } from './quality.schema.js';
import { users } from './users.schema.js';
import { vendors } from './vendors.schema.js';

/**
 * 1. Purchase Order header (`PURCHASE_ORDER`, prefix `PO`).
 * Reuses existing Module 16 `vendors` master via FK and snapshots vendor/commercial
 * identity for immutable history once submitted/approved.
 */
export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    poNumber: varchar('po_number', { length: 64 }).notNull(),
    sourceType: purchaseOrderSourceTypeEnum('source_type').default('MANUAL').notNull(),
    status: purchaseOrderStatusEnum('status').default('DRAFT').notNull(),
    revisionNumber: integer('revision_number').default(1).notNull(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    vendorCodeSnapshot: varchar('vendor_code_snapshot', { length: 64 }).notNull(),
    vendorNameSnapshot: varchar('vendor_name_snapshot', { length: 255 }).notNull(),
    vendorGstinSnapshot: varchar('vendor_gstin_snapshot', { length: 20 }),
    vendorPanSnapshot: varchar('vendor_pan_snapshot', { length: 20 }),
    paymentTermsSnapshot: varchar('payment_terms_snapshot', { length: 120 }),
    creditPeriodDaysSnapshot: integer('credit_period_days_snapshot').default(0).notNull(),
    currencyCode: varchar('currency_code', { length: 10 }).default('INR').notNull(),
    materialRequestId: uuid('material_request_id').references(() => materialRequests.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    orderDate: date('order_date').notNull(),
    expectedDeliveryDate: date('expected_delivery_date'),
    deliveryAddress: text('delivery_address'),
    subtotalAmount: numeric('subtotal_amount', { precision: 16, scale: 4 })
      .default('0.0000')
      .notNull(),
    discountAmount: numeric('discount_amount', { precision: 16, scale: 4 })
      .default('0.0000')
      .notNull(),
    taxableAmount: numeric('taxable_amount', { precision: 16, scale: 4 })
      .default('0.0000')
      .notNull(),
    taxAmount: numeric('tax_amount', { precision: 16, scale: 4 }).default('0.0000').notNull(),
    otherChargesAmount: numeric('other_charges_amount', { precision: 16, scale: 4 })
      .default('0.0000')
      .notNull(),
    grandTotalAmount: numeric('grand_total_amount', { precision: 16, scale: 4 })
      .default('0.0000')
      .notNull(),
    notes: text('notes'),
    remarks: text('remarks'),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    submittedByUserId: uuid('submitted_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvalNotes: text('approval_notes'),
    rejectedByUserId: uuid('rejected_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    rejectedAt: timestamp('rejected_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    cancelledByUserId: uuid('cancelled_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancellationReason: text('cancellation_reason'),
    closedByUserId: uuid('closed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closureReason: text('closure_reason'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('po_org_id_uq').on(table.organizationId, table.id),
    unique('po_org_number_uq').on(table.organizationId, table.poNumber),
    uniqueIndex('po_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    check('po_rev_pos_chk', sql`${table.revisionNumber} >= 1`),
    check('po_credit_nonneg_chk', sql`${table.creditPeriodDaysSnapshot} >= 0`),
    check(
      'po_totals_nonneg_chk',
      sql`${table.subtotalAmount} >= 0 AND ${table.discountAmount} >= 0 AND ${table.taxableAmount} >= 0 AND ${table.taxAmount} >= 0 AND ${table.otherChargesAmount} >= 0 AND ${table.grandTotalAmount} >= 0`,
    ),
    check(
      'po_delivery_date_chk',
      sql`${table.expectedDeliveryDate} IS NULL OR ${table.expectedDeliveryDate} >= ${table.orderDate}`,
    ),
    index('po_org_status_date_idx').on(table.organizationId, table.status, table.orderDate),
    index('po_org_vendor_idx').on(table.organizationId, table.vendorId),
    index('po_org_mr_idx').on(table.organizationId, table.materialRequestId),
  ],
);

/**
 * 2. Purchase Order line items with optional Material Request line traceability
 * and strict received + cancelled <= ordered bounds.
 */
export const purchaseOrderLines = pgTable(
  'purchase_order_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    purchaseOrderId: uuid('purchase_order_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    itemKind: invItemKindEnum('item_kind').notNull(),
    itemConfigId: uuid('item_config_id').references(() => inventoryItemConfigs.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    partId: uuid('part_id').references(() => parts.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rawMaterialId: uuid('raw_material_id').references(() => rawMaterials.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rawMaterialSizeId: uuid('raw_material_size_id').references(() => rawMaterialSizes.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    itemKey: varchar('item_key', { length: 80 }).notNull(),
    itemCodeSnapshot: varchar('item_code_snapshot', { length: 120 }).notNull(),
    itemNameSnapshot: varchar('item_name_snapshot', { length: 255 }).notNull(),
    uom: varchar('uom', { length: 30 }).notNull(),
    materialRequestId: uuid('material_request_id').references(() => materialRequests.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    materialRequestLineId: uuid('material_request_line_id').references(
      () => materialRequestLines.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    orderedQty: numeric('ordered_qty', { precision: 14, scale: 4 }).notNull(),
    receivedQty: numeric('received_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    cancelledQty: numeric('cancelled_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    unitPrice: numeric('unit_price', { precision: 14, scale: 4 }).notNull(),
    discountPct: numeric('discount_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    taxPct: numeric('tax_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    lineSubtotal: numeric('line_subtotal', { precision: 16, scale: 4 }).notNull(),
    lineDiscount: numeric('line_discount', { precision: 16, scale: 4 }).default('0.0000').notNull(),
    lineTaxable: numeric('line_taxable', { precision: 16, scale: 4 }).notNull(),
    lineTax: numeric('line_tax', { precision: 16, scale: 4 }).default('0.0000').notNull(),
    lineTotal: numeric('line_total', { precision: 16, scale: 4 }).notNull(),
    requiresIncomingQc: boolean('requires_incoming_qc').default(true).notNull(),
    expectedDeliveryDate: date('expected_delivery_date'),
    lineStatus: purchaseOrderLineStatusEnum('line_status').default('OPEN').notNull(),
    remarks: text('remarks'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('po_lines_org_id_uq').on(table.organizationId, table.id),
    unique('po_lines_po_num_uq').on(table.purchaseOrderId, table.lineNumber),
    foreignKey({
      name: 'po_lines_org_po_fk',
      columns: [table.organizationId, table.purchaseOrderId],
      foreignColumns: [purchaseOrders.organizationId, purchaseOrders.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('po_lines_num_pos_chk', sql`${table.lineNumber} >= 1`),
    check(
      'po_lines_qty_bounds_chk',
      sql`${table.orderedQty} > 0 AND ${table.receivedQty} >= 0 AND ${table.cancelledQty} >= 0 AND (${table.receivedQty} + ${table.cancelledQty}) <= ${table.orderedQty}`,
    ),
    check(
      'po_lines_price_pct_chk',
      sql`${table.unitPrice} >= 0 AND ${table.discountPct} >= 0 AND ${table.discountPct} <= 100 AND ${table.taxPct} >= 0 AND ${table.taxPct} <= 100`,
    ),
    check(
      'po_lines_amounts_nonneg_chk',
      sql`${table.lineSubtotal} >= 0 AND ${table.lineDiscount} >= 0 AND ${table.lineTaxable} >= 0 AND ${table.lineTax} >= 0 AND ${table.lineTotal} >= 0`,
    ),
    check(
      'po_lines_item_xor_chk',
      sql`(${table.itemKind} = 'PART' AND ${table.partId} IS NOT NULL AND ${table.rawMaterialId} IS NULL AND ${table.rawMaterialSizeId} IS NULL) OR (${table.itemKind} = 'RAW_MATERIAL_SIZE' AND ${table.partId} IS NULL AND ${table.rawMaterialId} IS NOT NULL AND ${table.rawMaterialSizeId} IS NOT NULL)`,
    ),
    index('po_lines_org_po_idx').on(table.organizationId, table.purchaseOrderId),
    index('po_lines_org_mr_line_idx').on(table.organizationId, table.materialRequestLineId),
  ],
);

/**
 * 3. Append-only Purchase Order lifecycle history & audit timeline.
 */
export const purchaseOrderHistory = pgTable(
  'purchase_order_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    purchaseOrderId: uuid('purchase_order_id').notNull(),
    action: varchar('action', { length: 64 }).notNull(),
    fromStatus: purchaseOrderStatusEnum('from_status'),
    toStatus: purchaseOrderStatusEnum('to_status').notNull(),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    notes: text('notes'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: 'po_hist_org_po_fk',
      columns: [table.organizationId, table.purchaseOrderId],
      foreignColumns: [purchaseOrders.organizationId, purchaseOrders.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    index('po_hist_org_po_idx').on(table.organizationId, table.purchaseOrderId, table.createdAt),
  ],
);

/**
 * 4. Goods Receipt Note header (`GOODS_RECEIPT_NOTE`, prefix `GRN`).
 * Links Purchase Order receipts to authoritative Module 13 Inventory receipts
 * (with `requiresQc: true` placing stock into PENDING_QC/quarantine) and Module 18 QC.
 */
export const goodsReceiptNotes = pgTable(
  'goods_receipt_notes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    grnNumber: varchar('grn_number', { length: 64 }).notNull(),
    purchaseOrderId: uuid('purchase_order_id').notNull(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    vendorCodeSnapshot: varchar('vendor_code_snapshot', { length: 64 }).notNull(),
    vendorNameSnapshot: varchar('vendor_name_snapshot', { length: 255 }).notNull(),
    status: grnStatusEnum('status').default('QC_PENDING').notNull(),
    qcOverallStatus: grnQcStatusEnum('qc_overall_status').default('PENDING_QC').notNull(),
    receivedDate: date('received_date').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
    challanNumber: varchar('challan_number', { length: 80 }),
    challanDate: date('challan_date'),
    vehicleNumber: varchar('vehicle_number', { length: 40 }),
    supplierInvoiceNumber: varchar('supplier_invoice_number', { length: 80 }),
    supplierInvoiceDate: date('supplier_invoice_date'),
    inventoryReceiptId: uuid('inventory_receipt_id').references(() => inventoryReceipts.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    notes: text('notes'),
    receivedByUserId: uuid('received_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    reversedByUserId: uuid('reversed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversalReason: text('reversal_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('grn_org_id_uq').on(table.organizationId, table.id),
    unique('grn_org_number_uq').on(table.organizationId, table.grnNumber),
    uniqueIndex('grn_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'grn_org_po_fk',
      columns: [table.organizationId, table.purchaseOrderId],
      foreignColumns: [purchaseOrders.organizationId, purchaseOrders.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    index('grn_org_po_idx').on(table.organizationId, table.purchaseOrderId),
    index('grn_org_status_date_idx').on(table.organizationId, table.status, table.receivedDate),
  ],
);

/**
 * 5. Goods Receipt Note lines referencing PO lines, QC inspection IDs,
 * and authoritative Module 13 inventory receipt lines / lots.
 */
export const goodsReceiptNoteLines = pgTable(
  'goods_receipt_note_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    grnId: uuid('grn_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    purchaseOrderLineId: uuid('purchase_order_line_id').notNull(),
    itemKind: invItemKindEnum('item_kind').notNull(),
    itemConfigId: uuid('item_config_id').references(() => inventoryItemConfigs.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    itemKey: varchar('item_key', { length: 80 }).notNull(),
    itemCodeSnapshot: varchar('item_code_snapshot', { length: 120 }).notNull(),
    itemNameSnapshot: varchar('item_name_snapshot', { length: 255 }).notNull(),
    uom: varchar('uom', { length: 30 }).notNull(),
    receivedQty: numeric('received_qty', { precision: 14, scale: 4 }).notNull(),
    acceptedQty: numeric('accepted_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    rejectedQty: numeric('rejected_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    quarantinedQty: numeric('quarantined_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    unitCostSnapshot: numeric('unit_cost_snapshot', { precision: 14, scale: 4 }).notNull(),
    supplierBatchNumber: varchar('supplier_batch_number', { length: 120 }),
    heatNumber: varchar('heat_number', { length: 120 }),
    storageBinRef: varchar('storage_bin_ref', { length: 120 }),
    expiryDate: date('expiry_date'),
    qcStatus: grnQcStatusEnum('qc_status').default('PENDING_QC').notNull(),
    qcInspectionId: uuid('qc_inspection_id').references(() => qualityInspections.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    inventoryReceiptLineId: uuid('inventory_receipt_line_id').references(
      () => inventoryReceiptLines.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    inventoryLotId: uuid('inventory_lot_id').references(() => inventoryLots.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    remarks: text('remarks'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('grn_lines_org_id_uq').on(table.organizationId, table.id),
    unique('grn_lines_grn_num_uq').on(table.grnId, table.lineNumber),
    foreignKey({
      name: 'grn_lines_org_grn_fk',
      columns: [table.organizationId, table.grnId],
      foreignColumns: [goodsReceiptNotes.organizationId, goodsReceiptNotes.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'grn_lines_org_po_line_fk',
      columns: [table.organizationId, table.purchaseOrderLineId],
      foreignColumns: [purchaseOrderLines.organizationId, purchaseOrderLines.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('grn_lines_num_pos_chk', sql`${table.lineNumber} >= 1`),
    check(
      'grn_lines_qty_bounds_chk',
      sql`${table.receivedQty} > 0 AND ${table.acceptedQty} >= 0 AND ${table.rejectedQty} >= 0 AND ${table.quarantinedQty} >= 0 AND (${table.acceptedQty} + ${table.rejectedQty} + ${table.quarantinedQty}) <= ${table.receivedQty}`,
    ),
    check('grn_lines_cost_nonneg_chk', sql`${table.unitCostSnapshot} >= 0`),
    index('grn_lines_org_grn_idx').on(table.organizationId, table.grnId),
    index('grn_lines_org_po_line_idx').on(table.organizationId, table.purchaseOrderLineId),
  ],
);
