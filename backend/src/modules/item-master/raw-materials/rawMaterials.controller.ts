import type { Request, Response } from 'express';
import { ApiError } from '../../../utils/ApiError.js';
import { asyncHandler } from '../../../utils/asyncHandler.js';
import type { RawMaterialListFilters } from './rawMaterials.repository.js';
import {
  rawMaterialsService,
  type CreateRawMaterialInput,
  type UpdateRawMaterialInput,
} from './rawMaterials.service.js';

function getActor(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return {
    userId: req.user.id,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createRawMaterialsController(service = rawMaterialsService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as RawMaterialListFilters;
      const result = await service.listRawMaterials(query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    create: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.createRawMaterial(
        req.body as CreateRawMaterialInput,
        getActor(req),
      );
      res.status(201).json({ success: true, data });
    }),

    getById: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.getRawMaterialById(String(req.params.id));
      res.status(200).json({ success: true, data });
    }),

    update: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.updateRawMaterial(
        String(req.params.id),
        req.body as UpdateRawMaterialInput,
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),
  };
}

export const rawMaterialsController = createRawMaterialsController();
