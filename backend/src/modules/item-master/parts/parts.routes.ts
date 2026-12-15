import { Router } from 'express';
import { requireAuth } from '../../../middleware/auth.middleware.js';
import { requireCsrf } from '../../../middleware/csrf.middleware.js';
import { requirePermission } from '../../../middleware/rbac.middleware.js';
import { validateRequest } from '../../../middleware/validate.middleware.js';
import { partsController } from './parts.controller.js';
import {
  createPartValidation,
  listPartsValidation,
  partIdParamValidation,
  updatePartValidation,
} from './parts.validation.js';

export function createPartRoutes(controller = partsController): Router {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/',
    requirePermission('item_master.parts.view'),
    validateRequest(listPartsValidation),
    controller.list,
  );

  router.post(
    '/',
    requireCsrf,
    requirePermission('item_master.parts.create'),
    validateRequest(createPartValidation),
    controller.create,
  );

  router.get(
    '/:id',
    requirePermission('item_master.parts.view'),
    validateRequest(partIdParamValidation),
    controller.getById,
  );

  router.patch(
    '/:id',
    requireCsrf,
    requirePermission('item_master.parts.update'),
    validateRequest(updatePartValidation),
    controller.update,
  );

  return router;
}

export const partRoutes = createPartRoutes();
