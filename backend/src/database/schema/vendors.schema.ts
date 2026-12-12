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
import {
  msmeCategoryEnum,
  paymentMethodEnum,
  vendorAddressTypeEnum,
  vendorStatusEnum,
  vendorTypeEnum,
} from './enums.js';
import { users } from './users.schema.js';

export const vendorCategories = pgTable(
  'vendor_categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 64 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    description: text('description'),
    isSystem: boolean('is_system').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('vendor_categories_code_uq').on(table.code),
    check('vendor_categories_code_upper_chk', sql`${table.code} = upper(btrim(${table.code}))`),
    index('vendor_categories_is_active_idx').on(table.isActive),
  ],
);

export const vendors = pgTable(
  'vendors',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    vendorCode: varchar('vendor_code', { length: 50 }).notNull(),
    legalName: varchar('legal_name', { length: 255 }).notNull(),
    displayName: varchar('display_name', { length: 255 }).notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => vendorCategories.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    vendorType: vendorTypeEnum('vendor_type').default('MANUFACTURER').notNull(),
    description: text('description'),
    website: varchar('website', { length: 255 }),
    registrationDate: timestamp('registration_date', { withTimezone: true }),
    status: vendorStatusEnum('status').default('ACTIVE').notNull(),
    statusReason: text('status_reason'),
    remarks: text('remarks'),

    // Tax & Registration
    gstin: varchar('gstin', { length: 15 }),
    pan: varchar('pan', { length: 10 }),
    cin: varchar('cin', { length: 21 }),
    msmeNumber: varchar('msme_number', { length: 40 }),
    msmeCategory: msmeCategoryEnum('msme_category'),
    otherRegistrations: text('other_registrations'),

    // Commercial Information
    defaultCurrency: varchar('default_currency', { length: 10 }).default('INR').notNull(),
    paymentTerms: varchar('payment_terms', { length: 120 }),
    creditPeriodDays: integer('credit_period_days').default(0).notNull(),
    preferredPaymentMethod: paymentMethodEnum('preferred_payment_method'),
    taxInfo: text('tax_info'),
    tdsApplicable: boolean('tds_applicable').default(false).notNull(),
    commercialRemarks: text('commercial_remarks'),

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
    uniqueIndex('vendors_code_lower_uq').on(sql`lower(${table.vendorCode})`),
    uniqueIndex('vendors_gstin_lower_uq')
      .on(sql`lower(${table.gstin})`)
      .where(sql`${table.gstin} IS NOT NULL`),
    uniqueIndex('vendors_pan_lower_uq')
      .on(sql`lower(${table.pan})`)
      .where(sql`${table.pan} IS NOT NULL`),
    check('vendors_credit_period_chk', sql`${table.creditPeriodDays} >= 0`),
    index('vendors_category_id_idx').on(table.categoryId),
    index('vendors_status_idx').on(table.status),
    index('vendors_display_name_idx').on(table.displayName),
  ],
);

export const vendorContacts = pgTable(
  'vendor_contacts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    name: varchar('name', { length: 150 }).notNull(),
    designation: varchar('designation', { length: 120 }),
    department: varchar('department', { length: 120 }),
    email: varchar('email', { length: 255 }),
    mobile: varchar('mobile', { length: 30 }),
    alternatePhone: varchar('alternate_phone', { length: 30 }),
    isPrimary: boolean('is_primary').default(false).notNull(),
    remarks: text('remarks'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('vendor_contacts_vendor_id_idx').on(table.vendorId),
    uniqueIndex('vendor_contacts_one_primary_uq')
      .on(table.vendorId)
      .where(sql`${table.isPrimary} = true`),
  ],
);

export const vendorAddresses = pgTable(
  'vendor_addresses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    addressType: vendorAddressTypeEnum('address_type').default('REGISTERED').notNull(),
    addressLine1: varchar('address_line1', { length: 255 }).notNull(),
    addressLine2: varchar('address_line2', { length: 255 }),
    country: varchar('country', { length: 100 }).default('India').notNull(),
    state: varchar('state', { length: 100 }).notNull(),
    city: varchar('city', { length: 100 }).notNull(),
    district: varchar('district', { length: 100 }),
    pinCode: varchar('pin_code', { length: 20 }).notNull(),
    isDefault: boolean('is_default').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('vendor_addresses_vendor_id_idx').on(table.vendorId),
    index('vendor_addresses_city_state_idx').on(table.city, table.state),
    uniqueIndex('vendor_addresses_one_default_per_type_uq')
      .on(table.vendorId, table.addressType)
      .where(sql`${table.isDefault} = true`),
  ],
);

export const vendorBankAccounts = pgTable(
  'vendor_bank_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    bankName: varchar('bank_name', { length: 150 }).notNull(),
    branchName: varchar('branch_name', { length: 150 }),
    accountHolderName: varchar('account_holder_name', { length: 150 }).notNull(),
    accountNumber: varchar('account_number', { length: 64 }).notNull(),
    ifscCode: varchar('ifsc_code', { length: 20 }).notNull(),
    isPrimary: boolean('is_primary').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('vendor_bank_accounts_vendor_id_idx').on(table.vendorId)],
);
