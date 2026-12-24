import { Router } from 'express';
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { createRoutingController, routingController } from './routing.controller.js';
import {
  addRoutingOperationValidation,
  approveRoutingRevisionValidation,
  attachRoutingDocumentValidation,
  compareRevisionsQueryValidation,
  createRoutingRevisionValidation,
  createRoutingValidation,
  instantiateProductionFromRoutingValidation,
  listRoutingsValidation,
  rejectRoutingRevisionValidation,
  reorderRoutingOperationsValidation,
  routingDocumentParamValidation,
  routingIdParamValidation,
  routingOperationParamValidation,
  routingRevisionParamValidation,
  updateRoutingHeaderValidation,
  updateRoutingOperationValidation,
  updateRoutingRevisionValidation,
} from './routing.validation.js';

export function createRoutingRoutes(
  ctrl: ReturnType<typeof createRoutingController> = routingController,
): Router {
  const router = Router();
  const anyPermission = requireAnyPermission;
  router.use(requireAuth);

  // Lookups & Register
  router.get(
    '/lookups',
    requirePermission('routing.plans.read'),
    ctrl.getLookups,
  );
  router.get(
    '/',
    requirePermission('routing.plans.read'),
    validateRequest(listRoutingsValidation),
    ctrl.listRoutings,
  );
  router.post(
    '/',
    requireCsrf,
    requirePermission('routing.plans.create'),
    validateRequest(createRoutingValidation),
    ctrl.createRouting,
  );

  // Header & Comparison
  router.get(
    '/:routingId',
    requirePermission('routing.plans.read'),
    validateRequest(routingIdParamValidation),
    ctrl.getRoutingDetail,
  );
  router.patch(
    '/:routingId',
    requireCsrf,
    requirePermission('routing.plans.update'),
    validateRequest(updateRoutingHeaderValidation),
    ctrl.updateRoutingHeader,
  );
  router.get(
    '/:routingId/revisions/compare',
    requirePermission('routing.plans.read'),
    validateRequest(compareRevisionsQueryValidation),
    ctrl.compareRevisions,
  );

  // Revision Lifecycle
  router.post(
    '/:routingId/revisions',
    requireCsrf,
    requirePermission('routing.revisions.manage'),
    validateRequest(createRoutingRevisionValidation),
    ctrl.createRevision,
  );
  router.patch(
    '/:routingId/revisions/:revisionId',
    requireCsrf,
    requirePermission('routing.revisions.manage'),
    validateRequest(updateRoutingRevisionValidation),
    ctrl.updateDraftRevision,
  );
  router.post(
    '/:routingId/revisions/:revisionId/submit',
    requireCsrf,
    requirePermission('routing.revisions.manage'),
    validateRequest(routingRevisionParamValidation),
    ctrl.submitRevision,
  );
  router.post(
    '/:routingId/revisions/:revisionId/reject',
    requireCsrf,
    requirePermission('routing.revisions.approve'),
    validateRequest(rejectRoutingRevisionValidation),
    ctrl.rejectRevisionToDraft,
  );
  router.post(
    '/:routingId/revisions/:revisionId/approve',
    requireCsrf,
    requirePermission('routing.revisions.approve'),
    validateRequest(approveRoutingRevisionValidation),
    ctrl.approveRevision,
  );
  router.post(
    '/:routingId/revisions/:revisionId/activate',
    requireCsrf,
    requirePermission('routing.revisions.approve'),
    validateRequest(routingRevisionParamValidation),
    ctrl.activateRevision,
  );
  router.post(
    '/:routingId/revisions/:revisionId/deactivate',
    requireCsrf,
    requirePermission('routing.revisions.approve'),
    validateRequest(routingRevisionParamValidation),
    ctrl.deactivateRevision,
  );

  // Draft Revision Operations
  router.post(
    '/:routingId/revisions/:revisionId/operations',
    requireCsrf,
    requirePermission('routing.operations.manage'),
    validateRequest(addRoutingOperationValidation),
    ctrl.addOperation,
  );
  router.put(
    '/:routingId/revisions/:revisionId/operations/:operationId',
    requireCsrf,
    requirePermission('routing.operations.manage'),
    validateRequest(updateRoutingOperationValidation),
    ctrl.updateOperation,
  );
  router.delete(
    '/:routingId/revisions/:revisionId/operations/:operationId',
    requireCsrf,
    requirePermission('routing.operations.manage'),
    validateRequest(routingOperationParamValidation),
    ctrl.deleteOperation,
  );
  router.post(
    '/:routingId/revisions/:revisionId/operations/reorder',
    requireCsrf,
    requirePermission('routing.operations.manage'),
    validateRequest(reorderRoutingOperationsValidation),
    ctrl.reorderOperations,
  );

  // Operation & Revision Documents
  router.post(
    '/:routingId/revisions/:revisionId/documents',
    requireCsrf,
    requirePermission('routing.documents.manage'),
    validateRequest(attachRoutingDocumentValidation),
    ctrl.attachDocument,
  );
  router.delete(
    '/:routingId/revisions/:revisionId/documents/:documentLinkId',
    requireCsrf,
    requirePermission('routing.documents.manage'),
    validateRequest(routingDocumentParamValidation),
    ctrl.detachDocument,
  );
  router.get(
    '/:routingId/revisions/:revisionId/documents/:documentLinkId/download',
    requirePermission('routing.documents.read'),
    validateRequest(routingDocumentParamValidation),
    ctrl.downloadDocument,
  );

  // Module 8 -> Module 18 Work Order Instantiation with Frozen Routing Snapshot
  router.post(
    '/:routingId/instantiate-production',
    requireCsrf,
    anyPermission(['production.orders.create', 'quality.gates.manage']),
    validateRequest(instantiateProductionFromRoutingValidation),
    ctrl.instantiateProductionWorkOrder,
  );

  return router;
}

export const routingRoutes = createRoutingRoutes();
