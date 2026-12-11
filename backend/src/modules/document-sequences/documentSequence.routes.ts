import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { documentSequenceController } from './documentSequence.controller.js';
import { upsertDocumentSequenceValidation } from './documentSequence.validation.js';

export function createDocumentSequenceRoutes(controller = documentSequenceController): Router {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/',
    requireAnyPermission(['admin.document_sequences.view', 'admin.settings.view', 'settings.system.read']),
    controller.list,
  );

  router.put(
    '/',
    requireCsrf,
    requireAnyPermission([
      'admin.document_sequences.manage',
      'admin.settings.manage',
      'settings.system.update',
    ]),
    validateRequest(upsertDocumentSequenceValidation),
    controller.upsert,
  );

  return router;
}

export const documentSequenceRoutes = createDocumentSequenceRoutes();
