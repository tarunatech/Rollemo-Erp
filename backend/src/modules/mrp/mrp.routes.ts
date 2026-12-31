import { Router } from 'express';
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { createMrpController, mrpController } from './mrp.controller.js';
import {
  acknowledgeMrpShortageValidation,
  compareMrpRunsValidation,
  createMrpPlanValidation,
  getMrpPlanDetailValidation,
  listMrpPlansValidation,
  listMrpShortagesValidation,
  mrpPlanIdParamValidation,
  recalculateMrpPlanValidation,
} from './mrp.validation.js';

export function createMrpRoutes(
  ctrl: ReturnType<typeof createMrpController> = mrpController,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/dashboard',
    requireAnyPermission(['mrp.plans.read', 'mrp.shortages.read']),
    ctrl.getDashboard,
  );
  router.get(
    '/lookups',
    requireAnyPermission(['mrp.plans.read', 'mrp.plans.run', 'mrp.plans.recalculate']),
    ctrl.getLookups,
  );

  router.get(
    '/plans',
    requirePermission('mrp.plans.read'),
    validateRequest(listMrpPlansValidation),
    ctrl.listPlans,
  );
  router.post(
    '/plans',
    requireCsrf,
    requirePermission('mrp.plans.run'),
    validateRequest(createMrpPlanValidation),
    ctrl.createPlan,
  );
  router.get(
    '/plans/:planId',
    requirePermission('mrp.plans.read'),
    validateRequest(getMrpPlanDetailValidation),
    ctrl.getPlanDetail,
  );
  router.get(
    '/plans/:planId/runs',
    requirePermission('mrp.plans.read'),
    validateRequest(mrpPlanIdParamValidation),
    ctrl.listPlanRuns,
  );
  router.post(
    '/plans/:planId/recalculate',
    requireCsrf,
    requirePermission('mrp.plans.recalculate'),
    validateRequest(recalculateMrpPlanValidation),
    ctrl.recalculatePlan,
  );
  router.get(
    '/plans/:planId/compare',
    requirePermission('mrp.plans.read'),
    validateRequest(compareMrpRunsValidation),
    ctrl.comparePlanRuns,
  );

  router.get(
    '/shortages',
    requireAnyPermission(['mrp.shortages.read', 'mrp.plans.read']),
    validateRequest(listMrpShortagesValidation),
    ctrl.listShortages,
  );
  router.post(
    '/shortages/:shortageId/acknowledge',
    requireCsrf,
    requirePermission('mrp.shortages.acknowledge'),
    validateRequest(acknowledgeMrpShortageValidation),
    ctrl.acknowledgeShortage,
  );

  return router;
}

export const mrpRoutes = createMrpRoutes();
