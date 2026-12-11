import { boolean, index, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { notificationCategoryEnum } from './enums.js';
import { users } from './users.schema.js';

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recipientUserId: uuid('recipient_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade', onUpdate: 'cascade' }),
    category: notificationCategoryEnum('category').default('ADMIN').notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    message: text('message').notNull(),
    entityType: varchar('entity_type', { length: 80 }),
    entityId: varchar('entity_id', { length: 120 }),
    isRead: boolean('is_read').default(false).notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('notifications_recipient_read_created_idx').on(
      table.recipientUserId,
      table.isRead,
      table.createdAt,
    ),
    index('notifications_recipient_created_idx').on(table.recipientUserId, table.createdAt),
  ],
);
