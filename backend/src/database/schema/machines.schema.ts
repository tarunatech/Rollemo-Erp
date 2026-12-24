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
import { machineOperationalStatusEnum } from './enums.js';
import { organizations } from './organization.schema.js';
import { users } from './users.schema.js';

export interface MachinePowerRequirementSpec {
  value: number;
  unit: 'kW' | 'kVA' | 'HP';
}

export interface MachineCapacityMetricSpec {
  key: string;
  label: string;
  value: string | number;
  unit?: string | null;
}

export interface MachineTechnicalSpecifications {
  summary?: string | null;
  controller?: string | null;
  powerRequirement?: MachinePowerRequirementSpec | null;
  axesCount?: number | null;
  capacityMetrics?: MachineCapacityMetricSpec[];
  notes?: string | null;
}

/**
 * Reference master for the 8 confirmed Rollamo engineering machine categories.
 */
export const machineCategories = pgTable(
  'machine_categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    description: text('description'),
    sortOrder: integer('sort_order').default(0).notNull(),
    isSystem: boolean('is_system').default(true).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('machine_categories_code_uq').on(table.code),
    uniqueIndex('machine_categories_name_lower_uq').on(sql`lower(${table.name})`),
    check('machine_categories_code_upper_chk', sql`${table.code} = upper(btrim(${table.code}))`),
    check('machine_categories_name_nonempty_chk', sql`length(btrim(${table.name})) >= 2`),
    index('machine_categories_sort_order_idx').on(table.sortOrder),
    index('machine_categories_is_active_idx').on(table.isActive),
  ],
);

/**
 * Machine Master header registry.
 * Intentionally independent of unimplemented Work Orders, Routing, Maintenance, and EOD modules.
 * Accuracy rating in micrometres (µm) is deferred pending owner confirmation of precision and bounds.
 */
export const machines = pgTable(
  'machines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    machineCode: varchar('machine_code', { length: 64 }).notNull(),
    machineName: varchar('machine_name', { length: 200 }).notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => machineCategories.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    manufacturer: varchar('manufacturer', { length: 150 }),
    model: varchar('model', { length: 150 }),
    serialNumber: varchar('serial_number', { length: 120 }),
    assetTag: varchar('asset_tag', { length: 80 }),
    commissioningDate: date('commissioning_date'),
    locationDescription: varchar('location_description', { length: 200 }),
    specificationsJson: jsonb('specifications_json')
      .$type<MachineTechnicalSpecifications>()
      .default({})
      .notNull(),

    // Administrative operational status (no automatic production/maintenance transitions in Phase 12A.1)
    status: machineOperationalStatusEnum('status').default('IDLE').notNull(),
    statusReason: text('status_reason'),
    statusUpdatedAt: timestamp('status_updated_at', { withTimezone: true }).defaultNow().notNull(),
    statusUpdatedBy: uuid('status_updated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),

    isActive: boolean('is_active').default(true).notNull(),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    deactivatedBy: uuid('deactivated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    deactivationReason: text('deactivation_reason'),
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
    uniqueIndex('machines_org_code_lower_uq').on(
      sql`COALESCE(${table.organizationId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      sql`lower(${table.machineCode})`,
    ),
    uniqueIndex('machines_org_serial_lower_uq')
      .on(
        sql`COALESCE(${table.organizationId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
        sql`lower(${table.serialNumber})`,
      )
      .where(sql`${table.serialNumber} IS NOT NULL`),
    uniqueIndex('machines_org_asset_tag_lower_uq')
      .on(
        sql`COALESCE(${table.organizationId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
        sql`lower(${table.assetTag})`,
      )
      .where(sql`${table.assetTag} IS NOT NULL`),
    index('machines_org_id_idx').on(table.organizationId),
    index('machines_category_id_idx').on(table.categoryId),
    index('machines_status_idx').on(table.status),
    index('machines_is_active_idx').on(table.isActive),
    index('machines_name_idx').on(table.machineName),
    check('machines_code_nonempty_chk', sql`length(btrim(${table.machineCode})) >= 1`),
    check('machines_name_nonempty_chk', sql`length(btrim(${table.machineName})) >= 2`),
    check('machines_retired_inactive_chk', sql`${table.status} <> 'RETIRED' OR ${table.isActive} = false`),
    check(
      'machines_deactivated_meta_chk',
      sql`(${table.isActive} = true AND ${table.deactivatedAt} IS NULL) OR (${table.isActive} = false AND ${table.deactivatedAt} IS NOT NULL)`,
    ),
  ],
);

/**
 * Append-only operational status transition history for Machine Master records.
 */
export const machineStatusHistory = pgTable(
  'machine_status_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    machineId: uuid('machine_id')
      .notNull()
      .references(() => machines.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    fromStatus: machineOperationalStatusEnum('from_status'),
    toStatus: machineOperationalStatusEnum('to_status').notNull(),
    reason: text('reason'),
    changedBy: uuid('changed_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    changedAt: timestamp('changed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('machine_status_history_machine_changed_idx').on(table.machineId, table.changedAt),
    index('machine_status_history_to_status_idx').on(table.toStatus),
    check(
      'machine_status_history_diff_chk',
      sql`${table.fromStatus} IS NULL OR ${table.fromStatus} <> ${table.toStatus}`,
    ),
  ],
);
