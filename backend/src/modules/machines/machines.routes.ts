import { Router, type RequestHandler } from 'express';
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { createMachineController, machineController } from './machines.controller.js';
import {
  changeMachineStatusValidation,
  createDowntimeValidation,
  createMachineValidation,
  deactivateMachineValidation,
  listDowntimeValidation,
  listMachineCategoriesValidation,
  listMachinesValidation,
  machineIdParamValidation,
  machineOutcomesValidation,
  reactivateMachineValidation,
  resolveDowntimeValidation,
  retireMachineValidation,
  updateMachineValidation,
} from './machines.validation.js';
import { createMaintenanceController, maintenanceController } from './maintenance.controller.js';
import {
  assignOrderValidation,
  cancelOrderValidation,
  closeOrderValidation,
  completeOrderValidation,
  createOrderValidation,
  createPlanValidation,
  deactivatePlanValidation,
  generatePmValidation,
  listOrdersValidation,
  listPlansValidation,
  orderDocumentParamValidation,
  orderIdParamValidation,
  planIdParamValidation,
  postponePlanValidation,
  releaseOrderValidation,
  startOrderValidation,
  updateOrderValidation,
  updatePlanValidation,
  uploadDocumentValidation,
  verifyOrderValidation,
} from './maintenance.validation.js';

export interface MachineRouteDependencies {
  authMiddleware?: RequestHandler;
  csrfMiddleware?: RequestHandler;
  permissionMiddleware?: typeof requirePermission;
  anyPermissionMiddleware?: typeof requireAnyPermission;
  controller?: ReturnType<typeof createMachineController>;
  maintController?: ReturnType<typeof createMaintenanceController>;
}

export function createMachineRoutes(deps: MachineRouteDependencies = {}): Router {
  const router = Router();
  const auth = deps.authMiddleware ?? requireAuth;
  const csrf = deps.csrfMiddleware ?? requireCsrf;
  const permission = deps.permissionMiddleware ?? requirePermission;
  const anyPermission = deps.anyPermissionMiddleware ?? requireAnyPermission;
  const controller = deps.controller ?? machineController;
  const maint = deps.maintController ?? maintenanceController;

  router.use(auth);

  // Reference categories (registered before /:machineId)
  router.get(
    '/categories',
    permission('machines.master.read'),
    validateRequest(listMachineCategoriesValidation),
    controller.listCategories,
  );

  // ── Preventive Maintenance Plans (registered before /:machineId) ────────────
  router.get(
    '/maintenance-plans',
    permission('machines.maintenance.read'),
    validateRequest(listPlansValidation),
    maint.listPlans,
  );
  router.post(
    '/maintenance-plans',
    csrf,
    permission('machines.maintenance_plans.manage'),
    validateRequest(createPlanValidation),
    maint.createPlan,
  );
  router.post(
    '/maintenance-plans/generate-schedules',
    csrf,
    permission('machines.maintenance_plans.manage'),
    validateRequest(generatePmValidation),
    maint.generateSchedules,
  );
  router.get(
    '/maintenance-plans/:planId',
    permission('machines.maintenance.read'),
    validateRequest(planIdParamValidation),
    maint.getPlanById,
  );
  router.patch(
    '/maintenance-plans/:planId',
    csrf,
    permission('machines.maintenance_plans.manage'),
    validateRequest(updatePlanValidation),
    maint.updatePlan,
  );
  router.post(
    '/maintenance-plans/:planId/deactivate',
    csrf,
    permission('machines.maintenance_plans.manage'),
    validateRequest(deactivatePlanValidation),
    maint.deactivatePlan,
  );
  router.post(
    '/maintenance-plans/:planId/postpone',
    csrf,
    permission('machines.maintenance.postpone'),
    validateRequest(postponePlanValidation),
    maint.postponePlan,
  );

  // ── Maintenance Orders & Lifecycle (registered before /:machineId) ──────────
  router.get(
    '/maintenance-orders',
    permission('machines.maintenance.read'),
    validateRequest(listOrdersValidation),
    maint.listOrders,
  );
  router.post(
    '/maintenance-orders',
    csrf,
    permission('machines.maintenance.report'),
    validateRequest(createOrderValidation),
    maint.createOrder,
  );
  router.get(
    '/maintenance-orders/:orderId',
    permission('machines.maintenance.read'),
    validateRequest(orderIdParamValidation),
    maint.getOrderById,
  );
  router.patch(
    '/maintenance-orders/:orderId',
    csrf,
    permission('machines.maintenance.manage'),
    validateRequest(updateOrderValidation),
    maint.updateOrder,
  );
  router.post(
    '/maintenance-orders/:orderId/assign',
    csrf,
    permission('machines.maintenance.assign'),
    validateRequest(assignOrderValidation),
    maint.assignOrder,
  );
  router.post(
    '/maintenance-orders/:orderId/start',
    csrf,
    permission('machines.maintenance.manage'),
    validateRequest(startOrderValidation),
    maint.startOrder,
  );
  router.post(
    '/maintenance-orders/:orderId/complete',
    csrf,
    permission('machines.maintenance.manage'),
    validateRequest(completeOrderValidation),
    maint.completeOrder,
  );
  router.post(
    '/maintenance-orders/:orderId/verify',
    csrf,
    permission('machines.maintenance.verify'),
    validateRequest(verifyOrderValidation),
    maint.verifyOrder,
  );
  router.post(
    '/maintenance-orders/:orderId/release',
    csrf,
    permission('machines.maintenance.release'),
    validateRequest(releaseOrderValidation),
    maint.releaseOrder,
  );
  router.post(
    '/maintenance-orders/:orderId/close',
    csrf,
    permission('machines.maintenance.release'),
    validateRequest(closeOrderValidation),
    maint.closeOrder,
  );
  router.post(
    '/maintenance-orders/:orderId/cancel',
    csrf,
    permission('machines.maintenance.cancel'),
    validateRequest(cancelOrderValidation),
    maint.cancelOrder,
  );
  router.get(
    '/maintenance-orders/:orderId/documents',
    permission('machines.maintenance.read'),
    validateRequest(orderIdParamValidation),
    maint.listOrderDocuments,
  );
  router.post(
    '/maintenance-orders/:orderId/documents',
    csrf,
    anyPermission([
      'machines.maintenance.manage',
      'machines.maintenance.report',
      'machines.maintenance.verify',
    ]),
    validateRequest(uploadDocumentValidation),
    maint.uploadOrderDocument,
  );
  router.get(
    '/maintenance-orders/:orderId/documents/:documentId/download',
    permission('machines.maintenance.read'),
    validateRequest(orderDocumentParamValidation),
    maint.downloadOrderDocument,
  );

  // Machine Master CRUD & status lifecycle
  router.get(
    '/',
    permission('machines.master.read'),
    validateRequest(listMachinesValidation),
    controller.listMachines,
  );

  router.post(
    '/',
    csrf,
    permission('machines.master.create'),
    validateRequest(createMachineValidation),
    controller.createMachine,
  );

  router.get(
    '/:machineId',
    permission('machines.master.read'),
    validateRequest(machineIdParamValidation),
    controller.getMachineById,
  );

  router.patch(
    '/:machineId',
    csrf,
    permission('machines.master.update'),
    validateRequest(updateMachineValidation),
    controller.updateMachine,
  );

  router.post(
    '/:machineId/status',
    csrf,
    anyPermission(['machines.status.manage', 'machines.master.update']),
    validateRequest(changeMachineStatusValidation),
    controller.changeStatus,
  );

  router.post(
    '/:machineId/deactivate',
    csrf,
    anyPermission(['machines.master.activate', 'machines.master.update']),
    validateRequest(deactivateMachineValidation),
    controller.deactivate,
  );

  router.post(
    '/:machineId/reactivate',
    csrf,
    anyPermission(['machines.master.activate', 'machines.master.update']),
    validateRequest(reactivateMachineValidation),
    controller.reactivate,
  );

  router.post(
    '/:machineId/retire',
    csrf,
    anyPermission(['machines.master.retire', 'machines.master.update']),
    validateRequest(retireMachineValidation),
    controller.retire,
  );

  router.get(
    '/:machineId/outcomes',
    anyPermission(['machines.outcomes.read', 'machines.master.read']),
    validateRequest(machineOutcomesValidation),
    controller.getOutcomes,
  );

  router.get(
    '/:machineId/downtime',
    anyPermission(['machines.downtime.read', 'machines.master.read']),
    validateRequest(listDowntimeValidation),
    controller.listDowntime,
  );

  router.post(
    '/:machineId/downtime',
    csrf,
    anyPermission(['machines.downtime.create', 'machines.maintenance.report']),
    validateRequest(createDowntimeValidation),
    controller.logDowntime,
  );

  router.post(
    '/:machineId/downtime/:downtimeId/resolve',
    csrf,
    anyPermission(['machines.downtime.resolve', 'machines.maintenance.manage']),
    validateRequest(resolveDowntimeValidation),
    controller.resolveDowntime,
  );

  return router;
}

export const machineRoutes = createMachineRoutes();
