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
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { documents } from './documents.schema.js';
import { inventoryLots } from './inventory.schema.js';
import { parts } from './itemMaster.schema.js';
import { machines } from './machines.schema.js';
import { organizations } from './organization.schema.js';
import { salesOrderHeaders } from './salesOrders.schema.js';
import { shiftDefinitions } from './shifts.schema.js';
import { employeeProfiles, users } from './users.schema.js';
import { vendors } from './vendors.schema.js';

export const qcCheckpointTypeEnum = pgEnum('qc_checkpoint_type', [
  'INCOMING_RAW_MATERIAL',
  'CASTING_RECEIPT',
  'PLATED_PART_RECEIPT',
  'FIRST_PIECE',
  'IN_PROCESS_PHASE',
  'SUBCONTRACT_RETURN',
  'POLISHING_COMPLETION',
  'FINISHING_COMPLETION',
  'FINAL_CMM',
]);

export const qcWorkOrderStatusEnum = pgEnum('qc_work_order_status', [
  'PLANNED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
]);

export const qcPhaseStatusEnum = pgEnum('qc_phase_status', [
  'LOCKED',
  'RELEASED_TO_PRODUCTION',
  'IN_PROGRESS',
  'AWAITING_QC',
  'PARTIALLY_RELEASED',
  'REWORK_IN_PROGRESS',
  'QC_PASSED',
  'QC_FAILED',
]);

export const qcStageStatusEnum = pgEnum('qc_stage_status', [
  'PENDING',
  'IN_PROGRESS',
  'COMPLETED',
]);

export const qcHandoverStatusEnum = pgEnum('qc_handover_status', [
  'PENDING_QC',
  'IN_INSPECTION',
  'PASSED',
  'PARTIALLY_ACCEPTED',
  'REWORK_REQUIRED',
  'FAILED',
]);

export const qcCharacteristicDataTypeEnum = pgEnum('qc_characteristic_data_type', [
  'NUMERIC',
  'PASS_FAIL',
]);

export const qcCharacteristicCriticalityEnum = pgEnum('qc_characteristic_criticality', [
  'CRITICAL',
  'MAJOR',
  'MINOR',
]);

export const qcEquipmentCategoryEnum = pgEnum('qc_equipment_category', [
  'BRIDGE_CMM',
  'FARO_ARM',
  'AIR_GAUGE',
  'BORE_GAUGE',
  'MICROMETER',
  'OTHER',
]);

export const qcEquipmentStatusEnum = pgEnum('qc_equipment_status', [
  'ACTIVE',
  'CALIBRATION_DUE',
  'OVERDUE',
  'OUT_OF_TOLERANCE',
  'INACTIVE',
]);

export const qcCalibrationResultEnum = pgEnum('qc_calibration_result', [
  'PASS',
  'FAIL',
  'LIMITED',
]);

export const qcCalibrationImpactStatusEnum = pgEnum('qc_calibration_impact_status', [
  'PENDING_REVIEW',
  'CONTAINED',
  'CLEARED',
  'REINSPECTED',
]);

export const qcInspectionTypeEnum = pgEnum('qc_inspection_type', [
  'PHASE_GATE',
  'INCOMING_RAW_MATERIAL',
  'CASTING_RECEIPT',
  'PLATED_PART_RECEIPT',
  'FIRST_PIECE',
  'SUBCONTRACT_RETURN',
  'POLISHING_COMPLETION',
  'FINISHING_COMPLETION',
  'FINAL_CMM',
  'REINSPECTION',
]);

export const qcInspectionStatusEnum = pgEnum('qc_inspection_status', [
  'PENDING',
  'IN_PROGRESS',
  'SUBMITTED',
  'PASSED',
  'FAILED',
  'PARTIALLY_ACCEPTED',
  'REWORK_REQUIRED',
  'REINSPECTION_PENDING',
  'CLOSED',
]);

export const qcAutoEvaluationEnum = pgEnum('qc_auto_evaluation', [
  'INCOMPLETE',
  'PASS',
  'FAIL',
]);

export const qcDispositionDecisionEnum = pgEnum('qc_disposition_decision', [
  'PASS',
  'FAIL',
  'PARTIAL_ACCEPT',
  'REWORK',
  'SCRAP',
]);

export const qcReworkStatusEnum = pgEnum('qc_rework_status', [
  'OPEN',
  'IN_PROGRESS',
  'COMPLETED_AWAITING_REINSPECTION',
  'REINSPECTED',
  'CLOSED',
]);

export const qcRejectionSourceEnum = pgEnum('qc_rejection_source', [
  'RAW_MATERIAL',
  'CASTING',
  'PLATING',
  'SUBCONTRACT_RETURN',
  'IN_PROCESS',
  'FINAL',
]);

export const qcRejectionDispositionEnum = pgEnum('qc_rejection_disposition', [
  'SCRAP',
  'RETURN_TO_VENDOR',
  'REWORK_SCRAP',
]);

export const qcNcrSeverityEnum = pgEnum('qc_ncr_severity', [
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL',
]);

export const qcNcrStatusEnum = pgEnum('qc_ncr_status', [
  'OPEN',
  'CONTAINED',
  'ROOT_CAUSE_ANALYSIS',
  'CAPA_IN_PROGRESS',
  'PENDING_VERIFICATION',
  'CLOSED',
]);

export const qcFishboneCategoryEnum = pgEnum('qc_fishbone_category', [
  'MAN',
  'MACHINE',
  'METHOD',
  'MATERIAL',
  'MEASUREMENT',
  'ENVIRONMENT',
]);

export const qcCapaTypeEnum = pgEnum('qc_capa_type', [
  'CORRECTIVE',
  'PREVENTIVE',
]);

export const qcCapaStatusEnum = pgEnum('qc_capa_status', [
  'OPEN',
  'IN_PROGRESS',
  'PENDING_VERIFICATION',
  'VERIFIED_EFFECTIVE',
  'INEFFECTIVE',
  'CLOSED',
]);

export const qcCertificateStatusEnum = pgEnum('qc_certificate_status', [
  'ISSUED',
  'SUPERSEDED',
  'REVOKED',
]);

export const qcFinishedGoodsStatusEnum = pgEnum('qc_finished_goods_status', [
  'ELIGIBLE',
  'HOLD',
  'DISPATCHED',
]);

export interface QualityCharacteristicSnapshot {
  sequenceNumber: number;
  characteristicName: string;
  specificationText: string | null;
  dataType: 'NUMERIC' | 'PASS_FAIL';
  criticality: 'CRITICAL' | 'MAJOR' | 'MINOR';
  nominalValue: string | null;
  lowerLimit: string | null;
  upperLimit: string | null;
  uom: string | null;
  requiredSampleCount: number;
  measurementMethod: string | null;
}

/**
 * Versioned Quality Inspection Plans defining measurable characteristics and customer tolerances.
 */
export const qualityInspectionPlans = pgTable(
  'quality_inspection_plans',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    planCode: varchar('plan_code', { length: 64 }).notNull(),
    revisionNumber: integer('revision_number').default(1).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    checkpointType: qcCheckpointTypeEnum('checkpoint_type').notNull(),
    partId: uuid('part_id').references(() => parts.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    description: text('description'),
    isActive: boolean('is_active').default(true).notNull(),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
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
    uniqueIndex('quality_plans_org_code_rev_uq').on(
      table.organizationId,
      sql`lower(${table.planCode})`,
      table.revisionNumber,
    ),
    uniqueIndex('quality_plans_org_code_active_uq')
      .on(table.organizationId, sql`lower(${table.planCode})`)
      .where(sql`${table.isActive} = true`),
    check('quality_plans_code_upper_chk', sql`${table.planCode} = upper(btrim(${table.planCode}))`),
    check('quality_plans_code_nonempty_chk', sql`length(btrim(${table.planCode})) >= 2`),
    check('quality_plans_rev_pos_chk', sql`${table.revisionNumber} >= 1`),
    index('quality_plans_org_checkpoint_idx').on(table.organizationId, table.checkpointType, table.isActive),
  ],
);

/**
 * Ordered characteristics within a versioned inspection plan.
 */
export const qualityInspectionPlanCharacteristics = pgTable(
  'quality_inspection_plan_characteristics',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    planId: uuid('plan_id')
      .notNull()
      .references(() => qualityInspectionPlans.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    sequenceNumber: integer('sequence_number').notNull(),
    characteristicName: varchar('characteristic_name', { length: 160 }).notNull(),
    specificationText: varchar('specification_text', { length: 240 }),
    dataType: qcCharacteristicDataTypeEnum('data_type').notNull(),
    criticality: qcCharacteristicCriticalityEnum('criticality').default('MAJOR').notNull(),
    nominalValue: numeric('nominal_value', { precision: 14, scale: 4 }),
    lowerLimit: numeric('lower_limit', { precision: 14, scale: 4 }),
    upperLimit: numeric('upper_limit', { precision: 14, scale: 4 }),
    uom: varchar('uom', { length: 32 }),
    requiredSampleCount: integer('required_sample_count').default(1).notNull(),
    measurementMethod: varchar('measurement_method', { length: 120 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('quality_plan_chars_plan_seq_uq').on(table.planId, table.sequenceNumber),
    check('quality_plan_chars_seq_pos_chk', sql`${table.sequenceNumber} >= 1`),
    check('quality_plan_chars_sample_pos_chk', sql`${table.requiredSampleCount} >= 1`),
    check(
      'quality_plan_chars_numeric_limits_chk',
      sql`${table.dataType} <> 'NUMERIC' OR (${table.lowerLimit} IS NOT NULL AND ${table.upperLimit} IS NOT NULL AND ${table.lowerLimit} <= ${table.upperLimit})`,
    ),
    check(
      'quality_plan_chars_nominal_bounds_chk',
      sql`${table.nominalValue} IS NULL OR ${table.lowerLimit} IS NULL OR ${table.upperLimit} IS NULL OR (${table.lowerLimit} <= ${table.nominalValue} AND ${table.nominalValue} <= ${table.upperLimit})`,
    ),
  ],
);

/**
 * Controlled Quality Gates binding checkpoints to inspection plans and enforcement flags.
 */
export const qualityGates = pgTable(
  'quality_gates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    gateCode: varchar('gate_code', { length: 64 }).notNull(),
    revisionNumber: integer('revision_number').default(1).notNull(),
    gateName: varchar('gate_name', { length: 200 }).notNull(),
    checkpointType: qcCheckpointTypeEnum('checkpoint_type').notNull(),
    inspectionPlanId: uuid('inspection_plan_id')
      .notNull()
      .references(() => qualityInspectionPlans.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    blocksNextPhase: boolean('blocks_next_phase').default(true).notNull(),
    requiresCalibrationCheck: boolean('requires_calibration_check').default(true).notNull(),
    requiresCocOnPass: boolean('requires_coc_on_pass').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    description: text('description'),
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
    uniqueIndex('quality_gates_org_code_rev_uq').on(
      table.organizationId,
      sql`lower(${table.gateCode})`,
      table.revisionNumber,
    ),
    uniqueIndex('quality_gates_org_code_active_uq')
      .on(table.organizationId, sql`lower(${table.gateCode})`)
      .where(sql`${table.isActive} = true`),
    check('quality_gates_code_upper_chk', sql`${table.gateCode} = upper(btrim(${table.gateCode}))`),
    check('quality_gates_rev_pos_chk', sql`${table.revisionNumber} >= 1`),
    index('quality_gates_org_checkpoint_idx').on(table.organizationId, table.checkpointType, table.isActive),
  ],
);

/**
 * Calibrated Measuring & Metrology Equipment Register (Bridge CMM, FARO Arm, Air/Bore Gauges, Micrometers).
 */
export const qualityMeasuringEquipment = pgTable(
  'quality_measuring_equipment',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    equipmentCode: varchar('equipment_code', { length: 64 }).notNull(),
    equipmentName: varchar('equipment_name', { length: 200 }).notNull(),
    category: qcEquipmentCategoryEnum('category').notNull(),
    serialNumber: varchar('serial_number', { length: 120 }),
    manufacturer: varchar('manufacturer', { length: 120 }),
    modelNumber: varchar('model_number', { length: 120 }),
    locationDescription: varchar('location_description', { length: 200 }),
    accuracySpecification: varchar('accuracy_specification', { length: 120 }),
    calibrationFrequencyDays: integer('calibration_frequency_days'),
    lastCalibrationDate: date('last_calibration_date'),
    nextDueDate: date('next_due_date'),
    calibrationAgency: varchar('calibration_agency', { length: 160 }),
    certificateNumber: varchar('certificate_number', { length: 120 }),
    status: qcEquipmentStatusEnum('status').default('ACTIVE').notNull(),
    statusReason: text('status_reason'),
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
    uniqueIndex('quality_equipment_org_code_uq').on(table.organizationId, sql`lower(${table.equipmentCode})`),
    check(
      'quality_equipment_code_upper_chk',
      sql`${table.equipmentCode} = upper(btrim(${table.equipmentCode}))`,
    ),
    check(
      'quality_equipment_freq_pos_chk',
      sql`${table.calibrationFrequencyDays} IS NULL OR ${table.calibrationFrequencyDays} >= 1`,
    ),
    check(
      'quality_equipment_due_after_last_chk',
      sql`${table.lastCalibrationDate} IS NULL OR ${table.nextDueDate} IS NULL OR ${table.nextDueDate} >= ${table.lastCalibrationDate}`,
    ),
    index('quality_equipment_org_status_idx').on(table.organizationId, table.status, table.nextDueDate),
  ],
);

/**
 * Append-only calibration history logs for measuring equipment.
 */
export const qualityCalibrationRecords = pgTable(
  'quality_calibration_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    equipmentId: uuid('equipment_id')
      .notNull()
      .references(() => qualityMeasuringEquipment.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    calibrationDate: date('calibration_date').notNull(),
    nextDueDate: date('next_due_date').notNull(),
    calibrationResult: qcCalibrationResultEnum('calibration_result').notNull(),
    certificateNumber: varchar('certificate_number', { length: 120 }).notNull(),
    performedByName: varchar('performed_by_name', { length: 160 }),
    agencyName: varchar('agency_name', { length: 160 }),
    asFoundDeviation: text('as_found_deviation'),
    asLeftDeviation: text('as_left_deviation'),
    documentId: uuid('document_id').references(() => documents.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    remarks: text('remarks'),
    recordedByUserId: uuid('recorded_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('quality_calib_due_after_date_chk', sql`${table.nextDueDate} >= ${table.calibrationDate}`),
    index('quality_calib_equipment_date_idx').on(table.equipmentId, table.calibrationDate),
  ],
);

/**
 * Production Work Order Bridge enabling phase-by-phase production progression and mandatory QC gates.
 */
export const qcProductionWorkOrders = pgTable(
  'qc_production_work_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    workOrderNumber: varchar('work_order_number', { length: 64 }).notNull(),
    sourceType: varchar('source_type', { length: 40 }).default('MANUFACTURING').notNull(),
    salesOrderId: uuid('sales_order_id').references(() => salesOrderHeaders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    partId: uuid('part_id').references(() => parts.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    vendorId: uuid('vendor_id').references(() => vendors.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    partNumberSnapshot: varchar('part_number_snapshot', { length: 120 }).notNull(),
    partDescriptionSnapshot: varchar('part_description_snapshot', { length: 255 }).notNull(),
    lotNumber: varchar('lot_number', { length: 80 }),
    uom: varchar('uom', { length: 30 }).default('NOS').notNull(),
    plannedQty: numeric('planned_qty', { precision: 14, scale: 3 }).notNull(),
    releasedGoodQty: numeric('released_good_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    scrapQty: numeric('scrap_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    reworkPendingQty: numeric('rework_pending_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    ownershipMode: varchar('ownership_mode', { length: 32 }).default('TRANSITIONAL_BRIDGE').notNull(),
    parentWorkOrderId: uuid('parent_work_order_id'),
    authoritativeWorkOrderId: uuid('authoritative_work_order_id'),
    authoritativeRoutingId: uuid('authoritative_routing_id'),
    status: qcWorkOrderStatusEnum('status').default('PLANNED').notNull(),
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
    unique('qc_work_orders_org_number_uq').on(table.organizationId, table.workOrderNumber),
    check('qc_work_orders_planned_pos_chk', sql`${table.plannedQty} > 0`),
    check('qc_work_orders_released_nonneg_chk', sql`${table.releasedGoodQty} >= 0`),
    check('qc_work_orders_scrap_nonneg_chk', sql`${table.scrapQty} >= 0`),
    check('qc_work_orders_rework_nonneg_chk', sql`${table.reworkPendingQty} >= 0`),
    check(
      'qc_work_orders_ownership_mode_chk',
      sql`${table.ownershipMode} IN ('TRANSITIONAL_BRIDGE', 'MODULE_11_AUTHORITATIVE')`,
    ),
    index('qc_work_orders_org_status_idx').on(table.organizationId, table.status, table.createdAt),
    index('qc_work_orders_parent_wo_idx').on(table.parentWorkOrderId),
    index('qc_work_orders_auth_routing_idx').on(table.authoritativeRoutingId),
  ],
);

/**
 * Numbered sequential manufacturing phases (10, 20, 30...) with strict QC gate release control.
 */
export const qcProductionPhases = pgTable(
  'qc_production_phases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => qcProductionWorkOrders.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    phaseNumber: integer('phase_number').notNull(),
    phaseCode: varchar('phase_code', { length: 64 }).notNull(),
    phaseName: varchar('phase_name', { length: 160 }).notNull(),
    machineId: uuid('machine_id').references(() => machines.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    qualityGateId: uuid('quality_gate_id').references(() => qualityGates.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    checkpointType: qcCheckpointTypeEnum('checkpoint_type').default('IN_PROCESS_PHASE').notNull(),
    inspectionPlanSnapshotJson: jsonb('inspection_plan_snapshot_json')
      .$type<{
        planId: string | null;
        planCode: string | null;
        revisionNumber: number | null;
        gateCode: string | null;
        gateRevision: number | null;
        requiresCalibrationCheck: boolean;
        requiresCocOnPass: boolean;
        characteristics: QualityCharacteristicSnapshot[];
      } | null>(),
    eligibleInputQty: numeric('eligible_input_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    completedGoodQty: numeric('completed_good_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    operatorRejectedQty: numeric('operator_rejected_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    qcReleasedQty: numeric('qc_released_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    qcHeldQty: numeric('qc_held_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    qcReworkQty: numeric('qc_rework_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    qcScrapQty: numeric('qc_scrap_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    authoritativeRoutingOperationId: uuid('authoritative_routing_operation_id'),
    authoritativeWoOperationId: uuid('authoritative_wo_operation_id'),
    status: qcPhaseStatusEnum('status').default('LOCKED').notNull(),
    isQcRequired: boolean('is_qc_required').default(true).notNull(),
    isFinalPhase: boolean('is_final_phase').default(false).notNull(),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    releasedAt: timestamp('released_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('qc_phases_wo_phase_number_uq').on(table.workOrderId, table.phaseNumber),
    check('qc_phases_number_min_chk', sql`${table.phaseNumber} >= 10`),
    check('qc_phases_eligible_nonneg_chk', sql`${table.eligibleInputQty} >= 0`),
    check('qc_phases_completed_nonneg_chk', sql`${table.completedGoodQty} >= 0`),
    check('qc_phases_qc_released_nonneg_chk', sql`${table.qcReleasedQty} >= 0`),
    check('qc_phases_qc_held_nonneg_chk', sql`${table.qcHeldQty} >= 0`),
    check('qc_phases_qc_rework_nonneg_chk', sql`${table.qcReworkQty} >= 0`),
    check('qc_phases_qc_scrap_nonneg_chk', sql`${table.qcScrapQty} >= 0`),
    check(
      'qc_phases_output_balance_chk',
      sql`(${table.completedGoodQty} + ${table.operatorRejectedQty}) <= ${table.eligibleInputQty}`,
    ),
    check(
      'qc_phases_qc_balance_chk',
      sql`(${table.qcReleasedQty} + ${table.qcHeldQty} + ${table.qcReworkQty} + ${table.qcScrapQty}) <= ${table.completedGoodQty}`,
    ),
    index('qc_phases_wo_status_idx').on(table.workOrderId, table.phaseNumber, table.status),
    index('qc_phases_auth_routing_op_idx').on(table.authoritativeRoutingOperationId),
  ],
);

/**
 * Sequential stages inside each production phase. Completing the final stage triggers QC handover & lock.
 */
export const qcProductionStageLogs = pgTable(
  'qc_production_stage_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => qcProductionWorkOrders.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    phaseId: uuid('phase_id')
      .notNull()
      .references(() => qcProductionPhases.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    stageOrder: integer('stage_order').notNull(),
    stageCode: varchar('stage_code', { length: 64 }).notNull(),
    stageName: varchar('stage_name', { length: 160 }).notNull(),
    isFinalStage: boolean('is_final_stage').default(false).notNull(),
    machineId: uuid('machine_id').references(() => machines.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    operatorUserId: uuid('operator_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    employeeId: uuid('employee_id').references(() => employeeProfiles.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    shiftId: uuid('shift_id').references(() => shiftDefinitions.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    shiftCodeSnapshot: varchar('shift_code_snapshot', { length: 40 }),
    shiftProductionDate: date('shift_production_date'),
    status: qcStageStatusEnum('status').default('PENDING').notNull(),
    inputQty: numeric('input_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    outputGoodQty: numeric('output_good_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    operatorScrapQty: numeric('operator_scrap_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('qc_stages_phase_order_uq').on(table.phaseId, table.stageOrder),
    check('qc_stages_order_pos_chk', sql`${table.stageOrder} >= 1`),
    check('qc_stages_input_nonneg_chk', sql`${table.inputQty} >= 0`),
    check('qc_stages_output_nonneg_chk', sql`${table.outputGoodQty} >= 0`),
    check('qc_stages_scrap_nonneg_chk', sql`${table.operatorScrapQty} >= 0`),
    index('qc_stages_phase_status_idx').on(table.phaseId, table.stageOrder, table.status),
  ],
);

/**
 * Mandatory Quality Control Handover created when a production phase finishes its final stage.
 */
export const qcPhaseHandovers = pgTable(
  'qc_phase_handovers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    handoverNumber: varchar('handover_number', { length: 64 }).notNull(),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => qcProductionWorkOrders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    phaseId: uuid('phase_id')
      .notNull()
      .references(() => qcProductionPhases.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    nextPhaseId: uuid('next_phase_id').references(() => qcProductionPhases.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    handoverQty: numeric('handover_qty', { precision: 14, scale: 3 }).notNull(),
    releasedQty: numeric('released_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    reworkQty: numeric('rework_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    rejectedQty: numeric('rejected_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    status: qcHandoverStatusEnum('status').default('PENDING_QC').notNull(),
    handedOverByUserId: uuid('handed_over_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    handedOverAt: timestamp('handed_over_at', { withTimezone: true }).defaultNow().notNull(),
    releasedByUserId: uuid('released_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    releasedAt: timestamp('released_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('qc_handovers_org_number_uq').on(table.organizationId, table.handoverNumber),
    unique('qc_handovers_phase_uq').on(table.phaseId),
    check('qc_handovers_qty_pos_chk', sql`${table.handoverQty} > 0`),
    check(
      'qc_handovers_balance_chk',
      sql`${table.releasedQty} >= 0 AND ${table.reworkQty} >= 0 AND ${table.rejectedQty} >= 0 AND (${table.releasedQty} + ${table.reworkQty} + ${table.rejectedQty}) <= ${table.handoverQty}`,
    ),
    index('qc_handovers_org_status_idx').on(table.organizationId, table.status, table.handedOverAt),
  ],
);

/**
 * Rework Orders isolating failed/reworkable production quantities prior to reinspection.
 */
export const qualityReworkOrders = pgTable(
  'quality_rework_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    reworkNumber: varchar('rework_number', { length: 64 }).notNull(),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => qcProductionWorkOrders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    phaseId: uuid('phase_id').references(() => qcProductionPhases.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    sourceInspectionId: uuid('source_inspection_id')
      .notNull()
      .references((): AnyPgColumn => qualityInspections.id, {
        onDelete: 'restrict',
        onUpdate: 'cascade',
      }),
    ncrId: uuid('ncr_id').references((): AnyPgColumn => qualityNcrs.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    reworkQty: numeric('rework_qty', { precision: 14, scale: 3 }).notNull(),
    completedReworkQty: numeric('completed_rework_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    scrapDuringReworkQty: numeric('scrap_during_rework_qty', { precision: 14, scale: 3 })
      .default('0')
      .notNull(),
    instructions: text('instructions').notNull(),
    status: qcReworkStatusEnum('status').default('OPEN').notNull(),
    assignedEmployeeId: uuid('assigned_employee_id').references(() => employeeProfiles.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    completedByUserId: uuid('completed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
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
    unique('quality_rework_org_number_uq').on(table.organizationId, table.reworkNumber),
    check('quality_rework_qty_pos_chk', sql`${table.reworkQty} > 0`),
    check(
      'quality_rework_completion_balance_chk',
      sql`${table.completedReworkQty} >= 0 AND ${table.scrapDuringReworkQty} >= 0 AND (${table.completedReworkQty} + ${table.scrapDuringReworkQty}) <= ${table.reworkQty}`,
    ),
    index('quality_rework_org_status_idx').on(table.organizationId, table.status, table.workOrderId),
  ],
);

/**
 * Central Quality Inspection entity governing phase gates, incoming receipts, CMM checks, and reinspections.
 */
export const qualityInspections = pgTable(
  'quality_inspections',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    inspectionNumber: varchar('inspection_number', { length: 64 }).notNull(),
    inspectionType: qcInspectionTypeEnum('inspection_type').notNull(),
    checkpointType: qcCheckpointTypeEnum('checkpoint_type').notNull(),
    status: qcInspectionStatusEnum('status').default('PENDING').notNull(),
    workOrderId: uuid('work_order_id').references(() => qcProductionWorkOrders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    phaseId: uuid('phase_id').references(() => qcProductionPhases.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    handoverId: uuid('handover_id').references(() => qcPhaseHandovers.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    parentInspectionId: uuid('parent_inspection_id').references(
      (): AnyPgColumn => qualityInspections.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    reworkOrderId: uuid('rework_order_id').references(() => qualityReworkOrders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    vendorId: uuid('vendor_id').references(() => vendors.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    partId: uuid('part_id').references(() => parts.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    machineId: uuid('machine_id').references(() => machines.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    qualityGateId: uuid('quality_gate_id').references(() => qualityGates.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    inspectionPlanId: uuid('inspection_plan_id').references(() => qualityInspectionPlans.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    planRevisionSnapshot: integer('plan_revision_snapshot'),
    characteristicsSnapshotJson: jsonb('characteristics_snapshot_json')
      .$type<QualityCharacteristicSnapshot[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    lotNumber: varchar('lot_number', { length: 80 }),
    heatNumber: varchar('heat_number', { length: 80 }),
    grnReference: varchar('grn_reference', { length: 80 }),
    inspectedQty: numeric('inspected_qty', { precision: 14, scale: 3 }).notNull(),
    acceptedQty: numeric('accepted_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    reworkQty: numeric('rework_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    rejectedQty: numeric('rejected_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    autoEvaluationResult: qcAutoEvaluationEnum('auto_evaluation_result')
      .default('INCOMPLETE')
      .notNull(),
    inspectorUserId: uuid('inspector_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    inspectorEmployeeId: uuid('inspector_employee_id').references(() => employeeProfiles.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    shiftId: uuid('shift_id').references(() => shiftDefinitions.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    shiftCodeSnapshot: varchar('shift_code_snapshot', { length: 40 }),
    shiftNameSnapshot: varchar('shift_name_snapshot', { length: 120 }),
    shiftProductionDate: date('shift_production_date'),
    submittedByUserId: uuid('submitted_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    remarks: text('remarks'),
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
    unique('quality_inspections_org_number_uq').on(table.organizationId, table.inspectionNumber),
    unique('quality_inspections_org_id_uq').on(table.organizationId, table.id),
    index('quality_inspections_rework_order_idx').on(table.reworkOrderId),
    check('quality_inspections_qty_pos_chk', sql`${table.inspectedQty} > 0`),
    check(
      'quality_inspections_balance_chk',
      sql`${table.acceptedQty} >= 0 AND ${table.reworkQty} >= 0 AND ${table.rejectedQty} >= 0 AND (${table.acceptedQty} + ${table.reworkQty} + ${table.rejectedQty}) <= ${table.inspectedQty}`,
    ),
    check(
      'quality_inspections_no_self_approval_chk',
      sql`${table.approvedByUserId} IS NULL OR (${table.approvedByUserId} <> ${table.inspectorUserId} AND (${table.submittedByUserId} IS NULL OR ${table.approvedByUserId} <> ${table.submittedByUserId}))`,
    ),
    check(
      'quality_inspections_finalized_meta_chk',
      sql`${table.status} NOT IN ('PASSED', 'FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED', 'CLOSED') OR ((${table.acceptedQty} + ${table.reworkQty} + ${table.rejectedQty}) = ${table.inspectedQty} AND ${table.submittedAt} IS NOT NULL AND ${table.approvedByUserId} IS NOT NULL AND ${table.approvedAt} IS NOT NULL)`,
    ),
    index('quality_inspections_org_status_idx').on(
      table.organizationId,
      table.status,
      table.checkpointType,
      table.createdAt,
    ),
    index('quality_inspections_wo_phase_idx').on(table.workOrderId, table.phaseId),
    index('quality_inspections_vendor_idx').on(table.vendorId),
  ],
);

/**
 * Sample-level inspection measurements bound to controlled tolerances and calibrated measuring equipment.
 */
export const qualityInspectionMeasurements = pgTable(
  'quality_inspection_measurements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    inspectionId: uuid('inspection_id')
      .notNull()
      .references(() => qualityInspections.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    characteristicSequence: integer('characteristic_sequence').notNull(),
    characteristicName: varchar('characteristic_name', { length: 160 }).notNull(),
    criticality: qcCharacteristicCriticalityEnum('criticality').notNull(),
    dataType: qcCharacteristicDataTypeEnum('data_type').notNull(),
    sampleIndex: integer('sample_index').notNull(),
    nominalValue: numeric('nominal_value', { precision: 14, scale: 4 }),
    lowerLimit: numeric('lower_limit', { precision: 14, scale: 4 }),
    upperLimit: numeric('upper_limit', { precision: 14, scale: 4 }),
    uom: varchar('uom', { length: 32 }),
    measuredNumericValue: numeric('measured_numeric_value', { precision: 14, scale: 4 }),
    measuredPass: boolean('measured_pass'),
    isWithinTolerance: boolean('is_within_tolerance').notNull(),
    equipmentId: uuid('equipment_id').references(() => qualityMeasuringEquipment.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    equipmentCodeSnapshot: varchar('equipment_code_snapshot', { length: 64 }),
    calibrationDueDateSnapshot: date('calibration_due_date_snapshot'),
    measuredByUserId: uuid('measured_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    measuredAt: timestamp('measured_at', { withTimezone: true }).defaultNow().notNull(),
    notes: text('notes'),
  },
  (table) => [
    unique('quality_measurements_insp_char_sample_uq').on(
      table.inspectionId,
      table.characteristicSequence,
      table.sampleIndex,
    ),
    check('quality_measurements_sample_pos_chk', sql`${table.sampleIndex} >= 1`),
    check(
      'quality_measurements_value_present_chk',
      sql`(${table.dataType} = 'NUMERIC' AND ${table.measuredNumericValue} IS NOT NULL) OR (${table.dataType} = 'PASS_FAIL' AND ${table.measuredPass} IS NOT NULL)`,
    ),
    index('quality_measurements_equipment_idx').on(table.equipmentId, table.measuredAt),
  ],
);

/**
 * Append-only Calibration Impact Trace created when an instrument fails calibration or becomes overdue.
 */
export const qualityCalibrationImpactReviews = pgTable(
  'quality_calibration_impact_reviews',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    equipmentId: uuid('equipment_id')
      .notNull()
      .references(() => qualityMeasuringEquipment.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    triggerCalibrationRecordId: uuid('trigger_calibration_record_id').references(
      () => qualityCalibrationRecords.id,
      { onDelete: 'set null', onUpdate: 'cascade' },
    ),
    inspectionId: uuid('inspection_id')
      .notNull()
      .references(() => qualityInspections.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    status: qcCalibrationImpactStatusEnum('status').default('PENDING_REVIEW').notNull(),
    impactSummary: text('impact_summary').notNull(),
    resolutionNotes: text('resolution_notes'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('quality_calib_impact_equip_status_idx').on(table.equipmentId, table.status),
    index('quality_calib_impact_inspection_idx').on(table.inspectionId),
  ],
);

/**
 * Non-Conformance Reports (NCR) with containment, Fishbone categorization, and closure enforcement.
 */
export const qualityNcrs = pgTable(
  'quality_ncrs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    ncrNumber: varchar('ncr_number', { length: 64 }).notNull(),
    title: varchar('title', { length: 240 }).notNull(),
    description: text('description').notNull(),
    severity: qcNcrSeverityEnum('severity').default('HIGH').notNull(),
    status: qcNcrStatusEnum('status').default('OPEN').notNull(),
    checkpointType: qcCheckpointTypeEnum('checkpoint_type').notNull(),
    workOrderId: uuid('work_order_id').references(() => qcProductionWorkOrders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    phaseId: uuid('phase_id').references(() => qcProductionPhases.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    inspectionId: uuid('inspection_id').references(() => qualityInspections.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    vendorId: uuid('vendor_id').references(() => vendors.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    partId: uuid('part_id').references(() => parts.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    affectedQty: numeric('affected_qty', { precision: 14, scale: 3 }).notNull(),
    containmentAction: text('containment_action'),
    containedByUserId: uuid('contained_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    containedAt: timestamp('contained_at', { withTimezone: true }),
    fishboneCategory: qcFishboneCategoryEnum('fishbone_category'),
    rootCauseSummary: text('root_cause_summary'),
    dispositionNotes: text('disposition_notes'),
    raisedByUserId: uuid('raised_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    raisedAt: timestamp('raised_at', { withTimezone: true }).defaultNow().notNull(),
    closedByUserId: uuid('closed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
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
    unique('quality_ncrs_org_number_uq').on(table.organizationId, table.ncrNumber),
    check('quality_ncrs_affected_pos_chk', sql`${table.affectedQty} > 0`),
    check(
      'quality_ncrs_closed_integrity_chk',
      sql`${table.status} <> 'CLOSED' OR (${table.containmentAction} IS NOT NULL AND char_length(btrim(${table.containmentAction})) >= 5 AND ${table.rootCauseSummary} IS NOT NULL AND char_length(btrim(${table.rootCauseSummary})) >= 5 AND ${table.fishboneCategory} IS NOT NULL AND ${table.closedByUserId} IS NOT NULL AND ${table.closedAt} IS NOT NULL)`,
    ),
    index('quality_ncrs_org_status_idx').on(table.organizationId, table.status, table.severity),
  ],
);

/**
 * Ordered 5-Why root-cause entries inside an NCR.
 */
export const qualityNcrFiveWhySteps = pgTable(
  'quality_ncr_5why_steps',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    ncrId: uuid('ncr_id')
      .notNull()
      .references(() => qualityNcrs.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    whyLevel: integer('why_level').notNull(),
    questionPrompt: text('question_prompt').notNull(),
    answerText: text('answer_text').notNull(),
    evidenceNotes: text('evidence_notes'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('quality_5why_ncr_level_uq').on(table.ncrId, table.whyLevel),
    check('quality_5why_level_range_chk', sql`${table.whyLevel} BETWEEN 1 AND 7`),
  ],
);

/**
 * Corrective and Preventive Actions (CAPA) linked to an NCR with effectiveness verification.
 */
export const qualityCapas = pgTable(
  'quality_capas',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    capaNumber: varchar('capa_number', { length: 64 }).notNull(),
    ncrId: uuid('ncr_id')
      .notNull()
      .references(() => qualityNcrs.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    capaType: qcCapaTypeEnum('capa_type').notNull(),
    title: varchar('title', { length: 240 }).notNull(),
    actionPlan: text('action_plan').notNull(),
    ownerEmployeeId: uuid('owner_employee_id').references(() => employeeProfiles.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    ownerUserId: uuid('owner_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    targetDate: date('target_date').notNull(),
    status: qcCapaStatusEnum('status').default('OPEN').notNull(),
    implementationNotes: text('implementation_notes'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    effectivenessResult: varchar('effectiveness_result', { length: 32 }),
    verificationNotes: text('verification_notes'),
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
    unique('quality_capas_org_number_uq').on(table.organizationId, table.capaNumber),
    check(
      'quality_capas_verified_integrity_chk',
      sql`${table.status} NOT IN ('VERIFIED_EFFECTIVE', 'CLOSED') OR (${table.verifiedByUserId} IS NOT NULL AND ${table.verifiedAt} IS NOT NULL AND ${table.effectivenessResult} = 'EFFECTIVE')`,
    ),
    index('quality_capas_org_ncr_status_idx').on(table.organizationId, table.ncrId, table.status),
  ],
);

/**
 * Append-only Inspection Dispositions tracking exact phase release / rework / scrap decisions.
 */
export const qualityInspectionDispositions = pgTable(
  'quality_inspection_dispositions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    inspectionId: uuid('inspection_id')
      .notNull()
      .references(() => qualityInspections.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    handoverId: uuid('handover_id').references(() => qcPhaseHandovers.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    decision: qcDispositionDecisionEnum('decision').notNull(),
    acceptedQty: numeric('accepted_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    reworkQty: numeric('rework_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    rejectedQty: numeric('rejected_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    releasedToNextPhaseId: uuid('released_to_next_phase_id').references(
      () => qcProductionPhases.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    releasedToFinishedGoods: boolean('released_to_finished_goods').default(false).notNull(),
    ncrId: uuid('ncr_id').references(() => qualityNcrs.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    remarks: text('remarks'),
    decidedByUserId: uuid('decided_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('quality_dispositions_inspection_uq').on(table.inspectionId),
    check(
      'quality_dispositions_total_pos_chk',
      sql`(${table.acceptedQty} + ${table.reworkQty} + ${table.rejectedQty}) > 0`,
    ),
  ],
);

/**
 * Rejection & Scrap Ledger feeding vendor quality scorecards and scrap cost/quantity reports.
 */
export const qualityRejections = pgTable(
  'quality_rejections',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    sourceType: qcRejectionSourceEnum('source_type').notNull(),
    workOrderId: uuid('work_order_id').references(() => qcProductionWorkOrders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    phaseId: uuid('phase_id').references(() => qcProductionPhases.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    inspectionId: uuid('inspection_id').references(() => qualityInspections.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    ncrId: uuid('ncr_id').references(() => qualityNcrs.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    vendorId: uuid('vendor_id').references(() => vendors.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    partId: uuid('part_id').references(() => parts.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rejectedQty: numeric('rejected_qty', { precision: 14, scale: 3 }).notNull(),
    uom: varchar('uom', { length: 30 }).default('NOS').notNull(),
    reasonCode: varchar('reason_code', { length: 64 }).notNull(),
    reasonDescription: text('reason_description').notNull(),
    disposition: qcRejectionDispositionEnum('disposition').default('SCRAP').notNull(),
    recordedByUserId: uuid('recorded_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('quality_rejections_org_id_uq').on(table.organizationId, table.id),
    check('quality_rejections_qty_pos_chk', sql`${table.rejectedQty} > 0`),
    index('quality_rejections_org_source_vendor_idx').on(
      table.organizationId,
      table.sourceType,
      table.vendorId,
      table.recordedAt,
    ),
  ],
);

export interface CocSummarySnapshot {
  workOrderNumber: string;
  partNumber: string;
  partDescription: string;
  customerName?: string | null;
  salesOrderNumber?: string | null;
  inspectionNumber: string;
  lotNumber?: string | null;
  certifiedQty: string;
  uom: string;
  measurementSummary: Array<{
    characteristicName: string;
    specificationText: string | null;
    lowerLimit: string | null;
    upperLimit: string | null;
    uom: string | null;
    measuredSummary: string;
    isWithinTolerance: boolean;
  }>;
  issuedByName: string;
  issuedAtIso: string;
}

/**
 * Controlled Certificates of Conformance issued strictly after final QC pass.
 */
export const qualityCertificates = pgTable(
  'quality_certificates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    certificateNumber: varchar('certificate_number', { length: 64 }).notNull(),
    revisionNumber: integer('revision_number').default(1).notNull(),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => qcProductionWorkOrders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    inspectionId: uuid('inspection_id')
      .notNull()
      .references(() => qualityInspections.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    partId: uuid('part_id').references(() => parts.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    salesOrderId: uuid('sales_order_id').references(() => salesOrderHeaders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    lotNumber: varchar('lot_number', { length: 80 }),
    certifiedQty: numeric('certified_qty', { precision: 14, scale: 3 }).notNull(),
    uom: varchar('uom', { length: 30 }).default('NOS').notNull(),
    status: qcCertificateStatusEnum('status').default('ISSUED').notNull(),
    summaryJson: jsonb('summary_json').$type<CocSummarySnapshot>().notNull(),
    documentId: uuid('document_id').references(() => documents.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    issuedByUserId: uuid('issued_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
    revokedReason: text('revoked_reason'),
    revokedByUserId: uuid('revoked_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('quality_certs_org_number_rev_uq').on(
      table.organizationId,
      table.certificateNumber,
      table.revisionNumber,
    ),
    uniqueIndex('quality_certs_inspection_active_uq')
      .on(table.inspectionId)
      .where(sql`${table.status} = 'ISSUED'`),
    check('quality_certs_qty_pos_chk', sql`${table.certifiedQty} > 0`),
    check('quality_certs_rev_pos_chk', sql`${table.revisionNumber} >= 1`),
    index('quality_certs_org_wo_idx').on(table.organizationId, table.workOrderId, table.status),
  ],
);

/**
 * Finished Goods & Dispatch Eligibility Gate ledger tying release strictly to passed Final QC & COC.
 */
export const qcFinishedGoodsEligibility = pgTable(
  'qc_finished_goods_eligibility',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => qcProductionWorkOrders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    finalInspectionId: uuid('final_inspection_id')
      .notNull()
      .references(() => qualityInspections.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    certificateId: uuid('certificate_id').references(() => qualityCertificates.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    inventoryLotId: uuid('inventory_lot_id'),
    eligibleQty: numeric('eligible_qty', { precision: 14, scale: 3 }).notNull(),
    dispatchedQty: numeric('dispatched_qty', { precision: 14, scale: 3 }).default('0').notNull(),
    status: qcFinishedGoodsStatusEnum('status').default('ELIGIBLE').notNull(),
    verifiedByUserId: uuid('verified_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    verifiedAt: timestamp('verified_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('qc_fg_elig_wo_insp_uq').on(table.workOrderId, table.finalInspectionId),
    unique('qc_fg_elig_org_id_uq').on(table.organizationId, table.id),
    foreignKey({
      name: 'qc_fg_elig_org_lot_fk',
      columns: [table.organizationId, table.inventoryLotId],
      foreignColumns: [inventoryLots.organizationId, inventoryLots.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    index('qc_fg_elig_org_lot_idx').on(table.organizationId, table.inventoryLotId),
    check('qc_fg_elig_qty_nonneg_chk', sql`${table.eligibleQty} >= 0 AND ${table.dispatchedQty} >= 0 AND ${table.dispatchedQty} <= ${table.eligibleQty}`),
    check('qc_fg_elig_dispatch_le_elig_chk', sql`${table.dispatchedQty} <= ${table.eligibleQty}`),
    index('qc_fg_elig_org_wo_status_idx').on(table.organizationId, table.workOrderId, table.status),
  ],
);

/**
 * Append-only Held Quantity Resolution Ledger tracking authorized release of qcHeldQty to future operations or scrap.
 */
export const qcHeldQtyResolutions = pgTable(
  'qc_held_qty_resolutions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    resolutionNumber: varchar('resolution_number', { length: 64 }).notNull(),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => qcProductionWorkOrders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    sourcePhaseId: uuid('source_phase_id')
      .notNull()
      .references(() => qcProductionPhases.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    resolutionType: varchar('resolution_type', { length: 40 }).notNull(),
    resolvedQty: numeric('resolved_qty', { precision: 14, scale: 3 }).notNull(),
    targetPhaseId: uuid('target_phase_id').references(() => qcProductionPhases.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    followUpWorkOrderId: uuid('follow_up_work_order_id').references(() => qcProductionWorkOrders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rejectionId: uuid('rejection_id').references(() => qualityRejections.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    reason: text('reason').notNull(),
    resolvedByUserId: uuid('resolved_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('qc_held_res_org_number_uq').on(table.organizationId, table.resolutionNumber),
    uniqueIndex('qc_held_res_followup_wo_uq')
      .on(table.followUpWorkOrderId)
      .where(sql`${table.followUpWorkOrderId} IS NOT NULL`),
    check('qc_held_res_qty_pos_chk', sql`${table.resolvedQty} > 0`),
    check(
      'qc_held_res_type_chk',
      sql`${table.resolutionType} IN ('RELEASE_TO_NEXT_PHASE', 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER', 'SCRAP_HELD_QTY')`,
    ),
    check(
      'qc_held_res_target_chk',
      sql`${table.resolutionType} <> 'RELEASE_TO_NEXT_PHASE' OR (${table.targetPhaseId} IS NOT NULL AND ${table.followUpWorkOrderId} IS NULL)`,
    ),
    check(
      'qc_held_res_followup_chk',
      sql`${table.resolutionType} <> 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER' OR (${table.followUpWorkOrderId} IS NOT NULL AND ${table.targetPhaseId} IS NULL)`,
    ),
    check(
      'qc_held_res_scrap_chk',
      sql`${table.resolutionType} <> 'SCRAP_HELD_QTY' OR (${table.rejectionId} IS NOT NULL AND ${table.targetPhaseId} IS NULL AND ${table.followUpWorkOrderId} IS NULL)`,
    ),
    index('qc_held_res_phase_idx').on(table.sourcePhaseId, table.resolvedAt),
  ],
);
