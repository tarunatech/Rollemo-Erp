import { Router, type RequestHandler } from 'express';
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  createSalesOrderController,
  salesOrderController,
} from './salesOrder.controller.js';
import {
  approveAmendmentValidation,
  approveSalesOrderValidation,
  cancelSalesOrderValidation,
  confirmSalesOrderValidation,
  createSalesOrderValidation,
  holdSalesOrderValidation,
  listSalesOrdersValidation,
  rejectAmendmentValidation,
  rejectSalesOrderValidation,
  requestAmendmentValidation,
  resumeSalesOrderValidation,
  salesOrderDocumentParamValidation,
  salesOrderIdParamValidation,
  salesOrderItemParamValidation,
  submitSalesOrderValidation,
  updateDraftSalesOrderValidation,
  uploadSalesOrderDocumentQueryValidation,
  upsertItemDeliverySchedulesValidation,
} from './salesOrder.validation.js';

export interface SalesOrderRouteDependencies {
  authMiddleware?: RequestHandler;
  csrfMiddleware?: RequestHandler;
  permissionMiddleware?: typeof requirePermission;
  anyPermissionMiddleware?: typeof requireAnyPermission;
  controller?: ReturnType<typeof createSalesOrderController>;
}

export function createSalesOrderRoutes(deps: SalesOrderRouteDependencies = {}): Router {
  const router = Router();
  const auth = deps.authMiddleware ?? requireAuth;
  const csrf = deps.csrfMiddleware ?? requireCsrf;
  const permission = deps.permissionMiddleware ?? requirePermission;
  const anyPermission = deps.anyPermissionMiddleware ?? requireAnyPermission;
  const controller = deps.controller ?? salesOrderController;

  router.use(auth);

  // Register, Creation & Draft Update
  router.get(
    '/',
    permission('sales_orders.records.read'),
    validateRequest(listSalesOrdersValidation),
    controller.list,
  );

  router.post(
    '/',
    csrf,
    permission('sales_orders.records.create'),
    validateRequest(createSalesOrderValidation),
    controller.createFromQuotation,
  );

  router.get(
    '/:salesOrderId',
    permission('sales_orders.records.read'),
    validateRequest(salesOrderIdParamValidation),
    controller.getById,
  );

  router.patch(
    '/:salesOrderId',
    csrf,
    permission('sales_orders.records.update'),
    validateRequest(updateDraftSalesOrderValidation),
    controller.updateDraft,
  );

  // Order Items & Delivery Schedules
  router.get(
    '/:salesOrderId/items',
    permission('sales_orders.records.read'),
    validateRequest(salesOrderIdParamValidation),
    controller.listItems,
  );

  router.get(
    '/:salesOrderId/items/:salesOrderItemId/delivery-schedules',
    anyPermission(['sales_orders.delivery_schedules.read', 'sales_orders.records.read']),
    validateRequest(salesOrderItemParamValidation),
    controller.listItemDeliverySchedules,
  );

  router.put(
    '/:salesOrderId/items/:salesOrderItemId/delivery-schedules',
    csrf,
    permission('sales_orders.delivery_schedules.manage'),
    validateRequest(upsertItemDeliverySchedulesValidation),
    controller.manageItemDeliverySchedules,
  );

  // Lifecycle Actions
  router.post(
    '/:salesOrderId/submit',
    csrf,
    permission('sales_orders.records.submit'),
    validateRequest(submitSalesOrderValidation),
    controller.submit,
  );

  router.post(
    '/:salesOrderId/approve',
    csrf,
    permission('sales_orders.records.approve'),
    validateRequest(approveSalesOrderValidation),
    controller.approve,
  );

  router.post(
    '/:salesOrderId/reject',
    csrf,
    permission('sales_orders.records.approve'),
    validateRequest(rejectSalesOrderValidation),
    controller.reject,
  );

  router.post(
    '/:salesOrderId/confirm',
    csrf,
    permission('sales_orders.records.confirm'),
    validateRequest(confirmSalesOrderValidation),
    controller.confirm,
  );

  router.post(
    '/:salesOrderId/hold',
    csrf,
    permission('sales_orders.records.hold'),
    validateRequest(holdSalesOrderValidation),
    controller.hold,
  );

  router.post(
    '/:salesOrderId/resume',
    csrf,
    permission('sales_orders.records.hold'),
    validateRequest(resumeSalesOrderValidation),
    controller.resume,
  );

  router.post(
    '/:salesOrderId/cancel',
    csrf,
    permission('sales_orders.records.cancel'),
    validateRequest(cancelSalesOrderValidation),
    controller.cancel,
  );

  // Amendments, Revision History & Status History
  router.get(
    '/:salesOrderId/amendments',
    permission('sales_orders.records.read'),
    validateRequest(salesOrderIdParamValidation),
    controller.listAmendments,
  );

  router.post(
    '/:salesOrderId/amendments',
    csrf,
    permission('sales_orders.records.amend'),
    validateRequest(requestAmendmentValidation),
    controller.requestAmendment,
  );

  router.post(
    '/:salesOrderId/amendments/:amendmentId/approve',
    csrf,
    permission('sales_orders.records.approve'),
    validateRequest(approveAmendmentValidation),
    controller.approveAmendment,
  );

  router.post(
    '/:salesOrderId/amendments/:amendmentId/reject',
    csrf,
    permission('sales_orders.records.approve'),
    validateRequest(rejectAmendmentValidation),
    controller.rejectAmendment,
  );

  router.get(
    '/:salesOrderId/revisions',
    permission('sales_orders.records.read'),
    validateRequest(salesOrderIdParamValidation),
    controller.listRevisions,
  );

  router.get(
    '/:salesOrderId/history',
    permission('sales_orders.records.read'),
    validateRequest(salesOrderIdParamValidation),
    controller.listStatusHistory,
  );

  // PDF Preview & Phase 2C Private Document Lifecycle
  router.get(
    '/:salesOrderId/pdf/preview',
    anyPermission(['sales_orders.records.read', 'sales_orders.documents.read']),
    validateRequest(salesOrderIdParamValidation),
    controller.pdfPreview,
  );

  router.get(
    '/:salesOrderId/documents',
    anyPermission(['sales_orders.documents.read', 'sales_orders.records.read']),
    validateRequest(salesOrderIdParamValidation),
    controller.listDocuments,
  );

  router.post(
    '/:salesOrderId/documents',
    csrf,
    permission('sales_orders.documents.upload'),
    validateRequest(uploadSalesOrderDocumentQueryValidation),
    controller.uploadDocument,
  );

  router.get(
    '/:salesOrderId/documents/:documentId',
    anyPermission(['sales_orders.documents.read', 'sales_orders.records.read']),
    validateRequest(salesOrderDocumentParamValidation),
    controller.getDocumentMetadata,
  );

  router.get(
    '/:salesOrderId/documents/:documentId/download',
    anyPermission(['sales_orders.documents.read', 'sales_orders.records.read']),
    validateRequest(salesOrderDocumentParamValidation),
    controller.downloadDocument,
  );

  router.delete(
    '/:salesOrderId/documents/:documentId',
    csrf,
    permission('sales_orders.documents.delete'),
    validateRequest(salesOrderDocumentParamValidation),
    controller.softDeleteDocument,
  );

  return router;
}

export const salesOrderRoutes = createSalesOrderRoutes();
