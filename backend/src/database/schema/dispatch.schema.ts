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
import { customers } from './customers.schema.js';
import { deliveryChallanStatusEnum } from './enums.js';
import {
  inventoryIssueAllocations,
  inventoryIssues,
  inventoryItemConfigs,
  inventoryLots,
} from './inventory.schema.js';
import { organizations } from './organization.schema.js';
import { qcFinishedGoodsEligibility } from './quality.schema.js';
import {
  salesOrderDeliverySchedules,
  salesOrderHeaders,
  salesOrderItems,
  type SalesOrderAddressSnapshot,
} from './salesOrders.schema.js';
import { users } from './users.schema.js';

/**
 * 1. Delivery Challans (`DELIVERY_CHALLAN`, prefix `DC`).
 */
export const deliveryChallans = pgTable(
  'delivery_challans',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    challanNumber: varchar('challan_number', { length: 64 }).notNull(),
    status: deliveryChallanStatusEnum('status').default('DRAFT').notNull(),
    salesOrderId: uuid('sales_order_id').notNull(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    challanDate: date('challan_date').notNull(),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
    dispatchedBy: uuid('dispatched_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    deliveredBy: uuid('delivered_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    deliveryConfirmationNotes: text('delivery_confirmation_notes'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    cancellationReason: text('cancellation_reason'),
    vehicleNumber: varchar('vehicle_number', { length: 60 }),
    transporterName: varchar('transporter_name', { length: 160 }),
    lrNumber: varchar('lr_number', { length: 100 }),
    deliveryAddressSnapshot: jsonb('delivery_address_snapshot').$type<SalesOrderAddressSnapshot | null>(),
    notes: text('notes'),
    idempotencyKey: varchar('idempotency_key', { length: 120 }),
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
    unique('delivery_challans_org_id_uq').on(table.organizationId, table.id),
    unique('delivery_challans_org_num_uq').on(table.organizationId, table.challanNumber),
    uniqueIndex('delivery_challans_org_idem_uq')
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    foreignKey({
      name: 'delivery_challans_org_so_fk',
      columns: [table.salesOrderId, table.organizationId],
      foreignColumns: [salesOrderHeaders.id, salesOrderHeaders.organizationId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    index('delivery_challans_org_status_idx').on(table.organizationId, table.status, table.challanDate),
    index('delivery_challans_org_so_idx').on(table.organizationId, table.salesOrderId),
    index('delivery_challans_org_cust_idx').on(table.organizationId, table.customerId),
  ],
);

/**
 * 2. Delivery Challan Lines.
 */
export const deliveryChallanLines = pgTable(
  'delivery_challan_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    deliveryChallanId: uuid('delivery_challan_id').notNull(),
    lineNumber: integer('line_number').notNull(),
    salesOrderItemId: uuid('sales_order_item_id')
      .notNull()
      .references(() => salesOrderItems.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    salesOrderScheduleId: uuid('sales_order_schedule_id').references(
      () => salesOrderDeliverySchedules.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    itemConfigId: uuid('item_config_id').notNull(),
    requestedLotId: uuid('requested_lot_id'),
    qcEligibilityId: uuid('qc_eligibility_id'),
    inventoryIssueId: uuid('inventory_issue_id'),
    itemDescription: varchar('item_description', { length: 255 }).notNull(),
    uom: varchar('uom', { length: 30 }).default('NOS').notNull(),
    dispatchedQty: numeric('dispatched_qty', { precision: 14, scale: 3 }).notNull(),
    deliveredQty: numeric('delivered_qty', { precision: 14, scale: 3 }).default('0.000').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('delivery_challan_lines_org_id_uq').on(table.organizationId, table.id),
    unique('delivery_challan_lines_ch_line_uq').on(table.deliveryChallanId, table.lineNumber),
    foreignKey({
      name: 'delivery_challan_lines_org_ch_fk',
      columns: [table.organizationId, table.deliveryChallanId],
      foreignColumns: [deliveryChallans.organizationId, deliveryChallans.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
    foreignKey({
      name: 'delivery_challan_lines_org_item_cfg_fk',
      columns: [table.organizationId, table.itemConfigId],
      foreignColumns: [inventoryItemConfigs.organizationId, inventoryItemConfigs.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'delivery_challan_lines_org_req_lot_fk',
      columns: [table.organizationId, table.requestedLotId],
      foreignColumns: [inventoryLots.organizationId, inventoryLots.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'delivery_challan_lines_org_qc_elig_fk',
      columns: [table.organizationId, table.qcEligibilityId],
      foreignColumns: [qcFinishedGoodsEligibility.organizationId, qcFinishedGoodsEligibility.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'delivery_challan_lines_org_issue_fk',
      columns: [table.organizationId, table.inventoryIssueId],
      foreignColumns: [inventoryIssues.organizationId, inventoryIssues.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'delivery_challan_lines_qty_chk',
      sql`${table.dispatchedQty} > 0 AND ${table.deliveredQty} >= 0 AND ${table.deliveredQty} <= ${table.dispatchedQty}`,
    ),
    index('delivery_challan_lines_ch_idx').on(table.deliveryChallanId),
    index('delivery_challan_lines_so_item_idx').on(table.salesOrderItemId),
  ],
);

/**
 * 3. Delivery Challan FIFO Lot Allocations (traceability from challan line -> exact lot & issue allocation).
 */
export const deliveryChallanLotAllocations = pgTable(
  'delivery_challan_lot_allocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    deliveryChallanLineId: uuid('delivery_challan_line_id').notNull(),
    inventoryLotId: uuid('inventory_lot_id').notNull(),
    inventoryIssueAllocationId: uuid('inventory_issue_allocation_id').references(
      () => inventoryIssueAllocations.id,
      { onDelete: 'restrict', onUpdate: 'cascade' },
    ),
    lotNumberSnapshot: varchar('lot_number_snapshot', { length: 80 }).notNull(),
    allocatedQty: numeric('allocated_qty', { precision: 14, scale: 4 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: 'dc_lot_alloc_org_line_fk',
      columns: [table.organizationId, table.deliveryChallanLineId],
      foreignColumns: [deliveryChallanLines.organizationId, deliveryChallanLines.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
    foreignKey({
      name: 'dc_lot_alloc_org_lot_fk',
      columns: [table.organizationId, table.inventoryLotId],
      foreignColumns: [inventoryLots.organizationId, inventoryLots.id],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check('dc_lot_alloc_qty_pos_chk', sql`${table.allocatedQty} > 0`),
    index('dc_lot_alloc_line_idx').on(table.deliveryChallanLineId),
    index('dc_lot_alloc_lot_idx').on(table.inventoryLotId),
  ],
);

/**
 * 4. Append-Only Delivery Challan History.
 */
export const deliveryChallanHistory = pgTable(
  'delivery_challan_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    deliveryChallanId: uuid('delivery_challan_id').notNull(),
    fromStatus: varchar('from_status', { length: 40 }),
    toStatus: varchar('to_status', { length: 40 }).notNull(),
    action: varchar('action', { length: 64 }).notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    notes: text('notes'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      name: 'dc_history_org_ch_fk',
      columns: [table.organizationId, table.deliveryChallanId],
      foreignColumns: [deliveryChallans.organizationId, deliveryChallans.id],
    })
      .onDelete('cascade')
      .onUpdate('cascade'),
    index('dc_history_org_ch_idx').on(
      table.organizationId,
      table.deliveryChallanId,
      table.createdAt,
    ),
  ],
);
