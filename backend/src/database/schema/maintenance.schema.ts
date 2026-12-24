import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { documents } from './documents.schema.js';
import {
  machineMaintenanceDocumentKindEnum,
  machineMaintenanceOrderStatusEnum,
  machineMaintenanceSeverityEnum,
  machineMaintenanceTypeEnum,
  machineOperationalStatusEnum,
  machinePmAnchorModeEnum,
  machinePmRecurrenceUnitEnum,
} from './enums.js';
import { machines } from './machines.schema.js';
import { organizations } from './organization.schema.js';
import { employeeProfiles, users } from './users.schema.js';

export interface MaintenanceChecklistTemplateItem {
  stepKey: string;
  label: string;
  instructions?: string | null;
  isRequired: boolean;
}

export interface MaintenanceChecklistExecutionItem {
  stepKey: string;
  label: string;
  isRequired: boolean;
  completed: boolean;
  notes?: string | null;
}

/**
 * Preventive Maintenance calendar schedule plans (FIXED_CALENDAR recurrence in Phase 12B.1.1).
 * Usage-hour recurrence remains deferred until runtime hours exist in downstream modules.
 */
export const machineMaintenancePlans = pgTable(
  'machine_maintenance_plans',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    machineId: uuid('machine_id')
      .notNull()
      .references(() => machines.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    planCode: varchar('plan_code', { length: 64 }).notNull(),
    planName: varchar('plan_name', { length: 200 }).notNull(),
    maintenanceCategory: varchar('maintenance_category', { length: 80 }).notNull(),
    description: text('description'),
    recurrenceUnit: machinePmRecurrenceUnitEnum('recurrence_unit').notNull(),
    intervalValue: integer('interval_value').default(1).notNull(),
    recurrenceAnchorMode: machinePmAnchorModeEnum('recurrence_anchor_mode')
      .default('FIXED_CALENDAR')
      .notNull(),
    anchorDate: date('anchor_date').notNull(),
    nextNominalDate: date('next_nominal_date').notNull(),
    nextDueDate: date('next_due_date').notNull(),
    leadTimeDays: integer('lead_time_days').default(3).notNull(),
    checklistTemplateJson: jsonb('checklist_template_json')
      .$type<MaintenanceChecklistTemplateItem[]>()
      .default([])
      .notNull(),
    requiresVerification: boolean('requires_verification').default(true).notNull(),
    maxPostponementsPerCycle: integer('max_postponements_per_cycle'),
    maxPostponementExtensionDays: integer('max_postponement_extension_days'),
    isActive: boolean('is_active').default(true).notNull(),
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
    uniqueIndex('machine_maint_plans_machine_code_lower_uq').on(
      table.machineId,
      sql`lower(${table.planCode})`,
    ),
    index('machine_maint_plans_machine_idx').on(table.machineId),
    index('machine_maint_plans_next_due_idx').on(table.nextDueDate),
    index('machine_maint_plans_is_active_idx').on(table.isActive),
    check('machine_maint_plans_code_nonempty_chk', sql`length(btrim(${table.planCode})) >= 2`),
    check('machine_maint_plans_name_nonempty_chk', sql`length(btrim(${table.planName})) >= 2`),
    check('machine_maint_plans_interval_pos_chk', sql`${table.intervalValue} >= 1`),
    check(
      'machine_maint_plans_lead_time_chk',
      sql`${table.leadTimeDays} >= 0 AND ${table.leadTimeDays} <= 365`,
    ),
    check(
      'machine_maint_plans_max_postpone_chk',
      sql`${table.maxPostponementsPerCycle} IS NULL OR ${table.maxPostponementsPerCycle} >= 1`,
    ),
    check(
      'machine_maint_plans_max_ext_days_chk',
      sql`${table.maxPostponementExtensionDays} IS NULL OR ${table.maxPostponementExtensionDays} >= 1`,
    ),
    check(
      'machine_maint_plans_deact_meta_chk',
      sql`(${table.isActive} = true AND ${table.deactivatedAt} IS NULL) OR (${table.isActive} = false AND ${table.deactivatedAt} IS NOT NULL)`,
    ),
  ],
);

/**
 * Preventive and Corrective Maintenance orders/tickets.
 * Blocking holds are tracked per order (`blocking_hold_active`) so multiple simultaneous holds
 * cannot be cleared prematurely by a single ticket release.
 */
export const machineMaintenanceOrders = pgTable(
  'machine_maintenance_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    ticketNumber: varchar('ticket_number', { length: 40 }).notNull(),
    machineId: uuid('machine_id')
      .notNull()
      .references(() => machines.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    planId: uuid('plan_id').references(() => machineMaintenancePlans.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    maintenanceType: machineMaintenanceTypeEnum('maintenance_type').notNull(),
    severity: machineMaintenanceSeverityEnum('severity').default('MEDIUM').notNull(),
    status: machineMaintenanceOrderStatusEnum('status').notNull(),
    occurrenceKey: varchar('occurrence_key', { length: 120 }),
    nominalScheduledDate: date('nominal_scheduled_date'),
    dueDate: date('due_date'),
    title: varchar('title', { length: 200 }).notNull(),
    problemDescription: text('problem_description'),
    requiresVerification: boolean('requires_verification').default(true).notNull(),
    blockingHoldActive: boolean('blocking_hold_active').default(false).notNull(),

    reportedByUserId: uuid('reported_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    reportedAt: timestamp('reported_at', { withTimezone: true }).defaultNow().notNull(),

    assignedEmployeeId: uuid('assigned_employee_id').references(() => employeeProfiles.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    assignedByUserId: uuid('assigned_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }),

    startedByUserId: uuid('started_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    startedAt: timestamp('started_at', { withTimezone: true }),

    diagnosisSummary: text('diagnosis_summary'),
    workNotes: text('work_notes'),
    checklistExecutionJson: jsonb('checklist_execution_json')
      .$type<MaintenanceChecklistExecutionItem[]>()
      .default([])
      .notNull(),

    downtimeStartedAt: timestamp('downtime_started_at', { withTimezone: true }),
    downtimeEndedAt: timestamp('downtime_ended_at', { withTimezone: true }),
    downtimeMinutes: integer('downtime_minutes'),

    completedByUserId: uuid('completed_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    completedAt: timestamp('completed_at', { withTimezone: true }),

    verificationNotes: text('verification_notes'),
    verifiedByUserId: uuid('verified_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),

    releasedByUserId: uuid('released_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    releasedAt: timestamp('released_at', { withTimezone: true }),
    releaseNotes: text('release_notes'),

    closedByUserId: uuid('closed_by_user_id').references(() => users.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closureNotes: text('closure_notes'),

    cancelledByUserId: uuid('cancelled_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancellationReason: text('cancellation_reason'),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('machine_maint_orders_ticket_number_uq').on(table.ticketNumber),
    uniqueIndex('machine_maint_orders_active_occurrence_uq')
      .on(table.planId, table.nominalScheduledDate)
      .where(sql`${table.planId} IS NOT NULL AND ${table.status} <> 'CANCELLED'`),
    index('machine_maint_orders_machine_hold_idx').on(
      table.machineId,
      table.blockingHoldActive,
      table.status,
    ),
    index('machine_maint_orders_plan_due_idx').on(table.planId, table.nominalScheduledDate),
    index('machine_maint_orders_assigned_emp_idx').on(table.assignedEmployeeId),
    index('machine_maint_orders_due_date_idx').on(table.dueDate),
    index('machine_maint_orders_type_status_idx').on(table.maintenanceType, table.status),
    check(
      'machine_maint_orders_corrective_verify_chk',
      sql`${table.maintenanceType} <> 'CORRECTIVE' OR ${table.requiresVerification} = true`,
    ),
    check(
      'machine_maint_orders_pm_fields_chk',
      sql`${table.maintenanceType} <> 'PREVENTIVE' OR (${table.planId} IS NOT NULL AND ${table.nominalScheduledDate} IS NOT NULL AND ${table.occurrenceKey} IS NOT NULL)`,
    ),
    check(
      'machine_maint_orders_downtime_range_chk',
      sql`${table.downtimeEndedAt} IS NULL OR ${table.downtimeStartedAt} IS NULL OR ${table.downtimeEndedAt} >= ${table.downtimeStartedAt}`,
    ),
    check(
      'machine_maint_orders_downtime_mins_chk',
      sql`${table.downtimeMinutes} IS NULL OR ${table.downtimeMinutes} >= 0`,
    ),
    check(
      'machine_maint_orders_terminal_hold_chk',
      sql`${table.status} NOT IN ('RELEASED', 'CLOSED', 'CANCELLED') OR ${table.blockingHoldActive} = false`,
    ),
    check(
      'machine_maint_orders_self_verify_chk',
      sql`${table.verifiedByUserId} IS NULL OR ${table.completedByUserId} IS NULL OR ${table.verifiedByUserId} <> ${table.completedByUserId}`,
    ),
    check(
      'machine_maint_orders_self_release_chk',
      sql`${table.releasedByUserId} IS NULL OR ${table.completedByUserId} IS NULL OR ${table.releasedByUserId} <> ${table.completedByUserId}`,
    ),
    check(
      'machine_maint_orders_completed_actor_chk',
      sql`${table.status} NOT IN ('WORK_COMPLETED', 'VERIFIED', 'RELEASED', 'CLOSED') OR (${table.completedByUserId} IS NOT NULL AND ${table.completedAt} IS NOT NULL)`,
    ),
    check(
      'machine_maint_orders_verified_actor_chk',
      sql`${table.requiresVerification} = false OR ${table.status} NOT IN ('VERIFIED', 'RELEASED', 'CLOSED') OR (${table.verifiedByUserId} IS NOT NULL AND ${table.verifiedAt} IS NOT NULL)`,
    ),
    check(
      'machine_maint_orders_released_actor_chk',
      sql`${table.status} NOT IN ('RELEASED', 'CLOSED') OR (${table.releasedByUserId} IS NOT NULL AND ${table.releasedAt} IS NOT NULL)`,
    ),
    check(
      'machine_maint_orders_closed_actor_chk',
      sql`${table.status} <> 'CLOSED' OR (${table.closedByUserId} IS NOT NULL AND ${table.closedAt} IS NOT NULL)`,
    ),
  ],
);

/**
 * Append-only PM postponement log preserving the original nominal recurrence anchor.
 */
export const machinePmPostponements = pgTable(
  'machine_pm_postponements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    planId: uuid('plan_id')
      .notNull()
      .references(() => machineMaintenancePlans.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    maintenanceOrderId: uuid('maintenance_order_id').references(
      () => machineMaintenanceOrders.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    nominalScheduledDate: date('nominal_scheduled_date').notNull(),
    occurrenceKey: varchar('occurrence_key', { length: 120 }),
    previousDueDate: date('previous_due_date').notNull(),
    revisedDueDate: date('revised_due_date').notNull(),
    reason: text('reason').notNull(),
    requestedByUserId: uuid('requested_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    approvedByUserId: uuid('approved_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('machine_pm_postponements_plan_nominal_idx').on(
      table.planId,
      table.nominalScheduledDate,
    ),
    index('machine_pm_postponements_order_idx').on(table.maintenanceOrderId),
    check(
      'machine_pm_postponements_revised_gt_prev_chk',
      sql`${table.revisedDueDate} > ${table.previousDueDate}`,
    ),
    check(
      'machine_pm_postponements_reason_nonempty_chk',
      sql`length(btrim(${table.reason})) >= 3`,
    ),
  ],
);

/**
 * Private Document Vault linkage for maintenance breakdowns, checklists, repairs, and verifications.
 */
export const machineMaintenanceDocuments = pgTable(
  'machine_maintenance_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    maintenanceOrderId: uuid('maintenance_order_id')
      .notNull()
      .references(() => machineMaintenanceOrders.id, {
        onDelete: 'restrict',
        onUpdate: 'cascade',
      }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    documentKind: machineMaintenanceDocumentKindEnum('document_kind').notNull(),
    remarks: varchar('remarks', { length: 500 }),
    uploadedByUserId: uuid('uploaded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('machine_maint_docs_order_doc_uq').on(table.maintenanceOrderId, table.documentId),
    index('machine_maint_docs_order_idx').on(table.maintenanceOrderId),
    index('machine_maint_docs_doc_idx').on(table.documentId),
  ],
);

/**
 * Queryable append-only domain lifecycle event timeline for maintenance orders.
 */
export const machineMaintenanceOrderEvents = pgTable(
  'machine_maintenance_order_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    maintenanceOrderId: uuid('maintenance_order_id')
      .notNull()
      .references(() => machineMaintenanceOrders.id, {
        onDelete: 'restrict',
        onUpdate: 'cascade',
      }),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    fromStatus: machineMaintenanceOrderStatusEnum('from_status'),
    toStatus: machineMaintenanceOrderStatusEnum('to_status').notNull(),
    machineStatusFrom: machineOperationalStatusEnum('machine_status_from'),
    machineStatusTo: machineOperationalStatusEnum('machine_status_to'),
    summary: text('summary'),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('machine_maint_events_order_occurred_idx').on(
      table.maintenanceOrderId,
      table.occurredAt,
    ),
  ],
);
