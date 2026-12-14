import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { customerTypeEnum } from './enums.js';
import { users } from './users.schema.js';

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    customerCode: varchar('customer_code', { length: 50 }).notNull(),
    name: varchar('name', { length: 200 }).notNull(),
    legalName: varchar('legal_name', { length: 255 }),
    customerType: customerTypeEnum('customer_type').default('PROSPECT').notNull(),
    gstin: varchar('gstin', { length: 30 }),
    taxRegistrationNumber: varchar('tax_registration_number', { length: 60 }),
    pan: varchar('pan', { length: 20 }),
    billingAddress: text('billing_address'),
    billingCity: varchar('billing_city', { length: 100 }),
    billingState: varchar('billing_state', { length: 100 }),
    billingCountry: varchar('billing_country', { length: 100 }).default('India').notNull(),
    billingPostalCode: varchar('billing_postal_code', { length: 20 }),
    shippingAddress: text('shipping_address'),
    shippingCity: varchar('shipping_city', { length: 100 }),
    shippingState: varchar('shipping_state', { length: 100 }),
    shippingCountry: varchar('shipping_country', { length: 100 }),
    shippingPostalCode: varchar('shipping_postal_code', { length: 20 }),
    currency: varchar('currency', { length: 10 }).default('INR').notNull(),
    paymentTerms: varchar('payment_terms', { length: 120 }),
    creditDays: integer('credit_days'),
    isActive: boolean('is_active').default(true).notNull(),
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
    uniqueIndex('customers_code_lower_uq').on(sql`lower(${table.customerCode})`),
    check(
      'customers_credit_days_chk',
      sql`${table.creditDays} IS NULL OR ${table.creditDays} >= 0`,
    ),
    index('customers_name_idx').on(table.name),
    index('customers_type_idx').on(table.customerType),
    index('customers_is_active_idx').on(table.isActive),
    index('customers_gstin_idx').on(table.gstin),
  ],
);

export const customerContacts = pgTable(
  'customer_contacts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    name: varchar('name', { length: 150 }).notNull(),
    designation: varchar('designation', { length: 120 }),
    email: varchar('email', { length: 255 }),
    phone: varchar('phone', { length: 40 }),
    isPrimary: boolean('is_primary').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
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
    unique('customer_contacts_id_customer_uq').on(table.id, table.customerId),
    uniqueIndex('customer_contacts_primary_active_uq')
      .on(table.customerId)
      .where(sql`${table.isPrimary} = true AND ${table.isActive} = true`),
    index('customer_contacts_customer_id_idx').on(table.customerId),
    index('customer_contacts_email_lower_idx').on(sql`lower(${table.email})`),
    index('customer_contacts_is_active_idx').on(table.isActive),
  ],
);
