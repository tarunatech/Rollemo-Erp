import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { machineDowntimeCategoryEnum, machineDowntimeStatusEnum } from './enums.js';
import { machines } from './machines.schema.js';
import { machineMaintenanceOrders } from './maintenance.schema.js';
import { organizations } from './organization.schema.js';
import { productionWorkOrders, workOrderOperations } from './production.schema.js';
import { shiftDefinitions } from './shifts.schema.js';
import { users } from './users.schema.js';

/**
 * Controlled Shop-Floor Machine Downtime Event Log (Module 12).
 * Captures controlled downtime categories, shift-aware attribution in Asia/Kolkata,
 * Work Order / Operation linkage, and authorized resolution without fabricating output.
 */
export const machineDowntimeLogs = pgTable(
  'machine_downtime_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    downtimeNumber: varchar('downtime_number', { length: 40 }).notNull(),
    machineId: uuid('machine_id')
      .notNull()
      .references(() => machines.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    workOrderId: uuid('work_order_id').references(() => productionWorkOrders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    operationId: uuid('operation_id').references(() => workOrderOperations.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    maintenanceOrderId: uuid('maintenance_order_id').references(
      () => machineMaintenanceOrders.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    category: machineDowntimeCategoryEnum('category').notNull(),
    status: machineDowntimeStatusEnum('status').default('OPEN').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    durationMinutes: integer('duration_minutes'),
    shiftId: uuid('shift_id').references(() => shiftDefinitions.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    shiftCodeSnapshot: varchar('shift_code_snapshot', { length: 40 }),
    shiftNameSnapshot: varchar('shift_name_snapshot', { length: 120 }),
    shiftProductionDate: date('shift_production_date').notNull(),
    reasonDetail: text('reason_detail').notNull(),
    resolutionNotes: text('resolution_notes'),
    reportedByUserId: uuid('reported_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    resolvedByUserId: uuid('resolved_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('machine_downtime_logs_number_uq').on(table.downtimeNumber),
    index('machine_downtime_logs_machine_started_idx').on(table.machineId, table.startedAt),
    index('machine_downtime_logs_org_date_idx').on(table.organizationId, table.shiftProductionDate),
    index('machine_downtime_logs_status_idx').on(table.status, table.category),
    index('machine_downtime_logs_wo_idx').on(table.workOrderId, table.operationId),
    check(
      'machine_downtime_logs_reason_chk',
      sql`length(btrim(${table.reasonDetail})) >= 3`,
    ),
    check(
      'machine_downtime_logs_range_chk',
      sql`${table.endedAt} IS NULL OR ${table.endedAt} >= ${table.startedAt}`,
    ),
    check(
      'machine_downtime_logs_mins_chk',
      sql`${table.durationMinutes} IS NULL OR ${table.durationMinutes} >= 0`,
    ),
    check(
      'machine_downtime_logs_state_chk',
      sql`(${table.status} = 'OPEN' AND ${table.endedAt} IS NULL AND ${table.resolvedByUserId} IS NULL) OR (${table.status} = 'RESOLVED' AND ${table.endedAt} IS NOT NULL AND ${table.durationMinutes} IS NOT NULL AND ${table.resolvedByUserId} IS NOT NULL AND ${table.resolvedAt} IS NOT NULL)`,
    ),
  ],
);
