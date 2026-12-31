import { Router } from 'express';
import { requireAuth, requirePermission } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { procurementController } from './procurement.controller.js';
import {
  approvePoValidation,
  cancelPoValidation,
  closePoValidation,
  createGrnValidation,
  createPurchaseOrderValidation,
  idParamValidation,
  listGrnsValidation,
  listPurchaseOrdersValidation,
  recordGrnQcValidation,
  rejectPoValidation,
  reverseGrnValidation,
  submitPoValidation,
  updatePurchaseOrderValidation,
} from './procurement.validation.js';

export const procurementRouter = Router();

procurementRouter.use(requireAuth);

// Lookups & Dashboard
procurementRouter.get(
  '/dashboard',
  requirePermission('purchase.orders.read'),
  procurementController.getDashboard,
);
procurementRouter.get(
  '/lookups',
  requirePermission('purchase.orders.read'),
  procurementController.getLookups,
);

// Purchase Orders
procurementRouter.get(
  '/purchase-orders',
  requirePermission('purchase.orders.read'),
  validateRequest(listPurchaseOrdersValidation),
  procurementController.listPurchaseOrders,
);
procurementRouter.get(
  '/purchase-orders/:id',
  requirePermission('purchase.orders.read'),
  validateRequest(idParamValidation),
  procurementController.getPurchaseOrderDetail,
);
procurementRouter.post(
  '/purchase-orders',
  requireCsrf,
  requirePermission('purchase.orders.create'),
  validateRequest(createPurchaseOrderValidation),
  procurementController.createPurchaseOrder,
);
procurementRouter.patch(
  '/purchase-orders/:id',
  requireCsrf,
  requirePermission('purchase.orders.update'),
  validateRequest(updatePurchaseOrderValidation),
  procurementController.updateDraftPo,
);
procurementRouter.post(
  '/purchase-orders/:id/submit',
  requireCsrf,
  requirePermission('purchase.orders.submit'),
  validateRequest(submitPoValidation),
  procurementController.submitPo,
);
procurementRouter.post(
  '/purchase-orders/:id/approve',
  requireCsrf,
  requirePermission('purchase.orders.approve'),
  validateRequest(approvePoValidation),
  procurementController.approvePo,
);
procurementRouter.post(
  '/purchase-orders/:id/reject',
  requireCsrf,
  requirePermission('purchase.orders.reject'),
  validateRequest(rejectPoValidation),
  procurementController.rejectPo,
);
procurementRouter.post(
  '/purchase-orders/:id/cancel',
  requireCsrf,
  requirePermission('purchase.orders.cancel'),
  validateRequest(cancelPoValidation),
  procurementController.cancelPo,
);
procurementRouter.post(
  '/purchase-orders/:id/close',
  requireCsrf,
  requirePermission('purchase.orders.close'),
  validateRequest(closePoValidation),
  procurementController.closePo,
);

// Goods Receipt Notes (GRN)
procurementRouter.get(
  '/grns',
  requirePermission('purchase.grn.read'),
  validateRequest(listGrnsValidation),
  procurementController.listGrns,
);
procurementRouter.get(
  '/grns/:id',
  requirePermission('purchase.grn.read'),
  validateRequest(idParamValidation),
  procurementController.getGrnDetail,
);
procurementRouter.post(
  '/grns',
  requireCsrf,
  requirePermission('purchase.grn.create'),
  validateRequest(createGrnValidation),
  procurementController.createGrn,
);
procurementRouter.post(
  '/grns/:id/qc-result',
  requireCsrf,
  requirePermission('purchase.orders.receive'),
  validateRequest(recordGrnQcValidation),
  procurementController.recordGrnQcResult,
);
procurementRouter.post(
  '/grns/:id/reverse',
  requireCsrf,
  requirePermission('purchase.grn.reverse'),
  validateRequest(reverseGrnValidation),
  procurementController.reverseGrn,
);
