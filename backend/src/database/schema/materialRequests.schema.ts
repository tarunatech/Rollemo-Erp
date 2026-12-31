import { sql } from 'drizzle-orm';
import {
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
} from 'drizzle-orm/pg-core';
import {
  invItemKindEnum,
  materialRequestLineStatusEnum,
  materialRequestSourceTypeEnum,
  materialRequestStatusEnum,
} from './enums.js';
import { inventoryIssues, inventoryItemConfigs, inventoryReservations } from './inventory.schema.js';
import { parts, rawMaterialSizes, rawMaterials } from './itemMaster.schema.js';
import { mrpPlanRuns, mrpPlans, mrpRequirements, mrpShortages } from './mrp.schema.js';
import { organizations } from './organization.schema.js';
import { productionWorkOrders } from './production.schema.js';
import { users } from './users.schema.js';

/**
 * 1. Material Request header (`MATERIAL_REQUEST`, prefix `MR`).
 * Owns operational material requisition lifecycle without mutating Inventory balances or ledgers.
 * Procurement (Module 15) integration remains explicitly unavailable until implemented.
 */
export const materialRequests = pgTable(
  'material_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    requestNumber: varchar('request_number', { length: 64 }).notNull(),
    sourceType: materialRequestSourceTypeEnum('source_type').default('MANUAL').notNull(),
    status: materialRequestStatusEnum('status').default('DRAFT').notNull(),
    requestingDepartment: varchar('requesting_department', { length: 120 }).notNull(),
    requestedByUserId: uuid('requested_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    workOrderId: uuid('work_order_id').references(() => productionWorkOrders.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    mrpPlanId: uuid('mrp_plan_id').references(() => mrpPlans.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    mrpPlanRunId: uuid('mrp_plan_run_id').references(() => mrpPlanRuns.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    requiredByDate: date('required_by_date').notNull(),
    purpose: varchar('purpose', { length: 240 }).notNull(),
    remarks: text('remarks'),
    procurementIntegrationStatus: varchar('procurement_integration_status', { length: 48 })
      .default('UNAVAILABLE_MODULE_NOT_IMPLEMENTED')
      .notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
    submittedByUserId: uuid('submitted_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNotes: text('review_notes'),
    cancelledByUserId: uuid('cancelled_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancellationReason: text('cancellation_reason'),
    fulfilledAt: timestamp('fulfilled_at', { withTimezone: true }),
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
    unique('mr_org_id_uq').on(table.organizationId, table.id),
    unique('mr_org_number_uq').on(table.organizationId, table.requestNumber),
    uniqueIndex('mr_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    check('mr_dept_nonempty_chk', sql`char_length(btrim(${table.requestingDepartment})) >= 2`),
    check('mr_purpose_nonempty_chk', sql`char_length(btrim(${table.purpose})) >= 2`),
    index('mr_org_status_date_idx').on(
      table.organizationId,
      table.status,
      table.requiredByDate,
    ),
    index('mr_org_mrp_run_idx').on(table.organizationId, table.mrpPlanRunId),
    index('mr_org_wo_idx').on(table.organizationId, table.workOrderId),
  ],
);

/**
 * 2. Material Request line items with optional MRP shortage traceability
 * and Inventory fulfilment links (without directly modifying stock balances).
 */
export const materialRequestLines = pgTable(
  'material_request_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    materialRequestId: uuid('material_request_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    itemKind: invItemKindEnum('item_kind').notNull(),
    itemConfigId: uuid('item_config_id').references(() => inventoryItemConfigs.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    partId: uuid('part_id').references(() => parts.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rawMaterialId: uuid('raw_material_id').references(() => rawMaterials.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rawMaterialSizeId: uuid('raw_material_size_id').references(() => rawMaterialSizes.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    itemKey: varchar('item_key', { length: 80 }).notNull(),
    itemCodeSnapshot: varchar('item_code_snapshot', { length: 120 }).notNull(),
    itemNameSnapshot: varchar('item_name_snapshot', { length: 255 }).notNull(),
    uom: varchar('uom', { length: 30 }).notNull(),
    requestedQty: numeric('requested_qty', { precision: 14, scale: 4 }).notNull(),
    approvedQty: numeric('approved_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    fulfilledQty: numeric('fulfilled_qty', { precision: 14, scale: 4 }).default('0.0000').notNull(),
    availableQtySnapshot: numeric('available_qty_snapshot', { precision: 14, scale: 4 })
      .default('0.0000')
      .notNull(),
    mrpShortageId: uuid('mrp_shortage_id').references(() => mrpShortages.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    mrpRequirementId: uuid('mrp_requirement_id').references(() => mrpRequirements.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    inventoryIssueId: uuid('inventory_issue_id').references(() => inventoryIssues.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    inventoryReservationId: uuid('inventory_reservation_id').references(
      () => inventoryReservations.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    lineStatus: materialRequestLineStatusEnum('line_status').default('PENDING').notNull(),
    requiredByDate: date('required_by_date'),
    remarks: text('remarks'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('mr_lines_org_id_uq').on(table.organizationId, table.id),
    unique('mr_lines_req_num_uq').on(table.materialRequestId, table.lineNumber),
    foreignKey({
      name: 'mr_lines_org_req_fk',
      columns: [table.organizationId, table.materialRequestId],
      foreignColumns: [materialRequests.organizationId, materialRequests.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('mr_lines_num_pos_chk', sql`${table.lineNumber} >= 1`),
    check(
      'mr_lines_qty_bounds_chk',
      sql`${table.requestedQty} > 0 AND ${table.approvedQty} >= 0 AND ${table.approvedQty} <= ${table.requestedQty} AND ${table.fulfilledQty} >= 0 AND ${table.fulfilledQty} <= ${table.approvedQty}`,
    ),
    check(
      'mr_lines_item_xor_chk',
      sql`(${table.itemKind} = 'PART' AND ${table.partId} IS NOT NULL AND ${table.rawMaterialId} IS NULL AND ${table.rawMaterialSizeId} IS NULL) OR (${table.itemKind} = 'RAW_MATERIAL_SIZE' AND ${table.partId} IS NULL AND ${table.rawMaterialId} IS NOT NULL AND ${table.rawMaterialSizeId} IS NOT NULL)`,
    ),
    index('mr_lines_org_req_idx').on(table.organizationId, table.materialRequestId),
    index('mr_lines_org_mrp_shortage_idx').on(table.organizationId, table.mrpShortageId),
  ],
);

/**
 * 3. Append-only Material Request lifecycle history & audit timeline.
 */
export const materialRequestHistory = pgTable(
  'material_request_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    materialRequestId: uuid('material_request_id').notNull(),
    action: varchar('action', { length: 64 }).notNull(),
    fromStatus: materialRequestStatusEnum('from_status'),
    toStatus: materialRequestStatusEnum('to_status').notNull(),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    notes: text('notes'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: 'mr_hist_org_req_fk',
      columns: [table.organizationId, table.materialRequestId],
      foreignColumns: [materialRequests.organizationId, materialRequests.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    index('mr_hist_org_req_idx').on(
      table.organizationId,
      table.materialRequestId,
      table.createdAt,
    ),
  ],
);
