import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { settingsController } from './settings.controller.js';
import {
  listSettingsHistoryValidation,
  listSettingsValidation,
  updateSettingsValidation,
} from './settings.validation.js';

export function createSettingsRoutes(controller = settingsController): Router {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/',
    requireAnyPermission(['admin.settings.view', 'settings.system.read', 'settings.security.read']),
    validateRequest(listSettingsValidation),
    controller.list,
  );

  router.put(
    '/',
    requireCsrf,
    requireAnyPermission(['admin.settings.manage', 'settings.system.update', 'settings.security.update']),
    validateRequest(updateSettingsValidation),
    controller.updateBatch,
  );

  router.get(
    '/system-info',
    requireAnyPermission(['admin.settings.view', 'settings.system.read', 'settings.security.read']),
    controller.systemInfo,
  );

  router.get(
    '/history',
    requireAnyPermission(['admin.settings.view', 'settings.system.read', 'settings.audit.read']),
    validateRequest(listSettingsHistoryValidation),
    controller.history,
  );

  return router;
}

export const settingsRoutes = createSettingsRoutes();
