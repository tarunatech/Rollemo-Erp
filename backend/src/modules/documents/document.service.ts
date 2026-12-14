import type { Readable } from 'node:stream';
import { env } from '../../config/env.js';
import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import { auditLogService } from '../audit/auditLog.service.js';
import type { ActorContext } from '../organization/organization.service.js';
import {
  documentRepository,
  toPublicDocumentMetadata,
  type DocumentListFilters,
  type DocumentRepositoryContract,
  type PublicDocumentMetadata,
} from './document.repository.js';
import {
  commercialOwnershipRegistry,
  type DocumentOwnerContext,
  type OwnershipRegistryContract,
  type ResolvedDocumentOwner,
} from './ownershipAdapter.js';
import { LocalStorageProvider } from './storage/localStorage.provider.js';
import type { StorageProvider, StorageProviderName } from './storage/storageProvider.js';
import type { StreamedUploadResult } from './uploadStream.service.js';

export interface DocumentDownloadResult {
  metadata: PublicDocumentMetadata;
  stream: Readable;
  contentDisposition: string;
  closeHandle: () => Promise<void>;
}

export interface StorageReconciliationResult {
  deletedOrphans: string[];
  failedOrphans: string[];
  skippedPendingOrphans: string[];
  skippedLockedOrphans: string[];
  purgedSoftDeleted: string[];
  failedPurges: string[];
  skippedLockedPurges: string[];
  removedPendingMarkers: string[];
  removedTempFiles: string[];
  skippedBecauseLocked: boolean;
}

export interface DocumentServiceDependencies {
  docRepo?: DocumentRepositoryContract;
  ownershipRegistry?: OwnershipRegistryContract;
  storageProviders?: Partial<Record<StorageProviderName, StorageProvider>>;
  defaultStorageProvider?: StorageProvider;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  nodeEnv?: 'development' | 'production' | 'test';
  acquireReconciliationLock?: () => Promise<boolean>;
}

export const MIN_PRODUCTION_ORPHAN_GRACE_MS = 60_000;
export const DEFAULT_SOFT_DELETE_RETENTION_MS = 300_000;
export const MIN_PRODUCTION_SOFT_DELETE_RETENTION_MS = 300_000;
export const DEFAULT_PENDING_MARKER_MAX_AGE_MS = 10 * 60 * 1000;

export function buildSafeContentDisposition(originalFilename: string): string {
  const asciiFallback = originalFilename
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\;\r\n]/g, '_')
    .trim() || 'document';
  const encoded = encodeURIComponent(originalFilename);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

let cachedDefaultLocalStorage: LocalStorageProvider | null = null;

export function getDefaultLocalStorageProvider(): LocalStorageProvider {
  if (!cachedDefaultLocalStorage) {
    cachedDefaultLocalStorage = new LocalStorageProvider({
      storageRoot: env.UPLOAD_DIR,
      nodeEnv: env.NODE_ENV,
    });
  }
  return cachedDefaultLocalStorage;
}

export function createDocumentService(deps: DocumentServiceDependencies = {}) {
  const docRepo = deps.docRepo ?? documentRepository;
  const ownership = deps.ownershipRegistry ?? commercialOwnershipRegistry;
  const audit = deps.auditService ?? auditLogService;
  const runTx = deps.runInTransaction ?? withTransaction;
  let reconciliationQueue: Promise<unknown> = Promise.resolve();

  function resolveActiveUploadStorage(): StorageProvider {
    if (deps.defaultStorageProvider) {
      return deps.defaultStorageProvider;
    }
    if (env.STORAGE_TYPE !== 'local') {
      throw new ApiError(
        501,
        `Storage provider "${env.STORAGE_TYPE}" is not configured in this phase`,
        'UNSUPPORTED_STORAGE_PROVIDER',
      );
    }
    return getDefaultLocalStorageProvider();
  }

  function resolveProviderByName(providerName: StorageProviderName): StorageProvider {
    const mapped = deps.storageProviders?.[providerName];
    if (mapped) return mapped;
    if (deps.defaultStorageProvider && deps.defaultStorageProvider.providerName === providerName) {
      return deps.defaultStorageProvider;
    }
    if (providerName === 'local') {
      return getDefaultLocalStorageProvider();
    }
    throw new ApiError(
      501,
      `Storage provider "${providerName}" is not available`,
      'UNSUPPORTED_STORAGE_PROVIDER',
    );
  }

  async function requireVerifiedOwner(
    ownerCtx: DocumentOwnerContext,
    tx?: DatabaseTransaction,
  ): Promise<ResolvedDocumentOwner> {
    const resolved = await ownership.resolveAndVerifyOwner(ownerCtx, tx);
    if (!resolved) {
      throw ApiError.notFound('Target business record not found');
    }
    if (
      (ownerCtx.purpose === 'UPLOAD' || ownerCtx.purpose === 'DRAWING_REVISION_UPLOAD') &&
      !resolved.isUploadAllowed
    ) {
      throw ApiError.conflict(
        resolved.uploadBlockedReason ??
          'Target business record cannot accept new uploads in its current lifecycle state',
      );
    }
    return resolved;
  }

  return {
    getUploadStorageProvider(): StorageProvider {
      return resolveActiveUploadStorage();
    },

    async verifyOwnerBeforeUpload(ownerCtx: DocumentOwnerContext): Promise<ResolvedDocumentOwner> {
      return requireVerifiedOwner({
        ...ownerCtx,
        purpose: ownerCtx.purpose ?? 'UPLOAD',
      });
    },

    async compensateAbortedUpload(uploaded: StreamedUploadResult): Promise<void> {
      const storage = resolveProviderByName(uploaded.storageProvider);
      await runTx(async (compTx) => {
        const compLockAcquired = await docRepo.tryAcquireObjectAdvisoryLock(
          uploaded.storageKey,
          compTx,
        );
        if (!compLockAcquired) {
          return;
        }
        const referencedInDb = await docRepo.existsByStorageKey(uploaded.storageKey, compTx);
        if (referencedInDb) {
          return;
        }
        const removed = await storage.deleteObject(uploaded.storageKey);
        const stillExists = removed ? false : await storage.exists(uploaded.storageKey);
        if (!stillExists) {
          await storage.removePendingMarker(uploaded.storageKey).catch(() => {});
        }
      });
    },

    async persistUploadedDocumentWithTx<T = PublicDocumentMetadata>(
      ownerCtx: DocumentOwnerContext,
      uploaded: StreamedUploadResult,
      actor: ActorContext,
      hooks: {
        beforeCreate?: (
          tx: DatabaseTransaction,
          resolvedOwner: ResolvedDocumentOwner,
        ) => Promise<void>;
        afterCreate?: (
          tx: DatabaseTransaction,
          metadata: PublicDocumentMetadata,
          resolvedOwner: ResolvedDocumentOwner,
        ) => Promise<T>;
      } = {},
    ): Promise<T> {
      const storage = resolveProviderByName(uploaded.storageProvider);
      const effectivePurpose =
        ownerCtx.purpose === 'DRAWING_REVISION_UPLOAD' ? 'DRAWING_REVISION_UPLOAD' : 'UPLOAD';

      try {
        const persisted = await runTx(async (tx) => {
          const lockAcquired = await docRepo.tryAcquireObjectAdvisoryLock(
            uploaded.storageKey,
            tx,
          );
          if (!lockAcquired) {
            throw ApiError.conflict(
              'Document object lock could not be acquired; upload finalization aborted',
            );
          }

          const alreadyRegistered = await docRepo.existsByStorageKey(uploaded.storageKey, tx);
          if (alreadyRegistered) {
            throw ApiError.conflict('Document storage key conflict occurred');
          }

          const verifiedStat = await storage.statObject(uploaded.storageKey);
          if (!verifiedStat || verifiedStat.sizeBytes !== uploaded.fileSizeBytes) {
            throw ApiError.conflict(
              'Promoted storage object is unavailable or was reclaimed before finalization',
            );
          }

          const resolvedOwner = await requireVerifiedOwner(
            { ...ownerCtx, purpose: effectivePurpose },
            tx,
          );

          if (hooks.beforeCreate) {
            await hooks.beforeCreate(tx, resolvedOwner);
          }

          const { document, link } = await docRepo.createAndLink(
            {
              originalFilename: uploaded.originalFilename,
              storageProvider: uploaded.storageProvider,
              storageKey: uploaded.storageKey,
              mimeType: uploaded.mimeType,
              fileSizeBytes: uploaded.fileSizeBytes,
              sha256Checksum: uploaded.sha256Checksum,
              uploadedBy: actor.userId,
              ownerType: resolvedOwner.ownerType,
              ownerId: resolvedOwner.ownerId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'DOCUMENT_UPLOADED',
              module: 'documents',
              entityType: 'document',
              entityId: document.id,
              updatedValues: {
                id: document.id,
                originalFilename: document.originalFilename,
                mimeType: document.mimeType,
                fileSizeBytes: document.fileSizeBytes,
                sha256Checksum: document.sha256Checksum,
                storageProvider: document.storageProvider,
              },
              metadata: {
                ownerType: resolvedOwner.ownerType,
                ownerId: resolvedOwner.ownerId,
                customerId: resolvedOwner.customerId,
              },
              ipAddress: actor.ipAddress,
              userAgent: actor.userAgent,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'DOCUMENT_LINKED',
              module: 'documents',
              entityType: 'commercial_document_link',
              entityId: link.id,
              updatedValues: {
                documentId: document.id,
                ownerType: resolvedOwner.ownerType,
                ownerId: resolvedOwner.ownerId,
                customerId: resolvedOwner.customerId,
              },
              metadata: {
                documentId: document.id,
                ownerType: resolvedOwner.ownerType,
                ownerId: resolvedOwner.ownerId,
                customerId: resolvedOwner.customerId,
              },
              ipAddress: actor.ipAddress,
              userAgent: actor.userAgent,
            },
            tx,
          );

          const metadata = toPublicDocumentMetadata(
            document,
            resolvedOwner.ownerType,
            resolvedOwner.ownerId,
          );
          if (hooks.afterCreate) {
            return hooks.afterCreate(tx, metadata, resolvedOwner);
          }
          return metadata as unknown as T;
        });

        await storage.removePendingMarker(uploaded.storageKey).catch((markerErr) => {
          logger.warn(
            {
              storageProvider: uploaded.storageProvider,
              storageKey: uploaded.storageKey,
              errMessage: markerErr instanceof Error ? markerErr.message : 'Marker cleanup error',
            },
            'Failed removing pending upload marker after DB commit; will expire safely',
          );
        });

        return persisted;
      } catch (err) {
        let compensationOutcome:
          | 'deleted'
          | 'already_absent'
          | 'preserved_committed'
          | 'skipped_locked'
          | 'failed' = 'failed';
        try {
          await runTx(async (compTx) => {
            const compLockAcquired = await docRepo.tryAcquireObjectAdvisoryLock(
              uploaded.storageKey,
              compTx,
            );
            if (!compLockAcquired) {
              compensationOutcome = 'skipped_locked';
              logger.warn(
                {
                  storageProvider: uploaded.storageProvider,
                  storageKey: uploaded.storageKey,
                },
                'Skipped upload compensation deletion because per-object lock could not be acquired',
              );
              return;
            }

            const referencedInDb = await docRepo.existsByStorageKey(uploaded.storageKey, compTx);
            if (referencedInDb) {
              compensationOutcome = 'preserved_committed';
              logger.warn(
                {
                  storageProvider: uploaded.storageProvider,
                  storageKey: uploaded.storageKey,
                },
                'Skipped upload compensation deletion because document metadata exists',
              );
              return;
            }

            const removed = await storage.deleteObject(uploaded.storageKey);
            const stillExists = removed ? false : await storage.exists(uploaded.storageKey);
            if (stillExists) {
              compensationOutcome = 'failed';
              logger.error(
                {
                  storageProvider: uploaded.storageProvider,
                  storageKey: uploaded.storageKey,
                },
                'ORPHANED_STORAGE_OBJECT_PENDING_CLEANUP: storage object remained present after deleteObject',
              );
              return;
            }

            await storage.removePendingMarker(uploaded.storageKey).catch(() => {});
            compensationOutcome = removed ? 'deleted' : 'already_absent';
            logger.warn(
              {
                storageProvider: uploaded.storageProvider,
                storageKey: uploaded.storageKey,
                compensationDeleted: removed,
                compensationOutcome,
              },
              'Rolled back promoted storage object after document metadata failure',
            );
          });
        } catch (cleanupErr) {
          logger.error(
            {
              storageProvider: uploaded.storageProvider,
              storageKey: uploaded.storageKey,
              sha256Checksum: uploaded.sha256Checksum,
              compensationOutcome,
              errMessage: cleanupErr instanceof Error ? cleanupErr.message : 'Cleanup error',
            },
            'ORPHANED_STORAGE_OBJECT_PENDING_CLEANUP: failed transactional compensation; binary & marker preserved for reconciliation',
          );
        }
        throw err;
      }
    },

    async persistUploadedDocument(
      ownerCtx: DocumentOwnerContext,
      uploaded: StreamedUploadResult,
      actor: ActorContext,
    ): Promise<PublicDocumentMetadata> {
      return this.persistUploadedDocumentWithTx(ownerCtx, uploaded, actor);
    },

    async listDocumentsForOwner(
      ownerCtx: DocumentOwnerContext,
      filters: DocumentListFilters,
    ) {
      const resolvedOwner = await requireVerifiedOwner(ownerCtx);
      return docRepo.listActiveByOwner(resolvedOwner.ownerType, resolvedOwner.ownerId, filters);
    },

    async getDocumentMetadataForOwner(
      ownerCtx: DocumentOwnerContext,
      documentId: string,
    ): Promise<PublicDocumentMetadata> {
      const resolvedOwner = await requireVerifiedOwner(ownerCtx);
      const doc = await docRepo.findActiveByOwnerAndDocumentId(
        resolvedOwner.ownerType,
        resolvedOwner.ownerId,
        documentId,
      );
      if (!doc) {
        throw ApiError.notFound('Document not found');
      }
      return toPublicDocumentMetadata(doc, resolvedOwner.ownerType, resolvedOwner.ownerId);
    },

    async prepareDocumentDownload(
      ownerCtx: DocumentOwnerContext,
      documentId: string,
      actor: ActorContext,
    ): Promise<DocumentDownloadResult> {
      const initialOwner = await requireVerifiedOwner(ownerCtx);
      const initialDoc = await docRepo.findActiveByOwnerAndDocumentId(
        initialOwner.ownerType,
        initialOwner.ownerId,
        documentId,
      );
      if (!initialDoc) {
        throw ApiError.notFound('Document not found');
      }

      const storage = resolveProviderByName(initialDoc.storageProvider);
      let openedHandleForCleanup: { stream: Readable; closeHandle: () => Promise<void> } | null = null;

      type OpenOutcome =
        | {
            status: 'missing';
            doc: typeof initialDoc;
            resolvedOwner: ResolvedDocumentOwner;
          }
        | {
            status: 'mismatch';
            doc: typeof initialDoc;
            resolvedOwner: ResolvedDocumentOwner;
            actualChecksum: string;
            actualSizeBytes: number;
          }
        | {
            status: 'ok';
            doc: typeof initialDoc;
            resolvedOwner: ResolvedDocumentOwner;
            stream: Readable;
            closeHandle: () => Promise<void>;
          };

      let outcome: OpenOutcome;
      try {
        outcome = await runTx(async (tx): Promise<OpenOutcome> => {
          const lockAcquired = await docRepo.tryAcquireObjectSharedAdvisoryLock(
            initialDoc.storageKey,
            tx,
          );
          if (!lockAcquired) {
            throw ApiError.conflict('Document object is temporarily locked; retry download');
          }

          const resolvedOwner = await requireVerifiedOwner(ownerCtx, tx);
          const doc = await docRepo.findActiveByOwnerAndDocumentId(
            resolvedOwner.ownerType,
            resolvedOwner.ownerId,
            documentId,
            tx,
          );
          if (!doc) {
            throw ApiError.notFound('Document not found');
          }

          const opened = await storage.openVerifiedObjectStream(
            doc.storageKey,
            doc.sha256Checksum,
            doc.fileSizeBytes,
          );

          if (opened.status === 'missing') {
            return { status: 'missing', doc, resolvedOwner };
          }
          if (opened.status === 'mismatch') {
            return {
              status: 'mismatch',
              doc,
              resolvedOwner,
              actualChecksum: opened.actualChecksum,
              actualSizeBytes: opened.actualSizeBytes,
            };
          }

          openedHandleForCleanup = {
            stream: opened.stream,
            closeHandle: opened.closeHandle,
          };
          return {
            status: 'ok',
            doc,
            resolvedOwner,
            stream: opened.stream,
            closeHandle: opened.closeHandle,
          };
        });
      } catch (openErr) {
        if (openedHandleForCleanup !== null) {
          const cleanupTarget: { stream: Readable; closeHandle: () => Promise<void> } =
            openedHandleForCleanup;
          cleanupTarget.stream.destroy();
          await cleanupTarget.closeHandle().catch(() => {});
        }
        throw openErr;
      }

      if (outcome.status === 'missing') {
        logger.error(
          {
            documentId: outcome.doc.id,
            storageProvider: outcome.doc.storageProvider,
            ownerType: outcome.resolvedOwner.ownerType,
            ownerId: outcome.resolvedOwner.ownerId,
          },
          'DOCUMENT_STORAGE_MISSING: metadata exists for active document whose binary is missing',
        );
        await audit
          .record({
            actorUserId: actor.userId,
            action: 'DOCUMENT_INTEGRITY_FAILED',
            module: 'documents',
            entityType: 'document',
            entityId: outcome.doc.id,
            metadata: {
              reason: 'storage_object_missing',
              ownerType: outcome.resolvedOwner.ownerType,
              ownerId: outcome.resolvedOwner.ownerId,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          })
          .catch(() => {});
        throw ApiError.notFound('Document binary object is unavailable');
      }

      if (outcome.status === 'mismatch') {
        logger.error(
          {
            documentId: outcome.doc.id,
            expectedSha256: outcome.doc.sha256Checksum,
            actualSha256: outcome.actualChecksum,
            expectedSize: outcome.doc.fileSizeBytes,
            actualSize: outcome.actualSizeBytes,
          },
          'DOCUMENT_INTEGRITY_FAILED: stored document failed SHA-256 checksum or size verification',
        );
        await audit
          .record({
            actorUserId: actor.userId,
            action: 'DOCUMENT_INTEGRITY_FAILED',
            module: 'documents',
            entityType: 'document',
            entityId: outcome.doc.id,
            metadata: {
              reason: 'checksum_or_size_mismatch',
              expectedChecksum: outcome.doc.sha256Checksum,
              actualChecksum: outcome.actualChecksum,
              expectedSizeBytes: outcome.doc.fileSizeBytes,
              actualSizeBytes: outcome.actualSizeBytes,
              ownerType: outcome.resolvedOwner.ownerType,
              ownerId: outcome.resolvedOwner.ownerId,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          })
          .catch(() => {});

        throw new ApiError(
          500,
          'Document integrity verification failed',
          'DOCUMENT_INTEGRITY_ERROR',
        );
      }

      try {
        await audit.record({
          actorUserId: actor.userId,
          action: 'DOCUMENT_DOWNLOADED',
          module: 'documents',
          entityType: 'document',
          entityId: outcome.doc.id,
          metadata: {
            ownerType: outcome.resolvedOwner.ownerType,
            ownerId: outcome.resolvedOwner.ownerId,
            customerId: outcome.resolvedOwner.customerId,
            checksumVerified: true,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        });
      } catch (auditErr) {
        outcome.stream.destroy();
        await outcome.closeHandle().catch(() => {});
        throw auditErr;
      }

      return {
        metadata: toPublicDocumentMetadata(
          outcome.doc,
          outcome.resolvedOwner.ownerType,
          outcome.resolvedOwner.ownerId,
        ),
        stream: outcome.stream,
        contentDisposition: buildSafeContentDisposition(outcome.doc.originalFilename),
        closeHandle: outcome.closeHandle,
      };
    },

    async softDeleteDocument(
      ownerCtx: DocumentOwnerContext,
      documentId: string,
      actor: ActorContext,
    ): Promise<PublicDocumentMetadata> {
      return runTx(async (tx) => {
        const resolvedOwner = await requireVerifiedOwner(ownerCtx, tx);
        const linked = await docRepo.findActiveByOwnerAndDocumentId(
          resolvedOwner.ownerType,
          resolvedOwner.ownerId,
          documentId,
          tx,
        );
        if (!linked) {
          throw ApiError.notFound('Document not found');
        }

        const lockedDoc = await docRepo.findByIdForUpdate(documentId, tx);
        if (!lockedDoc || !lockedDoc.isActive) {
          throw ApiError.notFound('Document not found');
        }

        const linkCount = await docRepo.countLinksForDocument(documentId, tx);
        if (linkCount > 1) {
          throw ApiError.conflict(
            'Document is linked to multiple business records and cannot be deleted from a single entity',
          );
        }

        const hasEngRef = await docRepo.hasEngineeringRevisionReference?.(documentId, tx);
        if (hasEngRef) {
          throw ApiError.conflict(
            'Document is referenced by an engineering drawing revision or DFM review and cannot be deleted',
          );
        }

        const hasQuotationRef = await docRepo.hasQuotationDocumentReference?.(documentId, tx);
        if (hasQuotationRef) {
          throw ApiError.conflict(
            'Document is attached to a quotation record and cannot be deleted',
          );
        }

        const deleted = await docRepo.softDeleteDocument(documentId, actor.userId, tx);
        if (!deleted) {
          throw ApiError.notFound('Document not found');
        }

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'DOCUMENT_SOFT_DELETED',
            module: 'documents',
            entityType: 'document',
            entityId: deleted.id,
            previousValues: {
              isActive: lockedDoc.isActive,
              deletedAt: lockedDoc.deletedAt,
              deletedBy: lockedDoc.deletedBy,
            },
            updatedValues: {
              isActive: deleted.isActive,
              deletedAt: deleted.deletedAt,
              deletedBy: deleted.deletedBy,
            },
            metadata: {
              ownerType: resolvedOwner.ownerType,
              ownerId: resolvedOwner.ownerId,
              customerId: resolvedOwner.customerId,
              historicalLinksPreserved: true,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return toPublicDocumentMetadata(deleted, resolvedOwner.ownerType, resolvedOwner.ownerId);
      });
    },

    /**
     * Reconciles local storage objects against PostgreSQL metadata:
     * 1) Deletes orphaned storage objects with no database metadata row after the grace window.
     * 2) Safely removes binary objects belonging to soft-deleted documents (recoverable on I/O failure).
     * 3) Cleans stale `.tmp` files left by aborted or crashed uploads.
     */
    async reconcileStorage(options?: {
      orphanGracePeriodMs?: number;
      softDeleteRetentionMs?: number;
      staleTempMaxAgeMs?: number;
      pendingMarkerMaxAgeMs?: number;
      nowMs?: number;
    }): Promise<StorageReconciliationResult> {
      const effectiveNodeEnv = deps.nodeEnv ?? env.NODE_ENV;
      const requestedGraceMs = options?.orphanGracePeriodMs;
      const requestedRetentionMs = options?.softDeleteRetentionMs;

      if (requestedGraceMs !== undefined) {
        if (!Number.isFinite(requestedGraceMs) || requestedGraceMs < 0) {
          throw ApiError.badRequest('orphanGracePeriodMs must be a non-negative number');
        }
        if (effectiveNodeEnv === 'production' && requestedGraceMs < MIN_PRODUCTION_ORPHAN_GRACE_MS) {
          throw ApiError.badRequest(
            `Production storage reconciliation requires orphanGracePeriodMs >= ${MIN_PRODUCTION_ORPHAN_GRACE_MS}ms`,
          );
        }
      }

      if (requestedRetentionMs !== undefined) {
        if (!Number.isFinite(requestedRetentionMs) || requestedRetentionMs < 0) {
          throw ApiError.badRequest('softDeleteRetentionMs must be a non-negative number');
        }
        if (
          effectiveNodeEnv === 'production' &&
          requestedRetentionMs < MIN_PRODUCTION_SOFT_DELETE_RETENTION_MS
        ) {
          throw ApiError.badRequest(
            `Production storage reconciliation requires softDeleteRetentionMs >= ${MIN_PRODUCTION_SOFT_DELETE_RETENTION_MS}ms`,
          );
        }
      }

      const orphanGraceMs = requestedGraceMs ?? MIN_PRODUCTION_ORPHAN_GRACE_MS;
      const softDeleteRetentionMs = requestedRetentionMs ?? DEFAULT_SOFT_DELETE_RETENTION_MS;

      const executeReconciliation = async (): Promise<StorageReconciliationResult> => {
        const storage = resolveActiveUploadStorage();
        const nowMs = options?.nowMs ?? Date.now();
        const staleTempMaxAgeMs = options?.staleTempMaxAgeMs ?? 3_600_000;
        const pendingMarkerMaxAgeMs =
          options?.pendingMarkerMaxAgeMs ?? DEFAULT_PENDING_MARKER_MAX_AGE_MS;

        return runTx(async (tx): Promise<StorageReconciliationResult> => {
          const acquired = deps.acquireReconciliationLock
            ? await deps.acquireReconciliationLock()
            : await docRepo.acquireReconciliationAdvisoryLock(tx);

          if (!acquired) {
            return {
              deletedOrphans: [],
              failedOrphans: [],
              skippedPendingOrphans: [],
              skippedLockedOrphans: [],
              purgedSoftDeleted: [],
              failedPurges: [],
              skippedLockedPurges: [],
              removedPendingMarkers: [],
              removedTempFiles: [],
              skippedBecauseLocked: true,
            };
          }

          const deletedOrphans: string[] = [];
          const failedOrphans: string[] = [];
          const skippedPendingOrphans: string[] = [];
          const skippedLockedOrphans: string[] = [];
          const purgedSoftDeleted: string[] = [];
          const failedPurges: string[] = [];
          const skippedLockedPurges: string[] = [];
          const contendedStorageKeys = new Set<string>();

          const pendingScan = await storage.listPendingMarkers(nowMs);
          const knownKeys = new Set(await docRepo.listAllStorageKeys(tx));
          const storedObjects = await storage.listStoredObjects();

          for (const obj of storedObjects) {
            if (knownKeys.has(obj.storageKey)) continue;
            if (pendingScan.activeKeys.has(obj.storageKey)) {
              skippedPendingOrphans.push(obj.storageKey);
              continue;
            }
            if (nowMs - obj.mtime.getTime() < orphanGraceMs) continue;

            const objLocked = await docRepo.tryAcquireObjectAdvisoryLock(obj.storageKey, tx);
            if (!objLocked) {
              skippedLockedOrphans.push(obj.storageKey);
              contendedStorageKeys.add(obj.storageKey);
              continue;
            }

            // Recheck PostgreSQL while holding the per-object lock to prevent deleting
            // an object whose upload finalization committed just before lock acquisition.
            const committedSinceScan = await docRepo.existsByStorageKey(obj.storageKey, tx);
            if (committedSinceScan) {
              continue;
            }

            try {
              const removed = await storage.deleteObject(obj.storageKey);
              if (removed) {
                deletedOrphans.push(obj.storageKey);
                await storage.removePendingMarker(obj.storageKey).catch(() => {});
              }
            } catch (err) {
              failedOrphans.push(obj.storageKey);
              logger.error(
                {
                  storageKey: obj.storageKey,
                  errMessage: err instanceof Error ? err.message : 'Orphan deletion error',
                },
                'Failed deleting orphaned storage object during reconciliation',
              );
            }
          }

          const deletedBefore =
            softDeleteRetentionMs > 0 ? new Date(nowMs - softDeleteRetentionMs) : undefined;
          const softDeletedDocs = await docRepo.listSoftDeletedDocuments(deletedBefore, tx);

          for (const doc of softDeletedDocs) {
            if (doc.storageProvider !== storage.providerName) continue;

            const objLocked = await docRepo.tryAcquireObjectAdvisoryLock(doc.storageKey, tx);
            if (!objLocked) {
              skippedLockedPurges.push(doc.id);
              contendedStorageKeys.add(doc.storageKey);
              continue;
            }

            const rechecked = await docRepo.findByIdForUpdate(doc.id, tx);
            if (
              !rechecked ||
              rechecked.isActive ||
              (deletedBefore && (!rechecked.deletedAt || !(rechecked.deletedAt < deletedBefore)))
            ) {
              continue;
            }

            try {
              const exists = await storage.exists(rechecked.storageKey);
              if (!exists) continue;
              const removed = await storage.deleteObject(rechecked.storageKey);
              if (removed) {
                purgedSoftDeleted.push(rechecked.id);
              }
            } catch (err) {
              failedPurges.push(rechecked.id);
              logger.error(
                {
                  documentId: rechecked.id,
                  storageKey: rechecked.storageKey,
                  errMessage: err instanceof Error ? err.message : 'Purge error',
                },
                'Failed purging binary for soft-deleted document; safe to retry',
              );
            }
          }

          const removedPendingMarkers = await storage.cleanupExpiredPendingMarkers(
            pendingMarkerMaxAgeMs,
            nowMs,
            contendedStorageKeys,
          );
          const removedTempFiles = await storage.cleanupStaleTempFiles(staleTempMaxAgeMs);

          return {
            deletedOrphans,
            failedOrphans,
            skippedPendingOrphans,
            skippedLockedOrphans,
            purgedSoftDeleted,
            failedPurges,
            skippedLockedPurges,
            removedPendingMarkers,
            removedTempFiles,
            skippedBecauseLocked: false,
          };
        });
      };

      const nextRun = reconciliationQueue.then(executeReconciliation, executeReconciliation);
      reconciliationQueue = nextRun.catch(() => {});
      return nextRun;
    },
  };
}

export const documentService = createDocumentService();
