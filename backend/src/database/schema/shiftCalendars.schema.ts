import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import {
  shiftCalendarExceptionTypeEnum,
  shiftHolidayTypeEnum,
  shiftWeeklyOffRecurrenceEnum,
} from './enums.js';
import { shiftDefinitions } from './shifts.schema.js';
import { users } from './users.schema.js';

const NIL_SHIFT_SCOPE_UUID = '00000000-0000-0000-0000-000000000000';

/**
 * Operational Shift Calendars (Module 21 — Phase 21B.2.1).
 * Single-location operational model (Asia/Kolkata); no facility or department FKs.
 */
export const shiftCalendars = pgTable(
  'shift_calendars',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    calendarCode: varchar('calendar_code', { length: 32 }).notNull(),
    calendarName: varchar('calendar_name', { length: 120 }).notNull(),
    description: text('description'),
    isDefault: boolean('is_default').default(false).notNull(),
    timezone: varchar('timezone', { length: 80 }).notNull(),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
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
    uniqueIndex('shift_calendars_code_lower_uq').on(sql`lower(${table.calendarCode})`),
    uniqueIndex('shift_calendars_one_active_default_uq')
      .on(table.isDefault)
      .where(sql`${table.isDefault} = true AND ${table.isActive} = true`),
    check('shift_calendars_code_nonempty_chk', sql`length(btrim(${table.calendarCode})) >= 2`),
    check(
      'shift_calendars_code_upper_chk',
      sql`${table.calendarCode} = upper(btrim(${table.calendarCode}))`,
    ),
    check('shift_calendars_name_nonempty_chk', sql`length(btrim(${table.calendarName})) >= 2`),
    check('shift_calendars_tz_nonempty_chk', sql`length(btrim(${table.timezone})) >= 2`),
    check(
      'shift_calendars_effective_range_chk',
      sql`${table.effectiveTo} IS NULL OR ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
    check(
      'shift_calendars_deactivated_meta_chk',
      sql`(${table.isActive} = true AND ${table.deactivatedAt} IS NULL) OR (${table.isActive} = false AND ${table.deactivatedAt} IS NOT NULL)`,
    ),
    index('shift_calendars_is_active_idx').on(table.isActive),
    index('shift_calendars_is_default_idx').on(table.isDefault),
    index('shift_calendars_effective_idx').on(table.effectiveFrom, table.effectiveTo),
  ],
);

/**
 * Effective-dated weekly-off rules (EVERY_WEEK on ISO weekday 1..7).
 * Zero weekly offs are preconfigured; closed rules retain full historical auditability.
 */
export const shiftCalendarWeeklyOffRules = pgTable(
  'shift_calendar_weekly_off_rules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    calendarId: uuid('calendar_id')
      .notNull()
      .references(() => shiftCalendars.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    shiftDefinitionId: uuid('shift_definition_id').references(() => shiftDefinitions.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    isoWeekday: smallint('iso_weekday').notNull(),
    recurrencePattern: shiftWeeklyOffRecurrenceEnum('recurrence_pattern')
      .default('EVERY_WEEK')
      .notNull(),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    reason: text('reason').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: uuid('closed_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    closeReason: text('close_reason'),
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
    check(
      'shift_cal_wo_weekday_chk',
      sql`${table.isoWeekday} >= 1 AND ${table.isoWeekday} <= 7`,
    ),
    check(
      'shift_cal_wo_effective_range_chk',
      sql`${table.effectiveTo} IS NULL OR ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
    check('shift_cal_wo_reason_nonempty_chk', sql`length(btrim(${table.reason})) >= 3`),
    check(
      'shift_cal_wo_closed_meta_chk',
      sql`(${table.isActive} = true AND ${table.closedAt} IS NULL) OR (${table.isActive} = false AND ${table.closedAt} IS NOT NULL AND length(btrim(${table.closeReason})) >= 3)`,
    ),
    index('shift_cal_wo_cal_active_idx').on(table.calendarId, table.isActive),
    index('shift_cal_wo_lookup_idx').on(
      table.calendarId,
      table.isoWeekday,
      table.effectiveFrom,
      table.effectiveTo,
    ),
  ],
);

/**
 * Operating shift bindings associating a shift_calendar with shift_definitions.
 * Supports multiple concurrent shifts per production date without duplicating shift timings.
 */
export const shiftCalendarShiftSchedules = pgTable(
  'shift_calendar_shift_schedules',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    calendarId: uuid('calendar_id')
      .notNull()
      .references(() => shiftCalendars.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    shiftDefinitionId: uuid('shift_definition_id')
      .notNull()
      .references(() => shiftDefinitions.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    isoWeekday: smallint('iso_weekday'),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    reason: text('reason').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: uuid('closed_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    closeReason: text('close_reason'),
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
    check(
      'shift_cal_sched_weekday_chk',
      sql`${table.isoWeekday} IS NULL OR (${table.isoWeekday} >= 1 AND ${table.isoWeekday} <= 7)`,
    ),
    check(
      'shift_cal_sched_effective_range_chk',
      sql`${table.effectiveTo} IS NULL OR ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
    check('shift_cal_sched_reason_nonempty_chk', sql`length(btrim(${table.reason})) >= 3`),
    check(
      'shift_cal_sched_closed_meta_chk',
      sql`(${table.isActive} = true AND ${table.closedAt} IS NULL) OR (${table.isActive} = false AND ${table.closedAt} IS NOT NULL AND length(btrim(${table.closeReason})) >= 3)`,
    ),
    index('shift_cal_sched_cal_active_idx').on(table.calendarId, table.isActive),
    index('shift_cal_sched_shift_idx').on(table.calendarId, table.shiftDefinitionId),
  ],
);

/**
 * Full-day explicit dated holidays (no partial-day or auto-recurring festival generation).
 */
export const shiftCalendarHolidays = pgTable(
  'shift_calendar_holidays',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    calendarId: uuid('calendar_id')
      .notNull()
      .references(() => shiftCalendars.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    holidayDate: date('holiday_date').notNull(),
    holidayName: varchar('holiday_name', { length: 150 }).notNull(),
    description: text('description'),
    holidayType: shiftHolidayTypeEnum('holiday_type').notNull(),
    shiftDefinitionId: uuid('shift_definition_id').references(() => shiftDefinitions.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    isActive: boolean('is_active').default(true).notNull(),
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
    uniqueIndex('shift_cal_holidays_active_uq')
      .on(
        table.calendarId,
        table.holidayDate,
        sql`COALESCE(${table.shiftDefinitionId}, '${sql.raw(NIL_SHIFT_SCOPE_UUID)}'::uuid)`,
      )
      .where(sql`${table.isActive} = true`),
    check('shift_cal_holidays_name_nonempty_chk', sql`length(btrim(${table.holidayName})) >= 2`),
    check(
      'shift_cal_holidays_cancel_meta_chk',
      sql`(${table.isActive} = true AND ${table.cancelledAt} IS NULL) OR (${table.isActive} = false AND ${table.cancelledAt} IS NOT NULL AND length(btrim(${table.cancellationReason})) >= 3)`,
    ),
    index('shift_cal_holidays_date_idx').on(table.calendarId, table.holidayDate),
    index('shift_cal_holidays_active_idx').on(table.calendarId, table.isActive),
  ],
);

/**
 * Date-specific calendar exceptions (WORKING_DAY_OVERRIDE, NON_WORKING_DAY_OVERRIDE,
 * SHIFT_SUBSTITUTION, SPECIAL_OPERATING_DAY). Append-only active->revoked lifecycle.
 */
export const shiftCalendarExceptions = pgTable(
  'shift_calendar_exceptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    calendarId: uuid('calendar_id')
      .notNull()
      .references(() => shiftCalendars.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    exceptionDate: date('exception_date').notNull(),
    exceptionType: shiftCalendarExceptionTypeEnum('exception_type').notNull(),
    targetShiftDefinitionId: uuid('target_shift_definition_id').references(
      () => shiftDefinitions.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    substituteShiftDefinitionId: uuid('substitute_shift_definition_id').references(
      () => shiftDefinitions.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    reason: text('reason').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedBy: uuid('revoked_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    revocationReason: text('revocation_reason'),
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
    uniqueIndex('shift_cal_exc_active_scope_uq')
      .on(
        table.calendarId,
        table.exceptionDate,
        sql`COALESCE(${table.targetShiftDefinitionId}, '${sql.raw(NIL_SHIFT_SCOPE_UUID)}'::uuid)`,
      )
      .where(sql`${table.isActive} = true`),
    check('shift_cal_exc_reason_nonempty_chk', sql`length(btrim(${table.reason})) >= 3`),
    check(
      'shift_cal_exc_subst_chk',
      sql`(${table.exceptionType} = 'SHIFT_SUBSTITUTION' AND ${table.targetShiftDefinitionId} IS NOT NULL AND ${table.substituteShiftDefinitionId} IS NOT NULL AND ${table.substituteShiftDefinitionId} <> ${table.targetShiftDefinitionId}) OR (${table.exceptionType} <> 'SHIFT_SUBSTITUTION' AND ${table.substituteShiftDefinitionId} IS NULL)`,
    ),
    check(
      'shift_cal_exc_revoked_meta_chk',
      sql`(${table.isActive} = true AND ${table.revokedAt} IS NULL) OR (${table.isActive} = false AND ${table.revokedAt} IS NOT NULL AND length(btrim(${table.revocationReason})) >= 3)`,
    ),
    index('shift_cal_exc_date_idx').on(table.calendarId, table.exceptionDate),
    index('shift_cal_exc_active_idx').on(table.calendarId, table.isActive),
  ],
);
