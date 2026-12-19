import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogController } from './auditLog.controller.js';
import { listAuditLogsValidation } from './auditLog.validation.js';

export function createAuditLogRoutes(controller = auditLogController): Router {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/',
    requireAnyPermission([
      'admin.audit_logs.view',
      'settings.audit.read',
      'settings.audit_sensitive.read',
      'settings.security_events.read',
    ]),
    validateRequest(listAuditLogsValidation),
    controller.list,
  );

  router.all('/', (_req, _res, next) => {
    next(new ApiError(405, 'Audit logs are append-only and immutable', 'METHOD_NOT_ALLOWED'));
  });

  router.all('/:id', (_req, _res, next) => {
    next(new ApiError(405, 'Audit logs are append-only and immutable', 'METHOD_NOT_ALLOWED'));
  });

  return router;
}

export const auditLogRoutes = createAuditLogRoutes();
