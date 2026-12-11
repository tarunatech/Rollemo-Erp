import {
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: varchar('name', { length: 200 }).notNull(),
    legalName: varchar('legal_name', { length: 255 }).notNull(),
    code: varchar('code', { length: 50 }).notNull(),
    gstin: varchar('gstin', { length: 30 }),
    registeredAddress: text('registered_address'),
    country: varchar('country', { length: 100 }).default('India').notNull(),
    state: varchar('state', { length: 100 }),
    city: varchar('city', { length: 100 }),
    contactEmail: varchar('contact_email', { length: 255 }),
    contactNumber: varchar('contact_number', { length: 40 }),
    website: varchar('website', { length: 255 }),
    defaultCurrency: varchar('default_currency', { length: 10 }).default('INR').notNull(),
    timezone: varchar('timezone', { length: 80 }).default('Asia/Kolkata').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('organizations_code_uq').on(table.code),
    index('organizations_is_active_idx').on(table.isActive),
  ],
);
