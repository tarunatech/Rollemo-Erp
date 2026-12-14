import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { customerContacts, customers } from './customers.schema.js';
import {
  commercialActivityTypeEnum,
  enquiryPriorityEnum,
  enquirySourceEnum,
  enquiryStatusEnum,
  followUpStatusEnum,
  rfqItemStatusEnum,
  rfqStatusEnum,
} from './enums.js';
import { users } from './users.schema.js';

export const enquiries = pgTable(
  'enquiries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    enquiryNumber: varchar('enquiry_number', { length: 64 }).notNull(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    contactId: uuid('contact_id'),
    subject: varchar('subject', { length: 255 }).notNull(),
    description: text('description'),
    source: enquirySourceEnum('source').default('DIRECT').notNull(),
    priority: enquiryPriorityEnum('priority').default('MEDIUM').notNull(),
    status: enquiryStatusEnum('status').default('NEW').notNull(),
    assignedToUserId: uuid('assigned_to_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
    targetQuoteDate: timestamp('target_quote_date', { withTimezone: true }),
    closureReason: text('closure_reason'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedByUserId: uuid('closed_by_user_id').references(() => users.id, {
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
    unique('enquiries_enquiry_number_uq').on(table.enquiryNumber),
    unique('enquiries_id_customer_uq').on(table.id, table.customerId),
    foreignKey({
      name: 'enquiries_contact_customer_fk',
      columns: [table.contactId, table.customerId],
      foreignColumns: [customerContacts.id, customerContacts.customerId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'enquiries_closure_consistency_chk',
      sql`((${table.status} IN ('WON', 'LOST', 'CLOSED', 'CANCELLED') AND ${table.closedAt} IS NOT NULL) OR (${table.status} NOT IN ('WON', 'LOST', 'CLOSED', 'CANCELLED') AND ${table.closedAt} IS NULL AND ${table.closedByUserId} IS NULL))`,
    ),
    index('enquiries_customer_id_idx').on(table.customerId),
    index('enquiries_contact_id_idx').on(table.contactId),
    index('enquiries_status_idx').on(table.status),
    index('enquiries_priority_idx').on(table.priority),
    index('enquiries_assigned_to_idx').on(table.assignedToUserId),
    index('enquiries_received_at_idx').on(table.receivedAt),
    index('enquiries_target_quote_date_idx').on(table.targetQuoteDate),
  ],
);

/**
 * Customer RFQs.
 * `enquiryId` is normally linked to the originating enquiry; it is nullable only for
 * standalone RFQs issued directly by existing active customers without a preceding enquiry.
 */
export const rfqs = pgTable(
  'rfqs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    rfqNumber: varchar('rfq_number', { length: 64 }).notNull(),
    customerRfqRef: varchar('customer_rfq_ref', { length: 120 }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    enquiryId: uuid('enquiry_id'),
    contactId: uuid('contact_id'),
    rfqDate: timestamp('rfq_date', { withTimezone: true }).defaultNow().notNull(),
    submissionDeadline: timestamp('submission_deadline', { withTimezone: true }),
    status: rfqStatusEnum('status').default('DRAFT').notNull(),
    assignedToUserId: uuid('assigned_to_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    commercialTerms: text('commercial_terms'),
    deliveryExpectations: text('delivery_expectations'),
    currency: varchar('currency', { length: 10 }).default('INR').notNull(),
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
    unique('rfqs_rfq_number_uq').on(table.rfqNumber),
    foreignKey({
      name: 'rfqs_enquiry_customer_fk',
      columns: [table.enquiryId, table.customerId],
      foreignColumns: [enquiries.id, enquiries.customerId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    foreignKey({
      name: 'rfqs_contact_customer_fk',
      columns: [table.contactId, table.customerId],
      foreignColumns: [customerContacts.id, customerContacts.customerId],
    })
      .onDelete('restrict')
      .onUpdate('cascade'),
    check(
      'rfqs_deadline_after_date_chk',
      sql`${table.submissionDeadline} IS NULL OR ${table.submissionDeadline} >= ${table.rfqDate}`,
    ),
    index('rfqs_customer_id_idx').on(table.customerId),
    index('rfqs_enquiry_id_idx').on(table.enquiryId),
    uniqueIndex('rfqs_enquiry_id_active_uq')
      .on(table.enquiryId)
      .where(sql`${table.enquiryId} IS NOT NULL AND ${table.status} <> 'CANCELLED'`),
    index('rfqs_contact_id_idx').on(table.contactId),
    index('rfqs_status_idx').on(table.status),
    index('rfqs_assigned_to_idx').on(table.assignedToUserId),
    index('rfqs_deadline_idx').on(table.submissionDeadline),
    index('rfqs_customer_ref_idx').on(table.customerRfqRef),
  ],
);

export const rfqItems = pgTable(
  'rfq_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    rfqId: uuid('rfq_id')
      .notNull()
      .references(() => rfqs.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    lineNumber: integer('line_number').notNull(),
    customerPartNumber: varchar('customer_part_number', { length: 120 }).notNull(),
    partName: varchar('part_name', { length: 200 }).notNull(),
    description: text('description'),
    materialSpec: varchar('material_spec', { length: 200 }),
    quantity: numeric('quantity', { precision: 14, scale: 3 }).notNull(),
    uom: varchar('uom', { length: 30 }).default('NOS').notNull(),
    targetPrice: numeric('target_price', { precision: 14, scale: 4 }),
    toolingType: varchar('tooling_type', { length: 120 }),
    technicalNotes: text('technical_notes'),
    status: rfqItemStatusEnum('status').default('PENDING_REVIEW').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('rfq_items_id_rfq_uq').on(table.id, table.rfqId),
    unique('rfq_items_rfq_line_uq').on(table.rfqId, table.lineNumber),
    check('rfq_items_line_number_chk', sql`${table.lineNumber} >= 1`),
    check('rfq_items_quantity_pos_chk', sql`${table.quantity} > 0`),
    check(
      'rfq_items_target_price_chk',
      sql`${table.targetPrice} IS NULL OR ${table.targetPrice} >= 0`,
    ),
    index('rfq_items_rfq_id_idx').on(table.rfqId),
    index('rfq_items_part_number_idx').on(table.customerPartNumber),
    index('rfq_items_status_idx').on(table.status),
  ],
);

export const commercialActivities = pgTable(
  'commercial_activities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    enquiryId: uuid('enquiry_id').references(() => enquiries.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rfqId: uuid('rfq_id').references(() => rfqs.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    activityType: commercialActivityTypeEnum('activity_type').notNull(),
    summary: varchar('summary', { length: 500 }).notNull(),
    details: text('details'),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).defaultNow().notNull(),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'commercial_activities_target_chk',
      sql`num_nonnulls(${table.enquiryId}, ${table.rfqId}) = 1`,
    ),
    index('commercial_activities_enquiry_idx').on(table.enquiryId, table.occurredAt),
    index('commercial_activities_rfq_idx').on(table.rfqId, table.occurredAt),
    index('commercial_activities_type_idx').on(table.activityType),
  ],
);

export const commercialFollowups = pgTable(
  'commercial_followups',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    enquiryId: uuid('enquiry_id').references(() => enquiries.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rfqId: uuid('rfq_id').references(() => rfqs.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    assignedToUserId: uuid('assigned_to_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    status: followUpStatusEnum('status').default('PENDING').notNull(),
    notes: text('notes'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    completedByUserId: uuid('completed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'commercial_followups_target_chk',
      sql`num_nonnulls(${table.enquiryId}, ${table.rfqId}) = 1`,
    ),
    check(
      'commercial_followups_completion_chk',
      sql`((${table.status} = 'COMPLETED' AND ${table.completedAt} IS NOT NULL) OR (${table.status} <> 'COMPLETED' AND ${table.completedAt} IS NULL AND ${table.completedByUserId} IS NULL))`,
    ),
    index('commercial_followups_assigned_status_due_idx').on(
      table.assignedToUserId,
      table.status,
      table.dueAt,
    ),
    index('commercial_followups_status_due_idx').on(table.status, table.dueAt),
    index('commercial_followups_enquiry_idx').on(table.enquiryId),
    index('commercial_followups_rfq_idx').on(table.rfqId),
  ],
);
