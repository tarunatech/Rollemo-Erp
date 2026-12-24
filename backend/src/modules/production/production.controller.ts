import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { receiveAndStoreMultipartUpload } from '../documents/uploadStream.service.js';
import { productionService } from './production.service.js';
import type {
  ProductionActorContext,
  WorkOrderListFilters,
} from './production.types.js';
import { uploadWorkOrderDocumentSchema } from './production.validation.js';

function getActor(req: Request): ProductionActorContext {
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

export function createProductionController() {
  return {
    getLookups: asyncHandler(async (req: Request, res: Response) => {
      const data = await productionService.getLookups(getActor(req));
      res.status(200).json({ success: true, data });
    }),

    listWorkOrders: asyncHandler(async (req: Request, res: Response) => {
      const filters = req.query as unknown as WorkOrderListFilters;
      const result = await productionService.listWorkOrders(getActor(req), filters);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
        summary: result.summary,
      });
    }),

    getWorkOrderDetail: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId } = req.params as { workOrderId: string };
      const data = await productionService.getWorkOrderDetail(getActor(req), workOrderId);
      res.status(200).json({ success: true, data });
    }),

    createWorkOrder: asyncHandler(async (req: Request, res: Response) => {
      const data = await productionService.createWorkOrder(getActor(req), req.body);
      res.status(201).json({ success: true, data });
    }),

    updateWorkOrder: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId } = req.params as { workOrderId: string };
      const data = await productionService.updateWorkOrder(getActor(req), workOrderId, req.body);
      res.status(200).json({ success: true, data });
    }),

    releaseWorkOrder: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId } = req.params as { workOrderId: string };
      const data = await productionService.releaseWorkOrder(getActor(req), workOrderId);
      res.status(200).json({ success: true, data });
    }),

    holdWorkOrder: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId } = req.params as { workOrderId: string };
      const { reason } = req.body as { reason: string };
      const data = await productionService.holdWorkOrder(getActor(req), workOrderId, reason);
      res.status(200).json({ success: true, data });
    }),

    resumeWorkOrder: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId } = req.params as { workOrderId: string };
      const { reason } = req.body as { reason: string };
      const data = await productionService.resumeWorkOrder(getActor(req), workOrderId, reason);
      res.status(200).json({ success: true, data });
    }),

    cancelWorkOrder: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId } = req.params as { workOrderId: string };
      const { reason } = req.body as { reason: string };
      const data = await productionService.cancelWorkOrder(getActor(req), workOrderId, reason);
      res.status(200).json({ success: true, data });
    }),

    completeWorkOrder: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId } = req.params as { workOrderId: string };
      const data = await productionService.completeWorkOrder(getActor(req), workOrderId);
      res.status(200).json({ success: true, data });
    }),

    assignOperationResources: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId, operationId } = req.params as {
        workOrderId: string;
        operationId: string;
      };
      const data = await productionService.assignOperationResources(
        getActor(req),
        workOrderId,
        operationId,
        req.body,
      );
      res.status(200).json({ success: true, data });
    }),

    startOperation: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId, operationId } = req.params as {
        workOrderId: string;
        operationId: string;
      };
      const { notes } = req.body as { notes?: string | null };
      const data = await productionService.startOperation(
        getActor(req),
        workOrderId,
        operationId,
        notes,
      );
      res.status(200).json({ success: true, data });
    }),

    pauseOperation: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId, operationId } = req.params as {
        workOrderId: string;
        operationId: string;
      };
      const { notes } = req.body as { notes?: string | null };
      const data = await productionService.pauseOperation(
        getActor(req),
        workOrderId,
        operationId,
        notes,
      );
      res.status(200).json({ success: true, data });
    }),

    logProductionEntry: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId, operationId } = req.params as {
        workOrderId: string;
        operationId: string;
      };
      const result = await productionService.logProductionEntry(
        getActor(req),
        workOrderId,
        operationId,
        req.body,
      );
      res.status(result.idempotentReplay ? 200 : 201).json({ success: true, data: result });
    }),

    submitOperationToQc: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId, operationId } = req.params as {
        workOrderId: string;
        operationId: string;
      };
      const data = await productionService.submitOperationToQc(
        getActor(req),
        workOrderId,
        operationId,
        req.body,
      );
      res.status(201).json({ success: true, data });
    }),

    uploadDocument: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { workOrderId } = req.params as { workOrderId: string };
      await productionService.verifyWorkOrderExistsForUpload(actor, workOrderId);

      const uploaded = await receiveAndStoreMultipartUpload(req, {
        maxFileSizeBytes: env.MAX_FILE_SIZE,
        storageProvider: productionService.getUploadStorageProvider(),
        allowedMetadataFields: ['operationId', 'documentCategory', 'notes'],
      });

      const parsedMeta = uploadWorkOrderDocumentSchema.parse({
        operationId: uploaded.metadataFields?.operationId || null,
        documentCategory: uploaded.metadataFields?.documentCategory || undefined,
        notes: uploaded.metadataFields?.notes || null,
      });

      const data = await productionService.persistUploadedDocument(
        actor,
        workOrderId,
        uploaded,
        parsedMeta,
      );
      res.status(201).json({ success: true, data });
    }),

    downloadDocument: asyncHandler(async (req: Request, res: Response) => {
      const { workOrderId, documentLinkId } = req.params as {
        workOrderId: string;
        documentLinkId: string;
      };
      const result = await productionService.downloadDocument(
        getActor(req),
        workOrderId,
        documentLinkId,
      );

      const closeStreamAndHandle = () => {
        result.stream.destroy();
        void result.closeHandle().catch(() => {});
      };
      const onAbort = () => closeStreamAndHandle();
      const onResClose = () => {
        if (!res.writableEnded) closeStreamAndHandle();
      };

      try {
        res.setHeader('Content-Type', result.metadata.mimeType);
        res.setHeader('Content-Disposition', result.contentDisposition);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Content-Length', String(result.metadata.fileSizeBytes));

        req.once('aborted', onAbort);
        res.once('close', onResClose);

        res.status(200);
        await pipeline(result.stream, res);
      } catch (err) {
        closeStreamAndHandle();
        if (!res.headersSent) throw err;
        res.destroy();
      } finally {
        req.removeListener('aborted', onAbort);
        res.removeListener('close', onResClose);
        await result.closeHandle().catch(() => {});
      }
    }),
  };
}

export const productionController = createProductionController();
