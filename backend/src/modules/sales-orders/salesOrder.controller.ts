import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { receiveAndStoreMultipartUpload } from '../documents/uploadStream.service.js';
import {
  salesOrderService,
  type SalesOrderActorContext,
  type SalesOrderService,
} from './salesOrder.service.js';
import type { SalesOrderDocumentKind } from './salesOrder.types.js';
import type {
  ApproveAmendmentServiceInput,
  ApproveSalesOrderServiceInput,
  CancelSalesOrderServiceInput,
  ConfirmSalesOrderServiceInput,
  CreateSalesOrderServiceInput,
  HoldSalesOrderServiceInput,
  ListSalesOrdersQuery,
  RejectAmendmentServiceInput,
  RejectSalesOrderServiceInput,
  RequestAmendmentServiceInput,
  ResumeSalesOrderServiceInput,
  SubmitSalesOrderServiceInput,
  UpdateDraftSalesOrderServiceInput,
  UpsertItemDeliverySchedulesServiceInput,
} from './salesOrder.validation.js';

function getActor(req: Request): SalesOrderActorContext {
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

export function createSalesOrderController(
  service: SalesOrderService = salesOrderService,
  maxFileSizeBytes: () => number = () => env.MAX_FILE_SIZE,
) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const query = req.query as unknown as ListSalesOrdersQuery;
      const result = await service.listSalesOrders(query, actor);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    getById: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const data = await service.getSalesOrderById(salesOrderId, actor);
      res.status(200).json({ success: true, data });
    }),

    createFromQuotation: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const input = req.body as CreateSalesOrderServiceInput;
      const data = await service.createSalesOrderFromQuotation(input, actor);
      res.status(201).json({ success: true, data });
    }),

    updateDraft: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const input = req.body as UpdateDraftSalesOrderServiceInput;
      const data = await service.updateDraftSalesOrder(salesOrderId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    listItems: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const data = await service.listSalesOrderItems(salesOrderId, actor);
      res.status(200).json({ success: true, data });
    }),

    listItemDeliverySchedules: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId, salesOrderItemId } = req.params as {
        salesOrderId: string;
        salesOrderItemId: string;
      };
      const data = await service.listItemDeliverySchedules(salesOrderId, salesOrderItemId, actor);
      res.status(200).json({ success: true, data });
    }),

    manageItemDeliverySchedules: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId, salesOrderItemId } = req.params as {
        salesOrderId: string;
        salesOrderItemId: string;
      };
      const input = req.body as UpsertItemDeliverySchedulesServiceInput;
      const data = await service.manageItemDeliverySchedules(
        salesOrderId,
        salesOrderItemId,
        input,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    submit: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const input = (req.body ?? {}) as SubmitSalesOrderServiceInput;
      const data = await service.submitSalesOrder(salesOrderId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    approve: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const input = (req.body ?? {}) as ApproveSalesOrderServiceInput;
      const data = await service.approveSalesOrder(salesOrderId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    reject: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const input = req.body as RejectSalesOrderServiceInput;
      const data = await service.rejectSalesOrder(salesOrderId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    confirm: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const input = (req.body ?? {}) as ConfirmSalesOrderServiceInput;
      const data = await service.confirmSalesOrder(salesOrderId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    hold: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const input = req.body as HoldSalesOrderServiceInput;
      const data = await service.holdSalesOrder(salesOrderId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    resume: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const input = (req.body ?? {}) as ResumeSalesOrderServiceInput;
      const data = await service.resumeSalesOrder(salesOrderId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    cancel: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const input = req.body as CancelSalesOrderServiceInput;
      const data = await service.cancelSalesOrder(salesOrderId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    listAmendments: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const data = await service.listAmendments(salesOrderId, actor);
      res.status(200).json({ success: true, data });
    }),

    requestAmendment: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const input = req.body as RequestAmendmentServiceInput;
      const data = await service.requestAmendment(salesOrderId, input, actor);
      res.status(201).json({ success: true, data });
    }),

    approveAmendment: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId, amendmentId } = req.params as {
        salesOrderId: string;
        amendmentId: string;
      };
      const input = (req.body ?? {}) as ApproveAmendmentServiceInput;
      const data = await service.approveAmendment(salesOrderId, amendmentId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    rejectAmendment: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId, amendmentId } = req.params as {
        salesOrderId: string;
        amendmentId: string;
      };
      const input = req.body as RejectAmendmentServiceInput;
      const data = await service.rejectAmendment(salesOrderId, amendmentId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    listRevisions: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const data = await service.listRevisions(salesOrderId, actor);
      res.status(200).json({ success: true, data });
    }),

    listStatusHistory: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const data = await service.listStatusHistory(salesOrderId, actor);
      res.status(200).json({ success: true, data });
    }),

    pdfPreview: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const result = await service.previewSalesOrderPdf(salesOrderId, actor);

      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Disposition', result.contentDisposition);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Content-Length', String(result.buffer.length));
      res.status(200).send(result.buffer);
    }),

    listDocuments: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const data = await service.listDocuments(salesOrderId, actor);
      res.status(200).json({ success: true, data });
    }),

    uploadDocument: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId } = req.params as { salesOrderId: string };
      const { documentKind, remarks } = req.query as unknown as {
        documentKind: SalesOrderDocumentKind;
        remarks?: string | null;
      };

      await service.verifyOrderCanAcceptDocumentUpload(salesOrderId, actor);

      const uploaded = await receiveAndStoreMultipartUpload(req, {
        maxFileSizeBytes: maxFileSizeBytes(),
        storageProvider: service.getUploadStorageProvider(),
      });

      const data = await service.registerUploadedDocument(
        salesOrderId,
        { documentKind: documentKind ?? 'CUSTOMER_PO', remarks: remarks ?? null },
        uploaded,
        actor,
      );
      res.status(201).json({ success: true, data });
    }),

    getDocumentMetadata: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId, documentId } = req.params as {
        salesOrderId: string;
        documentId: string;
      };
      const data = await service.getDocumentMetadata(salesOrderId, documentId, actor);
      res.status(200).json({ success: true, data });
    }),

    downloadDocument: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId, documentId } = req.params as {
        salesOrderId: string;
        documentId: string;
      };
      const result = await service.prepareDocumentDownload(salesOrderId, documentId, actor);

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
        res.setHeader('Content-Type', result.metadata.mimeType ?? 'application/pdf');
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

    softDeleteDocument: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { salesOrderId, documentId } = req.params as {
        salesOrderId: string;
        documentId: string;
      };
      const data = await service.softDeleteDocument(salesOrderId, documentId, actor);
      res.status(200).json({ success: true, data });
    }),
  };
}

export const salesOrderController = createSalesOrderController();
