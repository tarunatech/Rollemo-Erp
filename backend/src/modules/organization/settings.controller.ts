import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import type { SettingCategory } from './settings.repository.js';
import { settingsService, type UpdateSettingItemInput } from './settings.service.js';

export function createSettingsController(service = settingsService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const category = req.query.category as SettingCategory | undefined;
      const data = await service.listSettings(category);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    updateBatch: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const body = req.body as { settings: UpdateSettingItemInput[] };
      const data = await service.updateSettings(body.settings, {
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

export const settingsController = createSettingsController();
