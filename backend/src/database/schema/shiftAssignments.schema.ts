import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { employeeShiftAssignmentStatusEnum } from './enums.js';
import { shiftCalendars } from './shiftCalendars.schema.js';
import { shiftDefinitions } from './shifts.schema.js';
import { employeeProfiles, users } from './users.schema.js';

/**
 * Employee Shift Assignments (Module 21 — Phase 21C).
 * Connects canonical employee_profiles to shift_definitions and shift_calendars
 * with effective-dated non-overlapping assignment history per employee.
 */
export const employeeShiftAssignments = pgTable(
  'employee_shift_assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => employeeProfiles.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    shiftDefinitionId: uuid('shift_definition_id')
      .notNull()
      .references(() => shiftDefinitions.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    calendarId: uuid('calendar_id')
      .notNull()
      .references(() => shiftCalendars.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    status: employeeShiftAssignmentStatusEnum('status').default('ACTIVE').notNull(),
    assignmentReason: text('assignment_reason').notNull(),
    notes: text('notes'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: uuid('closed_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    closeReason: text('close_reason'),
    supersededByAssignmentId: uuid('superseded_by_assignment_id').references(
      (): AnyPgColumn => employeeShiftAssignments.id,
      { onDelete: 'set null', onUpdate: 'cascade' },
    ),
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
    check(
      'emp_shift_assign_effective_range_chk',
      sql`${table.effectiveTo} IS NULL OR ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
    check(
      'emp_shift_assign_reason_nonempty_chk',
      sql`length(btrim(${table.assignmentReason})) >= 3`,
    ),
    check(
      'emp_shift_assign_status_meta_chk',
      sql`(${table.status} = 'ACTIVE' AND ${table.closedAt} IS NULL AND ${table.cancelledAt} IS NULL) OR (${table.status} = 'CLOSED' AND ${table.closedAt} IS NOT NULL AND ${table.effectiveTo} IS NOT NULL AND length(btrim(${table.closeReason})) >= 3 AND ${table.cancelledAt} IS NULL) OR (${table.status} = 'CANCELLED' AND ${table.cancelledAt} IS NOT NULL AND length(btrim(${table.cancellationReason})) >= 3 AND ${table.closedAt} IS NULL)`,
    ),
    index('emp_shift_assign_emp_status_idx').on(table.employeeId, table.status),
    index('emp_shift_assign_emp_dates_idx').on(
      table.employeeId,
      table.effectiveFrom,
      table.effectiveTo,
    ),
    index('emp_shift_assign_shift_idx').on(table.shiftDefinitionId, table.status),
    index('emp_shift_assign_cal_idx').on(table.calendarId, table.status),
  ],
);
