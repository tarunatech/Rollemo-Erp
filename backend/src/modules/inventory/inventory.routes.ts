import { Router } from 'express';
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { createInventoryController, inventoryController } from './inventory.controller.js';
import {
  approveAdjustmentValidation,
  cancelReservationValidation,
  createAdjustmentValidation,
  createIssueValidation,
  createItemConfigValidation,
  createReceiptValidation,
  createReservationValidation,
  createReturnValidation,
  createSupplierReturnValidation,
  createUomConversionValidation,
  inventoryIdParamValidation,
  inventoryWorkOrderIdParamValidation,
  listItemsValidation,
  listLedgerValidation,
  listLotsValidation,
  listPaginationSearchValidation,
  lotQcDispositionValidation,
  quarantineLotExpiryValidation,
  releaseReservationValidation,
  reverseAdjustmentValidation,
  reverseIssueValidation,
  reverseReceiptValidation,
  reverseReturnValidation,
  toggleUomConversionValidation,
  updateItemConfigValidation,
} from './inventory.validation.js';

export function createInventoryRoutes(
  ctrl: ReturnType<typeof createInventoryController> = inventoryController,
): Router {
  const router = Router();
  router.use(requireAuth);

  // Dashboard & Lookups
  router.get(
    '/dashboard',
    requireAnyPermission(['inventory.stock.read', 'inventory.items.read', 'inventory.lots.read']),
    ctrl.getDashboard,
  );
  router.get(
    '/lookups',
    requireAnyPermission([
      'inventory.items.read',
      'inventory.receipts.read',
      'inventory.lots.read',
      'inventory.reservations.read',
      'inventory.issues.read',
      'inventory.returns.read',
      'inventory.supplier_returns.read',
      'inventory.adjustments.read',
      'production.orders.read',
    ]),
    ctrl.getLookups,
  );

  // Item Configurations & UOM Conversions
  router.get(
    '/items',
    requireAnyPermission(['inventory.items.read', 'inventory.stock.read']),
    validateRequest(listItemsValidation),
    ctrl.listItems,
  );
  router.post(
    '/items',
    requireCsrf,
    requirePermission('inventory.items.create'),
    validateRequest(createItemConfigValidation),
    ctrl.createItemConfig,
  );
  router.get(
    '/items/:id',
    requireAnyPermission(['inventory.items.read', 'inventory.stock.read']),
    validateRequest(inventoryIdParamValidation),
    ctrl.getItemDetail,
  );
  router.patch(
    '/items/:id',
    requireCsrf,
    requirePermission('inventory.items.update'),
    validateRequest(updateItemConfigValidation),
    ctrl.updateItemConfig,
  );
  router.post(
    '/items/:id/uom-conversions',
    requireCsrf,
    requirePermission('inventory.uom.manage'),
    validateRequest(createUomConversionValidation),
    ctrl.createUomConversion,
  );
  router.patch(
    '/items/:id/uom-conversions/:conversionId',
    requireCsrf,
    requirePermission('inventory.uom.manage'),
    validateRequest(toggleUomConversionValidation),
    ctrl.toggleUomConversion,
  );

  // Lots, QC Disposition & Expiry Holds
  router.get(
    '/lots',
    requireAnyPermission(['inventory.lots.read', 'inventory.stock.read']),
    validateRequest(listLotsValidation),
    ctrl.listLots,
  );
  router.get(
    '/lots/:id',
    requireAnyPermission(['inventory.lots.read', 'inventory.stock.read']),
    validateRequest(inventoryIdParamValidation),
    ctrl.getLotDetail,
  );
  router.post(
    '/lots/:id/qc-disposition',
    requireCsrf,
    requirePermission('inventory.qc.dispose'),
    validateRequest(lotQcDispositionValidation),
    ctrl.applyLotQcDisposition,
  );
  router.post(
    '/lots/:id/expiry-quarantine',
    requireCsrf,
    requirePermission('inventory.lots.expiry_manage'),
    validateRequest(quarantineLotExpiryValidation),
    ctrl.quarantineLotExpiry,
  );

  // Receipts & Receipt Reversals
  router.get(
    '/receipts',
    requirePermission('inventory.receipts.read'),
    validateRequest(listPaginationSearchValidation),
    ctrl.listReceipts,
  );
  router.post(
    '/receipts',
    requireCsrf,
    requirePermission('inventory.receipts.create'),
    validateRequest(createReceiptValidation),
    ctrl.createReceipt,
  );
  router.post(
    '/receipts/:id/reverse',
    requireCsrf,
    requirePermission('inventory.receipts.reverse'),
    validateRequest(reverseReceiptValidation),
    ctrl.reverseReceipt,
  );

  // Reservations
  router.get(
    '/reservations',
    requireAnyPermission(['inventory.reservations.read', 'inventory.stock.read']),
    validateRequest(listPaginationSearchValidation),
    ctrl.listReservations,
  );
  router.post(
    '/reservations',
    requireCsrf,
    requirePermission('inventory.reservations.create'),
    validateRequest(createReservationValidation),
    ctrl.createReservation,
  );
  router.post(
    '/reservations/:id/release',
    requireCsrf,
    requirePermission('inventory.reservations.release'),
    validateRequest(releaseReservationValidation),
    ctrl.releaseReservation,
  );
  router.post(
    '/reservations/:id/cancel',
    requireCsrf,
    requirePermission('inventory.reservations.cancel'),
    validateRequest(cancelReservationValidation),
    ctrl.cancelReservation,
  );

  // Issues & Issue Reversals
  router.get(
    '/issues',
    requireAnyPermission(['inventory.issues.read', 'inventory.stock.read']),
    validateRequest(listPaginationSearchValidation),
    ctrl.listIssues,
  );
  router.post(
    '/issues',
    requireCsrf,
    requirePermission('inventory.issues.create'),
    validateRequest(createIssueValidation),
    ctrl.createIssue,
  );
  router.post(
    '/issues/:id/reverse',
    requireCsrf,
    requirePermission('inventory.issues.reverse'),
    validateRequest(reverseIssueValidation),
    ctrl.reverseIssue,
  );

  // Returns, Supplier Returns & Adjustments
  router.get(
    '/transactions-summary',
    requireAnyPermission([
      'inventory.returns.read',
      'inventory.supplier_returns.read',
      'inventory.adjustments.read',
    ]),
    validateRequest(listPaginationSearchValidation),
    ctrl.listReturnsAndAdjustments,
  );
  router.post(
    '/returns',
    requireCsrf,
    requirePermission('inventory.returns.create'),
    validateRequest(createReturnValidation),
    ctrl.createReturn,
  );
  router.post(
    '/returns/:id/reverse',
    requireCsrf,
    requirePermission('inventory.returns.reverse'),
    validateRequest(reverseReturnValidation),
    ctrl.reverseReturn,
  );
  router.post(
    '/supplier-returns',
    requireCsrf,
    requirePermission('inventory.supplier_returns.create'),
    validateRequest(createSupplierReturnValidation),
    ctrl.createSupplierReturn,
  );
  router.post(
    '/adjustments',
    requireCsrf,
    requireAnyPermission(['inventory.adjustments.create', 'inventory.stock.adjust']),
    validateRequest(createAdjustmentValidation),
    ctrl.createAdjustment,
  );
  router.post(
    '/adjustments/:id/approve',
    requireCsrf,
    requirePermission('inventory.adjustments.approve'),
    validateRequest(approveAdjustmentValidation),
    ctrl.approveAdjustment,
  );
  router.post(
    '/adjustments/:id/reverse',
    requireCsrf,
    requirePermission('inventory.adjustments.reverse'),
    validateRequest(reverseAdjustmentValidation),
    ctrl.reverseAdjustment,
  );

  // Immutable Stock Ledger
  router.get(
    '/ledger',
    requireAnyPermission(['inventory.ledger.read', 'inventory.stock.read']),
    validateRequest(listLedgerValidation),
    ctrl.listLedger,
  );

  // Module 11 Work Order Material Requirements Bridge
  router.get(
    '/work-orders/:workOrderId/material-requirements',
    requireAnyPermission([
      'production.orders.read',
      'inventory.stock.read',
      'inventory.issues.read',
      'inventory.reservations.read',
    ]),
    validateRequest(inventoryWorkOrderIdParamValidation),
    ctrl.getWorkOrderMaterialRequirements,
  );

  return router;
}

export const inventoryRoutes = createInventoryRoutes();
