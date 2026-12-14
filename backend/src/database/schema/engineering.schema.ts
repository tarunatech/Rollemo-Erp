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
} from 'drizzle-orm/pg-core';
import { rfqItems, rfqs } from './commercial.schema.js';
import { documents } from './documents.schema.js';
import {
  dfmFeasibilityOutcomeEnum,
  dfmObservationCategoryEnum,
  dfmObservationResolutionStatusEnum,
  dfmObservationSeverityEnum,
  dfmReviewStatusEnum,
  dfmRiskLevelEnum,
  drawingRevisionStatusEnum,
  drawingTypeEnum,
} from './enums.js';
import { users } from './users.schema.js';

export const engineeringDrawingRevisions = pgTable(
  'engineering_drawing_revisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    rfqItemId: uuid('rfq_item_id')
      .notNull()
      .references(() => rfqItems.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    seriesKey: varchar('series_key', { length: 80 }).notNull(),
    drawingType: drawingTypeEnum('drawing_type').notNull(),
    revisionCode: varchar('revision_code', { length: 32 }).notNull(),
    revisionNumber: integer('revision_number').notNull(),
    status: drawingRevisionStatusEnum('status').default('ACTIVE').notNull(),
    supersededByRevisionId: uuid('superseded_by_revision_id'),
    changeSummary: text('change_summary'),
    isCustomerSupplied: boolean('is_customer_supplied').default(true).notNull(),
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
    foreignKey({
      name: 'eng_draw_rev_superseded_by_fk',
      columns: [table.supersededByRevisionId],
      foreignColumns: [table.id],
    })
      .onDelete('set null')
      .onUpdate('cascade'),
    unique('eng_draw_rev_id_item_uq').on(table.id, table.rfqItemId),
    unique('eng_draw_rev_document_uq').on(table.documentId),
    unique('eng_draw_rev_series_num_uq').on(table.rfqItemId, table.seriesKey, table.revisionNumber),
    unique('eng_draw_rev_series_code_uq').on(table.rfqItemId, table.seriesKey, table.revisionCode),
    uniqueIndex('eng_draw_rev_active_series_uq')
      .on(table.rfqItemId, table.seriesKey)
      .where(sql`${table.status} = 'ACTIVE'`),
    check('eng_draw_rev_num_pos_chk', sql`${table.revisionNumber} >= 1`),
    check('eng_draw_rev_series_nonempty_chk', sql`char_length(btrim(${table.seriesKey})) > 0`),
    check('eng_draw_rev_code_nonempty_chk', sql`char_length(btrim(${table.revisionCode})) > 0`),
    check(
      'eng_draw_rev_no_self_supersede_chk',
      sql`${table.supersededByRevisionId} IS NULL OR ${table.supersededByRevisionId} <> ${table.id}`,
    ),
    check(
      'eng_draw_rev_supersession_consistency_chk',
      sql`((${table.status} = 'SUPERSEDED' AND ${table.supersededByRevisionId} IS NOT NULL) OR (${table.status} IN ('ACTIVE', 'VOIDED') AND ${table.supersededByRevisionId} IS NULL))`,
    ),
    index('eng_draw_rev_rfq_item_idx').on(table.rfqItemId),
    index('eng_draw_rev_series_idx').on(table.rfqItemId, table.seriesKey),
    index('eng_draw_rev_status_idx').on(table.status),
    index('eng_draw_rev_type_idx').on(table.drawingType),
  ],
);

export const dfmReviews = pgTable(
  'dfm_reviews',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    dfmNumber: varchar('dfm_number', { length: 64 }).notNull(),
    rfqId: uuid('rfq_id')
      .notNull()
      .references(() => rfqs.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    rfqItemId: uuid('rfq_item_id').notNull(),
    reviewCycleNumber: integer('review_cycle_number').notNull(),
    targetRevisionId: uuid('target_revision_id'),
    noDrawingWaiverReason: text('no_drawing_waiver_reason'),
    supersedesReviewId: uuid('supersedes_review_id'),
    status: dfmReviewStatusEnum('status').default('DRAFT').notNull(),
    assignedEngineerId: uuid('assigned_engineer_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    feasibilityOutcome: dfmFeasibilityOutcomeEnum('feasibility_outcome'),
    recommendedMaterial: varchar('recommended_material', { length: 200 }),
    materialHardness: varchar('material_hardness', { length: 120 }),
    materialThicknessMm: numeric('material_thickness_mm', { precision: 10, scale: 3 }),
    materialWidthMm: numeric('material_width_mm', { precision: 10, scale: 3 }),
    surfaceTreatment: varchar('surface_treatment', { length: 200 }),
    recommendedProcess: varchar('recommended_process', { length: 200 }),
    recommendedToolingType: varchar('recommended_tooling_type', { length: 120 }),
    estimatedPressTonnage: numeric('estimated_press_tonnage', { precision: 10, scale: 2 }),
    machineClass: varchar('machine_class', { length: 120 }),
    machineCapacityNotes: text('machine_capacity_notes'),
    bedSizeRequirementMm: varchar('bed_size_requirement_mm', { length: 120 }),
    shutHeightMm: numeric('shut_height_mm', { precision: 10, scale: 2 }),
    edmRequired: boolean('edm_required').default(false).notNull(),
    wireCutRequired: boolean('wire_cut_required').default(false).notNull(),
    vmcRequired: boolean('vmc_required').default(false).notNull(),
    otherCapabilityNotes: text('other_capability_notes'),
    cavityCount: integer('cavity_count'),
    surfaceFinish: varchar('surface_finish', { length: 120 }),
    toleranceClass: varchar('tolerance_class', { length: 120 }),
    cycleTimeEstimateSec: numeric('cycle_time_estimate_sec', { precision: 10, scale: 2 }),
    subcontractingRequired: boolean('subcontracting_required').default(false).notNull(),
    riskLevel: dfmRiskLevelEnum('risk_level'),
    engineeringSummary: text('engineering_summary'),
    conditionsSummary: text('conditions_summary'),
    technicalNotes: text('technical_notes'),
    supplementalAttributes: jsonb('supplemental_attributes').$type<
      Record<string, string | number | boolean | null>
    >(),
    clarificationReason: text('clarification_reason'),
    rejectionReason: text('rejection_reason'),
    cancellationReason: text('cancellation_reason'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    submittedBy: uuid('submitted_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewedBy: uuid('reviewed_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvedBy: uuid('approved_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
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
    foreignKey({
      name: 'dfm_reviews_rfq_item_fk',
      columns: [table.rfqItemId, table.rfqId],
      foreignColumns: [rfqItems.id, rfqItems.rfqId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'dfm_reviews_target_revision_fk',
      columns: [table.targetRevisionId, table.rfqItemId],
      foreignColumns: [engineeringDrawingRevisions.id, engineeringDrawingRevisions.rfqItemId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'dfm_reviews_supersedes_fk',
      columns: [table.supersedesReviewId],
      foreignColumns: [table.id],
    })
      .onDelete('set null')
      .onUpdate('cascade'),
    unique('dfm_reviews_dfm_number_uq').on(table.dfmNumber),
    unique('dfm_reviews_id_item_uq').on(table.id, table.rfqItemId),
    unique('dfm_reviews_item_cycle_uq').on(table.rfqItemId, table.reviewCycleNumber),
    uniqueIndex('dfm_reviews_active_item_uq')
      .on(table.rfqItemId)
      .where(sql`${table.status} NOT IN ('APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED')`),
    check('dfm_reviews_cycle_pos_chk', sql`${table.reviewCycleNumber} >= 1`),
    check(
      'dfm_reviews_no_self_supersede_chk',
      sql`${table.supersedesReviewId} IS NULL OR ${table.supersedesReviewId} <> ${table.id}`,
    ),
    check(
      'dfm_reviews_positive_metrics_chk',
      sql`(${table.materialThicknessMm} IS NULL OR ${table.materialThicknessMm} > 0) AND (${table.materialWidthMm} IS NULL OR ${table.materialWidthMm} > 0) AND (${table.estimatedPressTonnage} IS NULL OR ${table.estimatedPressTonnage} > 0) AND (${table.shutHeightMm} IS NULL OR ${table.shutHeightMm} > 0) AND (${table.cavityCount} IS NULL OR ${table.cavityCount} >= 1) AND (${table.cycleTimeEstimateSec} IS NULL OR ${table.cycleTimeEstimateSec} > 0)`,
    ),
    check(
      'dfm_reviews_approval_consistency_chk',
      sql`((${table.status} IN ('APPROVED', 'SUPERSEDED') AND ${table.approvedAt} IS NOT NULL AND ${table.approvedBy} IS NOT NULL AND ${table.feasibilityOutcome} IN ('FEASIBLE', 'FEASIBLE_WITH_CONDITIONS')) OR (${table.status} NOT IN ('APPROVED', 'SUPERSEDED') AND ${table.approvedAt} IS NULL AND ${table.approvedBy} IS NULL))`,
    ),
    check(
      'dfm_reviews_rejection_reason_chk',
      sql`${table.status} <> 'REJECTED' OR (${table.rejectionReason} IS NOT NULL AND char_length(btrim(${table.rejectionReason})) > 0)`,
    ),
    check(
      'dfm_reviews_submission_consistency_chk',
      sql`((${table.status} IN ('SUBMITTED_FOR_APPROVAL', 'APPROVED', 'REJECTED', 'SUPERSEDED') AND ${table.submittedAt} IS NOT NULL AND ${table.submittedBy} IS NOT NULL AND ${table.feasibilityOutcome} IS NOT NULL AND (${table.targetRevisionId} IS NOT NULL OR (${table.noDrawingWaiverReason} IS NOT NULL AND char_length(btrim(${table.noDrawingWaiverReason})) > 0))) OR (${table.status} NOT IN ('SUBMITTED_FOR_APPROVAL', 'APPROVED', 'REJECTED', 'SUPERSEDED')))`,
    ),
    index('dfm_reviews_rfq_id_idx').on(table.rfqId),
    index('dfm_reviews_rfq_item_id_idx').on(table.rfqItemId),
    index('dfm_reviews_status_idx').on(table.status),
    index('dfm_reviews_assignee_idx').on(table.assignedEngineerId),
    index('dfm_reviews_risk_level_idx').on(table.riskLevel),
    index('dfm_reviews_created_at_idx').on(table.createdAt),
  ],
);

export const dfmObservations = pgTable(
  'dfm_observations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    dfmReviewId: uuid('dfm_review_id').notNull(),
    rfqItemId: uuid('rfq_item_id')
      .notNull()
      .references(() => rfqItems.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    drawingRevisionId: uuid('drawing_revision_id'),
    category: dfmObservationCategoryEnum('category').notNull(),
    severity: dfmObservationSeverityEnum('severity').default('MINOR').notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description').notNull(),
    requiresCustomerClarification: boolean('requires_customer_clarification')
      .default(false)
      .notNull(),
    resolutionStatus: dfmObservationResolutionStatusEnum('resolution_status')
      .default('OPEN')
      .notNull(),
    resolutionNotes: text('resolution_notes'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolvedBy: uuid('resolved_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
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
    foreignKey({
      name: 'dfm_observations_review_item_fk',
      columns: [table.dfmReviewId, table.rfqItemId],
      foreignColumns: [dfmReviews.id, dfmReviews.rfqItemId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'dfm_observations_revision_item_fk',
      columns: [table.drawingRevisionId, table.rfqItemId],
      foreignColumns: [engineeringDrawingRevisions.id, engineeringDrawingRevisions.rfqItemId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'dfm_observations_resolution_chk',
      sql`((${table.resolutionStatus} = 'OPEN' AND ${table.resolvedAt} IS NULL AND ${table.resolvedBy} IS NULL) OR (${table.resolutionStatus} IN ('ADDRESSED', 'WAIVED', 'CLOSED') AND ${table.resolvedAt} IS NOT NULL))`,
    ),
    check(
      'dfm_observations_waive_notes_chk',
      sql`${table.resolutionStatus} <> 'WAIVED' OR (${table.resolutionNotes} IS NOT NULL AND char_length(btrim(${table.resolutionNotes})) > 0)`,
    ),
    index('dfm_observations_review_idx').on(table.dfmReviewId),
    index('dfm_observations_item_idx').on(table.rfqItemId),
    index('dfm_observations_revision_idx').on(table.drawingRevisionId),
    index('dfm_observations_status_idx').on(table.resolutionStatus),
    index('dfm_observations_severity_idx').on(table.severity),
  ],
);
