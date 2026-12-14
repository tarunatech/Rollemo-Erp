export {
  documentRoutes,
  createDocumentRoutes,
  createScopedEntityDocumentRoutes,
  type DocumentRoutesDependencies,
} from './document.routes.js';
export { documentController, createDocumentController } from './document.controller.js';
export {
  documentService,
  createDocumentService,
  buildSafeContentDisposition,
  getDefaultLocalStorageProvider,
  MIN_PRODUCTION_ORPHAN_GRACE_MS,
  DEFAULT_SOFT_DELETE_RETENTION_MS,
  MIN_PRODUCTION_SOFT_DELETE_RETENTION_MS,
  type DocumentServiceDependencies,
  type DocumentDownloadResult,
  type StorageReconciliationResult,
} from './document.service.js';
export {
  documentRepository,
  createDocumentRepository,
  deriveObjectAdvisoryLockKeys,
  DOCUMENT_RECONCILIATION_ADVISORY_LOCK_KEY,
  toPublicDocumentMetadata,
  type PersistedDocumentRecord,
  type PersistedDocumentLinkRecord,
  type PublicDocumentMetadata,
  type CreateAndLinkDocumentInput,
  type DocumentListFilters,
  type DocumentRepositoryContract,
} from './document.repository.js';
export {
  commercialOwnershipRegistry,
  createCommercialOwnershipRegistry,
  getRequiredEntityReadPermission,
  type CommercialOwnerType,
  type DocumentOwnerContext,
  type ResolvedDocumentOwner,
  type OwnershipAdapter,
  type OwnershipRegistryContract,
} from './ownershipAdapter.js';
export {
  APPROVED_FORMAT_SPECS,
  sanitizeOriginalFilename,
  resolveSupportedExtension,
  validateUploadedContent,
  type SupportedDocumentExtension,
  type ApprovedFormatSpec,
  type ContentValidationInput,
  type ContentValidationResult,
} from './contentValidator.js';
export {
  receiveAndStoreMultipartUpload,
  type StreamedUploadResult,
  type StreamUploadOptions,
} from './uploadStream.service.js';
export { LocalStorageProvider, assertValidStorageKey } from './storage/localStorage.provider.js';
export { resolveAndValidateStorageRoot } from './storage/storagePath.js';
export type {
  StorageProvider,
  StorageProviderName,
  StoredObjectStat,
  StoredObjectWriteResult,
  TempUploadHandle,
  StorageObjectListingEntry,
  ChecksumVerificationResult,
} from './storage/storageProvider.js';
export {
  createStoredDocumentController,
  storedDocumentController,
  documentIdParamValidation,
} from './storedDocument.controller.js';
export {
  createStoredDocumentService,
  storedDocumentService,
  type UploadDocumentInput,
  type DocumentStorageAdapter,
} from './storedDocument.service.js';
export {
  createDocumentRepository as createStoredDocumentRepository,
  documentRepository as storedDocumentRepository,
  toPublicDocumentDto,
  type StoredDocumentRecord,
  type PublicDocumentDto,
} from './storedDocument.repository.js';
