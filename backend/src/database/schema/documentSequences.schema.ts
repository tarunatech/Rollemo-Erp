import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { documentResetCycleEnum } from './enums.js';

export const documentSequences = pgTable(
  'document_sequences',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    documentType: varchar('document_type', { length: 64 }).notNull(),
    prefix: varchar('prefix', { length: 20 }).notNull(),
    padding: integer('padding').default(6).notNull(),
    resetCycle: documentResetCycleEnum('reset_cycle').default('CALENDAR_YEAR').notNull(),
    currentPeriod: varchar('current_period', { length: 16 }).notNull(),
    nextNumber: integer('next_number').default(1).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('document_sequences_document_type_uq').on(table.documentType),
    check('document_sequences_padding_chk', sql`${table.padding} >= 1 AND ${table.padding} <= 12`),
    check('document_sequences_next_number_chk', sql`${table.nextNumber} >= 1`),
    index('document_sequences_is_active_idx').on(table.isActive),
  ],
);
