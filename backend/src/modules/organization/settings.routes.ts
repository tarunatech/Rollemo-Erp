import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { settingsController } from './settings.controller.js';
import { listSettingsValidation, updateSettingsValidation } from './settings.validation.js';

export function createSettingsRoutes(controller = settingsController): Router {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/',
    requireAnyPermission(['admin.settings.view', 'settings.system.read']),
    validateRequest(listSettingsValidation),
    controller.list,
  );

  router.put(
    '/',
    requireCsrf,
    requireAnyPermission(['admin.settings.manage', 'settings.system.update']),
    validateRequest(updateSettingsValidation),
    controller.updateBatch,
  );

  return router;
}

export const settingsRoutes = createSettingsRoutes();
