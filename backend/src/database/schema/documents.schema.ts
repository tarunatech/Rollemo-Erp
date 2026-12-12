import {
  boolean,
  index,
  integer,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './users.schema.js';

export const storedDocuments = pgTable(
  'stored_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    module: varchar('module', { length: 64 }).notNull(),
    entityType: varchar('entity_type', { length: 64 }).notNull(),
    entityId: varchar('entity_id', { length: 120 }).notNull(),
    documentCategory: varchar('document_category', { length: 80 }).notNull(),
    originalFileName: varchar('original_file_name', { length: 255 }).notNull(),
    storedFileName: varchar('stored_file_name', { length: 255 }).notNull(),
    storageRelativePath: varchar('storage_relative_path', { length: 500 }).notNull(),
    mimeType: varchar('mime_type', { length: 120 }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    revision: integer('revision').default(1).notNull(),
    uploadedBy: uuid('uploaded_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('stored_documents_entity_idx').on(table.module, table.entityType, table.entityId),
    index('stored_documents_uploaded_by_idx').on(table.uploadedBy),
    index('stored_documents_is_active_idx').on(table.isActive),
  ],
);
