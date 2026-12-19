import { Router, type RequestHandler } from 'express';
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { createQualityController, qualityController } from './quality.controller.js';
import {
  approveDispositionValidation,
  authorizeDispatchValidation,
  capaIdParamValidation,
  certificateIdParamValidation,
  closeNcrValidation,
  completeCapaValidation,
  completeReworkValidation,
  completeStageValidation,
  createCapaValidation,
  createEquipmentValidation,
  createInspectionPlanValidation,
  createInspectionValidation,
  createNcrValidation,
  createQualityGateValidation,
  createRejectionValidation,
  createWorkOrderValidation,
  inspectionIdParamValidation,
  issueCertificateValidation,
  listFilterQueryValidation,
  markEquipmentOutOfToleranceValidation,
  ncrIdParamValidation,
  recordCalibrationValidation,
  recordMeasurementsValidation,
  recordNcrContainmentValidation,
  resolveHeldQtyValidation,
  reviewCalibrationImpactValidation,
  startReworkValidation,
  startStageValidation,
  submitInspectionValidation,
  updateNcrRootCauseValidation,
  upsertFiveWhyValidation,
  verifyCapaValidation,
  workOrderIdParamValidation,
} from './quality.validation.js';
import { z } from 'zod';

const equipmentIdParamValidation = { params: z.object({ equipmentId: z.string().uuid() }) };

export interface QualityRouteDependencies {
  authMiddleware?: RequestHandler;
  csrfMiddleware?: RequestHandler;
  permissionMiddleware?: typeof requirePermission;
  anyPermissionMiddleware?: typeof requireAnyPermission;
  controller?: ReturnType<typeof createQualityController>;
}

export function createQualityRoutes(deps: QualityRouteDependencies = {}): Router {
  const router = Router();
  const auth = deps.authMiddleware ?? requireAuth;
  const csrf = deps.csrfMiddleware ?? requireCsrf;
  const permission = deps.permissionMiddleware ?? requirePermission;
  const anyPermission = deps.anyPermissionMiddleware ?? requireAnyPermission;
  const ctrl = deps.controller ?? qualityController;

  router.use(auth);

  // Dashboard
  router.get(
    '/dashboard',
    anyPermission(['quality.dashboard.read', 'quality.inspections.read', 'quality.reports.read']),
    ctrl.getDashboard,
  );

  // Inspection Plans & Quality Gates
  router.get(
    '/plans',
    anyPermission(['quality.gates.read', 'quality.gates.manage', 'quality.inspections.read']),
    validateRequest(listFilterQueryValidation),
    ctrl.listPlans,
  );
  router.post(
    '/plans',
    csrf,
    permission('quality.gates.manage'),
    validateRequest(createInspectionPlanValidation),
    ctrl.createPlan,
  );

  router.get(
    '/gates',
    anyPermission(['quality.gates.read', 'quality.gates.manage', 'quality.inspections.read', 'production.orders.read']),
    validateRequest(listFilterQueryValidation),
    ctrl.listGates,
  );
  router.post(
    '/gates',
    csrf,
    permission('quality.gates.manage'),
    validateRequest(createQualityGateValidation),
    ctrl.createGate,
  );

  // Measuring Equipment & Calibration
  router.get(
    '/equipment',
    anyPermission(['quality.calibration.read', 'quality.calibration.manage', 'quality.inspections.read']),
    validateRequest(listFilterQueryValidation),
    ctrl.listEquipment,
  );
  router.post(
    '/equipment',
    csrf,
    permission('quality.calibration.manage'),
    validateRequest(createEquipmentValidation),
    ctrl.createEquipment,
  );
  router.get(
    '/equipment/:equipmentId',
    anyPermission(['quality.calibration.read', 'quality.calibration.manage']),
    validateRequest(equipmentIdParamValidation),
    ctrl.getEquipmentDetail,
  );
  router.post(
    '/equipment/:equipmentId/calibrations',
    csrf,
    permission('quality.calibration.manage'),
    validateRequest(recordCalibrationValidation),
    ctrl.recordCalibration,
  );
  router.post(
    '/equipment/:equipmentId/flag-status',
    csrf,
    permission('quality.calibration.manage'),
    validateRequest(markEquipmentOutOfToleranceValidation),
    ctrl.flagEquipmentStatus,
  );
  router.get(
    '/calibration/impact-reviews',
    anyPermission(['quality.calibration.read', 'quality.calibration.manage']),
    ctrl.listImpactReviews,
  );
  router.post(
    '/calibration/impact-reviews/:impactReviewId/resolve',
    csrf,
    permission('quality.calibration.manage'),
    validateRequest(reviewCalibrationImpactValidation),
    ctrl.resolveImpactReview,
  );

  // Production Bridge: Work Orders, Stages & Mandatory Handover Gates
  router.get(
    '/work-orders',
    anyPermission(['production.orders.read', 'quality.inspections.read', 'quality.gates.read']),
    validateRequest(listFilterQueryValidation),
    ctrl.listWorkOrders,
  );
  router.post(
    '/work-orders',
    csrf,
    anyPermission(['production.orders.create', 'quality.gates.manage']),
    validateRequest(createWorkOrderValidation),
    ctrl.createWorkOrder,
  );
  router.get(
    '/work-orders/:workOrderId',
    anyPermission(['production.orders.read', 'quality.inspections.read', 'quality.gates.read']),
    validateRequest(workOrderIdParamValidation),
    ctrl.getWorkOrderDetail,
  );
  router.post(
    '/work-orders/:workOrderId/phases/:phaseId/stages/:stageId/start',
    csrf,
    anyPermission(['production.orders.update', 'production.orders.complete']),
    validateRequest(startStageValidation),
    ctrl.startPhaseStage,
  );
  router.post(
    '/work-orders/:workOrderId/phases/:phaseId/stages/:stageId/complete',
    csrf,
    anyPermission(['production.orders.update', 'production.orders.complete']),
    validateRequest(completeStageValidation),
    ctrl.completePhaseStage,
  );
  router.post(
    '/work-orders/:workOrderId/phases/:phaseId/resolve-held',
    csrf,
    anyPermission(['quality.inspections.approve', 'production.orders.create']),
    validateRequest(resolveHeldQtyValidation),
    ctrl.resolveHeldQty,
  );
  router.get(
    '/handovers',
    anyPermission(['quality.inspections.read', 'production.orders.read']),
    validateRequest(listFilterQueryValidation),
    ctrl.listHandovers,
  );

  // Inspections, Sample Measurements & Dispositions
  router.get(
    '/inspections',
    anyPermission(['quality.inspections.read', 'quality.reports.read']),
    validateRequest(listFilterQueryValidation),
    ctrl.listInspections,
  );
  router.post(
    '/inspections',
    csrf,
    permission('quality.inspections.create'),
    validateRequest(createInspectionValidation),
    ctrl.createInspection,
  );
  router.get(
    '/inspections/:inspectionId',
    anyPermission(['quality.inspections.read']),
    validateRequest(inspectionIdParamValidation),
    ctrl.getInspectionDetail,
  );
  router.post(
    '/inspections/:inspectionId/measurements',
    csrf,
    anyPermission(['quality.inspections.create', 'quality.inspections.update']),
    validateRequest(recordMeasurementsValidation),
    ctrl.recordMeasurements,
  );
  router.post(
    '/inspections/:inspectionId/submit',
    csrf,
    anyPermission(['quality.inspections.submit', 'quality.inspections.create']),
    validateRequest(submitInspectionValidation),
    ctrl.submitInspection,
  );
  router.post(
    '/inspections/:inspectionId/disposition',
    csrf,
    permission('quality.inspections.approve'),
    validateRequest(approveDispositionValidation),
    ctrl.approveDisposition,
  );

  // Rework Orders
  router.get(
    '/rework-orders',
    anyPermission(['quality.rework.manage', 'quality.inspections.read', 'production.orders.read']),
    validateRequest(listFilterQueryValidation),
    ctrl.listReworkOrders,
  );
  router.post(
    '/rework-orders/:reworkOrderId/start',
    csrf,
    anyPermission(['quality.rework.manage', 'production.orders.update']),
    validateRequest(startReworkValidation),
    ctrl.startRework,
  );
  router.post(
    '/rework-orders/:reworkOrderId/complete',
    csrf,
    anyPermission(['quality.rework.manage', 'production.orders.update']),
    validateRequest(completeReworkValidation),
    ctrl.completeRework,
  );

  // Rejections & Vendor Quality Scorecard
  router.get(
    '/rejections',
    anyPermission(['quality.ncr.read', 'quality.reports.read', 'quality.inspections.read']),
    validateRequest(listFilterQueryValidation),
    ctrl.listRejections,
  );
  router.post(
    '/rejections',
    csrf,
    permission('quality.ncr.create'),
    validateRequest(createRejectionValidation),
    ctrl.createRejection,
  );
  router.get(
    '/vendor-scorecards',
    anyPermission(['quality.reports.read', 'quality.ncr.read', 'reports.quality.read']),
    ctrl.getVendorScorecards,
  );

  // NCR & CAPA
  router.get(
    '/ncrs',
    anyPermission(['quality.ncr.read', 'quality.inspections.read']),
    validateRequest(listFilterQueryValidation),
    ctrl.listNcrs,
  );
  router.post(
    '/ncrs',
    csrf,
    permission('quality.ncr.create'),
    validateRequest(createNcrValidation),
    ctrl.createNcr,
  );
  router.get(
    '/ncrs/:ncrId',
    anyPermission(['quality.ncr.read', 'quality.inspections.read']),
    validateRequest(ncrIdParamValidation),
    ctrl.getNcrDetail,
  );
  router.post(
    '/ncrs/:ncrId/containment',
    csrf,
    permission('quality.ncr.update'),
    validateRequest(recordNcrContainmentValidation),
    ctrl.recordContainment,
  );
  router.post(
    '/ncrs/:ncrId/5why',
    csrf,
    permission('quality.ncr.update'),
    validateRequest(upsertFiveWhyValidation),
    ctrl.upsertFiveWhy,
  );
  router.post(
    '/ncrs/:ncrId/root-cause',
    csrf,
    permission('quality.ncr.update'),
    validateRequest(updateNcrRootCauseValidation),
    ctrl.updateRootCause,
  );
  router.post(
    '/ncrs/:ncrId/close',
    csrf,
    permission('quality.ncr.close'),
    validateRequest(closeNcrValidation),
    ctrl.closeNcr,
  );

  router.get(
    '/capas',
    anyPermission(['quality.capa.manage', 'quality.ncr.read']),
    validateRequest(listFilterQueryValidation),
    ctrl.listCapas,
  );
  router.post(
    '/capas',
    csrf,
    permission('quality.capa.manage'),
    validateRequest(createCapaValidation),
    ctrl.createCapa,
  );
  router.post(
    '/capas/:capaId/complete',
    csrf,
    permission('quality.capa.manage'),
    validateRequest(completeCapaValidation),
    ctrl.completeCapa,
  );
  router.post(
    '/capas/:capaId/verify',
    csrf,
    anyPermission(['quality.capa.manage', 'quality.ncr.close']),
    validateRequest(verifyCapaValidation),
    ctrl.verifyCapa,
  );

  // Certificates of Conformance & Dispatch Eligibility Gates
  router.get(
    '/certificates',
    anyPermission(['quality.certificates.read', 'quality.inspections.read']),
    validateRequest(listFilterQueryValidation),
    ctrl.listCertificates,
  );
  router.post(
    '/certificates',
    csrf,
    permission('quality.certificates.issue'),
    validateRequest(issueCertificateValidation),
    ctrl.issueCertificate,
  );
  router.get(
    '/certificates/:certificateId/pdf',
    anyPermission(['quality.certificates.read', 'quality.inspections.read']),
    validateRequest(certificateIdParamValidation),
    ctrl.downloadCertificatePdf,
  );

  router.get(
    '/finished-goods-eligibility',
    anyPermission(['quality.certificates.read', 'quality.inspections.read', 'dispatch.notes.read']),
    ctrl.listFinishedGoodsEligibility,
  );
  router.post(
    '/dispatch-authorize',
    csrf,
    anyPermission(['dispatch.notes.create', 'quality.certificates.issue']),
    validateRequest(authorizeDispatchValidation),
    ctrl.authorizeDispatch,
  );

  return router;
}

export const qualityRoutes = createQualityRoutes();
