import { Router, type RequestHandler } from 'express';
import {
  requireAllPermissions,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { rfqController } from './rfq.controller.js';
import {
  assignRfqValidation,
  cancelRfqItemValidation,
  createRfqItemValidation,
  createRfqValidation,
  listRfqActivitiesValidation,
  listRfqsValidation,
  rfqIdParamValidation,
  updateRfqItemValidation,
  updateRfqStatusValidation,
  updateRfqValidation,
} from './rfq.validation.js';

export interface RfqRouteDependencies {
  authMiddleware?: RequestHandler;
  csrfMiddleware?: RequestHandler;
  permissionMiddleware?: typeof requirePermission;
  allPermissionsMiddleware?: typeof requireAllPermissions;
  controller?: ReturnType<typeof import('./rfq.controller.js').createRfqController>;
}

export function createRfqRoutes(deps: RfqRouteDependencies = {}): Router {
  const router = Router();
  const auth = deps.authMiddleware ?? requireAuth;
  const csrf = deps.csrfMiddleware ?? requireCsrf;
  const permission = deps.permissionMiddleware ?? requirePermission;
  const controller = deps.controller ?? rfqController;

  const linkedConversionPermissionGuard: RequestHandler = deps.allPermissionsMiddleware
    ? deps.allPermissionsMiddleware(['enquiries.records.update', 'rfqs.records.create'])
    : deps.permissionMiddleware
      ? deps.permissionMiddleware('enquiries.records.update')
      : requireAllPermissions(['enquiries.records.update', 'rfqs.records.create']);

  const requireLinkedConversionPermissionIfEnquiryPresent: RequestHandler = (req, res, next) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (body && typeof body === 'object' && body.enquiryId !== undefined && body.enquiryId !== null) {
      linkedConversionPermissionGuard(req, res, next);
      return;
    }
    next();
  };

  router.use(auth);

  router.get(
    '/',
    permission('rfqs.records.read'),
    validateRequest(listRfqsValidation),
    controller.list,
  );

  router.get(
    '/:rfqId',
    permission('rfqs.records.read'),
    validateRequest(rfqIdParamValidation),
    controller.getById,
  );

  router.post(
    '/',
    csrf,
    permission('rfqs.records.create'),
    requireLinkedConversionPermissionIfEnquiryPresent,
    validateRequest(createRfqValidation),
    controller.create,
  );

  router.patch(
    '/:rfqId',
    csrf,
    permission('rfqs.records.update'),
    validateRequest(updateRfqValidation),
    controller.update,
  );

  router.patch(
    '/:rfqId/assignee',
    csrf,
    permission('rfqs.records.manage'),
    validateRequest(assignRfqValidation),
    controller.assign,
  );

  router.patch(
    '/:rfqId/status',
    csrf,
    permission('rfqs.records.manage'),
    validateRequest(updateRfqStatusValidation),
    controller.updateStatus,
  );

  router.get(
    '/:rfqId/items',
    permission('rfqs.records.read'),
    validateRequest(rfqIdParamValidation),
    controller.listItems,
  );

  router.post(
    '/:rfqId/items',
    csrf,
    permission('rfqs.records.update'),
    validateRequest(createRfqItemValidation),
    controller.createItem,
  );

  router.patch(
    '/:rfqId/items/:itemId',
    csrf,
    permission('rfqs.records.update'),
    validateRequest(updateRfqItemValidation),
    controller.updateItem,
  );

  router.post(
    '/:rfqId/items/:itemId/cancel',
    csrf,
    permission('rfqs.records.update'),
    validateRequest(cancelRfqItemValidation),
    controller.cancelItem,
  );

  router.get(
    '/:rfqId/activities',
    permission('rfqs.records.read'),
    validateRequest(listRfqActivitiesValidation),
    controller.listActivities,
  );

  return router;
}

export const rfqRoutes = createRfqRoutes();
