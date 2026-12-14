import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { enquiries, rfqItems, rfqs } from './commercial.schema.js';
import { customers } from './customers.schema.js';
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

export const documents = pgTable(
  'documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    originalFilename: varchar('original_filename', { length: 255 }).notNull(),
    storageProvider: varchar('storage_provider', { length: 30 }).default('local').notNull(),
    storageKey: varchar('storage_key', { length: 500 }).notNull(),
    mimeType: varchar('mime_type', { length: 127 }).notNull(),
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }).notNull(),
    sha256Checksum: varchar('sha256_checksum', { length: 64 }).notNull(),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).defaultNow().notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: uuid('deleted_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
  },
  (table) => [
    unique('documents_storage_key_uq').on(table.storageKey),
    check('documents_storage_provider_chk', sql`${table.storageProvider} IN ('local', 's3')`),
    check('documents_file_size_pos_chk', sql`${table.fileSizeBytes} > 0`),
    check(
      'documents_sha256_hex_chk',
      sql`${table.sha256Checksum} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'documents_deletion_consistency_chk',
      sql`((${table.isActive} = true AND ${table.deletedAt} IS NULL AND ${table.deletedBy} IS NULL) OR (${table.isActive} = false AND ${table.deletedAt} IS NOT NULL))`,
    ),
    index('documents_uploaded_by_idx').on(table.uploadedBy),
    index('documents_sha256_idx').on(table.sha256Checksum),
    index('documents_is_active_idx').on(table.isActive),
  ],
);

/**
 * Explicit foreign-key ownership links for documents attached to commercial entities.
 * `num_nonnulls(...) = 1` guarantees every link points to exactly one real parent row.
 */
export const commercialDocumentLinks = pgTable(
  'commercial_document_links',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'restrict', onUpdate: 'cascade' }),
    customerId: uuid('customer_id').references(() => customers.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    enquiryId: uuid('enquiry_id').references(() => enquiries.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rfqId: uuid('rfq_id').references(() => rfqs.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    rfqItemId: uuid('rfq_item_id').references(() => rfqItems.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'commercial_document_links_single_owner_chk',
      sql`num_nonnulls(${table.customerId}, ${table.enquiryId}, ${table.rfqId}, ${table.rfqItemId}) = 1`,
    ),
    uniqueIndex('commercial_doc_links_doc_customer_uq')
      .on(table.documentId, table.customerId)
      .where(sql`${table.customerId} IS NOT NULL`),
    uniqueIndex('commercial_doc_links_doc_enquiry_uq')
      .on(table.documentId, table.enquiryId)
      .where(sql`${table.enquiryId} IS NOT NULL`),
    uniqueIndex('commercial_doc_links_doc_rfq_uq')
      .on(table.documentId, table.rfqId)
      .where(sql`${table.rfqId} IS NOT NULL`),
    uniqueIndex('commercial_doc_links_doc_rfq_item_uq')
      .on(table.documentId, table.rfqItemId)
      .where(sql`${table.rfqItemId} IS NOT NULL`),
    index('commercial_doc_links_document_idx').on(table.documentId),
    index('commercial_doc_links_customer_idx').on(table.customerId),
    index('commercial_doc_links_enquiry_idx').on(table.enquiryId),
    index('commercial_doc_links_rfq_idx').on(table.rfqId),
    index('commercial_doc_links_rfq_item_idx').on(table.rfqItemId),
  ],
);
