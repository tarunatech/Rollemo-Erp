import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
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
import { bomRevisions } from './bom.schema.js';
import { documents } from './documents.schema.js';
import {
  workOrderOperationStatusEnum,
  workOrderPriorityEnum,
  workOrderSourceTypeEnum,
  workOrderStatusEnum,
} from './enums.js';
import { parts } from './itemMaster.schema.js';
import { machineCategories, machines } from './machines.schema.js';
import { organizations } from './organization.schema.js';
import {
  qcProductionPhases,
  qcProductionStageLogs,
  qcProductionWorkOrders,
  qualityGates,
  qualityInspectionPlans,
} from './quality.schema.js';
import {
  routingHeaders,
  routingOperations,
  routingProductionSnapshots,
  routingRevisions,
} from './routing.schema.js';
import { salesOrderHeaders, salesOrderItems } from './salesOrders.schema.js';
import { shiftDefinitions } from './shifts.schema.js';
import { employeeProfiles, users } from './users.schema.js';

export interface FrozenWoSkillSnapshotItem {
  skillId: string;
  skillCode: string;
  skillName: string;
  minimumLevelId: string | null;
  minimumLevelRank: number | null;
  isMandatory: boolean;
}

/**
 * Authoritative Module 11 Production Work Order master record.
 * Owns work order lifecycle, commercial/engineering linkage, frozen routing metadata,
 * and summary production/QC outcome quantities.
 */
export const productionWorkOrders = pgTable(
  'production_work_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    workOrderNumber: varchar('work_order_number', { length: 64 }).notNull(),
    sourceType: workOrderSourceTypeEnum('source_type').default('SALES_ORDER').notNull(),
    salesOrderId: uuid('sales_order_id').references(() => salesOrderHeaders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    salesOrderItemId: uuid('sales_order_item_id').references(() => salesOrderItems.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    partId: uuid('part_id')
      .notNull()
      .references(() => parts.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    bomRevisionId: uuid('bom_revision_id').references(() => bomRevisions.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    routingId: uuid('routing_id')
      .notNull()
      .references(() => routingHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    routingRevisionId: uuid('routing_revision_id')
      .notNull()
      .references(() => routingRevisions.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    routingCodeSnapshot: varchar('routing_code_snapshot', { length: 64 }).notNull(),
    routingRevisionNumberSnapshot: integer('routing_revision_number_snapshot').notNull(),
    partNumberSnapshot: varchar('part_number_snapshot', { length: 120 }).notNull(),
    partNameSnapshot: varchar('part_name_snapshot', { length: 240 }).notNull(),
    salesOrderNumberSnapshot: varchar('sales_order_number_snapshot', { length: 64 }),
    customerNameSnapshot: varchar('customer_name_snapshot', { length: 200 }),
    uom: varchar('uom', { length: 30 }).default('NOS').notNull(),
    plannedQty: numeric('planned_qty', { precision: 14, scale: 3 }).notNull(),
    releasedQty: numeric('released_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    completedGoodQty: numeric('completed_good_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    reworkQty: numeric('rework_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    scrapQty: numeric('scrap_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    priority: workOrderPriorityEnum('priority').default('NORMAL').notNull(),
    status: workOrderStatusEnum('status').default('DRAFT').notNull(),
    lotNumber: varchar('lot_number', { length: 80 }),
    plannedStartDate: date('planned_start_date'),
    plannedDueDate: date('planned_due_date'),
    releasedAt: timestamp('released_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    holdReason: text('hold_reason'),
    cancelReason: text('cancel_reason'),
    notes: text('notes'),
    qcWorkOrderId: uuid('qc_work_order_id').references(() => qcProductionWorkOrders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    routingSnapshotId: uuid('routing_snapshot_id').references(
      () => routingProductionSnapshots.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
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
    unique('prod_wo_org_number_uq').on(table.organizationId, table.workOrderNumber),
    unique('prod_wo_org_id_uq').on(table.organizationId, table.id),
    uniqueIndex('prod_wo_qc_wo_uq')
      .on(table.qcWorkOrderId)
      .where(sql`${table.qcWorkOrderId} IS NOT NULL`),
    check('prod_wo_planned_pos_chk', sql`${table.plannedQty} > 0`),
    check(
      'prod_wo_released_range_chk',
      sql`${table.releasedQty} >= 0 AND ${table.releasedQty} <= ${table.plannedQty}`,
    ),
    check('prod_wo_completed_nonneg_chk', sql`${table.completedGoodQty} >= 0`),
    check('prod_wo_rework_nonneg_chk', sql`${table.reworkQty} >= 0`),
    check('prod_wo_scrap_nonneg_chk', sql`${table.scrapQty} >= 0`),
    check(
      'prod_wo_cancel_reason_chk',
      sql`${table.status} <> 'CANCELLED' OR (${table.cancelReason} IS NOT NULL AND length(btrim(${table.cancelReason})) >= 5)`,
    ),
    check(
      'prod_wo_hold_reason_chk',
      sql`${table.status} <> 'ON_HOLD' OR (${table.holdReason} IS NOT NULL AND length(btrim(${table.holdReason})) >= 5)`,
    ),
    index('prod_wo_org_status_idx').on(table.organizationId, table.status, table.createdAt),
    index('prod_wo_org_part_idx').on(table.organizationId, table.partId, table.status),
    index('prod_wo_org_so_idx').on(table.organizationId, table.salesOrderId),
  ],
);

/**
 * Frozen operation-by-operation execution schedule for an authoritative Production Work Order.
 * Paired 1:1 with Module 18 qc_production_phases and enforces mandatory per-phase QC gates.
 */
export const workOrderOperations = pgTable(
  'work_order_operations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => productionWorkOrders.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    routingOperationId: uuid('routing_operation_id').references(() => routingOperations.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    qcPhaseId: uuid('qc_phase_id').references(() => qcProductionPhases.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    operationSequence: integer('operation_sequence').notNull(),
    phaseNumber: integer('phase_number').notNull(),
    operationCode: varchar('operation_code', { length: 64 }).notNull(),
    operationName: varchar('operation_name', { length: 160 }).notNull(),
    workInstructions: text('work_instructions'),
    machineCategoryId: uuid('machine_category_id').references(() => machineCategories.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    assignedMachineId: uuid('assigned_machine_id').references(() => machines.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    assignedEmployeeId: uuid('assigned_employee_id').references(() => employeeProfiles.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    setupTimeSnapshot: numeric('setup_time_snapshot', { precision: 10, scale: 2 }),
    cycleTimeSnapshot: numeric('cycle_time_snapshot', { precision: 10, scale: 4 }),
    timeUnitSnapshot: varchar('time_unit_snapshot', { length: 20 }).default('MINUTES').notNull(),
    expectedOutputBasisSnapshot: varchar('expected_output_basis_snapshot', { length: 30 })
      .default('PER_PIECE')
      .notNull(),
    expectedOutputQtySnapshot: numeric('expected_output_qty_snapshot', { precision: 14, scale: 3 }),
    inputOutputRatioSnapshot: numeric('input_output_ratio_snapshot', { precision: 10, scale: 4 }),
    eligibleMachineIdsSnapshotJson: jsonb('eligible_machine_ids_snapshot_json')
      .$type<string[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    requiredSkillsSnapshotJson: jsonb('required_skills_snapshot_json')
      .$type<FrozenWoSkillSnapshotItem[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    checkpointType: varchar('checkpoint_type', { length: 40 })
      .default('IN_PROCESS_PHASE')
      .notNull(),
    qualityGateId: uuid('quality_gate_id').references(() => qualityGates.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    inspectionPlanId: uuid('inspection_plan_id').references(() => qualityInspectionPlans.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    isQcRequired: boolean('is_qc_required').default(true).notNull(),
    isFinalOperation: boolean('is_final_operation').default(false).notNull(),
    status: workOrderOperationStatusEnum('status').default('LOCKED').notNull(),
    eligibleInputQty: numeric('eligible_input_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    startedQty: numeric('started_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    actualGoodQty: numeric('actual_good_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    actualScrapQty: numeric('actual_scrap_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    qcAcceptedQty: numeric('qc_accepted_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    qcReworkQty: numeric('qc_rework_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    qcRejectedQty: numeric('qc_rejected_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    qcHeldQty: numeric('qc_held_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    actualSetupMinutes: integer('actual_setup_minutes').default(0).notNull(),
    actualRunMinutes: integer('actual_run_minutes').default(0).notNull(),
    actualDowntimeMinutes: integer('actual_downtime_minutes').default(0).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    pausedAt: timestamp('paused_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('wo_ops_wo_seq_uq').on(table.workOrderId, table.operationSequence),
    unique('wo_ops_wo_phase_uq').on(table.workOrderId, table.phaseNumber),
    uniqueIndex('wo_ops_qc_phase_uq')
      .on(table.qcPhaseId)
      .where(sql`${table.qcPhaseId} IS NOT NULL`),
    check('wo_ops_mandatory_qc_chk', sql`${table.isQcRequired} = true`),
    check('wo_ops_seq_pos_chk', sql`${table.operationSequence} >= 1`),
    check('wo_ops_phase_min_chk', sql`${table.phaseNumber} >= 10`),
    check('wo_ops_eligible_nonneg_chk', sql`${table.eligibleInputQty} >= 0`),
    check('wo_ops_started_nonneg_chk', sql`${table.startedQty} >= 0`),
    check('wo_ops_good_nonneg_chk', sql`${table.actualGoodQty} >= 0`),
    check('wo_ops_scrap_nonneg_chk', sql`${table.actualScrapQty} >= 0`),
    check(
      'wo_ops_output_balance_chk',
      sql`(${table.actualGoodQty} + ${table.actualScrapQty}) <= ${table.eligibleInputQty}`,
    ),
    check(
      'wo_ops_qc_nonneg_chk',
      sql`${table.qcAcceptedQty} >= 0 AND ${table.qcReworkQty} >= 0 AND ${table.qcRejectedQty} >= 0 AND ${table.qcHeldQty} >= 0`,
    ),
    check(
      'wo_ops_qc_balance_chk',
      sql`(${table.qcAcceptedQty} + ${table.qcReworkQty} + ${table.qcRejectedQty} + ${table.qcHeldQty}) <= ${table.actualGoodQty}`,
    ),
    check('wo_ops_setup_nonneg_chk', sql`${table.actualSetupMinutes} >= 0`),
    check('wo_ops_run_nonneg_chk', sql`${table.actualRunMinutes} >= 0`),
    check('wo_ops_downtime_nonneg_chk', sql`${table.actualDowntimeMinutes} >= 0`),
    index('wo_ops_wo_status_idx').on(table.workOrderId, table.operationSequence, table.status),
  ],
);

/**
 * Append-only immutable shop-floor production & EOD outcome entries per work-order operation.
 */
export const workOrderProductionEntries = pgTable(
  'work_order_production_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => productionWorkOrders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    operationId: uuid('operation_id')
      .notNull()
      .references(() => workOrderOperations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    entryNumber: varchar('entry_number', { length: 64 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    operatorUserId: uuid('operator_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    employeeId: uuid('employee_id').references(() => employeeProfiles.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    machineId: uuid('machine_id').references(() => machines.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    shiftId: uuid('shift_id').references(() => shiftDefinitions.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    shiftCodeSnapshot: varchar('shift_code_snapshot', { length: 40 }),
    shiftNameSnapshot: varchar('shift_name_snapshot', { length: 120 }),
    productionDate: date('production_date').notNull(),
    goodQty: numeric('good_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    scrapQty: numeric('scrap_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    reworkQty: numeric('rework_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    setupMinutes: integer('setup_minutes').default(0).notNull(),
    runMinutes: integer('run_minutes').default(0).notNull(),
    downtimeMinutes: integer('downtime_minutes').default(0).notNull(),
    downtimeReason: varchar('downtime_reason', { length: 240 }),
    scrapReason: varchar('scrap_reason', { length: 240 }),
    notes: text('notes'),
    qcStageLogId: uuid('qc_stage_log_id').references(() => qcProductionStageLogs.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('wo_entries_org_number_uq').on(table.organizationId, table.entryNumber),
    uniqueIndex('wo_entries_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    check(
      'wo_entries_qty_pos_chk',
      sql`${table.goodQty} >= 0 AND ${table.scrapQty} >= 0 AND ${table.reworkQty} >= 0 AND (${table.goodQty} + ${table.scrapQty}) > 0`,
    ),
    check(
      'wo_entries_minutes_nonneg_chk',
      sql`${table.setupMinutes} >= 0 AND ${table.runMinutes} >= 0 AND ${table.downtimeMinutes} >= 0`,
    ),
    index('wo_entries_wo_op_date_idx').on(
      table.workOrderId,
      table.operationId,
      table.productionDate,
      table.recordedAt,
    ),
    index('wo_entries_org_date_idx').on(table.organizationId, table.productionDate, table.recordedAt),
  ],
);

/**
 * Append-only immutable status & lifecycle transition log for Work Orders and Operations.
 */
export const workOrderStatusHistory = pgTable(
  'work_order_status_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => productionWorkOrders.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    operationId: uuid('operation_id').references(() => workOrderOperations.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade',
    }),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    fromStatus: varchar('from_status', { length: 40 }),
    toStatus: varchar('to_status', { length: 40 }).notNull(),
    reason: text('reason'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>(),
    changedByUserId: uuid('changed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    changedAt: timestamp('changed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('wo_history_wo_changed_idx').on(table.workOrderId, table.changedAt),
  ],
);

/**
 * Links private uploaded work instructions, traveler packets, or evidence to work orders/operations.
 */
export const workOrderDocuments = pgTable(
  'work_order_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => productionWorkOrders.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    operationId: uuid('operation_id').references(() => workOrderOperations.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade',
    }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    documentCategory: varchar('document_category', { length: 80 })
      .default('WORK_INSTRUCTION')
      .notNull(),
    notes: text('notes'),
    attachedByUserId: uuid('attached_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    attachedAt: timestamp('attached_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('wo_docs_wo_doc_uq').on(table.workOrderId, table.documentId),
    index('wo_docs_wo_op_idx').on(table.workOrderId, table.operationId),
  ],
);
