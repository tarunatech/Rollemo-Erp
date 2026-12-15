import type { Request, Response } from 'express';
import { ApiError } from '../../../utils/ApiError.js';
import { asyncHandler } from '../../../utils/asyncHandler.js';
import type { RawMaterialSizeListFilters } from './rawMaterialSizes.repository.js';
import {
  rawMaterialSizesService,
  type CreateRawMaterialSizeItemInput,
  type UpdateRawMaterialSizeInput,
} from './rawMaterialSizes.service.js';

function getActor(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return {
    userId: req.user.id,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createRawMaterialSizesController(service = rawMaterialSizesService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as RawMaterialSizeListFilters;
      const result = await service.listSizes(String(req.params.id), query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    create: asyncHandler(async (req: Request, res: Response) => {
      const body = req.body as { sizes: CreateRawMaterialSizeItemInput[] };
      const data = await service.addSizes(String(req.params.id), body.sizes, getActor(req));
      res.status(201).json({ success: true, data });
    }),

    update: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.updateSize(
        String(req.params.id),
        String(req.params.sizeId),
        req.body as UpdateRawMaterialSizeInput,
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),
  };
}

export const rawMaterialSizesController = createRawMaterialSizesController();
