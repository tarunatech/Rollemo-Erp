import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  bomService,
  type CreateBomInput,
  type CreateBomLineInputDto,
  type UpdateBomLineInputDto,
} from './bom.service.js';
import { bomExplosionService } from './bomExplosion.service.js';
import type { BomListFilters } from './bom.types.js';

function getActor(req: Request) {
  if (!req.user) {
    throw ApiError.unauthorized();
  }
  return {
    userId: req.user.id,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createBomController(
  service = bomService,
  explosionService = bomExplosionService,
) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as BomListFilters;
      const result = await service.listBoms(query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    create: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.createBom(req.body as CreateBomInput, getActor(req));
      res.status(201).json({ success: true, data });
    }),

    getById: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.getBomById(String(req.params.bomId));
      res.status(200).json({ success: true, data });
    }),

    updateHeader: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.updateBomHeader(
        String(req.params.bomId),
        req.body as { description: string | null },
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),

    setActiveStatus: asyncHandler(async (req: Request, res: Response) => {
      const { isActive } = req.body as { isActive: boolean };
      const data = await service.setBomActiveStatus(
        String(req.params.bomId),
        isActive,
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),

    listRevisions: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.listRevisions(String(req.params.bomId));
      res.status(200).json({ success: true, data });
    }),

    createRevision: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.createRevision(
        String(req.params.bomId),
        req.body as { notes?: string | null; effectiveFrom?: string | null },
        getActor(req),
      );
      res.status(201).json({ success: true, data });
    }),

    getRevisionDetail: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.getRevisionDetail(
        String(req.params.bomId),
        String(req.params.revisionId),
      );
      res.status(200).json({ success: true, data });
    }),

    listLines: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.listLines(
        String(req.params.bomId),
        String(req.params.revisionId),
      );
      res.status(200).json({ success: true, data });
    }),

    addLine: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.addLine(
        String(req.params.bomId),
        String(req.params.revisionId),
        req.body as CreateBomLineInputDto,
        getActor(req),
      );
      res.status(201).json({ success: true, data });
    }),

    updateLine: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.updateLine(
        String(req.params.bomId),
        String(req.params.revisionId),
        String(req.params.lineId),
        req.body as UpdateBomLineInputDto,
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),

    removeLine: asyncHandler(async (req: Request, res: Response) => {
      await service.removeLine(
        String(req.params.bomId),
        String(req.params.revisionId),
        String(req.params.lineId),
        getActor(req),
      );
      res.status(200).json({ success: true, data: { deleted: true } });
    }),

    activateRevision: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.activateRevision(
        String(req.params.bomId),
        String(req.params.revisionId),
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),

    getTree: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as { qty: string; maxDepth: number };
      const data = await explosionService.getRevisionTree(
        String(req.params.bomId),
        String(req.params.revisionId),
        query.qty,
        query.maxDepth,
      );
      res.status(200).json({ success: true, data });
    }),

    getExplosion: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as { qty: string; maxDepth: number };
      const data = await explosionService.getConsolidatedExplosion(
        String(req.params.bomId),
        String(req.params.revisionId),
        query.qty,
        query.maxDepth,
      );
      res.status(200).json({ success: true, data });
    }),

    whereUsedPart: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as { includeHistorical: boolean; maxDepth: number };
      const data = await explosionService.whereUsedForPart(
        String(req.params.partId),
        query.includeHistorical,
        query.maxDepth,
      );
      res.status(200).json({ success: true, data });
    }),

    whereUsedMaterialSize: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as { includeHistorical: boolean; maxDepth: number };
      const data = await explosionService.whereUsedForMaterialSize(
        String(req.params.sizeId),
        query.includeHistorical,
        query.maxDepth,
      );
      res.status(200).json({ success: true, data });
    }),
  };
}

export const bomController = createBomController();
