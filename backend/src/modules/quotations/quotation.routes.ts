import { Router, type RequestHandler } from 'express';
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { createQuotationController, quotationController } from './quotation.controller.js';
import {
  acceptQuotationValidation,
  approveQuotationValidation,
  cancelQuotationValidation,
  createQuotationValidation,
  expireQuotationValidation,
  generateAnnexureValidation,
  issueQuotationValidation,
  listQuotationsValidation,
  quotationDocumentParamValidation,
  quotationIdParamValidation,
  rejectQuotationValidation,
  returnToDraftValidation,
  reviseQuotationValidation,
  sendQuotationValidation,
  submitQuotationValidation,
  updateDraftQuotationValidation,
} from './quotation.validation.js';

export interface QuotationRouteDependencies {
  authMiddleware?: RequestHandler;
  csrfMiddleware?: RequestHandler;
  permissionMiddleware?: typeof requirePermission;
  anyPermissionMiddleware?: typeof requireAnyPermission;
  controller?: ReturnType<typeof createQuotationController>;
}

export function createQuotationRoutes(deps: QuotationRouteDependencies = {}): Router {
  const router = Router();
  const auth = deps.authMiddleware ?? requireAuth;
  const csrf = deps.csrfMiddleware ?? requireCsrf;
  const permission = deps.permissionMiddleware ?? requirePermission;
  const anyPermission = deps.anyPermissionMiddleware ?? requireAnyPermission;
  const controller = deps.controller ?? quotationController;

  router.use(auth);

  // Core CRUD & Listing
  router.get(
    '/',
    permission('quotations.records.read'),
    validateRequest(listQuotationsValidation),
    controller.list,
  );

  router.post(
    '/',
    csrf,
    permission('quotations.records.create'),
    validateRequest(createQuotationValidation),
    controller.create,
  );

  router.get(
    '/:quotationId',
    permission('quotations.records.read'),
    validateRequest(quotationIdParamValidation),
    controller.getById,
  );

  router.patch(
    '/:quotationId',
    csrf,
    permission('quotations.records.update'),
    validateRequest(updateDraftQuotationValidation),
    controller.updateDraft,
  );

  // Revision & Audit History
  router.get(
    '/:quotationId/revisions',
    permission('quotations.records.read'),
    validateRequest(quotationIdParamValidation),
    controller.listRevisions,
  );

  router.post(
    '/:quotationId/revise',
    csrf,
    permission('quotations.records.revise'),
    validateRequest(reviseQuotationValidation),
    controller.revise,
  );

  router.get(
    '/:quotationId/history',
    permission('quotations.records.read'),
    validateRequest(quotationIdParamValidation),
    controller.listHistory,
  );

  // Lifecycle Actions
  router.post(
    '/:quotationId/submit',
    csrf,
    permission('quotations.records.submit'),
    validateRequest(submitQuotationValidation),
    controller.submit,
  );

  router.post(
    '/:quotationId/approve',
    csrf,
    permission('quotations.records.approve'),
    validateRequest(approveQuotationValidation),
    controller.approve,
  );

  router.post(
    '/:quotationId/reject',
    csrf,
    permission('quotations.records.approve'),
    validateRequest(rejectQuotationValidation),
    controller.reject,
  );

  router.post(
    '/:quotationId/return-to-draft',
    csrf,
    permission('quotations.records.approve'),
    validateRequest(returnToDraftValidation),
    controller.returnToDraft,
  );

  router.post(
    '/:quotationId/issue',
    csrf,
    permission('quotations.records.issue'),
    validateRequest(issueQuotationValidation),
    controller.issue,
  );

  router.post(
    '/:quotationId/send',
    csrf,
    permission('quotations.records.send'),
    validateRequest(sendQuotationValidation),
    controller.send,
  );

  router.post(
    '/:quotationId/accept',
    csrf,
    permission('quotations.records.accept'),
    validateRequest(acceptQuotationValidation),
    controller.accept,
  );

  router.post(
    '/:quotationId/expire',
    csrf,
    anyPermission([
      'quotations.records.issue',
      'quotations.records.cancel',
      'quotations.records.update',
    ]),
    validateRequest(expireQuotationValidation),
    controller.expire,
  );

  router.post(
    '/:quotationId/cancel',
    csrf,
    permission('quotations.records.cancel'),
    validateRequest(cancelQuotationValidation),
    controller.cancel,
  );

  // PDF Preview & Stored Quotation Documents
  router.get(
    '/:quotationId/pdf/preview',
    permission('quotations.records.read'),
    validateRequest(quotationIdParamValidation),
    controller.pdfPreview,
  );

  router.post(
    '/:quotationId/documents/annexure',
    csrf,
    anyPermission(['quotations.records.update', 'quotations.records.issue']),
    validateRequest(generateAnnexureValidation),
    controller.generateAnnexure,
  );

  router.get(
    '/:quotationId/documents',
    permission('quotations.records.read'),
    validateRequest(quotationIdParamValidation),
    controller.listDocuments,
  );

  router.get(
    '/:quotationId/documents/:documentId',
    permission('quotations.records.read'),
    validateRequest(quotationDocumentParamValidation),
    controller.getDocumentMetadata,
  );

  router.get(
    '/:quotationId/documents/:documentId/download',
    permission('quotations.records.read'),
    validateRequest(quotationDocumentParamValidation),
    controller.downloadDocument,
  );

  return router;
}

export const quotationRoutes = createQuotationRoutes();
