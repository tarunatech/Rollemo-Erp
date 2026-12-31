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
import { bomHeaders, bomLines, bomRevisions } from './bom.schema.js';
import {
  bomComponentTypeEnum,
  bomMakeBuyEnum,
  invItemKindEnum,
  mrpDemandSourceTypeEnum,
  mrpPlanStatusEnum,
  mrpShortageStatusEnum,
  mrpSupplySourceTypeEnum,
} from './enums.js';
import { inventoryItemConfigs } from './inventory.schema.js';
import { parts, rawMaterialSizes, rawMaterials } from './itemMaster.schema.js';
import { organizations } from './organization.schema.js';
import { productionWorkOrders } from './production.schema.js';
import { salesOrderHeaders, salesOrderItems } from './salesOrders.schema.js';
import { users } from './users.schema.js';

export interface MrpRunInputSnapshot {
  horizonStartDate: string | null;
  horizonEndDate: string | null;
  includeActiveWorkOrders: boolean;
  includeSafetyStock: boolean;
  maxBomDepth: number;
  selectedSalesOrderIds: string[];
  selectedWorkOrderIds: string[];
  itemMappings: Array<{
    salesOrderItemId: string;
    partId: string;
  }>;
  manualIncomingSupplies: Array<{
    sourceKey: string;
    sourceReference: string;
    itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
    partId?: string | null;
    rawMaterialId?: string | null;
    rawMaterialSizeId?: string | null;
    qty: string;
    uom: string;
    expectedDate: string;
    status: 'CONFIRMED' | 'EXPECTED' | 'DRAFT' | 'CANCELLED' | 'ON_HOLD';
  }>;
}

export interface MrpRunSummarySnapshot {
  demandLineCount: number;
  salesOrderDemandCount: number;
  workOrderDemandCount: number;
  explosionLineCount: number;
  requirementItemCount: number;
  shortageItemCount: number;
  warningCount: number;
  totalGrossQtySum: string;
  totalShortageQtySum: string;
  unmappedDemandCount: number;
  missingBomCount: number;
  procurementIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED';
  materialRequestIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED';
}

export interface MrpWarningItem {
  code: string;
  severity: 'WARNING' | 'INFO';
  message: string;
  sourceReference?: string | null;
  partId?: string | null;
  itemKey?: string | null;
}

export interface MrpShortageSourceTrace {
  sourceType: 'SALES_ORDER' | 'WORK_ORDER';
  sourceId: string;
  sourceReference: string;
  partId: string;
  partNumber: string;
  requiredByDate: string | null;
  contributedGrossQty: string;
}

/**
 * 1. MRP Plan header (`MRP_PLAN`, prefix `MRP`).
 * Preserves all historical immutable runs in `mrp_plan_runs` and points to the latest run.
 */
export const mrpPlans = pgTable(
  'mrp_plans',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    planNumber: varchar('plan_number', { length: 64 }).notNull(),
    planName: varchar('plan_name', { length: 200 }).notNull(),
    status: mrpPlanStatusEnum('status').default('COMPLETED').notNull(),
    currentRunNumber: integer('current_run_number').default(1).notNull(),
    latestRunId: uuid('latest_run_id'),
    horizonStartDate: date('horizon_start_date'),
    horizonEndDate: date('horizon_end_date'),
    includeActiveWorkOrders: boolean('include_active_work_orders').default(true).notNull(),
    includeSafetyStock: boolean('include_safety_stock').default(false).notNull(),
    maxBomDepth: integer('max_bom_depth').default(20).notNull(),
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
    unique('mrp_plans_org_id_uq').on(table.organizationId, table.id),
    unique('mrp_plans_org_number_uq').on(table.organizationId, table.planNumber),
    check('mrp_plans_name_nonempty_chk', sql`char_length(btrim(${table.planName})) >= 2`),
    check('mrp_plans_run_num_pos_chk', sql`${table.currentRunNumber} >= 1`),
    check('mrp_plans_depth_chk', sql`${table.maxBomDepth} >= 1 AND ${table.maxBomDepth} <= 20`),
    check(
      'mrp_plans_horizon_chk',
      sql`${table.horizonStartDate} IS NULL OR ${table.horizonEndDate} IS NULL OR ${table.horizonEndDate} >= ${table.horizonStartDate}`,
    ),
    index('mrp_plans_org_status_idx').on(table.organizationId, table.status, table.createdAt),
  ],
);

/**
 * 2. Immutable historical execution snapshot for each MRP plan run / recalculation.
 */
export const mrpPlanRuns = pgTable(
  'mrp_plan_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    planId: uuid('plan_id').notNull(),
    runNumber: integer('run_number').notNull(),
    previousRunId: uuid('previous_run_id'),
    asOfDate: date('as_of_date').notNull(),
    timezone: varchar('timezone', { length: 64 }).default('Asia/Kolkata').notNull(),
    status: mrpPlanStatusEnum('status').notNull(),
    inputSnapshotJson: jsonb('input_snapshot_json').$type<MrpRunInputSnapshot>().notNull(),
    summaryJson: jsonb('summary_json').$type<MrpRunSummarySnapshot>().notNull(),
    warningsJson: jsonb('warnings_json').$type<MrpWarningItem[]>().default([]).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    recalculationReason: text('recalculation_reason'),
    executedBy: uuid('executed_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    executedAt: timestamp('executed_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('mrp_runs_org_id_uq').on(table.organizationId, table.id),
    unique('mrp_runs_plan_num_uq').on(table.planId, table.runNumber),
    uniqueIndex('mrp_runs_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'mrp_runs_org_plan_fk',
      columns: [table.organizationId, table.planId],
      foreignColumns: [mrpPlans.organizationId, mrpPlans.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('mrp_runs_num_pos_chk', sql`${table.runNumber} >= 1`),
    index('mrp_runs_org_plan_idx').on(table.organizationId, table.planId, table.runNumber),
  ],
);

/**
 * 3. Frozen source demand snapshot consumed during an MRP run.
 */
export const mrpPlanDemands = pgTable(
  'mrp_plan_demands',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    planRunId: uuid('plan_run_id').notNull(),
    sourceType: mrpDemandSourceTypeEnum('source_type').notNull(),
    salesOrderId: uuid('sales_order_id').references(() => salesOrderHeaders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    salesOrderItemId: uuid('sales_order_item_id').references(() => salesOrderItems.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    workOrderId: uuid('work_order_id').references(() => productionWorkOrders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    partId: uuid('part_id').references(() => parts.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    bomRevisionId: uuid('bom_revision_id').references(() => bomRevisions.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    sourceReference: varchar('source_reference', { length: 120 }).notNull(),
    partNumberSnapshot: varchar('part_number_snapshot', { length: 120 }).notNull(),
    partNameSnapshot: varchar('part_name_snapshot', { length: 255 }).notNull(),
    originalQty: numeric('original_qty', { precision: 14, scale: 4 }).notNull(),
    fulfilledOrCompletedQty: numeric('fulfilled_or_completed_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    committedWoQty: numeric('committed_wo_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    netDemandQty: numeric('net_demand_qty', { precision: 14, scale: 4 }).notNull(),
    uom: varchar('uom', { length: 30 }).notNull(),
    requiredByDate: date('required_by_date'),
    mappingStatus: varchar('mapping_status', { length: 32 }).default('RESOLVED').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('mrp_demands_org_id_uq').on(table.organizationId, table.id),
    foreignKey({
      name: 'mrp_demands_org_run_fk',
      columns: [table.organizationId, table.planRunId],
      foreignColumns: [mrpPlanRuns.organizationId, mrpPlanRuns.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('mrp_demands_qty_nonneg_chk', sql`${table.originalQty} >= 0 AND ${table.fulfilledOrCompletedQty} >= 0 AND ${table.committedWoQty} >= 0 AND ${table.netDemandQty} >= 0`),
    index('mrp_demands_org_run_idx').on(table.organizationId, table.planRunId, table.sourceType),
  ],
);

/**
 * 4. Immutable multi-level BOM explosion traceability lines per MRP run.
 */
export const mrpBomExplosionLines = pgTable(
  'mrp_bom_explosion_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    planRunId: uuid('plan_run_id').notNull(),
    demandId: uuid('demand_id').notNull(),
    level: integer('level').notNull(),
    parentPartId: uuid('parent_part_id')
      .notNull()
      .references(() => parts.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    componentType: bomComponentTypeEnum('component_type').notNull(),
    componentPartId: uuid('component_part_id').references(() => parts.id, {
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
    bomId: uuid('bom_id').references(() => bomHeaders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    bomRevisionId: uuid('bom_revision_id').references(() => bomRevisions.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    bomLineId: uuid('bom_line_id').references(() => bomLines.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    makeBuy: bomMakeBuyEnum('make_buy').notNull(),
    qtyPerParent: numeric('qty_per_parent', { precision: 14, scale: 4 }).notNull(),
    scrapPct: numeric('scrap_pct', { precision: 7, scale: 4 }).default('0.0000').notNull(),
    netQty: numeric('net_qty', { precision: 14, scale: 4 }).notNull(),
    scrapQty: numeric('scrap_qty', { precision: 14, scale: 4 }).notNull(),
    grossQty: numeric('gross_qty', { precision: 14, scale: 4 }).notNull(),
    bomUom: varchar('bom_uom', { length: 30 }).notNull(),
    baseUom: varchar('base_uom', { length: 30 }).notNull(),
    uomConversionFactor: numeric('uom_conversion_factor', { precision: 16, scale: 6 })
      .default('1.000000')
      .notNull(),
    baseGrossQty: numeric('base_gross_qty', { precision: 14, scale: 4 }).notNull(),
    requiredByDate: date('required_by_date'),
    pathSnapshot: text('path_snapshot').notNull(),
    isLeafRequirement: boolean('is_leaf_requirement').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: 'mrp_exp_org_run_fk',
      columns: [table.organizationId, table.planRunId],
      foreignColumns: [mrpPlanRuns.organizationId, mrpPlanRuns.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'mrp_exp_org_demand_fk',
      columns: [table.organizationId, table.demandId],
      foreignColumns: [mrpPlanDemands.organizationId, mrpPlanDemands.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('mrp_exp_level_pos_chk', sql`${table.level} >= 1`),
    check('mrp_exp_qty_nonneg_chk', sql`${table.netQty} >= 0 AND ${table.scrapQty} >= 0 AND ${table.grossQty} >= 0 AND ${table.baseGrossQty} >= 0 AND ${table.uomConversionFactor} > 0`),
    index('mrp_exp_org_run_item_idx').on(table.organizationId, table.planRunId, table.itemKey),
  ],
);

/**
 * 5. Frozen supply snapshots (eligible & excluded inventory buckets + plan-scoped expected receipts).
 */
export const mrpSupplySnapshots = pgTable(
  'mrp_supply_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    planRunId: uuid('plan_run_id').notNull(),
    itemKey: varchar('item_key', { length: 80 }).notNull(),
    itemConfigId: uuid('item_config_id').references(() => inventoryItemConfigs.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    sourceType: mrpSupplySourceTypeEnum('source_type').notNull(),
    sourceKey: varchar('source_key', { length: 160 }).notNull(),
    sourceReference: varchar('source_reference', { length: 160 }).notNull(),
    qty: numeric('qty', { precision: 14, scale: 4 }).notNull(),
    uom: varchar('uom', { length: 30 }).notNull(),
    expectedDate: date('expected_date'),
    isEligible: boolean('is_eligible').default(false).notNull(),
    exclusionReason: text('exclusion_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('mrp_supply_run_type_key_uq').on(table.planRunId, table.sourceType, table.sourceKey),
    foreignKey({
      name: 'mrp_supply_org_run_fk',
      columns: [table.organizationId, table.planRunId],
      foreignColumns: [mrpPlanRuns.organizationId, mrpPlanRuns.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('mrp_supply_qty_nonneg_chk', sql`${table.qty} >= 0`),
    index('mrp_supply_org_run_item_idx').on(table.organizationId, table.planRunId, table.itemKey),
  ],
);

/**
 * 6. Consolidated gross-to-net material requirements per `(plan_run_id, item_key)`.
 */
export const mrpRequirements = pgTable(
  'mrp_requirements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    planRunId: uuid('plan_run_id').notNull(),
    itemConfigId: uuid('item_config_id').references(() => inventoryItemConfigs.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    itemKind: invItemKindEnum('item_kind').notNull(),
    itemKey: varchar('item_key', { length: 80 }).notNull(),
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
    itemCodeSnapshot: varchar('item_code_snapshot', { length: 120 }).notNull(),
    itemNameSnapshot: varchar('item_name_snapshot', { length: 255 }).notNull(),
    baseUom: varchar('base_uom', { length: 30 }).notNull(),
    grossRequirementQty: numeric('gross_requirement_qty', { precision: 14, scale: 4 }).notNull(),
    eligibleAvailableQty: numeric('eligible_available_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    reservedQty: numeric('reserved_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    quarantinedQty: numeric('quarantined_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    rejectedQty: numeric('rejected_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    expiredQty: numeric('expired_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    eligibleIncomingQty: numeric('eligible_incoming_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    safetyStockQty: numeric('safety_stock_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    netRequirementQty: numeric('net_requirement_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    shortageQty: numeric('shortage_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    recommendedProcurementQty: numeric('recommended_procurement_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    safetyStockShortfallQty: numeric('safety_stock_shortfall_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    earliestRequiredDate: date('earliest_required_date'),
    earliestExpectedIncomingDate: date('earliest_expected_incoming_date'),
    demandCount: integer('demand_count').default(0).notNull(),
    explosionLineCount: integer('explosion_line_count').default(0).notNull(),
    isInventoryConfigured: boolean('is_inventory_configured').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('mrp_req_org_id_uq').on(table.organizationId, table.id),
    unique('mrp_req_run_item_uq').on(table.planRunId, table.itemKey),
    foreignKey({
      name: 'mrp_req_org_run_fk',
      columns: [table.organizationId, table.planRunId],
      foreignColumns: [mrpPlanRuns.organizationId, mrpPlanRuns.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'mrp_req_qty_nonneg_chk',
      sql`${table.grossRequirementQty} >= 0 AND ${table.eligibleAvailableQty} >= 0 AND ${table.reservedQty} >= 0 AND ${table.quarantinedQty} >= 0 AND ${table.rejectedQty} >= 0 AND ${table.expiredQty} >= 0 AND ${table.eligibleIncomingQty} >= 0 AND ${table.safetyStockQty} >= 0 AND ${table.netRequirementQty} >= 0 AND ${table.shortageQty} >= 0 AND ${table.recommendedProcurementQty} >= 0`,
    ),
    index('mrp_req_org_run_idx').on(table.organizationId, table.planRunId, table.shortageQty),
  ],
);

/**
 * 7. Traceable material shortages with explicit Material Request integration boundary.
 */
export const mrpShortages = pgTable(
  'mrp_shortages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    planId: uuid('plan_id').notNull(),
    planRunId: uuid('plan_run_id').notNull(),
    requirementId: uuid('requirement_id').notNull(),
    itemConfigId: uuid('item_config_id').references(() => inventoryItemConfigs.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    itemKey: varchar('item_key', { length: 80 }).notNull(),
    itemCodeSnapshot: varchar('item_code_snapshot', { length: 120 }).notNull(),
    itemNameSnapshot: varchar('item_name_snapshot', { length: 255 }).notNull(),
    baseUom: varchar('base_uom', { length: 30 }).notNull(),
    requiredQty: numeric('required_qty', { precision: 14, scale: 4 }).notNull(),
    eligibleAvailableQty: numeric('eligible_available_qty', { precision: 14, scale: 4 }).notNull(),
    allocatedQty: numeric('allocated_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    expectedIncomingQty: numeric('expected_incoming_qty', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    shortageQty: numeric('shortage_qty', { precision: 14, scale: 4 }).notNull(),
    requiredByDate: date('required_by_date'),
    sourceSummaryJson: jsonb('source_summary_json').$type<MrpShortageSourceTrace[]>().notNull(),
    status: mrpShortageStatusEnum('status').default('OPEN').notNull(),
    materialRequestIntegrationStatus: varchar('material_request_integration_status', { length: 48 })
      .default('UNAVAILABLE_MODULE_NOT_IMPLEMENTED')
      .notNull(),
    materialRequestRef: varchar('material_request_ref', { length: 80 }),
    acknowledgedBy: uuid('acknowledged_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
    acknowledgementNotes: text('acknowledgement_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('mrp_shortages_run_item_uq').on(table.planRunId, table.itemKey),
    foreignKey({
      name: 'mrp_shortages_org_plan_fk',
      columns: [table.organizationId, table.planId],
      foreignColumns: [mrpPlans.organizationId, mrpPlans.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'mrp_shortages_org_run_fk',
      columns: [table.organizationId, table.planRunId],
      foreignColumns: [mrpPlanRuns.organizationId, mrpPlanRuns.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'mrp_shortages_org_req_fk',
      columns: [table.organizationId, table.requirementId],
      foreignColumns: [mrpRequirements.organizationId, mrpRequirements.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('mrp_shortages_qty_pos_chk', sql`${table.shortageQty} > 0 AND ${table.requiredQty} >= 0`),
    index('mrp_shortages_org_status_date_idx').on(
      table.organizationId,
      table.status,
      table.requiredByDate,
    ),
  ],
);
