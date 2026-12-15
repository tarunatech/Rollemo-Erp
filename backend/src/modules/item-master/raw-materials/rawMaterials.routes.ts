import { Router } from 'express';
import { requireAuth } from '../../../middleware/auth.middleware.js';
import { requireCsrf } from '../../../middleware/csrf.middleware.js';
import { requirePermission } from '../../../middleware/rbac.middleware.js';
import { validateRequest } from '../../../middleware/validate.middleware.js';
import { rawMaterialsController } from './rawMaterials.controller.js';
import {
  createRawMaterialValidation,
  listRawMaterialsValidation,
  rawMaterialIdParamValidation,
  updateRawMaterialValidation,
} from './rawMaterials.validation.js';
import { rawMaterialSizesController } from './rawMaterialSizes.controller.js';
import {
  createRawMaterialSizesValidation,
  listRawMaterialSizesValidation,
  updateRawMaterialSizeValidation,
} from './rawMaterialSizes.validation.js';
import { rawMaterialSuppliersController } from './rawMaterialSuppliers.controller.js';
import {
  createRawMaterialSupplierValidation,
  listRawMaterialSuppliersValidation,
  updateRawMaterialSupplierValidation,
} from './rawMaterialSuppliers.validation.js';

export function createRawMaterialRoutes(
  controller = rawMaterialsController,
  sizesController = rawMaterialSizesController,
  suppliersController = rawMaterialSuppliersController,
): Router {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/',
    requirePermission('item_master.raw_materials.view'),
    validateRequest(listRawMaterialsValidation),
    controller.list,
  );

  router.post(
    '/',
    requireCsrf,
    requirePermission('item_master.raw_materials.create'),
    validateRequest(createRawMaterialValidation),
    controller.create,
  );

  router.get(
    '/:id',
    requirePermission('item_master.raw_materials.view'),
    validateRequest(rawMaterialIdParamValidation),
    controller.getById,
  );

  router.patch(
    '/:id',
    requireCsrf,
    requirePermission('item_master.raw_materials.update'),
    validateRequest(updateRawMaterialValidation),
    controller.update,
  );

  router.get(
    '/:id/sizes',
    requirePermission('item_master.raw_materials.view'),
    validateRequest(listRawMaterialSizesValidation),
    sizesController.list,
  );

  router.post(
    '/:id/sizes',
    requireCsrf,
    requirePermission('item_master.raw_materials.create'),
    validateRequest(createRawMaterialSizesValidation),
    sizesController.create,
  );

  router.patch(
    '/:id/sizes/:sizeId',
    requireCsrf,
    requirePermission('item_master.raw_materials.update'),
    validateRequest(updateRawMaterialSizeValidation),
    sizesController.update,
  );

  router.get(
    '/:id/suppliers',
    requirePermission('item_master.raw_materials.view'),
    validateRequest(listRawMaterialSuppliersValidation),
    suppliersController.list,
  );

  router.post(
    '/:id/suppliers',
    requireCsrf,
    requirePermission('item_master.raw_materials.create'),
    validateRequest(createRawMaterialSupplierValidation),
    suppliersController.create,
  );

  router.patch(
    '/:id/suppliers/:supplierId',
    requireCsrf,
    requirePermission('item_master.raw_materials.update'),
    validateRequest(updateRawMaterialSupplierValidation),
    suppliersController.update,
  );

  return router;
}

export const rawMaterialRoutes = createRawMaterialRoutes();
