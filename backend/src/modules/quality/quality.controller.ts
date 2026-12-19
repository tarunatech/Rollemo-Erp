import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { buildSafeContentDisposition } from '../documents/index.js';
import { qualityDashboardService } from './qualityDashboard.service.js';
import { qualityInspectionService } from './qualityInspection.service.js';
import { qualityNcrCapaService } from './qualityNcrCapa.service.js';
import { qualityProductionBridgeService } from './qualityProductionBridge.service.js';
import type { QualityActorContext } from './quality.types.js';

function getActor(req: Request): QualityActorContext {
  if (!req.user) {
    throw ApiError.unauthorized();
  }
  return {
    userId: req.user.id,
    authenticatedUser: req.user,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createQualityController() {
  return {
    getDashboard: asyncHandler(async (req: Request, res: Response) => {
      const data = await qualityDashboardService.getOverview(getActor(req));
      res.status(200).json({ success: true, data });
    }),

    // ---- Plans & Gates ----
    listPlans: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as {
        page: number;
        limit: number;
        search?: string;
        checkpointType?: string;
      };
      const result = await qualityInspectionService.listPlans(getActor(req), q);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createPlan: asyncHandler(async (req: Request, res: Response) => {
      const data = await qualityInspectionService.createPlan(getActor(req), req.body);
      res.status(201).json({ success: true, data });
    }),

    listGates: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as {
        page: number;
        limit: number;
        search?: string;
        checkpointType?: string;
      };
      const result = await qualityInspectionService.listGates(getActor(req), q);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createGate: asyncHandler(async (req: Request, res: Response) => {
      const data = await qualityInspectionService.createGate(getActor(req), req.body);
      res.status(201).json({ success: true, data });
    }),

    // ---- Measuring Equipment & Calibration ----
    listEquipment: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as {
        page: number;
        limit: number;
        search?: string;
        status?: string;
        category?: string;
      };
      const result = await qualityInspectionService.listEquipment(getActor(req), q);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createEquipment: asyncHandler(async (req: Request, res: Response) => {
      const data = await qualityInspectionService.createEquipment(getActor(req), req.body);
      res.status(201).json({ success: true, data });
    }),

    getEquipmentDetail: asyncHandler(async (req: Request, res: Response) => {
      const { equipmentId } = req.params as { equipmentId: string };
      const data = await qualityInspectionService.getEquipmentDetail(getActor(req), equipmentId);
      res.status(200).json({ success: true, data });
    }),

    recordCalibration: asyncHandler(async (req: Request, res: Response) => {
      const { equipmentId } = req.params as { equipmentId: string };
      const data = await qualityInspectionService.recordCalibration(getActor(req), equipmentId, req.body);
      res.status(201).json({ success: true, data });
    }),

    flagEquipmentStatus: asyncHandler(async (req: Request, res: Response) => {
      const { equipmentId } = req.params as { equipmentId: string };
      const data = await qualityInspectionService.flagEquipmentStatus(getActor(req), equipmentId, req.body);
      res.status(200).json({ success: true, data });
    }),

    listImpactReviews: asyncHandler(async (req: Request, res: Response) => {
      const data = await qualityInspectionService.listImpactReviews(getActor(req));
      res.status(200).json({ success: true, data });
    }),

    resolveImpactReview: asyncHandler(async (req: Request, res: Response) => {
      const { impactReviewId } = req.params as { impactReviewId: string };
      const data = await qualityInspectionService.resolveImpactReview(
        getActor(req),
        impactReviewId,
        req.body,
      );
      res.status(200).json({ success: true, data });
    }),

    // ---- Production Bridge: Work Orders, Stages & Handovers ----
    listWorkOrders: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as {
        page: number;
        limit: number;
        search?: string;
        status?: string;
      };
      const result = await qualityProductionBridgeService.listWorkOrders(getActor(req), q);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createWorkOrder: asyncHandler(async (req: Request, res: Response) => {
      const data = await qualityProductionBridgeService.createWorkOrder(getActor(req), req.body);
      res.status(201).json({ success: true, data });
    }),

    getWorkOrderDetail: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId } = req.params as { workOrderId: string };
      const data = await qualityProductionBridgeService.getWorkOrderDetail(getActor(req), workOrderId);
      res.status(200).json({ success: true, data });
    }),

    startPhaseStage: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId, phaseId, stageId } = req.params as {
        workOrderId: string;
        phaseId: string;
        stageId: string;
      };
      const data = await qualityProductionBridgeService.startPhaseStage(
        getActor(req),
        workOrderId,
        phaseId,
        stageId,
        req.body,
      );
      res.status(200).json({ success: true, data });
    }),

    completePhaseStage: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId, phaseId, stageId } = req.params as {
        workOrderId: string;
        phaseId: string;
        stageId: string;
      };
      const data = await qualityProductionBridgeService.completePhaseStage(
        getActor(req),
        workOrderId,
        phaseId,
        stageId,
        req.body,
      );
      res.status(200).json({ success: true, data });
    }),

    resolveHeldQty: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId, phaseId } = req.params as { workOrderId: string; phaseId: string };
      const data = await qualityProductionBridgeService.resolveHeldQuantity(
        getActor(req),
        workOrderId,
        phaseId,
        req.body,
      );
      res.status(200).json({ success: true, data });
    }),

    listHandovers: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as {
        page: number;
        limit: number;
        status?: string;
        workOrderId?: string;
        search?: string;
      };
      const result = await qualityProductionBridgeService.listHandovers(getActor(req), q);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    // ---- Inspections & Dispositions ----
    listInspections: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as {
        page: number;
        limit: number;
        status?: string;
        checkpointType?: string;
        workOrderId?: string;
        vendorId?: string;
        search?: string;
      };
      const result = await qualityInspectionService.listInspections(getActor(req), q);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createInspection: asyncHandler(async (req: Request, res: Response) => {
      const data = await qualityInspectionService.createInspection(getActor(req), req.body);
      res.status(201).json({ success: true, data });
    }),

    getInspectionDetail: asyncHandler(async (req: Request, res: Response) => {
      const { inspectionId } = req.params as { inspectionId: string };
      const data = await qualityInspectionService.getInspectionDetail(getActor(req), inspectionId);
      res.status(200).json({ success: true, data });
    }),

    recordMeasurements: asyncHandler(async (req: Request, res: Response) => {
      const { inspectionId } = req.params as { inspectionId: string };
      const data = await qualityInspectionService.recordMeasurements(
        getActor(req),
        inspectionId,
        req.body,
      );
      res.status(200).json({ success: true, data });
    }),

    submitInspection: asyncHandler(async (req: Request, res: Response) => {
      const { inspectionId } = req.params as { inspectionId: string };
      const body = req.body as { remarks?: string | null };
      const data = await qualityInspectionService.submitInspection(
        getActor(req),
        inspectionId,
        body?.remarks,
      );
      res.status(200).json({ success: true, data });
    }),

    approveDisposition: asyncHandler(async (req: Request, res: Response) => {
      const { inspectionId } = req.params as { inspectionId: string };
      const data = await qualityInspectionService.approveDisposition(
        getActor(req),
        inspectionId,
        req.body,
      );
      res.status(200).json({ success: true, data });
    }),

    // ---- Rework Orders ----
    listReworkOrders: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as {
        page: number;
        limit: number;
        status?: string;
        workOrderId?: string;
      };
      const result = await qualityProductionBridgeService.listReworkOrders(getActor(req), q);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    startRework: asyncHandler(async (req: Request, res: Response) => {
      const { reworkOrderId } = req.params as { reworkOrderId: string };
      const data = await qualityProductionBridgeService.startRework(
        getActor(req),
        reworkOrderId,
        req.body,
      );
      res.status(200).json({ success: true, data });
    }),

    completeRework: asyncHandler(async (req: Request, res: Response) => {
      const { reworkOrderId } = req.params as { reworkOrderId: string };
      const data = await qualityProductionBridgeService.completeReworkAndOpenReinspection(
        getActor(req),
        reworkOrderId,
        req.body,
      );
      res.status(200).json({ success: true, data });
    }),

    // ---- Rejections & Vendor Scorecard ----
    listRejections: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as {
        page: number;
        limit: number;
        status?: string;
        vendorId?: string;
      };
      const result = await qualityNcrCapaService.listRejections(getActor(req), {
        page: q.page,
        limit: q.limit,
        sourceType: q.status,
        vendorId: q.vendorId,
      });
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createRejection: asyncHandler(async (req: Request, res: Response) => {
      const data = await qualityNcrCapaService.createRejection(getActor(req), req.body);
      res.status(201).json({ success: true, data });
    }),

    getVendorScorecards: asyncHandler(async (req: Request, res: Response) => {
      const vendorId = typeof req.query.vendorId === 'string' ? req.query.vendorId : undefined;
      const data = await qualityNcrCapaService.getVendorQualityScorecard(getActor(req), vendorId);
      res.status(200).json({ success: true, data });
    }),

    // ---- NCR & CAPA ----
    listNcrs: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as {
        page: number;
        limit: number;
        status?: string;
        search?: string;
        vendorId?: string;
      };
      const result = await qualityNcrCapaService.listNcrs(getActor(req), q);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createNcr: asyncHandler(async (req: Request, res: Response) => {
      const data = await qualityNcrCapaService.createNcr(getActor(req), req.body);
      res.status(201).json({ success: true, data });
    }),

    getNcrDetail: asyncHandler(async (req: Request, res: Response) => {
      const { ncrId } = req.params as { ncrId: string };
      const data = await qualityNcrCapaService.getNcrDetail(getActor(req), ncrId);
      res.status(200).json({ success: true, data });
    }),

    recordContainment: asyncHandler(async (req: Request, res: Response) => {
      const { ncrId } = req.params as { ncrId: string };
      const body = req.body as { containmentAction: string };
      const data = await qualityNcrCapaService.recordContainment(
        getActor(req),
        ncrId,
        body.containmentAction,
      );
      res.status(200).json({ success: true, data });
    }),

    upsertFiveWhy: asyncHandler(async (req: Request, res: Response) => {
      const { ncrId } = req.params as { ncrId: string };
      const body = req.body as {
        steps: Array<{
          whyLevel: number;
          questionPrompt: string;
          answerText: string;
          evidenceNotes?: string | null;
        }>;
      };
      const data = await qualityNcrCapaService.upsertFiveWhySteps(getActor(req), ncrId, body.steps);
      res.status(200).json({ success: true, data });
    }),

    updateRootCause: asyncHandler(async (req: Request, res: Response) => {
      const { ncrId } = req.params as { ncrId: string };
      const data = await qualityNcrCapaService.updateRootCauseAndFishbone(
        getActor(req),
        ncrId,
        req.body,
      );
      res.status(200).json({ success: true, data });
    }),

    closeNcr: asyncHandler(async (req: Request, res: Response) => {
      const { ncrId } = req.params as { ncrId: string };
      const body = req.body as { dispositionNotes?: string };
      const data = await qualityNcrCapaService.closeNcr(
        getActor(req),
        ncrId,
        body?.dispositionNotes,
      );
      res.status(200).json({ success: true, data });
    }),

    listCapas: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as { page: number; limit: number; status?: string };
      const result = await qualityNcrCapaService.listCapas(getActor(req), q);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createCapa: asyncHandler(async (req: Request, res: Response) => {
      const data = await qualityNcrCapaService.createCapa(getActor(req), req.body);
      res.status(201).json({ success: true, data });
    }),

    completeCapa: asyncHandler(async (req: Request, res: Response) => {
      const { capaId } = req.params as { capaId: string };
      const body = req.body as { implementationNotes: string };
      const data = await qualityNcrCapaService.completeCapa(
        getActor(req),
        capaId,
        body.implementationNotes,
      );
      res.status(200).json({ success: true, data });
    }),

    verifyCapa: asyncHandler(async (req: Request, res: Response) => {
      const { capaId } = req.params as { capaId: string };
      const data = await qualityNcrCapaService.verifyCapa(getActor(req), capaId, req.body);
      res.status(200).json({ success: true, data });
    }),

    // ---- Certificates of Conformance & Finished Goods / Dispatch Gates ----
    listCertificates: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as {
        page: number;
        limit: number;
        workOrderId?: string;
        status?: string;
      };
      const result = await qualityInspectionService.listCertificates(getActor(req), q);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    issueCertificate: asyncHandler(async (req: Request, res: Response) => {
      const data = await qualityInspectionService.issueCertificate(getActor(req), req.body);
      res.status(201).json({ success: true, data });
    }),

    downloadCertificatePdf: asyncHandler(async (req: Request, res: Response) => {
      const { certificateId } = req.params as { certificateId: string };
      const rendered = await qualityInspectionService.downloadCertificatePdf(
        getActor(req),
        certificateId,
      );
      res.setHeader('Content-Type', rendered.mimeType);
      res.setHeader('Content-Disposition', buildSafeContentDisposition(rendered.fileName));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(rendered.buffer);
    }),

    listFinishedGoodsEligibility: asyncHandler(async (req: Request, res: Response) => {
      const workOrderId = typeof req.query.workOrderId === 'string' ? req.query.workOrderId : undefined;
      const data = await qualityProductionBridgeService.listFinishedGoodsEligibility(
        getActor(req),
        workOrderId,
      );
      res.status(200).json({ success: true, data });
    }),

    authorizeDispatch: asyncHandler(async (req: Request, res: Response) => {
      const body = req.body as { workOrderId: string; dispatchQty: number };
      const data = await qualityProductionBridgeService.authorizeDispatchRelease(
        getActor(req),
        body.workOrderId,
        body.dispatchQty,
      );
      res.status(200).json({ success: true, data });
    }),
  };
}

export const qualityController = createQualityController();
