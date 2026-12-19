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
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { bomHeaders, bomRevisions } from './bom.schema.js';
import { documents } from './documents.schema.js';
import { engineeringDrawingRevisions } from './engineering.schema.js';
import {
  routingExpectedOutputBasisEnum,
  routingRevisionStatusEnum,
  routingTimeUnitEnum,
} from './enums.js';
import { parts } from './itemMaster.schema.js';
import { machineCategories, machines } from './machines.schema.js';
import { organizations } from './organization.schema.js';
import { qcProductionWorkOrders, qualityGates, qualityInspectionPlans } from './quality.schema.js';
import { qcCheckpointTypeEnum } from './quality.schema.js';
import { skillDefinitions, skillProficiencyLevels } from './skills.schema.js';
import { users } from './users.schema.js';

export interface FrozenRoutingOperationSnapshotItem {
  routingOperationId: string;
  operationSequence: number;
  operationCode: string;
  operationName: string;
  workInstructions: string | null;
  machineCategoryId: string | null;
  machineCategoryCode: string | null;
  machineCategoryName: string | null;
  eligibleMachineIds: string[];
  eligibleMachineCodes: string[];
  setupTime: string | null;
  cycleTime: string | null;
  timeUnit: 'SECONDS' | 'MINUTES' | 'HOURS';
  expectedOutputBasis: 'PER_PIECE' | 'PER_CYCLE' | 'PER_BATCH';
  expectedOutputQty: string;
  inputOutputRatio: string;
  dependsOnOperationSequence: number | null;
  isQcRequired: boolean;
  checkpointType: string;
  qualityGateId: string | null;
  inspectionPlanId: string | null;
  requiredSkills: Array<{
    skillId: string;
    skillCode: string;
    skillName: string;
    minimumLevelId: string | null;
    isMandatory: boolean;
  }>;
  documentIds: string[];
  operationNotes: string | null;
}

/**
 * Module 8 Routing Master Header (supports multiple alternative routings per manufactured item).
 */
export const routingHeaders = pgTable(
  'routing_headers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    routingCode: varchar('routing_code', { length: 64 }).notNull(),
    routingName: varchar('routing_name', { length: 200 }).notNull(),
    partId: uuid('part_id')
      .notNull()
      .references(() => parts.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    bomId: uuid('bom_id').references(() => bomHeaders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    description: text('description'),
    manufacturingInstructions: text('manufacturing_instructions'),
    isDefaultForPart: boolean('is_default_for_part').default(false).notNull(),
    activeRevisionId: uuid('active_revision_id'),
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
    unique('routing_headers_org_code_uq').on(table.organizationId, table.routingCode),
    uniqueIndex('routing_headers_one_active_default_uq')
      .on(table.organizationId, table.partId)
      .where(sql`${table.isDefaultForPart} = true AND ${table.isActive} = true`),
    check(
      'routing_headers_code_upper_chk',
      sql`char_length(btrim(${table.routingCode})) >= 2 AND ${table.routingCode} = upper(btrim(${table.routingCode}))`,
    ),
    check('routing_headers_name_nonempty_chk', sql`char_length(btrim(${table.routingName})) >= 2`),
    index('routing_headers_org_part_idx').on(table.organizationId, table.partId, table.isActive),
    index('routing_headers_active_rev_idx').on(table.activeRevisionId),
  ],
);

/**
 * Versioned Routing Revisions ensuring historical reproducibility when active production uses earlier revisions.
 */
export const routingRevisions = pgTable(
  'routing_revisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    routingId: uuid('routing_id')
      .notNull()
      .references((): AnyPgColumn => routingHeaders.id, {
        onDelete: 'restrict',
        onUpdate: 'cascade',
      }),
    revisionNumber: integer('revision_number').notNull(),
    bomRevisionId: uuid('bom_revision_id').references(() => bomRevisions.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    status: routingRevisionStatusEnum('status').default('DRAFT').notNull(),
    effectiveFrom: date('effective_from'),
    effectiveTo: date('effective_to'),
    notes: text('notes'),
    changeSummary: text('change_summary'),
    submittedBy: uuid('submitted_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    approvedBy: uuid('approved_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    activatedBy: uuid('activated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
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
    unique('routing_revisions_id_routing_uq').on(table.id, table.routingId),
    uniqueIndex('routing_revisions_routing_rev_uq').on(table.routingId, table.revisionNumber),
    uniqueIndex('routing_revisions_one_active_uq')
      .on(table.routingId)
      .where(sql`${table.status} = 'ACTIVE'`),
    check('routing_revisions_rev_num_chk', sql`${table.revisionNumber} >= 1`),
    check(
      'routing_revisions_dates_chk',
      sql`${table.effectiveTo} IS NULL OR ${table.effectiveFrom} IS NULL OR ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
    check(
      'routing_revisions_approved_meta_chk',
      sql`${table.status} NOT IN ('APPROVED', 'ACTIVE') OR (${table.approvedAt} IS NOT NULL AND ${table.approvedBy} IS NOT NULL)`,
    ),
    check(
      'routing_revisions_active_meta_chk',
      sql`${table.status} <> 'ACTIVE' OR (${table.activatedAt} IS NOT NULL AND ${table.activatedBy} IS NOT NULL)`,
    ),
    index('routing_revisions_org_status_idx').on(table.organizationId, table.routingId, table.status),
  ],
);

/**
 * Ordered Manufacturing Operations belonging to a specific Routing Revision.
 */
export const routingOperations = pgTable(
  'routing_operations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    routingRevisionId: uuid('routing_revision_id')
      .notNull()
      .references(() => routingRevisions.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    operationSequence: integer('operation_sequence').notNull(),
    operationCode: varchar('operation_code', { length: 64 }).notNull(),
    operationName: varchar('operation_name', { length: 160 }).notNull(),
    workInstructions: text('work_instructions'),
    machineCategoryId: uuid('machine_category_id').references(() => machineCategories.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    setupTime: numeric('setup_time', { precision: 12, scale: 3 }),
    cycleTime: numeric('cycle_time', { precision: 12, scale: 3 }),
    timeUnit: routingTimeUnitEnum('time_unit').default('MINUTES').notNull(),
    expectedOutputBasis: routingExpectedOutputBasisEnum('expected_output_basis')
      .default('PER_PIECE')
      .notNull(),
    expectedOutputQty: numeric('expected_output_qty', { precision: 14, scale: 3 })
      .default('1.000')
      .notNull(),
    inputOutputRatio: numeric('input_output_ratio', { precision: 12, scale: 4 })
      .default('1.0000')
      .notNull(),
    dependsOnOperationSequence: integer('depends_on_operation_sequence'),
    isQcRequired: boolean('is_qc_required').default(true).notNull(),
    checkpointType: qcCheckpointTypeEnum('checkpoint_type').default('IN_PROCESS_PHASE').notNull(),
    qualityGateId: uuid('quality_gate_id').references(() => qualityGates.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    inspectionPlanId: uuid('inspection_plan_id').references(() => qualityInspectionPlans.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    operationNotes: text('operation_notes'),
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
    unique('routing_ops_rev_seq_uq').on(table.routingRevisionId, table.operationSequence),
    unique('routing_ops_rev_code_uq').on(table.routingRevisionId, table.operationCode),
    check('routing_ops_seq_pos_chk', sql`${table.operationSequence} >= 1`),
    check(
      'routing_ops_code_upper_chk',
      sql`char_length(btrim(${table.operationCode})) >= 2 AND ${table.operationCode} = upper(btrim(${table.operationCode}))`,
    ),
    check(
      'routing_ops_times_nonneg_chk',
      sql`(${table.setupTime} IS NULL OR ${table.setupTime} >= 0) AND (${table.cycleTime} IS NULL OR ${table.cycleTime} >= 0)`,
    ),
    check(
      'routing_ops_output_pos_chk',
      sql`${table.expectedOutputQty} > 0 AND ${table.inputOutputRatio} > 0`,
    ),
    check(
      'routing_ops_dep_lt_seq_chk',
      sql`${table.dependsOnOperationSequence} IS NULL OR ${table.dependsOnOperationSequence} < ${table.operationSequence}`,
    ),
    index('routing_ops_rev_order_idx').on(table.routingRevisionId, table.operationSequence),
    index('routing_ops_qc_idx').on(table.organizationId, table.isQcRequired, table.qualityGateId),
  ],
);

/**
 * Explicit Machine Eligibility per Routing Operation (machine assignment is never inferred solely from skills).
 */
export const routingOperationEligibleMachines = pgTable(
  'routing_operation_eligible_machines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    routingOperationId: uuid('routing_operation_id')
      .notNull()
      .references(() => routingOperations.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    machineId: uuid('machine_id')
      .notNull()
      .references(() => machines.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    isPreferred: boolean('is_preferred').default(false).notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('routing_op_machines_uq').on(table.routingOperationId, table.machineId),
    index('routing_op_machines_machine_idx').on(table.machineId),
  ],
);

/**
 * Required Module 21 Skills per Routing Operation.
 */
export const routingOperationSkills = pgTable(
  'routing_operation_skills',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    routingOperationId: uuid('routing_operation_id')
      .notNull()
      .references(() => routingOperations.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    skillId: uuid('skill_id')
      .notNull()
      .references(() => skillDefinitions.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    minimumLevelId: uuid('minimum_level_id').references(() => skillProficiencyLevels.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    isMandatory: boolean('is_mandatory').default(true).notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('routing_op_skills_uq').on(table.routingOperationId, table.skillId),
    index('routing_op_skills_skill_idx').on(table.skillId),
  ],
);

/**
 * Linked Controlled Documents & CAD Drawing Revisions attached to Routing Revisions / Operations.
 */
export const routingOperationDocuments = pgTable(
  'routing_operation_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    routingRevisionId: uuid('routing_revision_id')
      .notNull()
      .references(() => routingRevisions.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    routingOperationId: uuid('routing_operation_id').references(() => routingOperations.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade',
    }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    drawingRevisionId: uuid('drawing_revision_id').references(
      () => engineeringDrawingRevisions.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    documentRole: varchar('document_role', { length: 40 }).default('WORK_INSTRUCTION').notNull(),
    notes: text('notes'),
    attachedBy: uuid('attached_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    attachedAt: timestamp('attached_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('routing_op_docs_rev_idx').on(table.routingRevisionId, table.routingOperationId),
    index('routing_op_docs_doc_idx').on(table.documentId),
  ],
);

/**
 * Immutable Frozen Routing Snapshot captured when instantiating a Production Work Order.
 * Ensures subsequent routing revisions NEVER mutate historical production sequences or tolerances.
 */
export const routingProductionSnapshots = pgTable(
  'routing_production_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    workOrderId: uuid('work_order_id')
      .notNull()
      .references(() => qcProductionWorkOrders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    routingId: uuid('routing_id')
      .notNull()
      .references(() => routingHeaders.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    routingRevisionId: uuid('routing_revision_id')
      .notNull()
      .references(() => routingRevisions.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    partId: uuid('part_id')
      .notNull()
      .references(() => parts.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    bomRevisionId: uuid('bom_revision_id').references(() => bomRevisions.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    routingCodeSnapshot: varchar('routing_code_snapshot', { length: 64 }).notNull(),
    routingNameSnapshot: varchar('routing_name_snapshot', { length: 200 }).notNull(),
    revisionNumberSnapshot: integer('revision_number_snapshot').notNull(),
    frozenOperationsJson: jsonb('frozen_operations_json')
      .$type<FrozenRoutingOperationSnapshotItem[]>()
      .notNull(),
    capturedByUserId: uuid('captured_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    capturedAt: timestamp('captured_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('routing_prod_snap_wo_uq').on(table.workOrderId),
    foreignKey({
      name: 'routing_prod_snap_rev_routing_fk',
      columns: [table.routingRevisionId, table.routingId],
      foreignColumns: [routingRevisions.id, routingRevisions.routingId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    index('routing_prod_snap_rev_idx').on(table.routingRevisionId),
  ],
);
