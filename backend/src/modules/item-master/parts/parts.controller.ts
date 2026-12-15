import type { Request, Response } from 'express';
import { ApiError } from '../../../utils/ApiError.js';
import { asyncHandler } from '../../../utils/asyncHandler.js';
import type { PartListFilters } from './parts.repository.js';
import {
  partsService,
  type CreatePartInput,
  type UpdatePartInput,
} from './parts.service.js';

function getActor(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return {
    userId: req.user.id,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createPartsController(service = partsService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as PartListFilters;
      const result = await service.listParts(query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    create: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.createPart(req.body as CreatePartInput, getActor(req));
      res.status(201).json({ success: true, data });
    }),

    getById: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.getPartById(String(req.params.id));
      res.status(200).json({ success: true, data });
    }),

    update: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.updatePart(
        String(req.params.id),
        req.body as UpdatePartInput,
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),
  };
}

export const partsController = createPartsController();
