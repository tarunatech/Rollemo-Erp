import { Router } from 'express';
import { requireAuth } from '../../../middleware/auth.middleware.js';
import { requireCsrf } from '../../../middleware/csrf.middleware.js';
import { requirePermission } from '../../../middleware/rbac.middleware.js';
import { validateRequest } from '../../../middleware/validate.middleware.js';
import { itemMasterImportController } from './itemMasterImport.controller.js';
import {
  commitImportValidation,
  getImportPreviewSliceValidation,
  updatePreviewDecisionsValidation,
} from './itemMasterImport.validation.js';

export function createItemMasterImportRoutes(
  controller = itemMasterImportController,
): Router {
  const router = Router();

  router.use(requireAuth);

  router.post(
    '/preview',
    requireCsrf,
    requirePermission('item_master.master_data.import'),
    controller.preview,
  );

  router.get(
    '/preview/:token',
    requirePermission('item_master.master_data.import'),
    validateRequest(getImportPreviewSliceValidation),
    controller.getPreviewSlice,
  );

  router.patch(
    '/preview/:token/decisions',
    requireCsrf,
    requirePermission('item_master.master_data.import'),
    validateRequest(updatePreviewDecisionsValidation),
    controller.updateDecisions,
  );

  router.post(
    '/commit',
    requireCsrf,
    requirePermission('item_master.master_data.import'),
    validateRequest(commitImportValidation),
    controller.commit,
  );

  return router;
}

export const itemMasterImportRoutes = createItemMasterImportRoutes();
