import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { settingCategoryEnum } from './enums.js';
import { users } from './users.schema.js';

export const organizationSettings = pgTable(
  'organization_settings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    category: settingCategoryEnum('category').notNull(),
    key: varchar('key', { length: 120 }).notNull(),
    value: jsonb('value').$type<unknown>().notNull(),
    description: text('description'),
    isPublic: boolean('is_public').default(false).notNull(),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('organization_settings_key_uq').on(table.key),
    index('organization_settings_category_idx').on(table.category),
  ],
);
