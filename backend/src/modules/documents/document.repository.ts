import { and, desc, eq } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import { storedDocuments, users } from '../../database/schema/index.js';

export interface StoredDocumentRecord {
  id: string;
  module: string;
  entityType: string;
  entityId: string;
  documentCategory: string;
  originalFileName: string;
  storedFileName: string;
  storageRelativePath: string;
  mimeType: string;
  sizeBytes: number;
  revision: number;
  uploadedBy: string | null;
  uploadedByEmail: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicDocumentDto {
  id: string;
  module: string;
  entityType: string;
  entityId: string;
  documentCategory: string;
  originalFileName: string;
  mimeType: string;
  sizeBytes: number;
  revision: number;
  uploadedBy: string | null;
  uploadedByEmail: string | null;
  createdAt: Date;
}

export function toPublicDocumentDto(doc: StoredDocumentRecord): PublicDocumentDto {
  return {
    id: doc.id,
    module: doc.module,
    entityType: doc.entityType,
    entityId: doc.entityId,
    documentCategory: doc.documentCategory,
    originalFileName: doc.originalFileName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    revision: doc.revision,
    uploadedBy: doc.uploadedBy,
    uploadedByEmail: doc.uploadedByEmail,
    createdAt: doc.createdAt,
  };
}

export interface DocumentRepositoryContract {
  insert(
    input: {
      module: string;
      entityType: string;
      entityId: string;
      documentCategory: string;
      originalFileName: string;
      storedFileName: string;
      storageRelativePath: string;
      mimeType: string;
      sizeBytes: number;
      uploadedBy: string;
    },
    tx: DbExecutor,
  ): Promise<StoredDocumentRecord>;
  listByEntity(
    module: string,
    entityType: string,
    entityId: string,
    tx?: DbExecutor,
  ): Promise<StoredDocumentRecord[]>;
  findById(documentId: string, tx?: DbExecutor): Promise<StoredDocumentRecord | null>;
  softDelete(documentId: string, tx: DbExecutor): Promise<StoredDocumentRecord | null>;
}

export function createDocumentRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): DocumentRepositoryContract {
  return {
    async insert(input, tx: DbExecutor): Promise<StoredDocumentRecord> {
      const [inserted] = await tx
        .insert(storedDocuments)
        .values({
          module: input.module,
          entityType: input.entityType,
          entityId: input.entityId,
          documentCategory: input.documentCategory,
          originalFileName: input.originalFileName,
          storedFileName: input.storedFileName,
          storageRelativePath: input.storageRelativePath,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes,
          uploadedBy: input.uploadedBy,
          isActive: true,
        })
        .returning();

      return { ...inserted, uploadedByEmail: null };
    },

    async listByEntity(
      module: string,
      entityType: string,
      entityId: string,
      tx?: DbExecutor,
    ): Promise<StoredDocumentRecord[]> {
      const executor = tx ?? getExecutor();
      return executor
        .select({
          id: storedDocuments.id,
          module: storedDocuments.module,
          entityType: storedDocuments.entityType,
          entityId: storedDocuments.entityId,
          documentCategory: storedDocuments.documentCategory,
          originalFileName: storedDocuments.originalFileName,
          storedFileName: storedDocuments.storedFileName,
          storageRelativePath: storedDocuments.storageRelativePath,
          mimeType: storedDocuments.mimeType,
          sizeBytes: storedDocuments.sizeBytes,
          revision: storedDocuments.revision,
          uploadedBy: storedDocuments.uploadedBy,
          uploadedByEmail: users.email,
          isActive: storedDocuments.isActive,
          createdAt: storedDocuments.createdAt,
          updatedAt: storedDocuments.updatedAt,
        })
        .from(storedDocuments)
        .leftJoin(users, eq(users.id, storedDocuments.uploadedBy))
        .where(
          and(
            eq(storedDocuments.module, module),
            eq(storedDocuments.entityType, entityType),
            eq(storedDocuments.entityId, entityId),
            eq(storedDocuments.isActive, true),
          ),
        )
        .orderBy(desc(storedDocuments.createdAt));
    },

    async findById(documentId: string, tx?: DbExecutor): Promise<StoredDocumentRecord | null> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select({
          id: storedDocuments.id,
          module: storedDocuments.module,
          entityType: storedDocuments.entityType,
          entityId: storedDocuments.entityId,
          documentCategory: storedDocuments.documentCategory,
          originalFileName: storedDocuments.originalFileName,
          storedFileName: storedDocuments.storedFileName,
          storageRelativePath: storedDocuments.storageRelativePath,
          mimeType: storedDocuments.mimeType,
          sizeBytes: storedDocuments.sizeBytes,
          revision: storedDocuments.revision,
          uploadedBy: storedDocuments.uploadedBy,
          uploadedByEmail: users.email,
          isActive: storedDocuments.isActive,
          createdAt: storedDocuments.createdAt,
          updatedAt: storedDocuments.updatedAt,
        })
        .from(storedDocuments)
        .leftJoin(users, eq(users.id, storedDocuments.uploadedBy))
        .where(and(eq(storedDocuments.id, documentId), eq(storedDocuments.isActive, true)))
        .limit(1);
      return row ?? null;
    },

    async softDelete(documentId: string, tx: DbExecutor): Promise<StoredDocumentRecord | null> {
      const [updated] = await tx
        .update(storedDocuments)
        .set({ isActive: false, updatedAt: new Date() })
        .where(and(eq(storedDocuments.id, documentId), eq(storedDocuments.isActive, true)))
        .returning();
      return updated ? { ...updated, uploadedByEmail: null } : null;
    },
  };
}

export const documentRepository = createDocumentRepository();
