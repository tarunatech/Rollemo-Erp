import { index, jsonb, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { securityEventTypeEnum } from './enums.js';
import { sessions } from './sessions.schema.js';
import { users } from './users.schema.js';

export const securityEvents = pgTable(
  'security_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    sessionId: uuid('session_id').references(() => sessions.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    eventType: securityEventTypeEnum('event_type').notNull(),
    ipAddress: varchar('ip_address', { length: 64 }),
    userAgent: text('user_agent'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('security_events_user_id_created_at_idx').on(table.userId, table.createdAt),
    index('security_events_session_id_idx').on(table.sessionId),
    index('security_events_event_type_created_at_idx').on(table.eventType, table.createdAt),
    index('security_events_created_at_idx').on(table.createdAt),
  ],
);
