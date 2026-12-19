import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { dashboardController } from './dashboard.controller.js';
import { dashboardCockpitValidation } from './dashboard.validation.js';

export function createDashboardRoutes(controller = dashboardController): Router {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/cockpit',
    requireAnyPermission(['dashboard.overview.read']),
    validateRequest(dashboardCockpitValidation),
    controller.getCockpit,
  );

  return router;
}

export const dashboardRoutes = createDashboardRoutes();
