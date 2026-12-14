import { Router, type RequestHandler } from 'express';
import { requireAuth, requirePermission } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { enquiryController } from './enquiry.controller.js';
import {
  assignEnquiryValidation,
  closeEnquiryValidation,
  createEnquiryValidation,
  enquiryIdParamValidation,
  listEnquiriesValidation,
  listEnquiryActivitiesValidation,
  updateEnquiryStatusValidation,
  updateEnquiryValidation,
} from './enquiry.validation.js';

export interface EnquiryRouteDependencies {
  authMiddleware?: RequestHandler;
  csrfMiddleware?: RequestHandler;
  permissionMiddleware?: typeof requirePermission;
  controller?: ReturnType<typeof import('./enquiry.controller.js').createEnquiryController>;
}

export function createEnquiryRoutes(deps: EnquiryRouteDependencies = {}): Router {
  const router = Router();
  const auth = deps.authMiddleware ?? requireAuth;
  const csrf = deps.csrfMiddleware ?? requireCsrf;
  const permission = deps.permissionMiddleware ?? requirePermission;
  const controller = deps.controller ?? enquiryController;

  router.use(auth);

  router.get(
    '/',
    permission('enquiries.records.read'),
    validateRequest(listEnquiriesValidation),
    controller.list,
  );

  router.get(
    '/:enquiryId',
    permission('enquiries.records.read'),
    validateRequest(enquiryIdParamValidation),
    controller.getById,
  );

  router.post(
    '/',
    csrf,
    permission('enquiries.records.create'),
    validateRequest(createEnquiryValidation),
    controller.create,
  );

  router.patch(
    '/:enquiryId',
    csrf,
    permission('enquiries.records.update'),
    validateRequest(updateEnquiryValidation),
    controller.update,
  );

  router.patch(
    '/:enquiryId/assignee',
    csrf,
    permission('enquiries.records.assign'),
    validateRequest(assignEnquiryValidation),
    controller.assign,
  );

  router.patch(
    '/:enquiryId/status',
    csrf,
    permission('enquiries.records.update'),
    validateRequest(updateEnquiryStatusValidation),
    controller.updateStatus,
  );

  router.post(
    '/:enquiryId/close',
    csrf,
    permission('enquiries.records.close'),
    validateRequest(closeEnquiryValidation),
    controller.close,
  );

  router.get(
    '/:enquiryId/activities',
    permission('enquiries.records.read'),
    validateRequest(listEnquiryActivitiesValidation),
    controller.listActivities,
  );

  return router;
}

export const enquiryRoutes = createEnquiryRoutes();
