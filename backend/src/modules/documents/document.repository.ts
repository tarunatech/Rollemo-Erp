import crypto from 'node:crypto';
import { and, desc, eq, lt, ne, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import {
  commercialDocumentLinks,
  dfmObservations,
  dfmReviews,
  documents,
  engineeringDrawingRevisions,
  quotationDocuments,
} from '../../database/schema/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import type { CommercialOwnerType } from './ownershipAdapter.js';
import type { StorageProviderName } from './storage/storageProvider.js';

export interface PersistedDocumentRecord {
  id: string;
  originalFilename: string;
  storageProvider: StorageProviderName;
  storageKey: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  uploadedBy: string;
  uploadedAt: Date;
  isActive: boolean;
  deletedAt: Date | null;
  deletedBy: string | null;
}

export interface PersistedDocumentLinkRecord {
  id: string;
  documentId: string;
  customerId: string | null;
  enquiryId: string | null;
  rfqId: string | null;
  rfqItemId: string | null;
  createdBy: string | null;
  createdAt: Date;
}

export interface PublicDocumentMetadata {
  id: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  storageProvider: StorageProviderName;
  uploadedBy: string;
  uploadedAt: Date;
  isActive: boolean;
  ownerType: CommercialOwnerType;
  ownerId: string;
}

export interface CreateAndLinkDocumentInput {
  originalFilename: string;
  storageProvider: StorageProviderName;
  storageKey: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  uploadedBy: string;
  ownerType: CommercialOwnerType;
  ownerId: string;
}

export interface DocumentListFilters {
  page: number;
  limit: number;
}

export interface DocumentRepositoryContract {
  createAndLink(
    input: CreateAndLinkDocumentInput,
    tx: DbExecutor,
  ): Promise<{ document: PersistedDocumentRecord; link: PersistedDocumentLinkRecord }>;
  listActiveByOwner(
    ownerType: CommercialOwnerType,
    ownerId: string,
    filters: DocumentListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: PublicDocumentMetadata[]; meta: PaginationMeta }>;
  findActiveByOwnerAndDocumentId(
    ownerType: CommercialOwnerType,
    ownerId: string,
    documentId: string,
    tx?: DbExecutor,
  ): Promise<PersistedDocumentRecord | null>;
  findByIdForUpdate(documentId: string, tx: DbExecutor): Promise<PersistedDocumentRecord | null>;
  countLinksForDocument(documentId: string, tx: DbExecutor): Promise<number>;
  hasEngineeringRevisionReference?(documentId: string, tx: DbExecutor): Promise<boolean>;
  hasQuotationDocumentReference?(documentId: string, tx: DbExecutor): Promise<boolean>;
  softDeleteDocument(
    documentId: string,
    deletedBy: string,
    tx: DbExecutor,
  ): Promise<PersistedDocumentRecord | null>;
  listSoftDeletedDocuments(
    deletedBefore?: Date,
    tx?: DbExecutor,
  ): Promise<PersistedDocumentRecord[]>;
  listAllStorageKeys(tx?: DbExecutor): Promise<string[]>;
  existsByStorageKey(storageKey: string, tx?: DbExecutor): Promise<boolean>;
  acquireReconciliationAdvisoryLock(tx: DbExecutor): Promise<boolean>;
  tryAcquireObjectAdvisoryLock(storageKey: string, tx: DbExecutor): Promise<boolean>;
  tryAcquireObjectSharedAdvisoryLock(storageKey: string, tx: DbExecutor): Promise<boolean>;
}

export const DOCUMENT_RECONCILIATION_ADVISORY_LOCK_KEY = 72490271;

/**
 * Derives a deterministic two-int4 PostgreSQL advisory-lock key pair from an
 * opaque storage key using SHA-256 (`pg_try_advisory_xact_lock(int4, int4)`).
 * PostgreSQL keeps single-argument bigint advisory locks disjoint from
 * two-argument `(int4, int4)` locks, so per-object locks never collide with
 * the global reconciliation lock (`72490271`).
 */
export function deriveObjectAdvisoryLockKeys(storageKey: string): [number, number] {
  const digest = crypto.createHash('sha256').update(`rollamo:doc-obj:${storageKey}`).digest();
  return [digest.readInt32BE(0), digest.readInt32BE(4)];
}

function getOwnerColumn(ownerType: CommercialOwnerType) {
  switch (ownerType) {
    case 'CUSTOMER':
      return commercialDocumentLinks.customerId;
    case 'ENQUIRY':
      return commercialDocumentLinks.enquiryId;
    case 'RFQ':
      return commercialDocumentLinks.rfqId;
    case 'RFQ_ITEM':
      return commercialDocumentLinks.rfqItemId;
  }
}

export function toPublicDocumentMetadata(
  doc: PersistedDocumentRecord,
  ownerType: CommercialOwnerType,
  ownerId: string,
): PublicDocumentMetadata {
  return {
    id: doc.id,
    originalFilename: doc.originalFilename,
    mimeType: doc.mimeType,
    fileSizeBytes: doc.fileSizeBytes,
    sha256Checksum: doc.sha256Checksum,
    storageProvider: doc.storageProvider,
    uploadedBy: doc.uploadedBy,
    uploadedAt: doc.uploadedAt,
    isActive: doc.isActive,
    ownerType,
    ownerId,
  };
}

function mapDocRow(row: typeof documents.$inferSelect): PersistedDocumentRecord {
  return {
    id: row.id,
    originalFilename: row.originalFilename,
    storageProvider: (row.storageProvider as StorageProviderName) ?? 'local',
    storageKey: row.storageKey,
    mimeType: row.mimeType,
    fileSizeBytes: row.fileSizeBytes,
    sha256Checksum: row.sha256Checksum,
    uploadedBy: row.uploadedBy,
    uploadedAt: row.uploadedAt,
    isActive: row.isActive,
    deletedAt: row.deletedAt,
    deletedBy: row.deletedBy,
  };
}

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const direct = err as { code?: unknown; cause?: unknown };
  if (direct.code === '23505') return true;
  if (direct.cause && typeof direct.cause === 'object') {
    return (direct.cause as { code?: unknown }).code === '23505';
  }
  return false;
}

export function createDocumentRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): DocumentRepositoryContract {
  return {
    async createAndLink(
      input: CreateAndLinkDocumentInput,
      tx: DbExecutor,
    ): Promise<{ document: PersistedDocumentRecord; link: PersistedDocumentLinkRecord }> {
      try {
        const [docRow] = await tx
          .insert(documents)
          .values({
            originalFilename: input.originalFilename,
            storageProvider: input.storageProvider,
            storageKey: input.storageKey,
            mimeType: input.mimeType,
            fileSizeBytes: input.fileSizeBytes,
            sha256Checksum: input.sha256Checksum,
            uploadedBy: input.uploadedBy,
            isActive: true,
            deletedAt: null,
            deletedBy: null,
          })
          .returning();

        const [linkRow] = await tx
          .insert(commercialDocumentLinks)
          .values({
            documentId: docRow.id,
            customerId: input.ownerType === 'CUSTOMER' ? input.ownerId : null,
            enquiryId: input.ownerType === 'ENQUIRY' ? input.ownerId : null,
            rfqId: input.ownerType === 'RFQ' ? input.ownerId : null,
            rfqItemId: input.ownerType === 'RFQ_ITEM' ? input.ownerId : null,
            createdBy: input.uploadedBy,
          })
          .returning();

        return {
          document: mapDocRow(docRow),
          link: linkRow,
        };
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw ApiError.conflict('Document storage key conflict occurred');
        }
        throw err;
      }
    },

    async listActiveByOwner(
      ownerType: CommercialOwnerType,
      ownerId: string,
      filters: DocumentListFilters,
      tx?: DbExecutor,
    ): Promise<{ items: PublicDocumentMetadata[]; meta: PaginationMeta }> {
      const executor = tx ?? getExecutor();
      const ownerCol = getOwnerColumn(ownerType);
      const whereClause = and(eq(ownerCol, ownerId), eq(documents.isActive, true));
      const offset = (filters.page - 1) * filters.limit;

      const [countRow] = await executor
        .select({ total: sql<number>`count(*)::int` })
        .from(commercialDocumentLinks)
        .innerJoin(documents, eq(documents.id, commercialDocumentLinks.documentId))
        .where(whereClause);

      const total = countRow?.total ?? 0;

      const rows = await executor
        .select({ doc: documents })
        .from(commercialDocumentLinks)
        .innerJoin(documents, eq(documents.id, commercialDocumentLinks.documentId))
        .where(whereClause)
        .orderBy(desc(documents.uploadedAt))
        .limit(filters.limit)
        .offset(offset);

      return {
        items: rows.map((r) => toPublicDocumentMetadata(mapDocRow(r.doc), ownerType, ownerId)),
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async findActiveByOwnerAndDocumentId(
      ownerType: CommercialOwnerType,
      ownerId: string,
      documentId: string,
      tx?: DbExecutor,
    ): Promise<PersistedDocumentRecord | null> {
      const executor = tx ?? getExecutor();
      const ownerCol = getOwnerColumn(ownerType);
      const [row] = await executor
        .select({ doc: documents })
        .from(commercialDocumentLinks)
        .innerJoin(documents, eq(documents.id, commercialDocumentLinks.documentId))
        .where(
          and(
            eq(documents.id, documentId),
            eq(ownerCol, ownerId),
            eq(documents.isActive, true),
          ),
        )
        .limit(1);

      return row ? mapDocRow(row.doc) : null;
    },

    async findByIdForUpdate(
      documentId: string,
      tx: DbExecutor,
    ): Promise<PersistedDocumentRecord | null> {
      const [row] = await tx
        .select()
        .from(documents)
        .where(eq(documents.id, documentId))
        .for('update')
        .limit(1);
      return row ? mapDocRow(row) : null;
    },

    async countLinksForDocument(documentId: string, tx: DbExecutor): Promise<number> {
      const [row] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(commercialDocumentLinks)
        .where(eq(commercialDocumentLinks.documentId, documentId));
      return row?.total ?? 0;
    },

    async hasEngineeringRevisionReference(
      documentId: string,
      tx: DbExecutor,
    ): Promise<boolean> {
      const [nonVoidedRev] = await tx
        .select({ id: engineeringDrawingRevisions.id })
        .from(engineeringDrawingRevisions)
        .where(
          and(
            eq(engineeringDrawingRevisions.documentId, documentId),
            ne(engineeringDrawingRevisions.status, 'VOIDED'),
          ),
        )
        .limit(1);
      if (nonVoidedRev) {
        return true;
      }

      const [referencedByReview] = await tx
        .select({ id: engineeringDrawingRevisions.id })
        .from(engineeringDrawingRevisions)
        .innerJoin(dfmReviews, eq(dfmReviews.targetRevisionId, engineeringDrawingRevisions.id))
        .where(eq(engineeringDrawingRevisions.documentId, documentId))
        .limit(1);
      if (referencedByReview) {
        return true;
      }

      const [referencedByObs] = await tx
        .select({ id: engineeringDrawingRevisions.id })
        .from(engineeringDrawingRevisions)
        .innerJoin(
          dfmObservations,
          eq(dfmObservations.drawingRevisionId, engineeringDrawingRevisions.id),
        )
        .where(eq(engineeringDrawingRevisions.documentId, documentId))
        .limit(1);
      return Boolean(referencedByObs);
    },

    async hasQuotationDocumentReference(
      documentId: string,
      tx: DbExecutor,
    ): Promise<boolean> {
      const [ref] = await tx
        .select({ id: quotationDocuments.id })
        .from(quotationDocuments)
        .where(eq(quotationDocuments.documentId, documentId))
        .limit(1);
      return Boolean(ref);
    },

    async softDeleteDocument(
      documentId: string,
      deletedBy: string,
      tx: DbExecutor,
    ): Promise<PersistedDocumentRecord | null> {
      const [row] = await tx
        .update(documents)
        .set({
          isActive: false,
          deletedAt: new Date(),
          deletedBy,
        })
        .where(and(eq(documents.id, documentId), eq(documents.isActive, true)))
        .returning();
      return row ? mapDocRow(row) : null;
    },

    async listSoftDeletedDocuments(
      deletedBefore?: Date,
      tx?: DbExecutor,
    ): Promise<PersistedDocumentRecord[]> {
      const executor = tx ?? getExecutor();
      const whereClause = deletedBefore
        ? and(eq(documents.isActive, false), lt(documents.deletedAt, deletedBefore))
        : eq(documents.isActive, false);

      const rows = await executor.select().from(documents).where(whereClause);
      return rows.map(mapDocRow);
    },

    async listAllStorageKeys(tx?: DbExecutor): Promise<string[]> {
      const executor = tx ?? getExecutor();
      const rows = await executor.select({ storageKey: documents.storageKey }).from(documents);
      return rows.map((r) => r.storageKey);
    },

    async existsByStorageKey(storageKey: string, tx?: DbExecutor): Promise<boolean> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select({ id: documents.id })
        .from(documents)
        .where(eq(documents.storageKey, storageKey))
        .limit(1);
      return Boolean(row);
    },

    async acquireReconciliationAdvisoryLock(tx: DbExecutor): Promise<boolean> {
      const result = await tx.execute<{ locked: boolean }>(
        sql`SELECT pg_try_advisory_xact_lock(${DOCUMENT_RECONCILIATION_ADVISORY_LOCK_KEY}) AS locked`,
      );
      const firstRow = result.rows[0] as { locked?: boolean } | undefined;
      return firstRow?.locked === true;
    },

    async tryAcquireObjectAdvisoryLock(storageKey: string, tx: DbExecutor): Promise<boolean> {
      const [key1, key2] = deriveObjectAdvisoryLockKeys(storageKey);
      const result = await tx.execute<{ locked: boolean }>(
        sql`SELECT pg_try_advisory_xact_lock(${key1}::int4, ${key2}::int4) AS locked`,
      );
      const firstRow = result.rows[0] as { locked?: boolean } | undefined;
      return firstRow?.locked === true;
    },

    async tryAcquireObjectSharedAdvisoryLock(storageKey: string, tx: DbExecutor): Promise<boolean> {
      const [key1, key2] = deriveObjectAdvisoryLockKeys(storageKey);
      const result = await tx.execute<{ locked: boolean }>(
        sql`SELECT pg_try_advisory_xact_lock_shared(${key1}::int4, ${key2}::int4) AS locked`,
      );
      const firstRow = result.rows[0] as { locked?: boolean } | undefined;
      return firstRow?.locked === true;
    },
  };
}

export const documentRepository = createDocumentRepository();
