import type { Request, Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  quotationService,
  type QuotationActorContext,
  type QuotationService,
} from './quotation.service.js';
import type {
  AcceptQuotationServiceInput,
  ApproveQuotationServiceInput,
  CancelQuotationServiceInput,
  CreateQuotationServiceInput,
  ExpireQuotationServiceInput,
  GenerateCommercialAnnexureInput,
  IssueQuotationServiceInput,
  ListQuotationsQuery,
  RecordQuotationSentServiceInput,
  RejectQuotationServiceInput,
  ReturnQuotationToDraftServiceInput,
  ReviseQuotationServiceInput,
  SubmitQuotationServiceInput,
  UpdateDraftQuotationServiceInput,
} from './quotation.validation.js';

function getActor(req: Request): QuotationActorContext {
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

function getValidatedQuery<T>(req: Request, res: Response): T {
  return (res.locals.validatedQuery ?? req.query) as unknown as T;
}

export function createQuotationController(service: QuotationService = quotationService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const query = getValidatedQuery<ListQuotationsQuery>(req, res);
      const result = await service.listQuotations(query, actor);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    getById: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const data = await service.getQuotationById(quotationId, actor);
      res.status(200).json({ success: true, data });
    }),

    create: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const input = req.body as CreateQuotationServiceInput;
      const data = await service.createQuotation(input, actor);
      res.status(201).json({ success: true, data });
    }),

    updateDraft: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const input = req.body as UpdateDraftQuotationServiceInput;
      const data = await service.updateDraftQuotation(quotationId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    listRevisions: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const data = await service.listQuotationRevisions(quotationId, actor);
      res.status(200).json({ success: true, data });
    }),

    revise: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const input = req.body as ReviseQuotationServiceInput;
      const data = await service.reviseQuotation(quotationId, input, actor);
      res.status(201).json({ success: true, data });
    }),

    listHistory: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const data = await service.listQuotationStatusHistory(quotationId, actor);
      res.status(200).json({ success: true, data });
    }),

    submit: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const input = (req.body ?? {}) as SubmitQuotationServiceInput;
      const data = await service.submitQuotationForApproval(quotationId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    approve: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const input = (req.body ?? {}) as ApproveQuotationServiceInput;
      const data = await service.approveQuotation(quotationId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    reject: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const input = req.body as RejectQuotationServiceInput;
      const data = await service.rejectQuotation(quotationId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    returnToDraft: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const input = req.body as ReturnQuotationToDraftServiceInput;
      const data = await service.returnQuotationToDraft(quotationId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    issue: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const input = (req.body ?? {}) as IssueQuotationServiceInput;
      const data = await service.issueQuotation(quotationId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    send: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const input = req.body as RecordQuotationSentServiceInput;
      const data = await service.recordQuotationSent(quotationId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    accept: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const input = req.body as AcceptQuotationServiceInput;
      const data = await service.acceptQuotation(quotationId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    expire: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const input = (req.body ?? {}) as ExpireQuotationServiceInput;
      const data = await service.expireQuotation(quotationId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    cancel: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const input = req.body as CancelQuotationServiceInput;
      const data = await service.cancelQuotation(quotationId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    pdfPreview: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const result = await service.previewQuotationPdf(quotationId, actor);

      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Disposition', result.contentDisposition);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Content-Length', String(result.buffer.length));
      res.status(200).send(result.buffer);
    }),

    generateAnnexure: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const input = (req.body ?? {}) as GenerateCommercialAnnexureInput;
      const data = await service.generateCommercialAnnexure(quotationId, input, actor);
      res.status(201).json({ success: true, data });
    }),

    listDocuments: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId } = req.params as { quotationId: string };
      const data = await service.listQuotationDocuments(quotationId, actor);
      res.status(200).json({ success: true, data });
    }),

    getDocumentMetadata: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId, documentId } = req.params as {
        quotationId: string;
        documentId: string;
      };
      const data = await service.getQuotationDocumentMetadata(quotationId, documentId, actor);
      res.status(200).json({ success: true, data });
    }),

    downloadDocument: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { quotationId, documentId } = req.params as {
        quotationId: string;
        documentId: string;
      };
      const result = await service.prepareQuotationDocumentDownload(
        quotationId,
        documentId,
        actor,
      );

      const closeStreamAndHandle = () => {
        result.stream.destroy();
        void result.closeHandle().catch(() => {});
      };
      const onAbort = () => {
        closeStreamAndHandle();
      };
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
  };
}

export const quotationController = createQuotationController();
