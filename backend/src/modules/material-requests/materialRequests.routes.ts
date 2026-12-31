import { Router } from 'express';
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  createMaterialRequestsController,
  materialRequestsController,
} from './materialRequests.controller.js';
import {
  cancelMaterialRequestValidation,
  createFromMrpValidation,
  createMaterialRequestValidation,
  fulfillMaterialRequestValidation,
  listMaterialRequestsValidation,
  mrIdParamValidation,
  reviewMaterialRequestValidation,
  submitMaterialRequestValidation,
  updateMaterialRequestValidation,
} from './materialRequests.validation.js';

export function createMaterialRequestsRoutes(
  ctrl: ReturnType<typeof createMaterialRequestsController> = materialRequestsController,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/dashboard',
    requirePermission('material_requests.records.read'),
    ctrl.getDashboard,
  );
  router.get(
    '/lookups',
    requireAnyPermission([
      'material_requests.records.read',
      'material_requests.records.create',
      'material_requests.records.update',
    ]),
    ctrl.getLookups,
  );
  router.get(
    '/',
    requirePermission('material_requests.records.read'),
    validateRequest(listMaterialRequestsValidation),
    ctrl.list,
  );
  router.post(
    '/',
    requireCsrf,
    requirePermission('material_requests.records.create'),
    validateRequest(createMaterialRequestValidation),
    ctrl.create,
  );
  router.post(
    '/from-mrp',
    requireCsrf,
    requirePermission('material_requests.records.create'),
    validateRequest(createFromMrpValidation),
    ctrl.createFromMrp,
  );
  router.get(
    '/:id',
    requirePermission('material_requests.records.read'),
    validateRequest(mrIdParamValidation),
    ctrl.getDetail,
  );
  router.patch(
    '/:id',
    requireCsrf,
    requirePermission('material_requests.records.update'),
    validateRequest(updateMaterialRequestValidation),
    ctrl.updateDraft,
  );
  router.post(
    '/:id/submit',
    requireCsrf,
    requirePermission('material_requests.records.submit'),
    validateRequest(submitMaterialRequestValidation),
    ctrl.submit,
  );
  router.post(
    '/:id/review',
    requireCsrf,
    requirePermission('material_requests.records.approve'),
    validateRequest(reviewMaterialRequestValidation),
    ctrl.review,
  );
  router.post(
    '/:id/cancel',
    requireCsrf,
    requirePermission('material_requests.records.cancel'),
    validateRequest(cancelMaterialRequestValidation),
    ctrl.cancel,
  );
  router.post(
    '/:id/fulfill',
    requireCsrf,
    requirePermission('material_requests.records.fulfill'),
    validateRequest(fulfillMaterialRequestValidation),
    ctrl.fulfill,
  );

  return router;
}

export const materialRequestsRoutes = createMaterialRequestsRoutes();
