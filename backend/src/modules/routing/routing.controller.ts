import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { routingService } from './routing.service.js';
import type { RoutingActorContext, RoutingRevisionStatus } from './routing.types.js';

function getActor(req: Request): RoutingActorContext {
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

export function createRoutingController() {
  return {
    getLookups: asyncHandler(async (req: Request, res: Response) => {
      const data = await routingService.getLookups(getActor(req));
      res.status(200).json({ success: true, data });
    }),

    listRoutings: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as {
        page: number;
        limit: number;
        search?: string;
        partId?: string;
        status?: RoutingRevisionStatus;
        effectiveState?: 'ALL' | 'CURRENT' | 'FUTURE' | 'EXPIRED';
        isActive?: boolean;
      };
      const result = await routingService.listRoutings(getActor(req), q);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    getRoutingDetail: asyncHandler(async (req: Request, res: Response) => {
      const { routingId } = req.params as { routingId: string };
      const revisionId =
        typeof req.query.revisionId === 'string' ? req.query.revisionId : undefined;
      const data = await routingService.getRoutingDetail(getActor(req), routingId, revisionId);
      res.status(200).json({ success: true, data });
    }),

    createRouting: asyncHandler(async (req: Request, res: Response) => {
      const data = await routingService.createRouting(getActor(req), req.body);
      res.status(201).json({ success: true, data });
    }),

    updateRoutingHeader: asyncHandler(async (req: Request, res: Response) => {
      const { routingId } = req.params as { routingId: string };
      const data = await routingService.updateRoutingHeader(getActor(req), routingId, req.body);
      res.status(200).json({ success: true, data });
    }),

    createRevision: asyncHandler(async (req: Request, res: Response) => {
      const { routingId } = req.params as { routingId: string };
      const data = await routingService.createRevision(getActor(req), routingId, req.body);
      res.status(201).json({ success: true, data });
    }),

    updateDraftRevision: asyncHandler(async (req: Request, res: Response) => {
      const { routingId, revisionId } = req.params as { routingId: string; revisionId: string };
      const data = await routingService.updateDraftRevision(
        getActor(req),
        routingId,
        revisionId,
        req.body,
      );
      res.status(200).json({ success: true, data });
    }),

    submitRevision: asyncHandler(async (req: Request, res: Response) => {
      const { routingId, revisionId } = req.params as { routingId: string; revisionId: string };
      const data = await routingService.submitRevision(getActor(req), routingId, revisionId);
      res.status(200).json({ success: true, data });
    }),

    rejectRevisionToDraft: asyncHandler(async (req: Request, res: Response) => {
      const { routingId, revisionId } = req.params as { routingId: string; revisionId: string };
      const body = req.body as { notes?: string | null };
      const data = await routingService.rejectRevisionToDraft(
        getActor(req),
        routingId,
        revisionId,
        body?.notes,
      );
      res.status(200).json({ success: true, data });
    }),

    approveRevision: asyncHandler(async (req: Request, res: Response) => {
      const { routingId, revisionId } = req.params as { routingId: string; revisionId: string };
      const data = await routingService.approveRevision(
        getActor(req),
        routingId,
        revisionId,
        req.body,
      );
      res.status(200).json({ success: true, data });
    }),

    activateRevision: asyncHandler(async (req: Request, res: Response) => {
      const { routingId, revisionId } = req.params as { routingId: string; revisionId: string };
      const data = await routingService.activateRevision(getActor(req), routingId, revisionId);
      res.status(200).json({ success: true, data });
    }),

    deactivateRevision: asyncHandler(async (req: Request, res: Response) => {
      const { routingId, revisionId } = req.params as { routingId: string; revisionId: string };
      const data = await routingService.deactivateRevision(getActor(req), routingId, revisionId);
      res.status(200).json({ success: true, data });
    }),

    compareRevisions: asyncHandler(async (req: Request, res: Response) => {
      const { routingId } = req.params as { routingId: string };
      const { baseRevisionId, targetRevisionId } = req.query as {
        baseRevisionId: string;
        targetRevisionId: string;
      };
      const data = await routingService.compareRevisions(
        getActor(req),
        routingId,
        baseRevisionId,
        targetRevisionId,
      );
      res.status(200).json({ success: true, data });
    }),

    addOperation: asyncHandler(async (req: Request, res: Response) => {
      const { routingId, revisionId } = req.params as { routingId: string; revisionId: string };
      const data = await routingService.addOperation(getActor(req), routingId, revisionId, req.body);
      res.status(201).json({ success: true, data });
    }),

    updateOperation: asyncHandler(async (req: Request, res: Response) => {
      const { routingId, revisionId, operationId } = req.params as {
        routingId: string;
        revisionId: string;
        operationId: string;
      };
      const data = await routingService.updateOperation(
        getActor(req),
        routingId,
        revisionId,
        operationId,
        req.body,
      );
      res.status(200).json({ success: true, data });
    }),

    deleteOperation: asyncHandler(async (req: Request, res: Response) => {
      const { routingId, revisionId, operationId } = req.params as {
        routingId: string;
        revisionId: string;
        operationId: string;
      };
      const data = await routingService.deleteOperation(
        getActor(req),
        routingId,
        revisionId,
        operationId,
      );
      res.status(200).json({ success: true, data });
    }),

    reorderOperations: asyncHandler(async (req: Request, res: Response) => {
      const { routingId, revisionId } = req.params as { routingId: string; revisionId: string };
      const body = req.body as {
        items: Array<{
          operationId: string;
          operationSequence: number;
          dependsOnOperationSequence?: number | null;
        }>;
      };
      const data = await routingService.reorderOperations(
        getActor(req),
        routingId,
        revisionId,
        body.items,
      );
      res.status(200).json({ success: true, data });
    }),

    attachDocument: asyncHandler(async (req: Request, res: Response) => {
      const { routingId, revisionId } = req.params as { routingId: string; revisionId: string };
      const data = await routingService.attachDocument(
        getActor(req),
        routingId,
        revisionId,
        req.body,
      );
      res.status(201).json({ success: true, data });
    }),

    detachDocument: asyncHandler(async (req: Request, res: Response) => {
      const { routingId, revisionId, documentLinkId } = req.params as {
        routingId: string;
        revisionId: string;
        documentLinkId: string;
      };
      const data = await routingService.detachDocument(
        getActor(req),
        routingId,
        revisionId,
        documentLinkId,
      );
      res.status(200).json({ success: true, data });
    }),

    downloadDocument: asyncHandler(async (req: Request, res: Response) => {
      const { routingId, revisionId, documentLinkId } = req.params as {
        routingId: string;
        revisionId: string;
        documentLinkId: string;
      };
      const result = await routingService.downloadDocument(
        getActor(req),
        routingId,
        revisionId,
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

    instantiateProductionWorkOrder: asyncHandler(async (req: Request, res: Response) => {
      const { routingId } = req.params as { routingId: string };
      const data = await routingService.instantiateProductionWorkOrder(
        getActor(req),
        routingId,
        req.body,
      );
      res.status(201).json({ success: true, data });
    }),
  };
}

export const routingController = createRoutingController();
