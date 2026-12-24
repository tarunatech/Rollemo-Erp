import { Router } from 'express';
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  createProductionController,
  productionController,
} from './production.controller.js';
import {
  assignOperationResourcesValidation,
  createWorkOrderValidation,
  listWorkOrdersValidation,
  logProductionEntryValidation,
  operationNotesValidation,
  reasonActionValidation,
  submitOperationQcValidation,
  updateWorkOrderValidation,
  workOrderDocumentValidation,
  workOrderIdValidation,
  workOrderOperationValidation,
} from './production.validation.js';

export function createProductionRoutes(
  ctrl: ReturnType<typeof createProductionController> = productionController,
): Router {
  const router = Router();
  router.use(requireAuth);

  // Lookups & Work Order Queue
  router.get('/lookups', requirePermission('production.orders.read'), ctrl.getLookups);
  router.get(
    '/work-orders',
    requirePermission('production.orders.read'),
    validateRequest(listWorkOrdersValidation),
    ctrl.listWorkOrders,
  );
  router.post(
    '/work-orders',
    requireCsrf,
    requirePermission('production.orders.create'),
    validateRequest(createWorkOrderValidation),
    ctrl.createWorkOrder,
  );

  // Work Order Detail & Lifecycle
  router.get(
    '/work-orders/:workOrderId',
    requirePermission('production.orders.read'),
    validateRequest(workOrderIdValidation),
    ctrl.getWorkOrderDetail,
  );
  router.patch(
    '/work-orders/:workOrderId',
    requireCsrf,
    requirePermission('production.orders.update'),
    validateRequest(updateWorkOrderValidation),
    ctrl.updateWorkOrder,
  );
  router.post(
    '/work-orders/:workOrderId/release',
    requireCsrf,
    requirePermission('production.orders.release'),
    validateRequest(workOrderIdValidation),
    ctrl.releaseWorkOrder,
  );
  router.post(
    '/work-orders/:workOrderId/hold',
    requireCsrf,
    requirePermission('production.orders.hold'),
    validateRequest(reasonActionValidation),
    ctrl.holdWorkOrder,
  );
  router.post(
    '/work-orders/:workOrderId/resume',
    requireCsrf,
    requirePermission('production.orders.hold'),
    validateRequest(reasonActionValidation),
    ctrl.resumeWorkOrder,
  );
  router.post(
    '/work-orders/:workOrderId/cancel',
    requireCsrf,
    requirePermission('production.orders.cancel'),
    validateRequest(reasonActionValidation),
    ctrl.cancelWorkOrder,
  );
  router.post(
    '/work-orders/:workOrderId/complete',
    requireCsrf,
    requirePermission('production.orders.complete'),
    validateRequest(workOrderIdValidation),
    ctrl.completeWorkOrder,
  );

  // Operation Resource Assignment, Execution, Production Entries & Mandatory QC Submission
  router.patch(
    '/work-orders/:workOrderId/operations/:operationId/assign',
    requireCsrf,
    requireAnyPermission([
      'machines.assign.execute',
      'production.operations.execute',
      'production.orders.update',
    ]),
    validateRequest(assignOperationResourcesValidation),
    ctrl.assignOperationResources,
  );
  router.post(
    '/work-orders/:workOrderId/operations/:operationId/start',
    requireCsrf,
    requirePermission('production.operations.execute'),
    validateRequest(operationNotesValidation),
    ctrl.startOperation,
  );
  router.post(
    '/work-orders/:workOrderId/operations/:operationId/pause',
    requireCsrf,
    requirePermission('production.operations.execute'),
    validateRequest(operationNotesValidation),
    ctrl.pauseOperation,
  );
  router.post(
    '/work-orders/:workOrderId/operations/:operationId/entries',
    requireCsrf,
    requireAnyPermission(['production.entries.create', 'production.operations.execute']),
    validateRequest(logProductionEntryValidation),
    ctrl.logProductionEntry,
  );
  router.post(
    '/work-orders/:workOrderId/operations/:operationId/submit-qc',
    requireCsrf,
    requireAnyPermission(['production.qc.submit', 'production.operations.execute']),
    validateRequest(submitOperationQcValidation),
    ctrl.submitOperationToQc,
  );

  // Module 22 Controlled Documents
  router.post(
    '/work-orders/:workOrderId/documents',
    requireCsrf,
    requirePermission('production.documents.manage'),
    validateRequest(workOrderIdValidation),
    ctrl.uploadDocument,
  );
  router.get(
    '/work-orders/:workOrderId/documents/:documentLinkId/download',
    requireAnyPermission(['production.documents.read', 'production.orders.read']),
    validateRequest(workOrderDocumentValidation),
    ctrl.downloadDocument,
  );

  // Keep unused import guard clean if needed
  void workOrderOperationValidation;

  return router;
}

export const productionRoutes = createProductionRoutes();
