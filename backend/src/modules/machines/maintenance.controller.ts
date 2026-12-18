import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { receiveAndStoreMultipartUpload } from '../documents/uploadStream.service.js';
import type { MachineActorContext } from './machines.types.js';
import { maintenanceService, type MaintenanceService } from './maintenance.service.js';
import type { MaintenanceDocumentKind } from './maintenance.types.js';
import type {
  AssignMaintenanceOrderInput,
  CancelMaintenanceOrderInput,
  CloseMaintenanceOrderInput,
  CompleteMaintenanceOrderInput,
  CreateMaintenanceOrderInput,
  CreateMaintenancePlanInput,
  DeactivateMaintenancePlanInput,
  GeneratePmSchedulesInput,
  ListMaintenanceOrdersQuery,
  ListMaintenancePlansQuery,
  PostponeMaintenancePlanInput,
  ReleaseMaintenanceOrderInput,
  StartMaintenanceOrderInput,
  UpdateMaintenanceOrderInput,
  UpdateMaintenancePlanInput,
  VerifyMaintenanceOrderInput,
} from './maintenance.validation.js';

function getActor(req: Request): MachineActorContext {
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

function maxFileSizeBytes(): number {
  return env.MAX_FILE_SIZE;
}

export function createMaintenanceController(service: MaintenanceService = maintenanceService) {
  return {
    // ── Preventive Maintenance Plans ─────────────────────────────────────────
    listPlans: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as ListMaintenancePlansQuery;
      const result = await service.listPlans(query);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createPlan: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.createPlan(req.body as CreateMaintenancePlanInput, actor);
      res.status(201).json({ success: true, data });
    }),

    getPlanById: asyncHandler(async (req: Request, res: Response) => {
      const { planId } = req.params as { planId: string };
      const data = await service.getPlanById(planId);
      res.status(200).json({ success: true, data });
    }),

    updatePlan: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { planId } = req.params as { planId: string };
      const data = await service.updatePlan(planId, req.body as UpdateMaintenancePlanInput, actor);
      res.status(200).json({ success: true, data });
    }),

    deactivatePlan: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { planId } = req.params as { planId: string };
      const data = await service.deactivatePlan(
        planId,
        req.body as DeactivateMaintenancePlanInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    postponePlan: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { planId } = req.params as { planId: string };
      const data = await service.postponePlan(
        planId,
        req.body as PostponeMaintenancePlanInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    generateSchedules: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.generatePmSchedules(
        (req.body ?? {}) as Partial<GeneratePmSchedulesInput>,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    // ── Maintenance Orders (PM & Corrective) ─────────────────────────────────
    listOrders: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as ListMaintenanceOrdersQuery;
      const result = await service.listOrders(query);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createOrder: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.createCorrectiveOrder(
        req.body as CreateMaintenanceOrderInput,
        actor,
      );
      res.status(201).json({ success: true, data });
    }),

    getOrderById: asyncHandler(async (req: Request, res: Response) => {
      const { orderId } = req.params as { orderId: string };
      const data = await service.getOrderById(orderId);
      res.status(200).json({ success: true, data });
    }),

    updateOrder: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { orderId } = req.params as { orderId: string };
      const data = await service.updateOrder(
        orderId,
        req.body as UpdateMaintenanceOrderInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    assignOrder: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { orderId } = req.params as { orderId: string };
      const data = await service.assignOrder(
        orderId,
        req.body as AssignMaintenanceOrderInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    startOrder: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { orderId } = req.params as { orderId: string };
      const data = await service.startOrder(
        orderId,
        (req.body ?? {}) as StartMaintenanceOrderInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    completeOrder: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { orderId } = req.params as { orderId: string };
      const data = await service.completeOrder(
        orderId,
        (req.body ?? {}) as CompleteMaintenanceOrderInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    verifyOrder: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { orderId } = req.params as { orderId: string };
      const data = await service.verifyOrder(
        orderId,
        (req.body ?? {}) as VerifyMaintenanceOrderInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    releaseOrder: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { orderId } = req.params as { orderId: string };
      const data = await service.releaseOrder(
        orderId,
        req.body as ReleaseMaintenanceOrderInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    closeOrder: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { orderId } = req.params as { orderId: string };
      const data = await service.closeOrder(
        orderId,
        (req.body ?? {}) as CloseMaintenanceOrderInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    cancelOrder: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { orderId } = req.params as { orderId: string };
      const data = await service.cancelOrder(
        orderId,
        req.body as CancelMaintenanceOrderInput,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    // ── Private Document Vault Attachments ───────────────────────────────────
    listOrderDocuments: asyncHandler(async (req: Request, res: Response) => {
      const { orderId } = req.params as { orderId: string };
      const data = await service.listOrderDocuments(orderId);
      res.status(200).json({ success: true, data });
    }),

    uploadOrderDocument: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { orderId } = req.params as { orderId: string };
      const { documentKind, remarks } = req.query as unknown as {
        documentKind: MaintenanceDocumentKind;
        remarks?: string | null;
      };

      await service.verifyOrderCanAcceptDocumentUpload(
        orderId,
        documentKind ?? 'REPAIR_REPORT',
        actor,
      );

      const uploaded = await receiveAndStoreMultipartUpload(req, {
        maxFileSizeBytes: maxFileSizeBytes(),
        storageProvider: service.getUploadStorageProvider(),
      });

      const data = await service.registerUploadedDocument(
        orderId,
        { documentKind: documentKind ?? 'REPAIR_REPORT', remarks: remarks ?? null },
        uploaded,
        actor,
      );
      res.status(201).json({ success: true, data });
    }),

    downloadOrderDocument: asyncHandler(async (req: Request, res: Response) => {
      const { orderId, documentId } = req.params as { orderId: string; documentId: string };
      const result = await service.prepareDocumentDownload(orderId, documentId);

      const closeStreamAndHandle = () => {
        result.stream.destroy();
        void result.closeHandle().catch(() => {});
      };
      const onAbort = () => closeStreamAndHandle();
      const onResClose = () => {
        if (!res.writableEnded) {
          closeStreamAndHandle();
        }
      };

      try {
        res.setHeader('Content-Type', result.metadata.mimeType ?? 'application/octet-stream');
        res.setHeader('Content-Disposition', result.contentDisposition);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        if (typeof result.metadata.fileSizeBytes === 'number') {
          res.setHeader('Content-Length', String(result.metadata.fileSizeBytes));
        }

        req.once('aborted', onAbort);
        res.once('close', onResClose);
        res.status(200);
        await pipeline(result.stream, res);
      } catch (err) {
        closeStreamAndHandle();
        if (!res.headersSent) {
          throw err;
        }
        res.destroy();
      } finally {
        req.removeListener('aborted', onAbort);
        res.removeListener('close', onResClose);
        await result.closeHandle().catch(() => {});
      }
    }),
  };
}

export const maintenanceController = createMaintenanceController();
