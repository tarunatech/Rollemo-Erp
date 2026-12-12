import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { documentController, documentIdParamValidation } from './document.controller.js';

export function createDocumentRoutes(controller = documentController): Router {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/:documentId/download',
    requireAnyPermission(['vendors.document.view', 'documents.files.read']),
    validateRequest(documentIdParamValidation),
    controller.download,
  );

  return router;
}

export const documentRoutes = createDocumentRoutes();
