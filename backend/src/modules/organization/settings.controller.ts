import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import type { SettingCategory } from './settings.repository.js';
import { settingsService, type UpdateSettingItemInput } from './settings.service.js';

export function createSettingsController(service = settingsService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const category = req.query.category as SettingCategory | undefined;
      const data = await service.listSettings(category, req.user);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    updateBatch: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const body = req.body as { settings: UpdateSettingItemInput[]; reason?: string };
      const data = await service.updateSettings(
        body.settings,
        {
          userId: req.user.id,
          isSuperAdmin:
            req.user.permissions.includes('*') ||
            req.user.roles.some((r) => r.code === 'SUPER_ADMIN'),
          ipAddress: req.ip ?? null,
          userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
        },
        {
          actorUser: req.user,
          reason: body.reason,
        },
      );
      res.status(200).json({
        success: true,
        data,
      });
    }),

    systemInfo: asyncHandler(async (_req: Request, res: Response) => {
      const data = await service.getSystemInfo();
      res.status(200).json({
        success: true,
        data,
      });
    }),

    history: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const query = req.query as unknown as {
        page: number;
        limit: number;
        fromDate?: Date;
        toDate?: Date;
        actorUserId?: string;
        search?: string;
      };
      const result = await service.getSettingsHistory(query, req.user);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),
  };
}

export const settingsController = createSettingsController();
