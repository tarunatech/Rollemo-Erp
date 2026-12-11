import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { organizationService } from './organization.service.js';
import type { UpsertOrganizationInput } from './organization.repository.js';

export function createOrganizationController(service = organizationService) {
  return {
    getProfile: asyncHandler(async (_req: Request, res: Response) => {
      const data = await service.getOrganization();
      res.status(200).json({
        success: true,
        data,
      });
    }),

    updateProfile: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const input = req.body as UpsertOrganizationInput;
      const data = await service.updateOrganization(input, {
        userId: req.user.id,
        ipAddress: req.ip ?? null,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      });
      res.status(200).json({
        success: true,
        data,
      });
    }),
  };
}

export const organizationController = createOrganizationController();
