import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { dashboardService } from './dashboard.service.js';
import type { DashboardQueryInput } from './dashboard.types.js';

export function createDashboardController(service = dashboardService) {
  return {
    getCockpit: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const query = req.query as unknown as DashboardQueryInput;
      const data = await service.getCockpit(req.user, {
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
        comparePreviousPeriod: query.comparePreviousPeriod,
      });
      res.status(200).json({
        success: true,
        data,
      });
    }),
  };
}

export const dashboardController = createDashboardController();
