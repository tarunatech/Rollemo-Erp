import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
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
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { rfqItems, rfqs } from './commercial.schema.js';
import { dfmReviews, engineeringDrawingRevisions } from './engineering.schema.js';
import {
  costingChargeAllocationTypeEnum,
  costingChargeDomainEnum,
  costingLabourBasisEnum,
  costingMaterialInputBasisEnum,
  costingPricingMethodEnum,
  costingProcessCategoryEnum,
  costingRoundingModeEnum,
  costingStatusEnum,
} from './enums.js';
import { users } from './users.schema.js';

export interface EngineeringSnapshotPayload {
  dfmReviewId: string;
  dfmNumber: string;
  reviewCycleNumber: number;
  feasibilityOutcome: string | null;
  riskLevel: string | null;
  recommendedMaterial: string | null;
  recommendedProcess: string | null;
  recommendedToolingType: string | null;
  surfaceTreatment: string | null;
  machineClass: string | null;
  cavityCount: number | null;
  cycleTimeEstimateSec: string | null;
  subcontractingRequired: boolean;
  conditionsSummary: string | null;
  technicalNotes: string | null;
  noDrawingWaiverReason: string | null;
  targetRevisionId: string | null;
  revisionCode: string | null;
  revisionNumber: number | null;
  drawingType: string | null;
  documentId: string | null;
  capturedAt: string;
}

/**
 * Header record for item-level manufacturing cost sheets.
 * Intentionally independent of future Product/Material/Machine master tables:
 * no speculative nullable external master UUID columns are included.
 */
export const costingSheets = pgTable(
  'costing_sheets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    costingNumber: varchar('costing_number', { length: 40 }).notNull(),
    rfqId: uuid('rfq_id')
      .notNull()
      .references(() => rfqs.id, { onDelete: 'restrict' }),
    rfqItemId: uuid('rfq_item_id')
      .notNull()
      .references(() => rfqItems.id, { onDelete: 'restrict' }),
    dfmReviewId: uuid('dfm_review_id')
      .notNull()
      .references(() => dfmReviews.id, { onDelete: 'restrict' }),
    drawingRevisionId: uuid('drawing_revision_id').references(
      () => engineeringDrawingRevisions.id,
      { onDelete: 'restrict' },
    ),
    supersedesCostingId: uuid('supersedes_costing_id').references(
      (): AnyPgColumn => costingSheets.id,
      { onDelete: 'set null' },
    ),
    versionNumber: integer('version_number').notNull().default(1),
    status: costingStatusEnum('status').notNull().default('DRAFT'),

    currencyCode: varchar('currency_code', { length: 3 }).notNull().default('INR'),
    exchangeRateToInr: numeric('exchange_rate_to_inr', { precision: 14, scale: 6 })
      .notNull()
      .default('1.000000'),
    baseQuantity: numeric('base_quantity', { precision: 14, scale: 3 }).notNull(),
    unitOfMeasure: varchar('unit_of_measure', { length: 30 }).notNull(),

    pricingMethod: costingPricingMethodEnum('pricing_method')
      .notNull()
      .default('MARKUP_ON_COST'),
    targetMarginOrMarkupPct: numeric('target_margin_or_markup_pct', {
      precision: 7,
      scale: 4,
    })
      .notNull()
      .default('0.0000'),
    contingencyPct: numeric('contingency_pct', { precision: 7, scale: 4 })
      .notNull()
      .default('0.0000'),
    roundingStep: numeric('rounding_step', { precision: 10, scale: 4 })
      .notNull()
      .default('0.0100'),
    roundingMode: costingRoundingModeEnum('rounding_mode').notNull().default('HALF_UP'),

    validityDays: integer('validity_days').notNull().default(30),
    paymentTerms: text('payment_terms'),
    deliveryTerms: text('delivery_terms'),
    leadTimeDays: integer('lead_time_days'),
    assumptions: text('assumptions'),
    internalNotes: text('internal_notes'),
    engineeringSnapshotJson: jsonb('engineering_snapshot_json')
      .$type<EngineeringSnapshotPayload>()
      .notNull(),

    formulaVersion: varchar('formula_version', { length: 24 }),
    engineVersion: varchar('engine_version', { length: 24 }),
    calculationHash: varchar('calculation_hash', { length: 64 }),
    calculatedAt: timestamp('calculated_at', { withTimezone: true }),
    calculatedBy: uuid('calculated_by').references(() => users.id, { onDelete: 'set null' }),

    grossMaterialCostPerUnit: numeric('gross_material_cost_per_unit', {
      precision: 16,
      scale: 4,
    }),
    scrapRecoveryPerUnit: numeric('scrap_recovery_per_unit', { precision: 16, scale: 4 }),
    netMaterialCostPerUnit: numeric('net_material_cost_per_unit', { precision: 16, scale: 4 }),
    processCostPerUnit: numeric('process_cost_per_unit', { precision: 16, scale: 4 }),
    setupCostPerUnit: numeric('setup_cost_per_unit', { precision: 16, scale: 4 }),
    subcontractCostPerUnit: numeric('subcontract_cost_per_unit', { precision: 16, scale: 4 }),
    directLabourCostPerUnit: numeric('direct_labour_cost_per_unit', {
      precision: 16,
      scale: 4,
    }),
    amortizedToolingPerUnit: numeric('amortized_tooling_per_unit', {
      precision: 16,
      scale: 4,
    }),
    oneTimeToolingTotal: numeric('one_time_tooling_total', { precision: 16, scale: 4 }),
    oneTimeChargesTotal: numeric('one_time_charges_total', { precision: 16, scale: 4 }),
    conversionCostPerUnit: numeric('conversion_cost_per_unit', { precision: 16, scale: 4 }),
    overheadCostPerUnit: numeric('overhead_cost_per_unit', { precision: 16, scale: 4 }),
    totalMfgCostPerUnit: numeric('total_mfg_cost_per_unit', { precision: 16, scale: 4 }),
    contingencyPerUnit: numeric('contingency_per_unit', { precision: 16, scale: 4 }),
    costWithContingencyPerUnit: numeric('cost_with_contingency_per_unit', {
      precision: 16,
      scale: 4,
    }),
    recommendedSellingPricePerUnit: numeric('recommended_selling_price_per_unit', {
      precision: 16,
      scale: 4,
    }),
    effectiveMarginPct: numeric('effective_margin_pct', { precision: 7, scale: 4 }),
    totalBatchSellingValue: numeric('total_batch_selling_value', { precision: 18, scale: 4 }),

    assignedToUserId: uuid('assigned_to_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    submittedBy: uuid('submitted_by').references(() => users.id, { onDelete: 'set null' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvalNotes: text('approval_notes'),
    rejectedBy: uuid('rejected_by').references(() => users.id, { onDelete: 'set null' }),
    rejectedAt: timestamp('rejected_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'set null' }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancellationReason: text('cancellation_reason'),
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
    revisionReason: text('revision_reason'),

    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('costing_sheets_number_uq').on(table.costingNumber),
    unique('costing_sheets_id_item_uq').on(table.id, table.rfqItemId),
    uniqueIndex('costing_sheets_item_version_uq').on(table.rfqItemId, table.versionNumber),
    uniqueIndex('costing_sheets_approved_item_uq')
      .on(table.rfqItemId)
      .where(sql`${table.status} = 'APPROVED'`),
    uniqueIndex('costing_sheets_active_item_uq')
      .on(table.rfqItemId)
      .where(sql`${table.status} IN ('DRAFT', 'SUBMITTED_FOR_APPROVAL')`),
    index('costing_sheets_rfq_status_idx').on(table.rfqId, table.status),
    index('costing_sheets_dfm_review_idx').on(table.dfmReviewId),
    index('costing_sheets_assigned_status_idx').on(table.assignedToUserId, table.status),
    foreignKey({
      columns: [table.rfqItemId, table.rfqId],
      foreignColumns: [rfqItems.id, rfqItems.rfqId],
      name: 'costing_sheets_item_rfq_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.dfmReviewId, table.rfqItemId],
      foreignColumns: [dfmReviews.id, dfmReviews.rfqItemId],
      name: 'costing_sheets_dfm_item_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.drawingRevisionId, table.rfqItemId],
      foreignColumns: [
        engineeringDrawingRevisions.id,
        engineeringDrawingRevisions.rfqItemId,
      ],
      name: 'costing_sheets_drawing_item_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.supersedesCostingId, table.rfqItemId],
      foreignColumns: [table.id, table.rfqItemId],
      name: 'costing_sheets_supersedes_item_fk',
    }).onDelete('restrict'),
    check('costing_sheets_version_chk', sql`${table.versionNumber} >= 1`),
    check('costing_sheets_base_qty_chk', sql`${table.baseQuantity} > 0`),
    check('costing_sheets_fx_rate_chk', sql`${table.exchangeRateToInr} > 0`),
    check(
      'costing_sheets_pricing_pct_chk',
      sql`${table.targetMarginOrMarkupPct} >= 0 AND (${table.pricingMethod} <> 'GROSS_MARGIN_ON_PRICE' OR ${table.targetMarginOrMarkupPct} < 100)`,
    ),
    check(
      'costing_sheets_contingency_pct_chk',
      sql`${table.contingencyPct} >= 0 AND ${table.contingencyPct} <= 100`,
    ),
    check('costing_sheets_rounding_step_chk', sql`${table.roundingStep} > 0`),
    check('costing_sheets_validity_days_chk', sql`${table.validityDays} > 0`),
    check(
      'costing_sheets_lead_time_chk',
      sql`${table.leadTimeDays} IS NULL OR ${table.leadTimeDays} >= 0`,
    ),
    check(
      'costing_sheets_submitted_meta_chk',
      sql`${table.status} <> 'SUBMITTED_FOR_APPROVAL' OR ${table.submittedAt} IS NOT NULL`,
    ),
    check(
      'costing_sheets_approved_meta_chk',
      sql`${table.status} <> 'APPROVED' OR (${table.approvedAt} IS NOT NULL AND ${table.submittedAt} IS NOT NULL AND ${table.calculationHash} IS NOT NULL AND ${table.calculatedAt} IS NOT NULL)`,
    ),
    check(
      'costing_sheets_rejected_meta_chk',
      sql`${table.status} <> 'REJECTED' OR (${table.rejectedAt} IS NOT NULL AND ${table.rejectionReason} IS NOT NULL)`,
    ),
    check(
      'costing_sheets_cancelled_meta_chk',
      sql`${table.status} <> 'CANCELLED' OR (${table.cancelledAt} IS NOT NULL AND ${table.cancellationReason} IS NOT NULL)`,
    ),
    check(
      'costing_sheets_superseded_meta_chk',
      sql`${table.status} <> 'SUPERSEDED' OR ${table.supersededAt} IS NOT NULL`,
    ),
  ],
);

/**
 * Normalized raw material & scrap recovery lines per costing sheet.
 * Input basis enforces mutual exclusivity between GROSS_AND_NET_WEIGHT and NET_WEIGHT_AND_SCRAP_PCT.
 */
export const costingMaterialItems = pgTable(
  'costing_material_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    costingSheetId: uuid('costing_sheet_id')
      .notNull()
      .references(() => costingSheets.id, { onDelete: 'cascade' }),
    lineOrder: integer('line_order').notNull(),
    materialName: varchar('material_name', { length: 160 }).notNull(),
    materialGrade: varchar('material_grade', { length: 100 }).notNull(),
    materialSpec: varchar('material_spec', { length: 160 }),
    materialForm: varchar('material_form', { length: 80 }).notNull(),
    inputBasis: costingMaterialInputBasisEnum('input_basis').notNull(),
    netWeightKg: numeric('net_weight_kg', { precision: 14, scale: 4 }).notNull(),
    grossInputWeightKg: numeric('gross_input_weight_kg', { precision: 14, scale: 4 }),
    scrapAllowancePct: numeric('scrap_allowance_pct', { precision: 7, scale: 4 }),
    effectiveGrossWeightKg: numeric('effective_gross_weight_kg', { precision: 14, scale: 4 }),
    recoverableScrapWeightKg: numeric('recoverable_scrap_weight_kg', {
      precision: 14,
      scale: 4,
    })
      .notNull()
      .default('0.0000'),
    materialRatePerKg: numeric('material_rate_per_kg', { precision: 14, scale: 4 }).notNull(),
    scrapRecoveryRatePerKg: numeric('scrap_recovery_rate_per_kg', {
      precision: 14,
      scale: 4,
    })
      .notNull()
      .default('0.0000'),
    scrapRecoveryPct: numeric('scrap_recovery_pct', { precision: 7, scale: 4 })
      .notNull()
      .default('100.0000'),
    grossMaterialCost: numeric('gross_material_cost', { precision: 16, scale: 4 }),
    scrapCredit: numeric('scrap_credit', { precision: 16, scale: 4 }),
    netMaterialCost: numeric('net_material_cost', { precision: 16, scale: 4 }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('costing_material_items_sheet_order_uq').on(
      table.costingSheetId,
      table.lineOrder,
    ),
    index('costing_material_items_sheet_idx').on(table.costingSheetId),
    check('costing_mat_line_order_chk', sql`${table.lineOrder} >= 1`),
    check('costing_mat_net_weight_chk', sql`${table.netWeightKg} > 0`),
    check(
      'costing_mat_input_basis_chk',
      sql`(${table.inputBasis} = 'GROSS_AND_NET_WEIGHT' AND ${table.grossInputWeightKg} IS NOT NULL AND ${table.grossInputWeightKg} >= ${table.netWeightKg} AND (${table.scrapAllowancePct} IS NULL OR ${table.scrapAllowancePct} = 0)) OR (${table.inputBasis} = 'NET_WEIGHT_AND_SCRAP_PCT' AND ${table.scrapAllowancePct} IS NOT NULL AND ${table.scrapAllowancePct} >= 0 AND ${table.grossInputWeightKg} IS NULL)`,
    ),
    check('costing_mat_rec_scrap_wt_chk', sql`${table.recoverableScrapWeightKg} >= 0`),
    check('costing_mat_rate_chk', sql`${table.materialRatePerKg} >= 0`),
    check('costing_mat_scrap_rate_chk', sql`${table.scrapRecoveryRatePerKg} >= 0`),
    check(
      'costing_mat_scrap_rec_pct_chk',
      sql`${table.scrapRecoveryPct} >= 0 AND ${table.scrapRecoveryPct} <= 100`,
    ),
  ],
);

/**
 * Manufacturing process routing, setup amortization, yield loss, direct labour, and subcontract lines.
 */
export const costingProcessOperations = pgTable(
  'costing_process_operations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    costingSheetId: uuid('costing_sheet_id')
      .notNull()
      .references(() => costingSheets.id, { onDelete: 'cascade' }),
    operationNumber: integer('operation_number').notNull(),
    operationName: varchar('operation_name', { length: 160 }).notNull(),
    processCategory: costingProcessCategoryEnum('process_category').notNull(),
    machineClass: varchar('machine_class', { length: 120 }),
    isSubcontracted: boolean('is_subcontracted').notNull().default(false),
    subcontractVendorHint: varchar('subcontract_vendor_hint', { length: 160 }),
    subcontractUnitRate: numeric('subcontract_unit_rate', { precision: 14, scale: 4 }),

    cycleTimeSec: numeric('cycle_time_sec', { precision: 12, scale: 3 })
      .notNull()
      .default('0.000'),
    cavitiesPerCycle: integer('cavities_per_cycle').notNull().default(1),
    machineRatePerHr: numeric('machine_rate_per_hr', { precision: 14, scale: 4 })
      .notNull()
      .default('0.0000'),
    setupTimeMins: numeric('setup_time_mins', { precision: 10, scale: 2 })
      .notNull()
      .default('0.00'),
    setupLabourRatePerHr: numeric('setup_labour_rate_per_hr', { precision: 14, scale: 4 })
      .notNull()
      .default('0.0000'),
    batchCapacity: numeric('batch_capacity', { precision: 14, scale: 3 }),
    yieldLossPct: numeric('yield_loss_pct', { precision: 7, scale: 4 })
      .notNull()
      .default('0.0000'),

    labourBasis: costingLabourBasisEnum('labour_basis').notNull().default('CYCLE_BASED'),
    operatorCount: numeric('operator_count', { precision: 6, scale: 2 })
      .notNull()
      .default('0.00'),
    directLabourHoursPerUnit: numeric('direct_labour_hours_per_unit', {
      precision: 12,
      scale: 6,
    })
      .notNull()
      .default('0.000000'),
    labourRatePerHr: numeric('labour_rate_per_hr', { precision: 14, scale: 4 })
      .notNull()
      .default('0.0000'),

    processCostPerUnit: numeric('process_cost_per_unit', { precision: 16, scale: 4 }),
    setupCostPerUnit: numeric('setup_cost_per_unit', { precision: 16, scale: 4 }),
    subcontractCostPerUnit: numeric('subcontract_cost_per_unit', { precision: 16, scale: 4 }),
    directLabourCostPerUnit: numeric('direct_labour_cost_per_unit', {
      precision: 16,
      scale: 4,
    }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('costing_process_ops_sheet_op_uq').on(
      table.costingSheetId,
      table.operationNumber,
    ),
    index('costing_process_ops_sheet_idx').on(table.costingSheetId),
    check('costing_proc_op_num_chk', sql`${table.operationNumber} >= 1`),
    check('costing_proc_cavities_chk', sql`${table.cavitiesPerCycle} >= 1`),
    check('costing_proc_cycle_time_chk', sql`${table.cycleTimeSec} >= 0`),
    check('costing_proc_machine_rate_chk', sql`${table.machineRatePerHr} >= 0`),
    check('costing_proc_setup_time_chk', sql`${table.setupTimeMins} >= 0`),
    check('costing_proc_setup_labour_chk', sql`${table.setupLabourRatePerHr} >= 0`),
    check(
      'costing_proc_batch_cap_chk',
      sql`${table.batchCapacity} IS NULL OR ${table.batchCapacity} > 0`,
    ),
    check(
      'costing_proc_yield_loss_chk',
      sql`${table.yieldLossPct} >= 0 AND ${table.yieldLossPct} < 100`,
    ),
    check('costing_proc_op_count_chk', sql`${table.operatorCount} >= 0`),
    check('costing_proc_direct_hrs_chk', sql`${table.directLabourHoursPerUnit} >= 0`),
    check('costing_proc_labour_rate_chk', sql`${table.labourRatePerHr} >= 0`),
    check(
      'costing_proc_subcontract_rate_chk',
      sql`${table.subcontractUnitRate} IS NULL OR ${table.subcontractUnitRate} >= 0`,
    ),
    check(
      'costing_proc_subcontract_mode_chk',
      sql`(${table.isSubcontracted} = true AND ${table.subcontractUnitRate} IS NOT NULL AND ${table.machineRatePerHr} = 0 AND ${table.cycleTimeSec} = 0 AND ${table.setupTimeMins} = 0 AND ${table.setupLabourRatePerHr} = 0 AND ${table.operatorCount} = 0 AND ${table.directLabourHoursPerUnit} = 0) OR (${table.isSubcontracted} = false AND ${table.subcontractUnitRate} IS NULL)`,
    ),
    check(
      'costing_proc_labour_basis_chk',
      sql`(${table.labourBasis} = 'CYCLE_BASED' AND ${table.directLabourHoursPerUnit} = 0) OR (${table.labourBasis} = 'DIRECT_HOURS' AND ${table.operatorCount} = 0)`,
    ),
  ],
);

/**
 * Tooling, fixtures, dies, NRE, indirect labour, overheads, packing, inspection, and freight charges.
 */
export const costingToolingAndCharges = pgTable(
  'costing_tooling_and_charges',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    costingSheetId: uuid('costing_sheet_id')
      .notNull()
      .references(() => costingSheets.id, { onDelete: 'cascade' }),
    lineOrder: integer('line_order').notNull(),
    chargeDomain: costingChargeDomainEnum('charge_domain').notNull(),
    description: varchar('description', { length: 200 }).notNull(),
    allocationType: costingChargeAllocationTypeEnum('allocation_type').notNull(),
    amount: numeric('amount', { precision: 16, scale: 4 }).notNull().default('0.0000'),
    percentageValue: numeric('percentage_value', { precision: 7, scale: 4 }),
    amortizationQuantity: numeric('amortization_quantity', { precision: 14, scale: 3 }),
    expectedToolLifeQty: numeric('expected_tool_life_qty', { precision: 14, scale: 3 }),
    batchSize: numeric('batch_size', { precision: 14, scale: 3 }),
    amortizedOrUnitAmount: numeric('amortized_or_unit_amount', { precision: 16, scale: 4 }),
    oneTimeAmount: numeric('one_time_amount', { precision: 16, scale: 4 }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('costing_tooling_charges_sheet_order_uq').on(
      table.costingSheetId,
      table.lineOrder,
    ),
    index('costing_tooling_charges_sheet_idx').on(table.costingSheetId),
    check('costing_charge_line_order_chk', sql`${table.lineOrder} >= 1`),
    check('costing_charge_amount_chk', sql`${table.amount} >= 0`),
    check(
      'costing_charge_pct_chk',
      sql`${table.percentageValue} IS NULL OR (${table.percentageValue} >= 0 AND ${table.percentageValue} <= 100)`,
    ),
    check(
      'costing_charge_amort_qty_chk',
      sql`${table.amortizationQuantity} IS NULL OR ${table.amortizationQuantity} > 0`,
    ),
    check(
      'costing_charge_tool_life_chk',
      sql`${table.expectedToolLifeQty} IS NULL OR ${table.expectedToolLifeQty} > 0`,
    ),
    check(
      'costing_charge_tool_life_vs_amort_chk',
      sql`${table.expectedToolLifeQty} IS NULL OR ${table.amortizationQuantity} IS NULL OR ${table.expectedToolLifeQty} >= ${table.amortizationQuantity}`,
    ),
    check(
      'costing_charge_batch_size_chk',
      sql`${table.batchSize} IS NULL OR ${table.batchSize} > 0`,
    ),
    check(
      'costing_charge_alloc_shape_chk',
      sql`(${table.allocationType} IN ('PERCENT_OF_MFG_COST', 'PERCENT_OF_CONVERSION') AND ${table.percentageValue} IS NOT NULL AND ${table.amount} = 0 AND ${table.amortizationQuantity} IS NULL AND ${table.batchSize} IS NULL) OR (${table.allocationType} = 'AMORTIZED' AND ${table.amortizationQuantity} IS NOT NULL AND ${table.percentageValue} IS NULL AND ${table.batchSize} IS NULL) OR (${table.allocationType} = 'FIXED_PER_BATCH' AND ${table.batchSize} IS NOT NULL AND ${table.percentageValue} IS NULL AND ${table.amortizationQuantity} IS NULL) OR (${table.allocationType} IN ('ONE_TIME', 'FIXED_PER_UNIT') AND ${table.percentageValue} IS NULL AND ${table.amortizationQuantity} IS NULL AND ${table.batchSize} IS NULL)`,
    ),
  ],
);

/**
 * Quantity-dependent pricing breaks.
 * Non-overlapping closed-half-open intervals are enforced under the parent sheet FOR UPDATE lock;
 * PostgreSQL btree_gist is intentionally not assumed because baseline migrations install no extensions.
 */
export const costingQuantityBreaks = pgTable(
  'costing_quantity_breaks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    costingSheetId: uuid('costing_sheet_id')
      .notNull()
      .references(() => costingSheets.id, { onDelete: 'cascade' }),
    tierOrder: integer('tier_order').notNull(),
    minQty: numeric('min_qty', { precision: 14, scale: 3 }).notNull(),
    maxQty: numeric('max_qty', { precision: 14, scale: 3 }),
    referenceQty: numeric('reference_qty', { precision: 14, scale: 3 }).notNull(),
    isPrimaryRfqTier: boolean('is_primary_rfq_tier').notNull().default(false),
    pricingMethodOverride: costingPricingMethodEnum('pricing_method_override'),
    targetMarginOrMarkupPctOverride: numeric('target_margin_or_markup_pct_override', {
      precision: 7,
      scale: 4,
    }),

    netMaterialCostPerUnit: numeric('net_material_cost_per_unit', { precision: 16, scale: 4 }),
    conversionCostPerUnit: numeric('conversion_cost_per_unit', { precision: 16, scale: 4 }),
    setupCostPerUnit: numeric('setup_cost_per_unit', { precision: 16, scale: 4 }),
    overheadCostPerUnit: numeric('overhead_cost_per_unit', { precision: 16, scale: 4 }),
    totalMfgCostPerUnit: numeric('total_mfg_cost_per_unit', { precision: 16, scale: 4 }),
    costWithContingencyPerUnit: numeric('cost_with_contingency_per_unit', {
      precision: 16,
      scale: 4,
    }),
    sellingPricePerUnit: numeric('selling_price_per_unit', { precision: 16, scale: 4 }),
    effectiveMarginPct: numeric('effective_margin_pct', { precision: 7, scale: 4 }),
    totalTierReferenceValue: numeric('total_tier_reference_value', {
      precision: 18,
      scale: 4,
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('costing_qty_breaks_id_sheet_uq').on(table.id, table.costingSheetId),
    uniqueIndex('costing_qty_breaks_sheet_order_uq').on(
      table.costingSheetId,
      table.tierOrder,
    ),
    uniqueIndex('costing_qty_breaks_sheet_min_uq').on(table.costingSheetId, table.minQty),
    uniqueIndex('costing_qty_breaks_primary_uq')
      .on(table.costingSheetId)
      .where(sql`${table.isPrimaryRfqTier} = true`),
    index('costing_qty_breaks_sheet_idx').on(table.costingSheetId),
    check('costing_tier_order_chk', sql`${table.tierOrder} >= 1`),
    check('costing_tier_min_qty_chk', sql`${table.minQty} > 0`),
    check(
      'costing_tier_max_qty_chk',
      sql`${table.maxQty} IS NULL OR ${table.maxQty} >= ${table.minQty}`,
    ),
    check(
      'costing_tier_ref_qty_chk',
      sql`${table.referenceQty} >= ${table.minQty} AND (${table.maxQty} IS NULL OR ${table.referenceQty} <= ${table.maxQty})`,
    ),
    check(
      'costing_tier_override_pct_chk',
      sql`${table.targetMarginOrMarkupPctOverride} IS NULL OR (${table.targetMarginOrMarkupPctOverride} >= 0 AND (COALESCE(${table.pricingMethodOverride}, 'MARKUP_ON_COST') <> 'GROSS_MARGIN_ON_PRICE' OR ${table.targetMarginOrMarkupPctOverride} < 100))`,
    ),
  ],
);

/**
 * Append-only engineering invalidation records written atomically when DFM review is reopened.
 * Preserves historical APPROVED costing_sheets immutably while blocking stale quotation consumption.
 */
export const costingEngineeringInvalidations = pgTable(
  'costing_engineering_invalidations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    costingSheetId: uuid('costing_sheet_id')
      .notNull()
      .references(() => costingSheets.id, { onDelete: 'cascade' }),
    rfqItemId: uuid('rfq_item_id')
      .notNull()
      .references(() => rfqItems.id, { onDelete: 'restrict' }),
    supersededDfmReviewId: uuid('superseded_dfm_review_id')
      .notNull()
      .references(() => dfmReviews.id, { onDelete: 'restrict' }),
    reopenedDfmReviewId: uuid('reopened_dfm_review_id')
      .notNull()
      .references(() => dfmReviews.id, { onDelete: 'restrict' }),
    supersededDrawingRevisionId: uuid('superseded_drawing_revision_id').references(
      () => engineeringDrawingRevisions.id,
      { onDelete: 'set null' },
    ),
    newDrawingRevisionId: uuid('new_drawing_revision_id').references(
      () => engineeringDrawingRevisions.id,
      { onDelete: 'set null' },
    ),
    costingStatusAtInvalidation: costingStatusEnum('costing_status_at_invalidation').notNull(),
    reason: text('reason').notNull(),
    invalidatedBy: uuid('invalidated_by').references(() => users.id, { onDelete: 'set null' }),
    invalidatedAt: timestamp('invalidated_at', { withTimezone: true }).defaultNow().notNull(),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
    acknowledgedBy: uuid('acknowledged_by').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    uniqueIndex('costing_eng_inv_sheet_reopen_uq').on(
      table.costingSheetId,
      table.reopenedDfmReviewId,
    ),
    foreignKey({
      columns: [table.costingSheetId, table.rfqItemId],
      foreignColumns: [costingSheets.id, costingSheets.rfqItemId],
      name: 'costing_eng_inv_sheet_item_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.supersededDfmReviewId, table.rfqItemId],
      foreignColumns: [dfmReviews.id, dfmReviews.rfqItemId],
      name: 'costing_eng_inv_sup_dfm_item_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.reopenedDfmReviewId, table.rfqItemId],
      foreignColumns: [dfmReviews.id, dfmReviews.rfqItemId],
      name: 'costing_eng_inv_reopen_dfm_item_fk',
    }).onDelete('restrict'),
    check(
      'costing_eng_inv_diff_reviews_chk',
      sql`${table.supersededDfmReviewId} <> ${table.reopenedDfmReviewId}`,
    ),
    index('costing_eng_inv_sheet_ack_idx').on(table.costingSheetId, table.acknowledgedAt),
    index('costing_eng_inv_item_time_idx').on(table.rfqItemId, table.invalidatedAt),
  ],
);

export type CostingSheetRow = typeof costingSheets.$inferSelect;
export type NewCostingSheetRow = typeof costingSheets.$inferInsert;
export type CostingMaterialItemRow = typeof costingMaterialItems.$inferSelect;
export type CostingProcessOperationRow = typeof costingProcessOperations.$inferSelect;
export type CostingToolingAndChargeRow = typeof costingToolingAndCharges.$inferSelect;
export type CostingQuantityBreakRow = typeof costingQuantityBreaks.$inferSelect;
export type CostingEngineeringInvalidationRow =
  typeof costingEngineeringInvalidations.$inferSelect;
