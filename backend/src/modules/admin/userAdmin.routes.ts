import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { userAdminController } from './userAdmin.controller.js';
import {
  assignUserRolesValidation,
  createUserValidation,
  listUsersValidation,
  resetUserPasswordValidation,
  updateUserValidation,
  userIdParamValidation,
  userSessionParamValidation,
} from './userAdmin.validation.js';

export function createUserAdminRoutes(controller = userAdminController): Router {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/',
    requireAnyPermission(['admin.users.view', 'settings.users.read']),
    validateRequest(listUsersValidation),
    controller.list,
  );

  router.get(
    '/:userId',
    requireAnyPermission(['admin.users.view', 'settings.users.read']),
    validateRequest(userIdParamValidation),
    controller.getById,
  );

  router.post(
    '/',
    requireCsrf,
    requireAnyPermission(['admin.users.create', 'settings.users.create']),
    validateRequest(createUserValidation),
    controller.create,
  );

  router.patch(
    '/:userId',
    requireCsrf,
    requireAnyPermission(['admin.users.update', 'settings.users.update']),
    validateRequest(updateUserValidation),
    controller.update,
  );

  router.put(
    '/:userId/roles',
    requireCsrf,
    requireAnyPermission(['admin.users.update', 'admin.roles.manage', 'settings.users.update']),
    validateRequest(assignUserRolesValidation),
    controller.assignRoles,
  );

  router.get(
    '/:userId/sessions',
    requireAnyPermission(['admin.users.view', 'settings.users.read']),
    validateRequest(userIdParamValidation),
    controller.listSessions,
  );

  router.delete(
    '/:userId/sessions/:sessionId',
    requireCsrf,
    requireAnyPermission(['admin.users.update', 'admin.users.delete', 'settings.users.update']),
    validateRequest(userSessionParamValidation),
    controller.revokeSession,
  );

  router.post(
    '/:userId/reset-password',
    requireCsrf,
    requireAnyPermission(['admin.users.update', 'settings.users.update']),
    validateRequest(resetUserPasswordValidation),
    controller.resetPassword,
  );

  return router;
}

export const userAdminRoutes = createUserAdminRoutes();
