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
import { documents } from './documents.schema.js';
import {
  invAdjustmentStatusEnum,
  invAdjustmentTypeEnum,
  invIssueStatusEnum,
  invIssueTypeEnum,
  invItemKindEnum,
  invLedgerMovementTypeEnum,
  invLotQcStatusEnum,
  invQcAppActionEnum,
  invReceiptStatusEnum,
  invReceiptTypeEnum,
  invReservationSourceTypeEnum,
  invReservationStatusEnum,
  invReturnStatusEnum,
  invStockBucketEnum,
  invStockStageEnum,
} from './enums.js';
import { parts, rawMaterialSizes, rawMaterials } from './itemMaster.schema.js';
import { organizations } from './organization.schema.js';
import { productionWorkOrders } from './production.schema.js';
import {
  qcFinishedGoodsEligibility,
  qualityInspections,
  qualityRejections,
} from './quality.schema.js';
import { salesOrderHeaders } from './salesOrders.schema.js';
import { users } from './users.schema.js';
import { vendors } from './vendors.schema.js';

export interface InventoryLedgerLotBalanceSnapshot {
  lotNumber: string;
  qualityStatus: 'PENDING_QC' | 'PARTIALLY_ACCEPTED' | 'ACCEPTED' | 'QUARANTINED' | 'REJECTED';
  uom: string;
  unitCostInr: string | null;
  receivedQty: string;
  availableQty: string;
  reservedQty: string;
  quarantinedQty: string;
  consumedQty: string;
  rejectedQty: string;
  supplierReturnedQty: string;
  receiptReversedQty: string;
  returnReversedQty: string;
  returnedQty: string;
  adjustedNetQty: string;
  onHandQty: string;
}

/**
 * 1. Authoritative per-item inventory policy & immutable base UOM configuration.
 * Sole owner of discriminated XOR item identity (`PART` vs `RAW_MATERIAL_SIZE`) for Module 13.
 */
export const inventoryItemConfigs = pgTable(
  'inventory_item_configs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    itemKind: invItemKindEnum('item_kind').notNull(),
    partId: uuid('part_id').references(() => parts.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rawMaterialId: uuid('raw_material_id').references(() => rawMaterials.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rawMaterialSizeId: uuid('raw_material_size_id'),
    itemKey: varchar('item_key', { length: 80 }).notNull(),
    baseUom: varchar('base_uom', { length: 30 }).notNull(),
    allowFractionalQty: boolean('allow_fractional_qty').default(false).notNull(),
    isInventoryManaged: boolean('is_inventory_managed').default(true).notNull(),
    requiresQcOnReceipt: boolean('requires_qc_on_receipt').default(false).notNull(),
    reorderPointQty: numeric('reorder_point_qty', { precision: 14, scale: 4 }),
    safetyStockQty: numeric('safety_stock_qty', { precision: 14, scale: 4 }),
    defaultStorageBin: varchar('default_storage_bin', { length: 64 }),
    isActive: boolean('is_active').default(true).notNull(),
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
    unique('inv_cfg_org_id_uq').on(table.organizationId, table.id),
    unique('inv_cfg_org_key_uq').on(table.organizationId, table.itemKey),
    uniqueIndex('inv_cfg_org_part_uq')
      .on(table.organizationId, table.partId)
      .where(sql`${table.partId} IS NOT NULL`),
    uniqueIndex('inv_cfg_org_rms_uq')
      .on(table.organizationId, table.rawMaterialId, table.rawMaterialSizeId)
      .where(sql`${table.rawMaterialSizeId} IS NOT NULL`),
    foreignKey({
      name: 'inv_cfg_size_material_fk',
      columns: [table.rawMaterialSizeId, table.rawMaterialId],
      foreignColumns: [rawMaterialSizes.id, rawMaterialSizes.rawMaterialId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_cfg_item_xor_chk',
      sql`(${table.itemKind} = 'PART' AND ${table.partId} IS NOT NULL AND ${table.rawMaterialId} IS NULL AND ${table.rawMaterialSizeId} IS NULL) OR (${table.itemKind} = 'RAW_MATERIAL_SIZE' AND ${table.partId} IS NULL AND ${table.rawMaterialId} IS NOT NULL AND ${table.rawMaterialSizeId} IS NOT NULL)`,
    ),
    check(
      'inv_cfg_base_uom_chk',
      sql`char_length(btrim(${table.baseUom})) > 0 AND ${table.baseUom} = upper(btrim(${table.baseUom}))`,
    ),
    check(
      'inv_cfg_reorder_nonneg_chk',
      sql`(${table.reorderPointQty} IS NULL OR ${table.reorderPointQty} >= 0) AND (${table.safetyStockQty} IS NULL OR ${table.safetyStockQty} >= 0)`,
    ),
    index('inv_cfg_org_active_idx').on(table.organizationId, table.isActive, table.isInventoryManaged),
  ],
);

/**
 * 2. Per-item purchase/supplier packaging conversion factors into immutable `base_uom`.
 */
export const inventoryUomConversions = pgTable(
  'inventory_uom_conversions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    itemConfigId: uuid('item_config_id').notNull(),
    fromUom: varchar('from_uom', { length: 30 }).notNull(),
    toBaseFactor: numeric('to_base_factor', { precision: 16, scale: 6 }).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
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
    unique('inv_uom_conv_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('inv_uom_conv_cfg_from_uq').on(
      table.organizationId,
      table.itemConfigId,
      sql`upper(btrim(${table.fromUom}))`,
    ),
    foreignKey({
      name: 'inv_uom_conv_org_cfg_fk',
      columns: [table.organizationId, table.itemConfigId],
      foreignColumns: [inventoryItemConfigs.organizationId, inventoryItemConfigs.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
    check(
      'inv_uom_conv_from_uom_chk',
      sql`char_length(btrim(${table.fromUom})) > 0 AND ${table.fromUom} = upper(btrim(${table.fromUom}))`,
    ),
    check('inv_uom_conv_factor_pos_chk', sql`${table.toBaseFactor} > 0`),
    index('inv_uom_conv_cfg_idx').on(table.organizationId, table.itemConfigId, table.isActive),
  ],
);

/**
 * 3. Atomic inward receipt document header (`INVENTORY_RECEIPT`, prefix `IRN`).
 */
export const inventoryReceipts = pgTable(
  'inventory_receipts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    receiptNumber: varchar('receipt_number', { length: 64 }).notNull(),
    receiptType: invReceiptTypeEnum('receipt_type').notNull(),
    status: invReceiptStatusEnum('status').default('POSTED').notNull(),
    vendorId: uuid('vendor_id').references(() => vendors.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    workOrderId: uuid('work_order_id'),
    sourceReference: varchar('source_reference', { length: 120 }),
    externalSourceId: uuid('external_source_id'),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
    notes: text('notes'),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    receivedByUserId: uuid('received_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_rcpt_org_id_uq').on(table.organizationId, table.id),
    unique('inv_rcpt_org_number_uq').on(table.organizationId, table.receiptNumber),
    uniqueIndex('inv_rcpt_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'inv_rcpt_org_wo_fk',
      columns: [table.organizationId, table.workOrderId],
      foreignColumns: [productionWorkOrders.organizationId, productionWorkOrders.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    index('inv_rcpt_org_type_date_idx').on(table.organizationId, table.receiptType, table.receivedAt),
    index('inv_rcpt_org_vendor_idx').on(table.organizationId, table.vendorId),
    index('inv_rcpt_org_wo_idx').on(table.organizationId, table.workOrderId),
  ],
);

/**
 * 4. Authoritative physical lot balance & FIFO cost layer (`INVENTORY_LOT`, prefix `LOT`).
 * Distinguishes QC reinspection holds (`has_qc_hold`) separately from expiry quarantine (`has_expiry_hold`).
 */
export const inventoryLots = pgTable(
  'inventory_lots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    itemConfigId: uuid('item_config_id').notNull(),
    receiptId: uuid('receipt_id'),
    lotNumber: varchar('lot_number', { length: 64 }).notNull(),
    stockStage: invStockStageEnum('stock_stage').notNull(),
    vendorId: uuid('vendor_id').references(() => vendors.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    supplierBatchNumber: varchar('supplier_batch_number', { length: 80 }),
    heatNumber: varchar('heat_number', { length: 80 }),
    millCertificateDocId: uuid('mill_certificate_doc_id').references(() => documents.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    latestInspectionId: uuid('latest_inspection_id'),
    hasQcHold: boolean('has_qc_hold').default(false).notNull(),
    hasExpiryHold: boolean('has_expiry_hold').default(false).notNull(),
    qualityStatus: invLotQcStatusEnum('quality_status').default('ACCEPTED').notNull(),
    uom: varchar('uom', { length: 30 }).notNull(),
    unitCostInr: numeric('unit_cost_inr', { precision: 16, scale: 4 }).default('0.0000').notNull(),
    receivedQty: numeric('received_qty', { precision: 14, scale: 4 }).notNull(),
    availableQty: numeric('available_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    reservedQty: numeric('reserved_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    consumedQty: numeric('consumed_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    quarantinedQty: numeric('quarantined_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    rejectedQty: numeric('rejected_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    supplierReturnedQty: numeric('supplier_returned_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    receiptReversedQty: numeric('receipt_reversed_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    returnReversedQty: numeric('return_reversed_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    returnedQty: numeric('returned_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    // Signed cumulative cycle-count adjustment variance (+ or -); intentionally unconstrained >= 0.
    adjustedNetQty: numeric('adjusted_net_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    storageBinRef: varchar('storage_bin_ref', { length: 64 }),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
    expiryDate: date('expiry_date'),
    notes: text('notes'),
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
    unique('inv_lots_org_id_uq').on(table.organizationId, table.id),
    unique('inv_lots_org_number_uq').on(table.organizationId, table.lotNumber),
    foreignKey({
      name: 'inv_lots_org_cfg_fk',
      columns: [table.organizationId, table.itemConfigId],
      foreignColumns: [inventoryItemConfigs.organizationId, inventoryItemConfigs.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_lots_org_rcpt_fk',
      columns: [table.organizationId, table.receiptId],
      foreignColumns: [inventoryReceipts.organizationId, inventoryReceipts.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_lots_org_insp_fk',
      columns: [table.organizationId, table.latestInspectionId],
      foreignColumns: [qualityInspections.organizationId, qualityInspections.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_lots_uom_chk',
      sql`char_length(btrim(${table.uom})) > 0 AND ${table.uom} = upper(btrim(${table.uom}))`,
    ),
    check(
      'inv_lots_nonneg_buckets_chk',
      sql`${table.receivedQty} > 0 AND ${table.availableQty} >= 0 AND ${table.reservedQty} >= 0 AND ${table.consumedQty} >= 0 AND ${table.quarantinedQty} >= 0 AND ${table.rejectedQty} >= 0 AND ${table.supplierReturnedQty} >= 0 AND ${table.receiptReversedQty} >= 0 AND ${table.returnReversedQty} >= 0 AND ${table.returnedQty} >= 0 AND ${table.unitCostInr} >= 0`,
    ),
    check(
      'inv_lots_conservation_chk',
      sql`(${table.availableQty} + ${table.reservedQty} + ${table.consumedQty} + ${table.quarantinedQty} + ${table.rejectedQty} + ${table.supplierReturnedQty} + ${table.receiptReversedQty} + ${table.returnReversedQty}) = (${table.receivedQty} + ${table.returnedQty} + ${table.adjustedNetQty})`,
    ),
    check(
      'inv_lots_hold_no_avail_chk',
      sql`(${table.hasQcHold} = false AND ${table.hasExpiryHold} = false) OR ${table.availableQty} = 0`,
    ),
    check(
      'inv_lots_qc_status_chk',
      sql`(${table.qualityStatus} = 'REJECTED' AND ${table.quarantinedQty} = 0 AND ${table.availableQty} = 0 AND ${table.reservedQty} = 0 AND ${table.consumedQty} = 0 AND (${table.rejectedQty} + ${table.supplierReturnedQty}) > 0) OR (${table.qualityStatus} = 'ACCEPTED' AND ${table.quarantinedQty} = 0 AND ${table.hasQcHold} = false AND ${table.hasExpiryHold} = false AND NOT (${table.availableQty} = 0 AND ${table.reservedQty} = 0 AND ${table.consumedQty} = 0 AND (${table.rejectedQty} + ${table.supplierReturnedQty}) > 0)) OR (${table.qualityStatus} = 'PARTIALLY_ACCEPTED' AND ${table.quarantinedQty} > 0 AND (${table.availableQty} + ${table.reservedQty}) > 0) OR (${table.qualityStatus} = 'QUARANTINED' AND ${table.availableQty} = 0 AND (${table.hasQcHold} = true OR ${table.hasExpiryHold} = true) AND (${table.quarantinedQty} > 0 OR ${table.reservedQty} > 0 OR ((${table.availableQty} + ${table.reservedQty} + ${table.quarantinedQty}) = 0 AND NOT (${table.consumedQty} = 0 AND (${table.rejectedQty} + ${table.supplierReturnedQty}) > 0)))) OR (${table.qualityStatus} = 'PENDING_QC' AND ${table.quarantinedQty} > 0 AND ${table.availableQty} = 0 AND ${table.reservedQty} = 0 AND ${table.hasQcHold} = false AND ${table.hasExpiryHold} = false)`,
    ),
    index('inv_lots_fifo_elig_idx')
      .on(table.organizationId, table.itemConfigId, table.receivedAt, table.createdAt, table.id)
      .where(sql`${table.availableQty} > 0`),
    index('inv_lots_org_cfg_status_idx').on(table.organizationId, table.itemConfigId, table.qualityStatus),
    index('inv_lots_org_expiry_idx')
      .on(table.organizationId, table.expiryDate)
      .where(sql`${table.expiryDate} IS NOT NULL`),
    index('inv_lots_org_heat_idx').on(table.organizationId, table.heatNumber),
  ],
);

/**
 * 5. Atomic receipt lines creating physical lots 1:1 and preserving entered UOM conversion snapshots.
 */
export const inventoryReceiptLines = pgTable(
  'inventory_receipt_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    receiptId: uuid('receipt_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    itemConfigId: uuid('item_config_id').notNull(),
    lotId: uuid('lot_id').notNull(),
    stockStage: invStockStageEnum('stock_stage').notNull(),
    enteredUom: varchar('entered_uom', { length: 30 }).notNull(),
    enteredQty: numeric('entered_qty', { precision: 14, scale: 4 }).notNull(),
    uomConversionFactor: numeric('uom_conversion_factor', { precision: 16, scale: 6 })
      .default('1.000000')
      .notNull(),
    baseUom: varchar('base_uom', { length: 30 }).notNull(),
    baseQty: numeric('base_qty', { precision: 14, scale: 4 }).notNull(),
    reversedQty: numeric('reversed_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    unitCostInr: numeric('unit_cost_inr', { precision: 16, scale: 4 }).default('0.0000').notNull(),
    extendedCostInr: numeric('extended_cost_inr', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    reversedCostInr: numeric('reversed_cost_inr', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    requiresQc: boolean('requires_qc').default(false).notNull(),
    supplierBatchNumber: varchar('supplier_batch_number', { length: 80 }),
    heatNumber: varchar('heat_number', { length: 80 }),
    millCertificateDocId: uuid('mill_certificate_doc_id').references(() => documents.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    qcEligibilityId: uuid('qc_eligibility_id'),
    storageBinRef: varchar('storage_bin_ref', { length: 64 }),
    expiryDate: date('expiry_date'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_rcpt_lines_org_id_uq').on(table.organizationId, table.id),
    unique('inv_rcpt_lines_rcpt_line_uq').on(table.receiptId, table.lineNumber),
    unique('inv_rcpt_lines_lot_uq').on(table.lotId),
    foreignKey({
      name: 'inv_rcpt_lines_org_rcpt_fk',
      columns: [table.organizationId, table.receiptId],
      foreignColumns: [inventoryReceipts.organizationId, inventoryReceipts.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_rcpt_lines_org_cfg_fk',
      columns: [table.organizationId, table.itemConfigId],
      foreignColumns: [inventoryItemConfigs.organizationId, inventoryItemConfigs.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_rcpt_lines_org_lot_fk',
      columns: [table.organizationId, table.lotId],
      foreignColumns: [inventoryLots.organizationId, inventoryLots.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_rcpt_lines_org_fg_elig_fk',
      columns: [table.organizationId, table.qcEligibilityId],
      foreignColumns: [qcFinishedGoodsEligibility.organizationId, qcFinishedGoodsEligibility.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_rcpt_lines_uom_chk',
      sql`${table.enteredUom} = upper(btrim(${table.enteredUom})) AND ${table.baseUom} = upper(btrim(${table.baseUom}))`,
    ),
    check(
      'inv_rcpt_lines_bounds_chk',
      sql`${table.lineNumber} >= 1 AND ${table.enteredQty} > 0 AND ${table.uomConversionFactor} > 0 AND ${table.baseQty} > 0 AND ${table.reversedQty} >= 0 AND ${table.reversedQty} <= ${table.baseQty} AND ${table.unitCostInr} >= 0 AND ${table.extendedCostInr} >= 0 AND ${table.reversedCostInr} >= 0 AND ${table.reversedCostInr} <= ${table.extendedCostInr}`,
    ),
    index('inv_rcpt_lines_cfg_idx').on(table.organizationId, table.itemConfigId),
    index('inv_rcpt_lines_fg_elig_idx')
      .on(table.organizationId, table.qcEligibilityId)
      .where(sql`${table.qcEligibilityId} IS NOT NULL`),
  ],
);

/**
 * 6. First-class receipt reversal header (`INVENTORY_RECEIPT_REVERSAL`, prefix `IRR`).
 */
export const inventoryReceiptReversals = pgTable(
  'inventory_receipt_reversals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    reversalNumber: varchar('reversal_number', { length: 64 }).notNull(),
    receiptId: uuid('receipt_id').notNull(),
    totalReversedQty: numeric('total_reversed_qty', { precision: 14, scale: 4 }).notNull(),
    totalReversedCostInr: numeric('total_reversed_cost_inr', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    reason: text('reason').notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    reversedByUserId: uuid('reversed_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_rcpt_rev_org_id_uq').on(table.organizationId, table.id),
    unique('inv_rcpt_rev_org_number_uq').on(table.organizationId, table.reversalNumber),
    uniqueIndex('inv_rcpt_rev_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'inv_rcpt_rev_org_rcpt_fk',
      columns: [table.organizationId, table.receiptId],
      foreignColumns: [inventoryReceipts.organizationId, inventoryReceipts.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_rcpt_rev_bounds_chk',
      sql`${table.totalReversedQty} > 0 AND ${table.totalReversedCostInr} >= 0 AND length(btrim(${table.reason})) >= 3`,
    ),
    index('inv_rcpt_rev_rcpt_idx').on(table.organizationId, table.receiptId, table.reversedAt),
  ],
);

/**
 * 7. Receipt reversal line slices tied strictly to receipt line, lot, and reversible bucket.
 */
export const inventoryReceiptReversalLines = pgTable(
  'inventory_receipt_reversal_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    receiptReversalId: uuid('receipt_reversal_id').notNull(),
    receiptLineId: uuid('receipt_line_id').notNull(),
    lotId: uuid('lot_id').notNull(),
    sourceBucket: invStockBucketEnum('source_bucket').notNull(),
    reversedQty: numeric('reversed_qty', { precision: 14, scale: 4 }).notNull(),
    unitCostInr: numeric('unit_cost_inr', { precision: 16, scale: 4 }).notNull(),
    extendedCostInr: numeric('extended_cost_inr', { precision: 18, scale: 4 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_rcpt_rev_lines_org_id_uq').on(table.organizationId, table.id),
    unique('inv_rcpt_rev_lines_rev_line_uq').on(table.receiptReversalId, table.receiptLineId),
    foreignKey({
      name: 'inv_rcpt_rev_lines_org_rev_fk',
      columns: [table.organizationId, table.receiptReversalId],
      foreignColumns: [inventoryReceiptReversals.organizationId, inventoryReceiptReversals.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_rcpt_rev_lines_org_rline_fk',
      columns: [table.organizationId, table.receiptLineId],
      foreignColumns: [inventoryReceiptLines.organizationId, inventoryReceiptLines.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_rcpt_rev_lines_org_lot_fk',
      columns: [table.organizationId, table.lotId],
      foreignColumns: [inventoryLots.organizationId, inventoryLots.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_rcpt_rev_lines_bucket_chk',
      sql`${table.sourceBucket} IN ('AVAILABLE', 'QUARANTINED')`,
    ),
    check(
      'inv_rcpt_rev_lines_bounds_chk',
      sql`${table.reversedQty} > 0 AND ${table.unitCostInr} >= 0 AND ${table.extendedCostInr} >= 0`,
    ),
    index('inv_rcpt_rev_lines_lot_idx').on(table.organizationId, table.lotId),
  ],
);

/**
 * 8. Idempotent QC transition log preventing duplicate inspection application onto the same lot.
 */
export const inventoryLotQcApplications = pgTable(
  'inventory_lot_qc_applications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    lotId: uuid('lot_id').notNull(),
    actionType: invQcAppActionEnum('action_type').notNull(),
    qualityInspectionId: uuid('quality_inspection_id'),
    qcEligibilityId: uuid('qc_eligibility_id'),
    acceptedQty: numeric('accepted_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    quarantinedQty: numeric('quarantined_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    rejectedQty: numeric('rejected_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    supplierReturnedQty: numeric('supplier_returned_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    reason: text('reason'),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    appliedByUserId: uuid('applied_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    appliedAt: timestamp('applied_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_lot_qc_apps_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('inv_lot_qc_apps_initial_insp_uq')
      .on(table.organizationId, table.qualityInspectionId, table.lotId)
      .where(
        sql`${table.qualityInspectionId} IS NOT NULL AND ${table.actionType} = 'INITIAL_INSPECTION_DISPOSITION'`,
      ),
    uniqueIndex('inv_lot_qc_apps_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'inv_lot_qc_apps_org_lot_fk',
      columns: [table.organizationId, table.lotId],
      foreignColumns: [inventoryLots.organizationId, inventoryLots.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_lot_qc_apps_org_insp_fk',
      columns: [table.organizationId, table.qualityInspectionId],
      foreignColumns: [qualityInspections.organizationId, qualityInspections.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_lot_qc_apps_org_fg_elig_fk',
      columns: [table.organizationId, table.qcEligibilityId],
      foreignColumns: [qcFinishedGoodsEligibility.organizationId, qcFinishedGoodsEligibility.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_lot_qc_apps_qtys_chk',
      sql`${table.acceptedQty} >= 0 AND ${table.quarantinedQty} >= 0 AND ${table.rejectedQty} >= 0 AND ${table.supplierReturnedQty} >= 0 AND (${table.acceptedQty} + ${table.quarantinedQty} + ${table.rejectedQty} + ${table.supplierReturnedQty}) > 0`,
    ),
    index('inv_lot_qc_apps_lot_date_idx').on(table.organizationId, table.lotId, table.appliedAt),
  ],
);

/**
 * 9. Soft stock reservation document (`INVENTORY_RESERVATION`, prefix `IRV`).
 */
export const inventoryReservations = pgTable(
  'inventory_reservations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    reservationNumber: varchar('reservation_number', { length: 64 }).notNull(),
    itemConfigId: uuid('item_config_id').notNull(),
    sourceType: invReservationSourceTypeEnum('source_type').notNull(),
    sourceId: uuid('source_id'),
    workOrderId: uuid('work_order_id'),
    salesOrderId: uuid('sales_order_id'),
    sourceReference: varchar('source_reference', { length: 120 }),
    status: invReservationStatusEnum('status').default('ACTIVE').notNull(),
    uom: varchar('uom', { length: 30 }).notNull(),
    requestedQty: numeric('requested_qty', { precision: 14, scale: 4 }).notNull(),
    reservedQty: numeric('reserved_qty', { precision: 14, scale: 4 }).notNull(),
    consumedQty: numeric('consumed_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    releasedQty: numeric('released_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    notes: text('notes'),
    cancelReason: text('cancel_reason'),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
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
    unique('inv_res_org_id_uq').on(table.organizationId, table.id),
    unique('inv_res_org_number_uq').on(table.organizationId, table.reservationNumber),
    uniqueIndex('inv_res_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'inv_res_org_cfg_fk',
      columns: [table.organizationId, table.itemConfigId],
      foreignColumns: [inventoryItemConfigs.organizationId, inventoryItemConfigs.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_res_org_wo_fk',
      columns: [table.organizationId, table.workOrderId],
      foreignColumns: [productionWorkOrders.organizationId, productionWorkOrders.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_res_org_so_fk',
      columns: [table.salesOrderId, table.organizationId],
      foreignColumns: [salesOrderHeaders.id, salesOrderHeaders.organizationId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_res_uom_chk',
      sql`${table.uom} = upper(btrim(${table.uom}))`,
    ),
    check(
      'inv_res_qty_bounds_chk',
      sql`${table.requestedQty} > 0 AND ${table.reservedQty} = ${table.requestedQty} AND ${table.consumedQty} >= 0 AND ${table.releasedQty} >= 0 AND (${table.consumedQty} + ${table.releasedQty}) <= ${table.reservedQty}`,
    ),
    index('inv_res_org_cfg_status_idx').on(table.organizationId, table.itemConfigId, table.status),
    index('inv_res_org_source_idx').on(table.organizationId, table.sourceType, table.sourceId),
  ],
);

/**
 * 10. Per-lot reserved balance breakdown pinned deterministically in FIFO order.
 */
export const inventoryReservationAllocations = pgTable(
  'inventory_reservation_allocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    reservationId: uuid('reservation_id').notNull(),
    lotId: uuid('lot_id').notNull(),
    allocatedQty: numeric('allocated_qty', { precision: 14, scale: 4 }).notNull(),
    consumedQty: numeric('consumed_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    releasedQty: numeric('released_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_res_alloc_org_id_uq').on(table.organizationId, table.id),
    unique('inv_res_alloc_res_lot_uq').on(table.reservationId, table.lotId),
    foreignKey({
      name: 'inv_res_alloc_org_res_fk',
      columns: [table.organizationId, table.reservationId],
      foreignColumns: [inventoryReservations.organizationId, inventoryReservations.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_res_alloc_org_lot_fk',
      columns: [table.organizationId, table.lotId],
      foreignColumns: [inventoryLots.organizationId, inventoryLots.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_res_alloc_bounds_chk',
      sql`${table.allocatedQty} > 0 AND ${table.consumedQty} >= 0 AND ${table.releasedQty} >= 0 AND (${table.consumedQty} + ${table.releasedQty}) <= ${table.allocatedQty}`,
    ),
    index('inv_res_alloc_lot_idx').on(table.organizationId, table.lotId, table.reservationId),
  ],
);

/**
 * 11. Outward stock issue document header (`INVENTORY_ISSUE`, prefix `ISS`).
 */
export const inventoryIssues = pgTable(
  'inventory_issues',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    issueNumber: varchar('issue_number', { length: 64 }).notNull(),
    itemConfigId: uuid('item_config_id').notNull(),
    issueType: invIssueTypeEnum('issue_type').notNull(),
    reservationId: uuid('reservation_id'),
    workOrderId: uuid('work_order_id'),
    status: invIssueStatusEnum('status').default('POSTED').notNull(),
    uom: varchar('uom', { length: 30 }).notNull(),
    allowPartialFulfillment: boolean('allow_partial_fulfillment').default(false).notNull(),
    requestedQty: numeric('requested_qty', { precision: 14, scale: 4 }).notNull(),
    issuedQty: numeric('issued_qty', { precision: 14, scale: 4 }).notNull(),
    shortfallQty: numeric('shortfall_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    reversedQty: numeric('reversed_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    returnedQty: numeric('returned_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    totalCostInr: numeric('total_cost_inr', { precision: 18, scale: 4 }).notNull(),
    reversedCostInr: numeric('reversed_cost_inr', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    reason: text('reason').notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    issuedByUserId: uuid('issued_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_iss_org_id_uq').on(table.organizationId, table.id),
    unique('inv_iss_org_number_uq').on(table.organizationId, table.issueNumber),
    uniqueIndex('inv_iss_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'inv_iss_org_cfg_fk',
      columns: [table.organizationId, table.itemConfigId],
      foreignColumns: [inventoryItemConfigs.organizationId, inventoryItemConfigs.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_iss_org_res_fk',
      columns: [table.organizationId, table.reservationId],
      foreignColumns: [inventoryReservations.organizationId, inventoryReservations.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_iss_org_wo_fk',
      columns: [table.organizationId, table.workOrderId],
      foreignColumns: [productionWorkOrders.organizationId, productionWorkOrders.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('inv_iss_uom_chk', sql`${table.uom} = upper(btrim(${table.uom}))`),
    check(
      'inv_iss_qty_bounds_chk',
      sql`${table.requestedQty} > 0 AND ${table.issuedQty} > 0 AND ${table.issuedQty} <= ${table.requestedQty} AND ${table.shortfallQty} = (${table.requestedQty} - ${table.issuedQty}) AND (${table.allowPartialFulfillment} = true OR ${table.issuedQty} = ${table.requestedQty}) AND ${table.reversedQty} >= 0 AND ${table.returnedQty} >= 0 AND (${table.reversedQty} + ${table.returnedQty}) <= ${table.issuedQty}`,
    ),
    check(
      'inv_iss_cost_bounds_chk',
      sql`${table.totalCostInr} >= 0 AND ${table.reversedCostInr} >= 0 AND ${table.reversedCostInr} <= ${table.totalCostInr}`,
    ),
    index('inv_iss_org_cfg_date_idx').on(table.organizationId, table.itemConfigId, table.issuedAt),
    index('inv_iss_org_wo_idx').on(table.organizationId, table.workOrderId),
  ],
);

/**
 * 12. Multi-lot FIFO slice freezing historical unit/extended cost & cumulative reversal+return bounds.
 */
export const inventoryIssueAllocations = pgTable(
  'inventory_issue_allocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    issueId: uuid('issue_id').notNull(),
    lotId: uuid('lot_id').notNull(),
    reservationAllocationId: uuid('reservation_allocation_id'),
    fifoSequence: integer('fifo_sequence').notNull(),
    issuedQty: numeric('issued_qty', { precision: 14, scale: 4 }).notNull(),
    reversedQty: numeric('reversed_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    returnedQty: numeric('returned_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    unitCostInr: numeric('unit_cost_inr', { precision: 16, scale: 4 }).notNull(),
    extendedCostInr: numeric('extended_cost_inr', { precision: 18, scale: 4 }).notNull(),
    reversedCostInr: numeric('reversed_cost_inr', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_iss_alloc_org_id_uq').on(table.organizationId, table.id),
    unique('inv_iss_alloc_seq_uq').on(table.issueId, table.fifoSequence),
    unique('inv_iss_alloc_issue_lot_uq').on(table.issueId, table.lotId),
    foreignKey({
      name: 'inv_iss_alloc_org_iss_fk',
      columns: [table.organizationId, table.issueId],
      foreignColumns: [inventoryIssues.organizationId, inventoryIssues.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_iss_alloc_org_lot_fk',
      columns: [table.organizationId, table.lotId],
      foreignColumns: [inventoryLots.organizationId, inventoryLots.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_iss_alloc_org_res_alloc_fk',
      columns: [table.organizationId, table.reservationAllocationId],
      foreignColumns: [
        inventoryReservationAllocations.organizationId,
        inventoryReservationAllocations.id,
      ],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_iss_alloc_bounds_chk',
      sql`${table.fifoSequence} >= 1 AND ${table.issuedQty} > 0 AND ${table.reversedQty} >= 0 AND ${table.returnedQty} >= 0 AND (${table.reversedQty} + ${table.returnedQty}) <= ${table.issuedQty} AND ${table.unitCostInr} >= 0 AND ${table.extendedCostInr} >= 0 AND ${table.reversedCostInr} >= 0 AND ${table.reversedCostInr} <= ${table.extendedCostInr}`,
    ),
    index('inv_iss_alloc_lot_idx').on(table.organizationId, table.lotId, table.issueId),
  ],
);

/**
 * 13. First-class accounting issue reversal header (`INVENTORY_ISSUE_REVERSAL`, prefix `IIR`).
 */
export const inventoryIssueReversals = pgTable(
  'inventory_issue_reversals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    reversalNumber: varchar('reversal_number', { length: 64 }).notNull(),
    issueId: uuid('issue_id').notNull(),
    uom: varchar('uom', { length: 30 }).notNull(),
    totalReversedQty: numeric('total_reversed_qty', { precision: 14, scale: 4 }).notNull(),
    totalReversedCostInr: numeric('total_reversed_cost_inr', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    reason: text('reason').notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    reversedByUserId: uuid('reversed_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_iss_rev_org_id_uq').on(table.organizationId, table.id),
    unique('inv_iss_rev_org_number_uq').on(table.organizationId, table.reversalNumber),
    uniqueIndex('inv_iss_rev_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'inv_iss_rev_org_iss_fk',
      columns: [table.organizationId, table.issueId],
      foreignColumns: [inventoryIssues.organizationId, inventoryIssues.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_iss_rev_bounds_chk',
      sql`${table.uom} = upper(btrim(${table.uom})) AND ${table.totalReversedQty} > 0 AND ${table.totalReversedCostInr} >= 0 AND length(btrim(${table.reason})) >= 3`,
    ),
    index('inv_iss_rev_iss_idx').on(table.organizationId, table.issueId, table.reversedAt),
  ],
);

/**
 * 14. Exact per-allocation issue reversal slice restoring to originating lot & safe bucket.
 */
export const inventoryIssueReversalAllocations = pgTable(
  'inventory_issue_reversal_allocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    issueReversalId: uuid('issue_reversal_id').notNull(),
    issueAllocationId: uuid('issue_allocation_id').notNull(),
    lotId: uuid('lot_id').notNull(),
    restoredBucket: invStockBucketEnum('restored_bucket').notNull(),
    reversedQty: numeric('reversed_qty', { precision: 14, scale: 4 }).notNull(),
    unitCostInr: numeric('unit_cost_inr', { precision: 16, scale: 4 }).notNull(),
    extendedCostInr: numeric('extended_cost_inr', { precision: 18, scale: 4 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_iss_rev_alloc_org_id_uq').on(table.organizationId, table.id),
    unique('inv_iss_rev_alloc_rev_alloc_uq').on(table.issueReversalId, table.issueAllocationId),
    foreignKey({
      name: 'inv_iss_rev_alloc_org_rev_fk',
      columns: [table.organizationId, table.issueReversalId],
      foreignColumns: [inventoryIssueReversals.organizationId, inventoryIssueReversals.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_iss_rev_alloc_org_ialloc_fk',
      columns: [table.organizationId, table.issueAllocationId],
      foreignColumns: [inventoryIssueAllocations.organizationId, inventoryIssueAllocations.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_iss_rev_alloc_org_lot_fk',
      columns: [table.organizationId, table.lotId],
      foreignColumns: [inventoryLots.organizationId, inventoryLots.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_iss_rev_alloc_bucket_chk',
      sql`${table.restoredBucket} IN ('AVAILABLE', 'QUARANTINED')`,
    ),
    check(
      'inv_iss_rev_alloc_bounds_chk',
      sql`${table.reversedQty} > 0 AND ${table.unitCostInr} >= 0 AND ${table.extendedCostInr} >= 0`,
    ),
    index('inv_iss_rev_alloc_lot_idx').on(table.organizationId, table.lotId),
  ],
);

/**
 * 15. Physical shop-floor return document header (`INVENTORY_RETURN`, prefix `IRT`).
 */
export const inventoryReturns = pgTable(
  'inventory_returns',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    returnNumber: varchar('return_number', { length: 64 }).notNull(),
    itemConfigId: uuid('item_config_id').notNull(),
    issueId: uuid('issue_id').notNull(),
    workOrderId: uuid('work_order_id'),
    status: invReturnStatusEnum('status').default('POSTED').notNull(),
    requiresQc: boolean('requires_qc').default(false).notNull(),
    uom: varchar('uom', { length: 30 }).notNull(),
    returnedQty: numeric('returned_qty', { precision: 14, scale: 4 }).notNull(),
    reversedQty: numeric('reversed_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    totalCostInr: numeric('total_cost_inr', { precision: 18, scale: 4 }).notNull(),
    reason: text('reason').notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    returnedByUserId: uuid('returned_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    returnedAt: timestamp('returned_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_ret_org_id_uq').on(table.organizationId, table.id),
    unique('inv_ret_org_number_uq').on(table.organizationId, table.returnNumber),
    uniqueIndex('inv_ret_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'inv_ret_org_cfg_fk',
      columns: [table.organizationId, table.itemConfigId],
      foreignColumns: [inventoryItemConfigs.organizationId, inventoryItemConfigs.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ret_org_iss_fk',
      columns: [table.organizationId, table.issueId],
      foreignColumns: [inventoryIssues.organizationId, inventoryIssues.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ret_org_wo_fk',
      columns: [table.organizationId, table.workOrderId],
      foreignColumns: [productionWorkOrders.organizationId, productionWorkOrders.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_ret_bounds_chk',
      sql`${table.uom} = upper(btrim(${table.uom})) AND ${table.returnedQty} > 0 AND ${table.reversedQty} >= 0 AND ${table.reversedQty} <= ${table.returnedQty} AND ${table.totalCostInr} >= 0 AND length(btrim(${table.reason})) >= 3`,
    ),
    index('inv_ret_org_iss_idx').on(table.organizationId, table.issueId, table.returnedAt),
  ],
);

/**
 * 16. Per-issue-allocation shop-floor return slice preserving original FIFO unit cost.
 */
export const inventoryReturnAllocations = pgTable(
  'inventory_return_allocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    returnId: uuid('return_id').notNull(),
    issueAllocationId: uuid('issue_allocation_id').notNull(),
    lotId: uuid('lot_id').notNull(),
    restoredBucket: invStockBucketEnum('restored_bucket').notNull(),
    returnedQty: numeric('returned_qty', { precision: 14, scale: 4 }).notNull(),
    reversedQty: numeric('reversed_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    unitCostInr: numeric('unit_cost_inr', { precision: 16, scale: 4 }).notNull(),
    extendedCostInr: numeric('extended_cost_inr', { precision: 18, scale: 4 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_ret_alloc_org_id_uq').on(table.organizationId, table.id),
    unique('inv_ret_alloc_ret_ialloc_uq').on(table.returnId, table.issueAllocationId),
    foreignKey({
      name: 'inv_ret_alloc_org_ret_fk',
      columns: [table.organizationId, table.returnId],
      foreignColumns: [inventoryReturns.organizationId, inventoryReturns.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ret_alloc_org_ialloc_fk',
      columns: [table.organizationId, table.issueAllocationId],
      foreignColumns: [inventoryIssueAllocations.organizationId, inventoryIssueAllocations.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ret_alloc_org_lot_fk',
      columns: [table.organizationId, table.lotId],
      foreignColumns: [inventoryLots.organizationId, inventoryLots.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_ret_alloc_bucket_chk',
      sql`${table.restoredBucket} IN ('AVAILABLE', 'QUARANTINED')`,
    ),
    check(
      'inv_ret_alloc_bounds_chk',
      sql`${table.returnedQty} > 0 AND ${table.reversedQty} >= 0 AND ${table.reversedQty} <= ${table.returnedQty} AND ${table.unitCostInr} >= 0 AND ${table.extendedCostInr} >= 0`,
    ),
    index('inv_ret_alloc_lot_idx').on(table.organizationId, table.lotId),
  ],
);

/**
 * 17. Shop-floor return reversal header (`INVENTORY_RETURN_REVERSAL`, prefix `ITR`).
 */
export const inventoryReturnReversals = pgTable(
  'inventory_return_reversals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    reversalNumber: varchar('reversal_number', { length: 64 }).notNull(),
    returnId: uuid('return_id').notNull(),
    uom: varchar('uom', { length: 30 }).notNull(),
    totalReversedQty: numeric('total_reversed_qty', { precision: 14, scale: 4 }).notNull(),
    totalReversedCostInr: numeric('total_reversed_cost_inr', { precision: 18, scale: 4 })
      .default('0.0000')
      .notNull(),
    reason: text('reason').notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    reversedByUserId: uuid('reversed_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_ret_rev_org_id_uq').on(table.organizationId, table.id),
    unique('inv_ret_rev_org_number_uq').on(table.organizationId, table.reversalNumber),
    uniqueIndex('inv_ret_rev_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'inv_ret_rev_org_ret_fk',
      columns: [table.organizationId, table.returnId],
      foreignColumns: [inventoryReturns.organizationId, inventoryReturns.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_ret_rev_bounds_chk',
      sql`${table.uom} = upper(btrim(${table.uom})) AND ${table.totalReversedQty} > 0 AND ${table.totalReversedCostInr} >= 0 AND length(btrim(${table.reason})) >= 3`,
    ),
    index('inv_ret_rev_ret_idx').on(table.organizationId, table.returnId, table.reversedAt),
  ],
);

/**
 * 18. Per-return-allocation reversal slice removing erroneously returned qty from lot.
 */
export const inventoryReturnReversalAllocations = pgTable(
  'inventory_return_reversal_allocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    returnReversalId: uuid('return_reversal_id').notNull(),
    returnAllocationId: uuid('return_allocation_id').notNull(),
    lotId: uuid('lot_id').notNull(),
    sourceBucket: invStockBucketEnum('source_bucket').notNull(),
    reversedQty: numeric('reversed_qty', { precision: 14, scale: 4 }).notNull(),
    unitCostInr: numeric('unit_cost_inr', { precision: 16, scale: 4 }).notNull(),
    extendedCostInr: numeric('extended_cost_inr', { precision: 18, scale: 4 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_ret_rev_alloc_org_id_uq').on(table.organizationId, table.id),
    unique('inv_ret_rev_alloc_rev_ralloc_uq').on(
      table.returnReversalId,
      table.returnAllocationId,
    ),
    foreignKey({
      name: 'inv_ret_rev_alloc_org_rev_fk',
      columns: [table.organizationId, table.returnReversalId],
      foreignColumns: [inventoryReturnReversals.organizationId, inventoryReturnReversals.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ret_rev_alloc_org_ralloc_fk',
      columns: [table.organizationId, table.returnAllocationId],
      foreignColumns: [inventoryReturnAllocations.organizationId, inventoryReturnAllocations.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ret_rev_alloc_org_lot_fk',
      columns: [table.organizationId, table.lotId],
      foreignColumns: [inventoryLots.organizationId, inventoryLots.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_ret_rev_alloc_bucket_chk',
      sql`${table.sourceBucket} IN ('AVAILABLE', 'QUARANTINED')`,
    ),
    check(
      'inv_ret_rev_alloc_bounds_chk',
      sql`${table.reversedQty} > 0 AND ${table.unitCostInr} >= 0 AND ${table.extendedCostInr} >= 0`,
    ),
    index('inv_ret_rev_alloc_lot_idx').on(table.organizationId, table.lotId),
  ],
);

/**
 * 19. Return-to-Vendor (RTV) shipment document header (`INVENTORY_SUPPLIER_RETURN`, prefix `ISR`).
 */
export const inventorySupplierReturns = pgTable(
  'inventory_supplier_returns',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    supplierReturnNumber: varchar('supplier_return_number', { length: 64 }).notNull(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    receiptId: uuid('receipt_id'),
    qualityRejectionId: uuid('quality_rejection_id'),
    totalReturnedQty: numeric('total_returned_qty', { precision: 14, scale: 4 }).notNull(),
    totalCostInr: numeric('total_cost_inr', { precision: 18, scale: 4 }).default('0.0000').notNull(),
    reason: text('reason').notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    returnedByUserId: uuid('returned_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    returnedAt: timestamp('returned_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_sup_ret_org_id_uq').on(table.organizationId, table.id),
    unique('inv_sup_ret_org_number_uq').on(table.organizationId, table.supplierReturnNumber),
    uniqueIndex('inv_sup_ret_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'inv_sup_ret_org_rcpt_fk',
      columns: [table.organizationId, table.receiptId],
      foreignColumns: [inventoryReceipts.organizationId, inventoryReceipts.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_sup_ret_org_qrej_fk',
      columns: [table.organizationId, table.qualityRejectionId],
      foreignColumns: [qualityRejections.organizationId, qualityRejections.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_sup_ret_bounds_chk',
      sql`${table.totalReturnedQty} > 0 AND ${table.totalCostInr} >= 0 AND length(btrim(${table.reason})) >= 3`,
    ),
    index('inv_sup_ret_org_vendor_idx').on(table.organizationId, table.vendorId, table.returnedAt),
  ],
);

/**
 * 20. Per-lot RTV line slice deducting strictly from QUARANTINED or unreserved AVAILABLE stock.
 */
export const inventorySupplierReturnLines = pgTable(
  'inventory_supplier_return_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    supplierReturnId: uuid('supplier_return_id').notNull(),
    lotId: uuid('lot_id').notNull(),
    sourceBucket: invStockBucketEnum('source_bucket').notNull(),
    returnedQty: numeric('returned_qty', { precision: 14, scale: 4 }).notNull(),
    unitCostInr: numeric('unit_cost_inr', { precision: 16, scale: 4 }).notNull(),
    extendedCostInr: numeric('extended_cost_inr', { precision: 18, scale: 4 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_sup_ret_lines_org_id_uq').on(table.organizationId, table.id),
    unique('inv_sup_ret_lines_ret_lot_uq').on(table.supplierReturnId, table.lotId),
    foreignKey({
      name: 'inv_sup_ret_lines_org_ret_fk',
      columns: [table.organizationId, table.supplierReturnId],
      foreignColumns: [inventorySupplierReturns.organizationId, inventorySupplierReturns.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_sup_ret_lines_org_lot_fk',
      columns: [table.organizationId, table.lotId],
      foreignColumns: [inventoryLots.organizationId, inventoryLots.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_sup_ret_lines_bucket_chk',
      sql`${table.sourceBucket} IN ('AVAILABLE', 'QUARANTINED')`,
    ),
    check(
      'inv_sup_ret_lines_bounds_chk',
      sql`${table.returnedQty} > 0 AND ${table.unitCostInr} >= 0 AND ${table.extendedCostInr} >= 0`,
    ),
    index('inv_sup_ret_lines_lot_idx').on(table.organizationId, table.lotId),
  ],
);

/**
 * 21. Controlled cycle-count increase/decrease or scrap write-off (`INVENTORY_ADJUSTMENT`, prefix `IAD`).
 */
export const inventoryAdjustments = pgTable(
  'inventory_adjustments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    adjustmentNumber: varchar('adjustment_number', { length: 64 }).notNull(),
    itemConfigId: uuid('item_config_id').notNull(),
    lotId: uuid('lot_id').notNull(),
    adjustmentType: invAdjustmentTypeEnum('adjustment_type').notNull(),
    status: invAdjustmentStatusEnum('status').default('POSTED').notNull(),
    uom: varchar('uom', { length: 30 }).notNull(),
    qty: numeric('qty', { precision: 14, scale: 4 }).notNull(),
    unitCostInr: numeric('unit_cost_inr', { precision: 16, scale: 4 }).notNull(),
    extendedCostInr: numeric('extended_cost_inr', { precision: 18, scale: 4 }).notNull(),
    reasonCode: varchar('reason_code', { length: 64 }).notNull(),
    reasonNotes: text('reason_notes').notNull(),
    reversedRestoredBucket: invStockBucketEnum('reversed_restored_bucket'),
    reversedByUserId: uuid('reversed_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversalReason: text('reversal_reason'),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    reversalIdempotencyKey: varchar('reversal_idempotency_key', { length: 120 }),
    adjustedByUserId: uuid('adjusted_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    adjustedAt: timestamp('adjusted_at', { withTimezone: true }).defaultNow().notNull(),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_adj_org_id_uq').on(table.organizationId, table.id),
    unique('inv_adj_org_number_uq').on(table.organizationId, table.adjustmentNumber),
    uniqueIndex('inv_adj_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    uniqueIndex('inv_adj_org_rev_idem_uq')
      .on(table.organizationId, table.reversalIdempotencyKey)
      .where(sql`${table.reversalIdempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'inv_adj_org_cfg_fk',
      columns: [table.organizationId, table.itemConfigId],
      foreignColumns: [inventoryItemConfigs.organizationId, inventoryItemConfigs.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_adj_org_lot_fk',
      columns: [table.organizationId, table.lotId],
      foreignColumns: [inventoryLots.organizationId, inventoryLots.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'inv_adj_uom_chk',
      sql`${table.uom} = upper(btrim(${table.uom}))`,
    ),
    check(
      'inv_adj_bounds_chk',
      sql`${table.qty} > 0 AND ${table.unitCostInr} >= 0 AND ${table.extendedCostInr} >= 0 AND length(btrim(${table.reasonNotes})) >= 5`,
    ),
    check(
      'inv_adj_state_chk',
      sql`(${table.status} = 'POSTED' AND ${table.reversedByUserId} IS NULL AND ${table.reversedAt} IS NULL) OR (${table.status} = 'REVERSED' AND ${table.reversedByUserId} IS NOT NULL AND ${table.reversedAt} IS NOT NULL AND ${table.reversalReason} IS NOT NULL AND length(btrim(${table.reversalReason})) >= 3)`,
    ),
    index('inv_adj_org_lot_date_idx').on(table.organizationId, table.lotId, table.adjustedAt),
  ],
);

/**
 * 22. Append-only immutable stock movement journal (`INVENTORY_LEDGER`, prefix `ITX`).
 * `reverses_ledger_id` is intentionally non-unique so multiple partial reversals trace cleanly.
 */
export const inventoryStockLedger = pgTable(
  'inventory_stock_ledger',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    ledgerNumber: varchar('ledger_number', { length: 64 }).notNull(),
    itemConfigId: uuid('item_config_id').notNull(),
    lotId: uuid('lot_id').notNull(),
    movementType: invLedgerMovementTypeEnum('movement_type').notNull(),
    bucketAffected: invStockBucketEnum('bucket_affected').notNull(),
    qtyDelta: numeric('qty_delta', { precision: 14, scale: 4 }).notNull(),
    uom: varchar('uom', { length: 30 }).notNull(),
    unitCostInr: numeric('unit_cost_inr', { precision: 16, scale: 4 }).notNull(),
    extendedCostInr: numeric('extended_cost_inr', { precision: 18, scale: 4 }).notNull(),
    balanceAfterLotJson: jsonb('balance_after_lot_json')
      .$type<InventoryLedgerLotBalanceSnapshot>()
      .notNull(),
    sourceType: varchar('source_type', { length: 64 }).notNull(),
    sourceId: uuid('source_id'),
    sourceReference: varchar('source_reference', { length: 120 }),
    receiptId: uuid('receipt_id'),
    receiptReversalId: uuid('receipt_reversal_id'),
    reservationId: uuid('reservation_id'),
    issueId: uuid('issue_id'),
    issueReversalId: uuid('issue_reversal_id'),
    returnId: uuid('return_id'),
    returnReversalId: uuid('return_reversal_id'),
    supplierReturnId: uuid('supplier_return_id'),
    adjustmentId: uuid('adjustment_id'),
    qcApplicationId: uuid('qc_application_id'),
    reversesLedgerId: uuid('reverses_ledger_id'),
    requestIdempotencyKey: varchar('request_idempotency_key', { length: 120 }),
    reason: text('reason'),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('inv_ledger_org_id_uq').on(table.organizationId, table.id),
    unique('inv_ledger_org_number_uq').on(table.organizationId, table.ledgerNumber),
    foreignKey({
      name: 'inv_ledger_org_cfg_fk',
      columns: [table.organizationId, table.itemConfigId],
      foreignColumns: [inventoryItemConfigs.organizationId, inventoryItemConfigs.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ledger_org_lot_fk',
      columns: [table.organizationId, table.lotId],
      foreignColumns: [inventoryLots.organizationId, inventoryLots.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ledger_org_rcpt_fk',
      columns: [table.organizationId, table.receiptId],
      foreignColumns: [inventoryReceipts.organizationId, inventoryReceipts.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ledger_org_rcpt_rev_fk',
      columns: [table.organizationId, table.receiptReversalId],
      foreignColumns: [inventoryReceiptReversals.organizationId, inventoryReceiptReversals.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ledger_org_res_fk',
      columns: [table.organizationId, table.reservationId],
      foreignColumns: [inventoryReservations.organizationId, inventoryReservations.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ledger_org_iss_fk',
      columns: [table.organizationId, table.issueId],
      foreignColumns: [inventoryIssues.organizationId, inventoryIssues.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ledger_org_iss_rev_fk',
      columns: [table.organizationId, table.issueReversalId],
      foreignColumns: [inventoryIssueReversals.organizationId, inventoryIssueReversals.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ledger_org_ret_fk',
      columns: [table.organizationId, table.returnId],
      foreignColumns: [inventoryReturns.organizationId, inventoryReturns.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ledger_org_ret_rev_fk',
      columns: [table.organizationId, table.returnReversalId],
      foreignColumns: [inventoryReturnReversals.organizationId, inventoryReturnReversals.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ledger_org_sup_ret_fk',
      columns: [table.organizationId, table.supplierReturnId],
      foreignColumns: [inventorySupplierReturns.organizationId, inventorySupplierReturns.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ledger_org_adj_fk',
      columns: [table.organizationId, table.adjustmentId],
      foreignColumns: [inventoryAdjustments.organizationId, inventoryAdjustments.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ledger_org_qc_app_fk',
      columns: [table.organizationId, table.qcApplicationId],
      foreignColumns: [inventoryLotQcApplications.organizationId, inventoryLotQcApplications.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'inv_ledger_org_reverses_fk',
      columns: [table.organizationId, table.reversesLedgerId],
      foreignColumns: [table.organizationId, table.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('inv_ledger_uom_chk', sql`${table.uom} = upper(btrim(${table.uom}))`),
    check(
      'inv_ledger_qty_nonzero_chk',
      sql`${table.qtyDelta} <> 0 AND ${table.unitCostInr} >= 0 AND ${table.extendedCostInr} >= 0`,
    ),
    check(
      'inv_ledger_snapshot_keys_chk',
      sql`jsonb_typeof(${table.balanceAfterLotJson}) = 'object' AND (${table.balanceAfterLotJson} ?& array['lotNumber','qualityStatus','availableQty','reservedQty','quarantinedQty','consumedQty','rejectedQty','supplierReturnedQty','receiptReversedQty','returnReversedQty','receivedQty','returnedQty','adjustedNetQty','onHandQty'])`,
    ),
    index('inv_ledger_org_cfg_date_idx').on(table.organizationId, table.itemConfigId, table.occurredAt),
    index('inv_ledger_lot_date_idx').on(table.lotId, table.occurredAt),
    index('inv_ledger_reverses_idx')
      .on(table.reversesLedgerId)
      .where(sql`${table.reversesLedgerId} IS NOT NULL`),
    index('inv_ledger_res_req_idem_idx')
      .on(table.organizationId, table.reservationId, table.requestIdempotencyKey)
      .where(sql`${table.reservationId} IS NOT NULL AND ${table.requestIdempotencyKey} IS NOT NULL`),
    index('inv_ledger_org_type_date_idx').on(table.organizationId, table.movementType, table.occurredAt),
  ],
);
