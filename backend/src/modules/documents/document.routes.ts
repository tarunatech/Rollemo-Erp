import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { requireAllPermissions, requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { createDocumentController, documentController } from './document.controller.js';
import {
  documentIdParamValidation,
  storedDocumentController,
} from './storedDocument.controller.js';
import {
  listOwnerDocumentsValidation,
  ownerScopeQueryValidation,
} from './document.validation.js';
import {
  getRequiredEntityReadPermission,
  type CommercialOwnerType,
} from './ownershipAdapter.js';

export interface DocumentRoutesDependencies {
  controller?: ReturnType<typeof createDocumentController>;
  storedController?: ReturnType<typeof import('./storedDocument.controller.js').createStoredDocumentController>;
  requireAuthMiddleware?: RequestHandler;
  requireCsrfMiddleware?: RequestHandler;
  requireAllPermissionsMiddleware?: (permissionKeys: readonly string[]) => RequestHandler;
  requireAnyPermissionMiddleware?: (permissionKeys: readonly string[]) => RequestHandler;
}

export function createScopedEntityDocumentRoutes(
  ownerType: CommercialOwnerType,
  options: {
    ownerIdParamName?: 'ownerId' | 'customerId';
    mountPrefixPattern?: 'owner-param' | 'merged-parent';
  } & DocumentRoutesDependencies = {},
): Router {
  const controller = options.controller ?? documentController;
  const authMiddleware = options.requireAuthMiddleware ?? requireAuth;
  const csrfMiddleware = options.requireCsrfMiddleware ?? requireCsrf;
  const allPermsMiddleware = options.requireAllPermissionsMiddleware ?? requireAllPermissions;

  const ownerIdParamName = options.ownerIdParamName ?? 'ownerId';
  const mountMode = options.mountPrefixPattern ?? 'owner-param';
  const entityReadPermission = getRequiredEntityReadPermission(ownerType);

  const ownerParamValidation = {
    params: z.object({
      [ownerIdParamName]: z.string().uuid(`Invalid ${ownerType.toLowerCase()} ID format`),
    }),
  };

  const docParamValidation = {
    params: z.object({
      [ownerIdParamName]: z.string().uuid(`Invalid ${ownerType.toLowerCase()} ID format`),
      documentId: z.string().uuid('Invalid document ID format'),
    }),
  };

  const basePath = mountMode === 'merged-parent' ? '/' : `/:${ownerIdParamName}`;
  const docPath = mountMode === 'merged-parent' ? '/:documentId' : `/:${ownerIdParamName}/:documentId`;
  const downloadPath =
    mountMode === 'merged-parent'
      ? '/:documentId/download'
      : `/:${ownerIdParamName}/:documentId/download`;

  const router = Router({ mergeParams: true });
  router.use(authMiddleware);

  router.get(
    basePath,
    allPermsMiddleware([entityReadPermission, 'documents.files.read']),
    validateRequest({ ...ownerParamValidation, ...listOwnerDocumentsValidation }),
    controller.listForOwner(ownerType, ownerIdParamName),
  );

  router.post(
    basePath,
    csrfMiddleware,
    allPermsMiddleware([entityReadPermission, 'documents.files.upload']),
    validateRequest({ ...ownerParamValidation, ...ownerScopeQueryValidation }),
    controller.uploadForOwner(ownerType, ownerIdParamName),
  );

  router.get(
    docPath,
    allPermsMiddleware([entityReadPermission, 'documents.files.read']),
    validateRequest({ ...docParamValidation, ...ownerScopeQueryValidation }),
    controller.getMetadataForOwner(ownerType, ownerIdParamName),
  );

  router.get(
    downloadPath,
    allPermsMiddleware([entityReadPermission, 'documents.files.read']),
    validateRequest({ ...docParamValidation, ...ownerScopeQueryValidation }),
    controller.downloadForOwner(ownerType, ownerIdParamName),
  );

  router.delete(
    docPath,
    csrfMiddleware,
    allPermsMiddleware([entityReadPermission, 'documents.files.delete']),
    validateRequest({ ...docParamValidation, ...ownerScopeQueryValidation }),
    controller.softDeleteForOwner(ownerType, ownerIdParamName),
  );

  return router;
}

export function createDocumentRoutes(deps: DocumentRoutesDependencies = {}): Router {
  const router = Router();
  const authMiddleware = deps.requireAuthMiddleware ?? requireAuth;
  const anyPermMiddleware = deps.requireAnyPermissionMiddleware ?? requireAnyPermission;
  const vendorDocController = deps.storedController ?? storedDocumentController;

  router.use('/customers', createScopedEntityDocumentRoutes('CUSTOMER', deps));
  router.use('/enquiries', createScopedEntityDocumentRoutes('ENQUIRY', deps));
  router.use('/rfqs', createScopedEntityDocumentRoutes('RFQ', deps));
  router.use('/rfq-items', createScopedEntityDocumentRoutes('RFQ_ITEM', deps));

  router.get(
    '/:documentId/download',
    authMiddleware,
    anyPermMiddleware(['vendors.document.view', 'documents.files.read']),
    validateRequest(documentIdParamValidation),
    vendorDocController.download,
  );

  return router;
}

export const documentRoutes = createDocumentRoutes();
