import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { employeeController } from './employee.controller.js';
import {
  createEmployeeValidation,
  employeeIdParamValidation,
  listEmployeesValidation,
  updateEmployeeValidation,
} from './employee.validation.js';

export function createEmployeeRoutes(controller = employeeController): Router {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/',
    requireAnyPermission(['admin.employees.view', 'employees.profiles.read']),
    validateRequest(listEmployeesValidation),
    controller.list,
  );

  router.get(
    '/:employeeId',
    requireAnyPermission(['admin.employees.view', 'employees.profiles.read']),
    validateRequest(employeeIdParamValidation),
    controller.getById,
  );

  router.post(
    '/',
    requireCsrf,
    requireAnyPermission(['admin.employees.manage', 'employees.profiles.create']),
    validateRequest(createEmployeeValidation),
    controller.create,
  );

  router.patch(
    '/:employeeId',
    requireCsrf,
    requireAnyPermission(['admin.employees.manage', 'employees.profiles.update']),
    validateRequest(updateEmployeeValidation),
    controller.update,
  );

  return router;
}

export const employeeRoutes = createEmployeeRoutes();
