import { Router, type RequestHandler } from 'express';
import { requireAuth, requirePermission } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { costingController } from './costing.controller.js';
import {
  acknowledgeInvalidationValidation,
  assignCostingSheetValidation,
  costingSheetParamValidation,
  createCostingSheetValidation,
  createMaterialItemValidation,
  createProcessOpValidation,
  createQuantityBreakValidation,
  createToolingChargeValidation,
  deleteMaterialItemValidation,
  deleteProcessOpValidation,
  deleteQuantityBreakValidation,
  deleteToolingChargeValidation,
  listCostingSheetsValidation,
  optionalNoteCostingValidation,
  reasonRequiredCostingValidation,
  reviseCostingSheetValidation,
  rfqItemCostingListValidation,
  rfqSummaryParamValidation,
  updateCostingSheetValidation,
  updateMaterialItemValidation,
  updateProcessOpValidation,
  updateQuantityBreakValidation,
  updateToolingChargeValidation,
} from './costing.validation.js';

export interface CostingRouteDependencies {
  authMiddleware?: RequestHandler;
  csrfMiddleware?: RequestHandler;
  permissionMiddleware?: typeof requirePermission;
  controller?: ReturnType<typeof import('./costing.controller.js').createCostingController>;
}

export function createCostingRoutes(deps: CostingRouteDependencies = {}): Router {
  const router = Router();
  const auth = deps.authMiddleware ?? requireAuth;
  const csrf = deps.csrfMiddleware ?? requireCsrf;
  const permission = deps.permissionMiddleware ?? requirePermission;
  const controller = deps.controller ?? costingController;

  router.use(auth);

  // RFQ & RFQ-item entry points
  router.get(
    '/rfqs/:rfqId/summary',
    permission('costing.sheets.read'),
    validateRequest(rfqSummaryParamValidation),
    controller.getRfqCostingSummary,
  );

  router.get(
    '/rfq-items/:rfqItemId/sheets',
    permission('costing.sheets.read'),
    validateRequest(rfqItemCostingListValidation),
    controller.listRfqItemCostingSheets,
  );

  router.post(
    '/rfq-items/:rfqItemId/sheets',
    csrf,
    permission('costing.sheets.create'),
    validateRequest(createCostingSheetValidation),
    controller.createCostingSheet,
  );

  // Sheet list, detail, revision, update, assign, calculation, and workflow
  router.get(
    '/sheets',
    permission('costing.sheets.read'),
    validateRequest(listCostingSheetsValidation),
    controller.listCostingSheets,
  );

  router.get(
    '/sheets/:costingSheetId',
    permission('costing.sheets.read'),
    validateRequest(costingSheetParamValidation),
    controller.getCostingSheetById,
  );

  router.post(
    '/sheets/:costingSheetId/revise',
    csrf,
    permission('costing.sheets.create'),
    validateRequest(reviseCostingSheetValidation),
    controller.reviseCostingSheet,
  );

  router.patch(
    '/sheets/:costingSheetId',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(updateCostingSheetValidation),
    controller.updateCostingSheetHeader,
  );

  router.post(
    '/sheets/:costingSheetId/assign',
    csrf,
    permission('costing.sheets.assign'),
    validateRequest(assignCostingSheetValidation),
    controller.assignCostingSheet,
  );

  router.post(
    '/sheets/:costingSheetId/calculate',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(costingSheetParamValidation),
    controller.calculateCostingSheet,
  );

  router.post(
    '/sheets/:costingSheetId/submit',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(optionalNoteCostingValidation),
    controller.submitCostingSheet,
  );

  router.post(
    '/sheets/:costingSheetId/approve',
    csrf,
    permission('costing.sheets.approve'),
    validateRequest(optionalNoteCostingValidation),
    controller.approveCostingSheet,
  );

  router.post(
    '/sheets/:costingSheetId/reject',
    csrf,
    permission('costing.sheets.approve'),
    validateRequest(reasonRequiredCostingValidation),
    controller.rejectCostingSheet,
  );

  router.post(
    '/sheets/:costingSheetId/cancel',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(reasonRequiredCostingValidation),
    controller.cancelCostingSheet,
  );

  router.post(
    '/sheets/:costingSheetId/invalidations/:invalidationId/acknowledge',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(acknowledgeInvalidationValidation),
    controller.acknowledgeEngineeringInvalidation,
  );

  // Material Items
  router.post(
    '/sheets/:costingSheetId/materials',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(createMaterialItemValidation),
    controller.addMaterialItem,
  );
  router.patch(
    '/sheets/:costingSheetId/materials/:materialItemId',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(updateMaterialItemValidation),
    controller.updateMaterialItem,
  );
  router.delete(
    '/sheets/:costingSheetId/materials/:materialItemId',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(deleteMaterialItemValidation),
    controller.deleteMaterialItem,
  );

  // Process Operations
  router.post(
    '/sheets/:costingSheetId/operations',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(createProcessOpValidation),
    controller.addProcessOperation,
  );
  router.patch(
    '/sheets/:costingSheetId/operations/:operationId',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(updateProcessOpValidation),
    controller.updateProcessOperation,
  );
  router.delete(
    '/sheets/:costingSheetId/operations/:operationId',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(deleteProcessOpValidation),
    controller.deleteProcessOperation,
  );

  // Tooling & Charges
  router.post(
    '/sheets/:costingSheetId/charges',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(createToolingChargeValidation),
    controller.addToolingOrCharge,
  );
  router.patch(
    '/sheets/:costingSheetId/charges/:chargeId',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(updateToolingChargeValidation),
    controller.updateToolingOrCharge,
  );
  router.delete(
    '/sheets/:costingSheetId/charges/:chargeId',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(deleteToolingChargeValidation),
    controller.deleteToolingOrCharge,
  );

  // Quantity Breaks
  router.post(
    '/sheets/:costingSheetId/quantity-breaks',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(createQuantityBreakValidation),
    controller.addQuantityBreak,
  );
  router.patch(
    '/sheets/:costingSheetId/quantity-breaks/:quantityBreakId',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(updateQuantityBreakValidation),
    controller.updateQuantityBreak,
  );
  router.delete(
    '/sheets/:costingSheetId/quantity-breaks/:quantityBreakId',
    csrf,
    permission('costing.sheets.update'),
    validateRequest(deleteQuantityBreakValidation),
    controller.deleteQuantityBreak,
  );

  return router;
}

export const costingRoutes = createCostingRoutes();
