import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { auditLogController } from './auditLog.controller.js';
import { listAuditLogsValidation } from './auditLog.validation.js';

export function createAuditLogRoutes(controller = auditLogController): Router {
  const router = Router();

  router.get(
    '/',
    requireAuth,
    requireAnyPermission(['admin.audit_logs.view', 'settings.security_events.read']),
    validateRequest(listAuditLogsValidation),
    controller.list,
  );

  return router;
}

export const auditLogRoutes = createAuditLogRoutes();
