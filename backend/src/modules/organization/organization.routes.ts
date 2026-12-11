import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { organizationController } from './organization.controller.js';
import { updateOrganizationValidation } from './organization.validation.js';

export function createOrganizationRoutes(controller = organizationController): Router {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/',
    requireAnyPermission(['admin.organization.view', 'settings.system.read']),
    controller.getProfile,
  );

  router.put(
    '/',
    requireCsrf,
    requireAnyPermission(['admin.organization.manage', 'settings.system.update']),
    validateRequest(updateOrganizationValidation),
    controller.updateProfile,
  );

  return router;
}

export const organizationRoutes = createOrganizationRoutes();
