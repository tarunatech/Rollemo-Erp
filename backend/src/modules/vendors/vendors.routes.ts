import express, { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { vendorController } from './vendors.controller.js';
import {
  addressIdParamValidation,
  bankAccountIdParamValidation,
  contactIdParamValidation,
  createAddressValidation,
  createBankAccountValidation,
  createCategoryValidation,
  createContactValidation,
  createVendorValidation,
  listVendorsValidation,
  updateAddressValidation,
  updateCategoryValidation,
  updateContactValidation,
  updateVendorStatusValidation,
  updateVendorValidation,
  uploadVendorDocumentValidation,
  vendorDocumentIdParamValidation,
  vendorIdParamValidation,
} from './vendors.validation.js';

export function createVendorRoutes(controller = vendorController): Router {
  const router = Router();

  router.use(requireAuth);

  // Categories
  router.get(
    '/categories',
    requireAnyPermission(['vendors.vendor.view', 'purchase.vendors.read', 'vendors.category.manage']),
    controller.listCategories,
  );
  router.post(
    '/categories',
    requireCsrf,
    requireAnyPermission(['vendors.category.manage']),
    validateRequest(createCategoryValidation),
    controller.createCategory,
  );
  router.patch(
    '/categories/:categoryId',
    requireCsrf,
    requireAnyPermission(['vendors.category.manage']),
    validateRequest(updateCategoryValidation),
    controller.updateCategory,
  );

  // Vendors
  router.get(
    '/',
    requireAnyPermission(['vendors.vendor.view', 'purchase.vendors.read']),
    validateRequest(listVendorsValidation),
    controller.listVendors,
  );
  router.post(
    '/',
    requireCsrf,
    requireAnyPermission(['vendors.vendor.create', 'purchase.vendors.create']),
    validateRequest(createVendorValidation),
    controller.createVendor,
  );
  router.get(
    '/:vendorId',
    requireAnyPermission(['vendors.vendor.view', 'purchase.vendors.read']),
    validateRequest(vendorIdParamValidation),
    controller.getVendorById,
  );
  router.patch(
    '/:vendorId',
    requireCsrf,
    requireAnyPermission(['vendors.vendor.update', 'purchase.vendors.update']),
    validateRequest(updateVendorValidation),
    controller.updateVendor,
  );
  router.patch(
    '/:vendorId/status',
    requireCsrf,
    requireAnyPermission([
      'vendors.vendor.activate',
      'vendors.vendor.deactivate',
      'vendors.vendor.update',
      'purchase.vendors.update',
    ]),
    validateRequest(updateVendorStatusValidation),
    controller.updateStatus,
  );

  // Contacts
  router.post(
    '/:vendorId/contacts',
    requireCsrf,
    requireAnyPermission(['vendors.contact.manage', 'vendors.vendor.update', 'purchase.vendors.update']),
    validateRequest(createContactValidation),
    controller.addContact,
  );
  router.patch(
    '/:vendorId/contacts/:contactId',
    requireCsrf,
    requireAnyPermission(['vendors.contact.manage', 'vendors.vendor.update', 'purchase.vendors.update']),
    validateRequest(updateContactValidation),
    controller.updateContact,
  );
  router.delete(
    '/:vendorId/contacts/:contactId',
    requireCsrf,
    requireAnyPermission(['vendors.contact.manage', 'vendors.vendor.update', 'purchase.vendors.update']),
    validateRequest(contactIdParamValidation),
    controller.deleteContact,
  );

  // Addresses
  router.post(
    '/:vendorId/addresses',
    requireCsrf,
    requireAnyPermission(['vendors.address.manage', 'vendors.vendor.update', 'purchase.vendors.update']),
    validateRequest(createAddressValidation),
    controller.addAddress,
  );
  router.patch(
    '/:vendorId/addresses/:addressId',
    requireCsrf,
    requireAnyPermission(['vendors.address.manage', 'vendors.vendor.update', 'purchase.vendors.update']),
    validateRequest(updateAddressValidation),
    controller.updateAddress,
  );
  router.delete(
    '/:vendorId/addresses/:addressId',
    requireCsrf,
    requireAnyPermission(['vendors.address.manage', 'vendors.vendor.update', 'purchase.vendors.update']),
    validateRequest(addressIdParamValidation),
    controller.deleteAddress,
  );

  // Bank Accounts
  router.post(
    '/:vendorId/bank-accounts',
    requireCsrf,
    requireAnyPermission(['vendors.bank_details.manage']),
    validateRequest(createBankAccountValidation),
    controller.addBankAccount,
  );
  router.delete(
    '/:vendorId/bank-accounts/:bankAccountId',
    requireCsrf,
    requireAnyPermission(['vendors.bank_details.manage']),
    validateRequest(bankAccountIdParamValidation),
    controller.deleteBankAccount,
  );

  // Documents (supports up to 8mb JSON base64 payload for 5mb binary files)
  router.post(
    '/:vendorId/documents',
    express.json({ limit: '8mb' }),
    requireCsrf,
    requireAnyPermission(['vendors.document.upload', 'documents.files.upload']),
    validateRequest(uploadVendorDocumentValidation),
    controller.uploadDocument,
  );
  router.delete(
    '/:vendorId/documents/:documentId',
    requireCsrf,
    requireAnyPermission(['vendors.document.delete', 'documents.files.delete']),
    validateRequest(vendorDocumentIdParamValidation),
    controller.deleteDocument,
  );

  return router;
}

export const vendorRoutes = createVendorRoutes();
