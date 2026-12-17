import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { requirePermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { bomController } from './bom.controller.js';
import {
  addBomLineValidation,
  bomExplosionQueryValidation,
  bomIdParamValidation,
  bomLineParamValidation,
  bomRevisionParamValidation,
  createBomRevisionValidation,
  createBomValidation,
  listBomsValidation,
  setBomActiveStatusValidation,
  updateBomHeaderValidation,
  updateBomLineValidation,
  whereUsedMaterialSizeValidation,
  whereUsedPartValidation,
} from './bom.validation.js';

export function createBomRoutes(controller = bomController): Router {
  const router = Router();

  router.use(requireAuth);

  // Where-used endpoints (registered before /:bomId)
  router.get(
    '/where-used/parts/:partId',
    requirePermission('bom.header.view'),
    validateRequest(whereUsedPartValidation),
    controller.whereUsedPart,
  );

  router.get(
    '/where-used/raw-material-sizes/:sizeId',
    requirePermission('bom.header.view'),
    validateRequest(whereUsedMaterialSizeValidation),
    controller.whereUsedMaterialSize,
  );

  // BOM Header endpoints
  router.get(
    '/',
    requirePermission('bom.header.view'),
    validateRequest(listBomsValidation),
    controller.list,
  );

  router.post(
    '/',
    requireCsrf,
    requirePermission('bom.header.create'),
    validateRequest(createBomValidation),
    controller.create,
  );

  router.get(
    '/:bomId',
    requirePermission('bom.header.view'),
    validateRequest(bomIdParamValidation),
    controller.getById,
  );

  router.patch(
    '/:bomId',
    requireCsrf,
    requirePermission('bom.header.update'),
    validateRequest(updateBomHeaderValidation),
    controller.updateHeader,
  );

  router.patch(
    '/:bomId/status',
    requireCsrf,
    requirePermission('bom.header.deactivate'),
    validateRequest(setBomActiveStatusValidation),
    controller.setActiveStatus,
  );

  // BOM Revision endpoints
  router.get(
    '/:bomId/revisions',
    requirePermission('bom.header.view'),
    validateRequest(bomIdParamValidation),
    controller.listRevisions,
  );

  router.post(
    '/:bomId/revisions',
    requireCsrf,
    requirePermission('bom.revision.create'),
    validateRequest(createBomRevisionValidation),
    controller.createRevision,
  );

  router.get(
    '/:bomId/revisions/:revisionId',
    requirePermission('bom.header.view'),
    validateRequest(bomRevisionParamValidation),
    controller.getRevisionDetail,
  );

  router.post(
    '/:bomId/revisions/:revisionId/activate',
    requireCsrf,
    requirePermission('bom.revision.activate'),
    validateRequest(bomRevisionParamValidation),
    controller.activateRevision,
  );

  // BOM Line endpoints
  router.get(
    '/:bomId/revisions/:revisionId/lines',
    requirePermission('bom.header.view'),
    validateRequest(bomRevisionParamValidation),
    controller.listLines,
  );

  router.post(
    '/:bomId/revisions/:revisionId/lines',
    requireCsrf,
    requirePermission('bom.header.update'),
    validateRequest(addBomLineValidation),
    controller.addLine,
  );

  router.patch(
    '/:bomId/revisions/:revisionId/lines/:lineId',
    requireCsrf,
    requirePermission('bom.header.update'),
    validateRequest(updateBomLineValidation),
    controller.updateLine,
  );

  router.delete(
    '/:bomId/revisions/:revisionId/lines/:lineId',
    requireCsrf,
    requirePermission('bom.header.update'),
    validateRequest(bomLineParamValidation),
    controller.removeLine,
  );

  // BOM Tree & Consolidated Explosion endpoints
  router.get(
    '/:bomId/revisions/:revisionId/tree',
    requirePermission('bom.header.view'),
    validateRequest(bomExplosionQueryValidation),
    controller.getTree,
  );

  router.get(
    '/:bomId/revisions/:revisionId/explosion',
    requirePermission('bom.header.view'),
    validateRequest(bomExplosionQueryValidation),
    controller.getExplosion,
  );

  return router;
}

export const bomRoutes = createBomRoutes();
