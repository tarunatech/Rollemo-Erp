import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { rbacAdminController } from './rbacAdmin.controller.js';
import {
  assignRolePermissionsValidation,
  createRoleValidation,
  roleIdParamValidation,
  updateRoleValidation,
} from './rbacAdmin.validation.js';

export function createRbacAdminRoutes(controller = rbacAdminController): Router {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/roles',
    requireAnyPermission(['admin.roles.view', 'settings.roles.read']),
    controller.listRoles,
  );

  router.get(
    '/roles/:roleId',
    requireAnyPermission(['admin.roles.view', 'settings.roles.read']),
    validateRequest(roleIdParamValidation),
    controller.getRoleById,
  );

  router.post(
    '/roles',
    requireCsrf,
    requireAnyPermission(['admin.roles.manage', 'settings.roles.create']),
    validateRequest(createRoleValidation),
    controller.createRole,
  );

  router.patch(
    '/roles/:roleId',
    requireCsrf,
    requireAnyPermission(['admin.roles.manage', 'settings.roles.update']),
    validateRequest(updateRoleValidation),
    controller.updateRole,
  );

  router.put(
    '/roles/:roleId/permissions',
    requireCsrf,
    requireAnyPermission(['admin.roles.manage', 'settings.roles.update']),
    validateRequest(assignRolePermissionsValidation),
    controller.assignPermissions,
  );

  router.get(
    '/permissions',
    requireAnyPermission(['admin.roles.view', 'settings.roles.read']),
    controller.listPermissions,
  );

  return router;
}

export const rbacAdminRoutes = createRbacAdminRoutes();
