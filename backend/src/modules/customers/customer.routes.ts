import { Router, type RequestHandler } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { requireAllPermissions, requirePermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { createScopedEntityDocumentRoutes } from '../documents/document.routes.js';
import { createCustomerController, customerController } from './customer.controller.js';
import {
  createCustomerContactValidation,
  createCustomerValidation,
  customerContactParamValidation,
  customerIdParamValidation,
  listCustomerContactsValidation,
  listCustomersValidation,
  updateCustomerContactValidation,
  updateCustomerValidation,
} from './customer.validation.js';

export interface CustomerRoutesDependencies {
  controller?: ReturnType<typeof createCustomerController>;
  requireAuthMiddleware?: RequestHandler;
  requireCsrfMiddleware?: RequestHandler;
  requirePermissionMiddleware?: (permissionKey: string) => RequestHandler;
  requireAllPermissionsMiddleware?: (permissionKeys: readonly string[]) => RequestHandler;
}

export function createCustomerRoutes(deps: CustomerRoutesDependencies = {}): Router {
  const controller = deps.controller ?? customerController;
  const authMiddleware = deps.requireAuthMiddleware ?? requireAuth;
  const csrfMiddleware = deps.requireCsrfMiddleware ?? requireCsrf;
  const permissionMiddleware = deps.requirePermissionMiddleware ?? requirePermission;
  const allPermissionsMiddleware = deps.requireAllPermissionsMiddleware ?? requireAllPermissions;

  const router = Router();

  router.use(authMiddleware);

  // Customer Master
  router.get(
    '/',
    permissionMiddleware('crm.customers.read'),
    validateRequest(listCustomersValidation),
    controller.listCustomers,
  );

  router.get(
    '/:customerId',
    permissionMiddleware('crm.customers.read'),
    validateRequest(customerIdParamValidation),
    controller.getCustomerById,
  );

  router.post(
    '/',
    csrfMiddleware,
    permissionMiddleware('crm.customers.create'),
    validateRequest(createCustomerValidation),
    controller.createCustomer,
  );

  router.patch(
    '/:customerId',
    csrfMiddleware,
    permissionMiddleware('crm.customers.update'),
    validateRequest(updateCustomerValidation),
    controller.updateCustomer,
  );

  // Customer Contacts (scoped under Customer Master)
  router.get(
    '/:customerId/contacts',
    permissionMiddleware('crm.customers.read'),
    validateRequest(listCustomerContactsValidation),
    controller.listContacts,
  );

  router.get(
    '/:customerId/contacts/:contactId',
    permissionMiddleware('crm.customers.read'),
    validateRequest(customerContactParamValidation),
    controller.getContactById,
  );

  router.post(
    '/:customerId/contacts',
    csrfMiddleware,
    permissionMiddleware('crm.customers.create'),
    validateRequest(createCustomerContactValidation),
    controller.createContact,
  );

  router.patch(
    '/:customerId/contacts/:contactId',
    csrfMiddleware,
    permissionMiddleware('crm.customers.update'),
    validateRequest(updateCustomerContactValidation),
    controller.updateContact,
  );

  router.patch(
    '/:customerId/contacts/:contactId/primary',
    csrfMiddleware,
    permissionMiddleware('crm.customers.update'),
    validateRequest(customerContactParamValidation),
    controller.setPrimaryContact,
  );

  router.post(
    '/:customerId/contacts/:contactId/deactivate',
    csrfMiddleware,
    permissionMiddleware('crm.customers.update'),
    validateRequest(customerContactParamValidation),
    controller.deactivateContact,
  );

  router.use(
    '/:customerId/documents',
    createScopedEntityDocumentRoutes('CUSTOMER', {
      ownerIdParamName: 'customerId',
      mountPrefixPattern: 'merged-parent',
      requireAuthMiddleware: authMiddleware,
      requireCsrfMiddleware: csrfMiddleware,
      requireAllPermissionsMiddleware: allPermissionsMiddleware,
    }),
  );

  return router;
}

export const customerRoutes = createCustomerRoutes();
