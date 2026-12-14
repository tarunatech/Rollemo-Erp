import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import type { ActorContext } from '../organization/organization.service.js';
import {
  documentRepository,
  toPublicDocumentDto,
  type DocumentRepositoryContract,
  type PublicDocumentDto,
  type StoredDocumentRecord,
} from './storedDocument.repository.js';

export const MAX_DOCUMENT_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_DOCUMENT_MIME_TYPES = new Map<string, readonly string[]>([
  ['application/pdf', ['.pdf']],
  ['image/png', ['.png']],
  ['image/jpeg', ['.jpg', '.jpeg']],
  ['image/webp', ['.webp']],
  ['text/csv', ['.csv']],
  [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ['.xlsx'],
  ],
  ['application/vnd.ms-excel', ['.xls']],
]);

export interface UploadDocumentInput {
  module: string;
  entityType: string;
  entityId: string;
  documentCategory: string;
  fileName: string;
  mimeType: string;
  contentBase64: string;
}

export interface DocumentStorageAdapter {
  write(relativePath: string, buffer: Buffer): Promise<void>;
  read(relativePath: string): Promise<Buffer>;
}

const defaultStorageRoot = path.resolve(process.cwd(), 'storage', 'private-documents');

export function createDiskDocumentStorage(rootDir = defaultStorageRoot): DocumentStorageAdapter {
  return {
    async write(relativePath: string, buffer: Buffer): Promise<void> {
      const target = path.resolve(rootDir, relativePath);
      if (!target.startsWith(rootDir + path.sep)) {
        throw ApiError.badRequest('Invalid storage path');
      }
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, buffer);
    },

    async read(relativePath: string): Promise<Buffer> {
      const target = path.resolve(rootDir, relativePath);
      if (!target.startsWith(rootDir + path.sep)) {
        throw ApiError.badRequest('Invalid storage path');
      }
      try {
        return await fs.readFile(target);
      } catch {
        throw ApiError.notFound('Document file not found on storage');
      }
    },
  };
}

export function sanitizeOriginalFileName(rawName: string): string {
  const base = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 200) || 'document';
}

export interface DocumentServiceDependencies {
  documentRepo?: DocumentRepositoryContract;
  storage?: DocumentStorageAdapter;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

export function createStoredDocumentService(deps: DocumentServiceDependencies = {}) {
  const repo = deps.documentRepo ?? documentRepository;
  const storage = deps.storage ?? createDiskDocumentStorage();
  const audit = deps.auditService ?? auditLogService;
  const runTx = deps.runInTransaction ?? withTransaction;

  return {
    async uploadDocument(
      input: UploadDocumentInput,
      actor: ActorContext,
    ): Promise<PublicDocumentDto> {
      const allowedExts = ALLOWED_DOCUMENT_MIME_TYPES.get(input.mimeType);
      if (!allowedExts) {
        throw ApiError.badRequest(`Unsupported file type: ${input.mimeType}`);
      }

      const cleanOriginal = sanitizeOriginalFileName(input.fileName);
      const ext = path.extname(cleanOriginal).toLowerCase();
      if (!allowedExts.includes(ext)) {
        throw ApiError.badRequest(
          `File extension "${ext || 'none'}" does not match MIME type ${input.mimeType}`,
        );
      }

      const cleanBase64 = input.contentBase64.replace(/^data:[^;]+;base64,/, '');
      const buffer = Buffer.from(cleanBase64, 'base64');
      if (buffer.length === 0) {
        throw ApiError.badRequest('Document file cannot be empty');
      }
      if (buffer.length > MAX_DOCUMENT_SIZE_BYTES) {
        throw ApiError.badRequest(
          `Document exceeds maximum allowed size of ${MAX_DOCUMENT_SIZE_BYTES / (1024 * 1024)} MB`,
        );
      }

      const storedFileName = `${crypto.randomUUID()}${ext}`;
      const safeSegment = (val: string) => val.replace(/[^a-zA-Z0-9_-]/g, '_');
      const relativePath = path.join(
        safeSegment(input.module),
        safeSegment(input.entityType),
        safeSegment(input.entityId),
        storedFileName,
      );

      await storage.write(relativePath, buffer);

      const saved = await runTx(async (tx) => {
        const record = await repo.insert(
          {
            module: input.module,
            entityType: input.entityType,
            entityId: input.entityId,
            documentCategory: input.documentCategory,
            originalFileName: cleanOriginal,
            storedFileName,
            storageRelativePath: relativePath,
            mimeType: input.mimeType,
            sizeBytes: buffer.length,
            uploadedBy: actor.userId,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'DOCUMENT_UPLOADED',
            module: input.module,
            entityType: 'stored_document',
            entityId: record.id,
            updatedValues: {
              entityType: input.entityType,
              entityId: input.entityId,
              documentCategory: input.documentCategory,
              originalFileName: cleanOriginal,
              mimeType: input.mimeType,
              sizeBytes: buffer.length,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return record;
      });

      return toPublicDocumentDto(saved);
    },

    async listEntityDocuments(
      module: string,
      entityType: string,
      entityId: string,
    ): Promise<PublicDocumentDto[]> {
      const docs = await repo.listByEntity(module, entityType, entityId);
      return docs.map(toPublicDocumentDto);
    },

    async getDocumentForDownload(
      documentId: string,
    ): Promise<{ record: StoredDocumentRecord; buffer: Buffer }> {
      const record = await repo.findById(documentId);
      if (!record) {
        throw ApiError.notFound('Document not found');
      }
      const buffer = await storage.read(record.storageRelativePath);
      return { record, buffer };
    },

    async deleteDocument(
      documentId: string,
      actor: ActorContext,
      expectedScope?: { module: string; entityType: string; entityId: string },
    ): Promise<{ deleted: boolean }> {
      return runTx(async (tx) => {
        const existing = await repo.findById(documentId, tx);
        if (!existing) {
          throw ApiError.notFound('Document not found');
        }
        if (
          expectedScope &&
          (existing.module !== expectedScope.module ||
            existing.entityType !== expectedScope.entityType ||
            existing.entityId !== expectedScope.entityId)
        ) {
          throw ApiError.notFound('Document not found for this record');
        }

        await repo.softDelete(documentId, tx);

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'DOCUMENT_DELETED',
            module: existing.module,
            entityType: 'stored_document',
            entityId: documentId,
            previousValues: {
              originalFileName: existing.originalFileName,
              documentCategory: existing.documentCategory,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return { deleted: true };
      });
    },
  };
}

export const storedDocumentService = createStoredDocumentService();
