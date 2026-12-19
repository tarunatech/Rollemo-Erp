import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import {
  shiftCategoryEnum,
  shiftProductionDateAnchorEnum,
  shiftRevisionStatusEnum,
} from './enums.js';
import { users } from './users.schema.js';

/**
 * Operational Shift Definitions master header (Module 21 — Phase 21B.1).
 * Independent of facility foreign keys, attendance, payroll, calendars, and employee assignments.
 */
export const shiftDefinitions = pgTable(
  'shift_definitions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    shiftCode: varchar('shift_code', { length: 32 }).notNull(),
    shiftName: varchar('shift_name', { length: 120 }).notNull(),
    category: shiftCategoryEnum('category').notNull(),
    description: text('description'),
    currentRevisionId: uuid('current_revision_id').references(
      (): AnyPgColumn => shiftDefinitionRevisions.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    isActive: boolean('is_active').default(true).notNull(),
    deactivatedEffectiveDate: date('deactivated_effective_date'),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    deactivatedBy: uuid('deactivated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    deactivationReason: text('deactivation_reason'),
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
    uniqueIndex('shift_definitions_code_lower_uq').on(sql`lower(${table.shiftCode})`),
    foreignKey({
      name: 'shift_definitions_current_revision_fk',
      columns: [table.currentRevisionId, table.id],
      foreignColumns: [shiftDefinitionRevisions.id, shiftDefinitionRevisions.shiftDefinitionId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('shift_definitions_code_nonempty_chk', sql`length(btrim(${table.shiftCode})) >= 2`),
    check(
      'shift_definitions_code_upper_chk',
      sql`${table.shiftCode} = upper(btrim(${table.shiftCode}))`,
    ),
    check('shift_definitions_name_nonempty_chk', sql`length(btrim(${table.shiftName})) >= 2`),
    check(
      'shift_definitions_deactivated_meta_chk',
      sql`(${table.isActive} = true AND ${table.deactivatedAt} IS NULL) OR (${table.isActive} = false AND ${table.deactivatedAt} IS NOT NULL)`,
    ),
    index('shift_definitions_category_idx').on(table.category),
    index('shift_definitions_is_active_idx').on(table.isActive),
    index('shift_definitions_current_revision_idx').on(table.currentRevisionId),
  ],
);

/**
 * Append-only immutable revisions of shift timing, timezone, effective dates, and break totals.
 * Preserves historical definitions when timing or breaks change.
 */
export const shiftDefinitionRevisions = pgTable(
  'shift_definition_revisions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    shiftDefinitionId: uuid('shift_definition_id')
      .notNull()
      .references((): AnyPgColumn => shiftDefinitions.id, {
        onDelete: 'restrict',
        onUpdate: 'cascade',
      }),
    revisionNumber: integer('revision_number').notNull(),
    status: shiftRevisionStatusEnum('status').default('ACTIVE').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    isOvernight: boolean('is_overnight').notNull(),
    timezone: varchar('timezone', { length: 80 }).notNull(),
    productionDateAnchor: shiftProductionDateAnchorEnum('production_date_anchor')
      .default('SHIFT_START_DATE')
      .notNull(),
    grossDurationMinutes: integer('gross_duration_minutes').notNull(),
    paidBreakMinutes: integer('paid_break_minutes').default(0).notNull(),
    unpaidBreakMinutes: integer('unpaid_break_minutes').default(0).notNull(),
    netWorkingMinutes: integer('net_working_minutes').notNull(),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    changeReason: text('change_reason'),
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
    supersededBy: uuid('superseded_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('shift_def_revs_id_shift_uq').on(table.id, table.shiftDefinitionId),
    uniqueIndex('shift_def_revs_shift_rev_uq').on(table.shiftDefinitionId, table.revisionNumber),
    uniqueIndex('shift_def_revs_one_active_uq')
      .on(table.shiftDefinitionId)
      .where(sql`${table.status} = 'ACTIVE'`),
    check('shift_def_revs_rev_pos_chk', sql`${table.revisionNumber} >= 1`),
    check('shift_def_revs_start_ne_end_chk', sql`${table.startTime} <> ${table.endTime}`),
    check(
      'shift_def_revs_overnight_consistent_chk',
      sql`(${table.endTime} > ${table.startTime} AND ${table.isOvernight} = false) OR (${table.endTime} < ${table.startTime} AND ${table.isOvernight} = true)`,
    ),
    check('shift_def_revs_tz_nonempty_chk', sql`length(btrim(${table.timezone})) >= 2`),
    check(
      'shift_def_revs_gross_range_chk',
      sql`${table.grossDurationMinutes} > 0 AND ${table.grossDurationMinutes} < 1440`,
    ),
    check(
      'shift_def_revs_breaks_nonneg_chk',
      sql`${table.paidBreakMinutes} >= 0 AND ${table.unpaidBreakMinutes} >= 0`,
    ),
    check(
      'shift_def_revs_net_pos_chk',
      sql`${table.netWorkingMinutes} > 0 AND ${table.netWorkingMinutes} = (${table.grossDurationMinutes} - ${table.unpaidBreakMinutes})`,
    ),
    check(
      'shift_def_revs_total_breaks_lt_gross_chk',
      sql`(${table.paidBreakMinutes} + ${table.unpaidBreakMinutes}) < ${table.grossDurationMinutes}`,
    ),
    check(
      'shift_def_revs_effective_range_chk',
      sql`${table.effectiveTo} IS NULL OR ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
    check(
      'shift_def_revs_superseded_meta_chk',
      sql`(${table.status} = 'ACTIVE' AND ${table.supersededAt} IS NULL) OR (${table.status} = 'SUPERSEDED' AND ${table.supersededAt} IS NOT NULL)`,
    ),
    index('shift_def_revs_shift_status_idx').on(table.shiftDefinitionId, table.status),
    index('shift_def_revs_effective_idx').on(table.effectiveFrom, table.effectiveTo),
  ],
);

/**
 * Ordered break intervals scoped to a specific shift revision.
 * Shift-relative minute offsets prevent ambiguity for breaks crossing midnight on overnight shifts.
 */
export const shiftBreakIntervals = pgTable(
  'shift_break_intervals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    shiftRevisionId: uuid('shift_revision_id')
      .notNull()
      .references(() => shiftDefinitionRevisions.id, {
        onDelete: 'restrict',
        onUpdate: 'cascade',
      }),
    breakName: varchar('break_name', { length: 100 }).notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
    startOffsetMinutes: integer('start_offset_minutes').notNull(),
    endOffsetMinutes: integer('end_offset_minutes').notNull(),
    durationMinutes: integer('duration_minutes').notNull(),
    isPaid: boolean('is_paid').default(false).notNull(),
    displayOrder: integer('display_order').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('shift_breaks_rev_order_uq').on(table.shiftRevisionId, table.displayOrder),
    uniqueIndex('shift_breaks_rev_name_lower_uq').on(
      table.shiftRevisionId,
      sql`lower(${table.breakName})`,
    ),
    check('shift_breaks_name_nonempty_chk', sql`length(btrim(${table.breakName})) >= 1`),
    check('shift_breaks_start_ne_end_chk', sql`${table.startTime} <> ${table.endTime}`),
    check('shift_breaks_order_pos_chk', sql`${table.displayOrder} >= 1`),
    check(
      'shift_breaks_offset_range_chk',
      sql`${table.startOffsetMinutes} >= 0 AND ${table.endOffsetMinutes} > ${table.startOffsetMinutes} AND ${table.endOffsetMinutes} < 1440`,
    ),
    check(
      'shift_breaks_duration_match_chk',
      sql`${table.durationMinutes} > 0 AND ${table.durationMinutes} = (${table.endOffsetMinutes} - ${table.startOffsetMinutes})`,
    ),
    index('shift_breaks_revision_idx').on(table.shiftRevisionId),
  ],
);
