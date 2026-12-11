import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { employmentStatusEnum, userStatusEnum } from './enums.js';

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: varchar('email', { length: 255 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    status: userStatusEnum('status').default('ACTIVE').notNull(),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('users_email_lower_uq').on(sql`lower(${table.email})`),
    index('users_status_idx').on(table.status),
  ],
);

export const employeeProfiles = pgTable(
  'employee_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    employeeCode: varchar('employee_code', { length: 50 }).notNull(),
    firstName: varchar('first_name', { length: 100 }).notNull(),
    lastName: varchar('last_name', { length: 100 }).notNull(),
    designation: varchar('designation', { length: 120 }),
    department: varchar('department', { length: 120 }),
    phone: varchar('phone', { length: 30 }),
    email: varchar('email', { length: 255 }),
    employmentStatus: employmentStatusEnum('employment_status').default('ACTIVE').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('employee_profiles_user_id_uq').on(table.userId),
    uniqueIndex('employee_profiles_code_lower_uq').on(sql`lower(${table.employeeCode})`),
    index('employee_profiles_is_active_idx').on(table.isActive),
    index('employee_profiles_department_idx').on(table.department),
    index('employee_profiles_employment_status_idx').on(table.employmentStatus),
  ],
);
