import { Router, type RequestHandler } from 'express';
import {
  requireAllPermissions,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { engineeringController } from './engineering.controller.js';
import {
  assignDfmReviewValidation,
  createDfmObservationValidation,
  dfmReviewParamValidation,
  drawingRevisionParamValidation,
  listDfmQueueValidation,
  optionalNoteDfmActionValidation,
  reasonDfmActionValidation,
  registerExistingDocRevisionValidation,
  reopenDfmReviewValidation,
  resolveDfmObservationValidation,
  rfqItemParamValidation,
  startDfmReviewValidation,
  updateDfmAssessmentValidation,
  updateDfmObservationValidation,
} from './engineering.validation.js';

export interface EngineeringRouteDependencies {
  authMiddleware?: RequestHandler;
  csrfMiddleware?: RequestHandler;
  permissionMiddleware?: typeof requirePermission;
  allPermissionsMiddleware?: typeof requireAllPermissions;
  controller?: ReturnType<typeof import('./engineering.controller.js').createEngineeringController>;
}

export function createEngineeringRoutes(deps: EngineeringRouteDependencies = {}): Router {
  const router = Router();
  const auth = deps.authMiddleware ?? requireAuth;
  const csrf = deps.csrfMiddleware ?? requireCsrf;
  const permission = deps.permissionMiddleware ?? requirePermission;
  const allPermissions = deps.allPermissionsMiddleware ?? requireAllPermissions;
  const controller = deps.controller ?? engineeringController;

  const docRevisionUploadGuard = deps.allPermissionsMiddleware
    ? allPermissions(['engineering.dfm.update', 'documents.files.upload'])
    : deps.permissionMiddleware
      ? [permission('engineering.dfm.update'), permission('documents.files.upload')]
      : allPermissions(['engineering.dfm.update', 'documents.files.upload']);

  const docRevisionDownloadGuard = deps.allPermissionsMiddleware
    ? allPermissions(['engineering.dfm.read', 'documents.files.read'])
    : deps.permissionMiddleware
      ? [permission('engineering.dfm.read'), permission('documents.files.read')]
      : allPermissions(['engineering.dfm.read', 'documents.files.read']);

  router.use(auth);

  // Queue & Item DFM Context
  router.get(
    '/dfm/queue',
    permission('engineering.dfm.read'),
    validateRequest(listDfmQueueValidation),
    controller.listQueue,
  );

  router.get(
    '/items/:rfqItemId/dfm-context',
    permission('engineering.dfm.read'),
    validateRequest(rfqItemParamValidation),
    controller.getItemContext,
  );

  // Start DFM review cycle
  router.post(
    '/items/:rfqItemId/dfm-reviews',
    csrf,
    permission('engineering.dfm.create'),
    validateRequest(startDfmReviewValidation),
    controller.startReview,
  );

  // Drawing revisions
  router.get(
    '/items/:rfqItemId/drawing-revisions',
    permission('engineering.dfm.read'),
    validateRequest(rfqItemParamValidation),
    controller.listDrawingRevisions,
  );

  router.post(
    '/items/:rfqItemId/drawing-revisions',
    csrf,
    permission('engineering.dfm.update'),
    validateRequest(registerExistingDocRevisionValidation),
    controller.registerExistingRevision,
  );

  router.post(
    '/items/:rfqItemId/drawing-revisions/upload',
    csrf,
    ...(Array.isArray(docRevisionUploadGuard) ? docRevisionUploadGuard : [docRevisionUploadGuard]),
    validateRequest(rfqItemParamValidation),
    controller.uploadDrawingRevision,
  );

  router.get(
    '/items/:rfqItemId/drawing-revisions/:revisionId/download',
    ...(Array.isArray(docRevisionDownloadGuard)
      ? docRevisionDownloadGuard
      : [docRevisionDownloadGuard]),
    validateRequest(drawingRevisionParamValidation),
    controller.downloadDrawingRevision,
  );

  router.post(
    '/items/:rfqItemId/drawing-revisions/:revisionId/void',
    csrf,
    permission('engineering.dfm.update'),
    validateRequest({
      ...drawingRevisionParamValidation,
      body: reasonDfmActionValidation.body,
    }),
    controller.voidDrawingRevision,
  );

  // DFM Reviews & Lifecycle
  router.get(
    '/dfm-reviews/:reviewId',
    permission('engineering.dfm.read'),
    validateRequest(dfmReviewParamValidation),
    controller.getReviewById,
  );

  router.patch(
    '/dfm-reviews/:reviewId/assignee',
    csrf,
    permission('engineering.dfm.assign'),
    validateRequest(assignDfmReviewValidation),
    controller.assignReview,
  );

  router.patch(
    '/dfm-reviews/:reviewId/assessment',
    csrf,
    permission('engineering.dfm.update'),
    validateRequest(updateDfmAssessmentValidation),
    controller.updateAssessment,
  );

  router.post(
    '/dfm-reviews/:reviewId/start-review',
    csrf,
    permission('engineering.dfm.update'),
    validateRequest(optionalNoteDfmActionValidation),
    controller.startReviewExecution,
  );

  router.post(
    '/dfm-reviews/:reviewId/request-clarification',
    csrf,
    permission('engineering.dfm.update'),
    validateRequest(reasonDfmActionValidation),
    controller.requestClarification,
  );

  router.post(
    '/dfm-reviews/:reviewId/resume-review',
    csrf,
    permission('engineering.dfm.update'),
    validateRequest(optionalNoteDfmActionValidation),
    controller.resumeReview,
  );

  router.post(
    '/dfm-reviews/:reviewId/submit',
    csrf,
    permission('engineering.dfm.update'),
    validateRequest(optionalNoteDfmActionValidation),
    controller.submitReview,
  );

  router.post(
    '/dfm-reviews/:reviewId/approve',
    csrf,
    permission('engineering.dfm.approve'),
    validateRequest(optionalNoteDfmActionValidation),
    controller.approveReview,
  );

  router.post(
    '/dfm-reviews/:reviewId/reject',
    csrf,
    permission('engineering.dfm.approve'),
    validateRequest(reasonDfmActionValidation),
    controller.rejectReview,
  );

  router.post(
    '/dfm-reviews/:reviewId/cancel',
    csrf,
    permission('engineering.dfm.update'),
    validateRequest(reasonDfmActionValidation),
    controller.cancelReview,
  );

  router.post(
    '/dfm-reviews/:reviewId/reopen',
    csrf,
    permission('engineering.dfm.approve'),
    validateRequest(reopenDfmReviewValidation),
    controller.reopenReview,
  );

  // DFM Observations
  router.get(
    '/dfm-reviews/:reviewId/observations',
    permission('engineering.dfm.read'),
    validateRequest(dfmReviewParamValidation),
    controller.listObservations,
  );

  router.post(
    '/dfm-reviews/:reviewId/observations',
    csrf,
    permission('engineering.dfm.update'),
    validateRequest(createDfmObservationValidation),
    controller.createObservation,
  );

  router.patch(
    '/dfm-reviews/:reviewId/observations/:observationId',
    csrf,
    permission('engineering.dfm.update'),
    validateRequest(updateDfmObservationValidation),
    controller.updateObservation,
  );

  router.post(
    '/dfm-reviews/:reviewId/observations/:observationId/resolve',
    csrf,
    permission('engineering.dfm.update'),
    validateRequest(resolveDfmObservationValidation),
    controller.resolveObservation,
  );

  return router;
}

export const engineeringRoutes = createEngineeringRoutes();
