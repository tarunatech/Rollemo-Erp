import type { Request, Response } from 'express';
import { ApiError } from '../../../utils/ApiError.js';
import { asyncHandler } from '../../../utils/asyncHandler.js';
import type { RawMaterialSupplierListFilters } from './rawMaterialSuppliers.repository.js';
import {
  rawMaterialSuppliersService,
  type CreateRawMaterialSupplierInput,
  type UpdateRawMaterialSupplierInput,
} from './rawMaterialSuppliers.service.js';

function getActor(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return {
    userId: req.user.id,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createRawMaterialSuppliersController(service = rawMaterialSuppliersService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as RawMaterialSupplierListFilters;
      const result = await service.listSuppliers(String(req.params.id), query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    create: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.createSupplierAssociation(
        String(req.params.id),
        req.body as CreateRawMaterialSupplierInput,
        getActor(req),
      );
      res.status(201).json({ success: true, data });
    }),

    update: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.updateSupplierAssociation(
        String(req.params.id),
        String(req.params.supplierId),
        req.body as UpdateRawMaterialSupplierInput,
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),
  };
}

export const rawMaterialSuppliersController = createRawMaterialSuppliersController();
