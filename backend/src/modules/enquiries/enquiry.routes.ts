import { Router, type RequestHandler } from 'express';
import {
  requireAllPermissions,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { rfqController } from '../rfqs/rfq.controller.js';
import { convertEnquiryToRfqValidation } from '../rfqs/rfq.validation.js';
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
  allPermissionsMiddleware?: typeof requireAllPermissions;
  controller?: ReturnType<typeof import('./enquiry.controller.js').createEnquiryController>;
  convertController?: Pick<
    ReturnType<typeof import('../rfqs/rfq.controller.js').createRfqController>,
    'convertFromEnquiry'
  >;
}

export function createEnquiryRoutes(deps: EnquiryRouteDependencies = {}): Router {
  const router = Router();
  const auth = deps.authMiddleware ?? requireAuth;
  const csrf = deps.csrfMiddleware ?? requireCsrf;
  const permission = deps.permissionMiddleware ?? requirePermission;
  const controller = deps.controller ?? enquiryController;
  const convertCtrl = deps.convertController ?? rfqController;

  const convertPermissions: RequestHandler[] = deps.allPermissionsMiddleware
    ? [deps.allPermissionsMiddleware(['enquiries.records.update', 'rfqs.records.create'])]
    : deps.permissionMiddleware
      ? [
          deps.permissionMiddleware('enquiries.records.update'),
          deps.permissionMiddleware('rfqs.records.create'),
        ]
      : [requireAllPermissions(['enquiries.records.update', 'rfqs.records.create'])];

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

  router.post(
    '/:enquiryId/convert-to-rfq',
    csrf,
    ...convertPermissions,
    validateRequest(convertEnquiryToRfqValidation),
    convertCtrl.convertFromEnquiry,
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
