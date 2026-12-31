import { Router } from 'express';
import { requireAuth, requirePermission } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { dispatchController } from './dispatch.controller.js';

export function createDispatchRoutes(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/lookups', requirePermission('dispatch.notes.read'), dispatchController.getLookups);
  router.get(
    '/sales-orders/:salesOrderId',
    requirePermission('dispatch.notes.read'),
    dispatchController.getSalesOrderForDispatch,
  );
  router.get('/challans', requirePermission('dispatch.notes.read'), dispatchController.listChallans);
  router.get('/challans/:id', requirePermission('dispatch.notes.read'), dispatchController.getChallanById);
  router.get('/challans/:id/pdf', requirePermission('dispatch.notes.read'), dispatchController.getChallanPdf);

  router.post(
    '/challans',
    requireCsrf,
    requirePermission('dispatch.notes.create'),
    dispatchController.createDraftChallan,
  );
  router.patch(
    '/challans/:id',
    requireCsrf,
    requirePermission('dispatch.notes.update'),
    dispatchController.updateDraftChallan,
  );
  router.post(
    '/challans/:id/dispatch',
    requireCsrf,
    requirePermission('dispatch.notes.update'),
    dispatchController.finalizeDispatch,
  );
  router.post(
    '/challans/:id/deliver',
    requireCsrf,
    requirePermission('dispatch.notes.update'),
    dispatchController.confirmDelivery,
  );
  router.post(
    '/challans/:id/cancel',
    requireCsrf,
    requirePermission('dispatch.notes.update'),
    dispatchController.cancelChallan,
  );

  return router;
}

export const dispatchRoutes = createDispatchServiceRoutes();
function createDispatchServiceRoutes(): Router {
  return createDispatchRoutes();
}
