import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { notificationService } from './notification.service.js';
import type { NotificationListFilters } from './notification.repository.js';

export function createNotificationController(service = notificationService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const query = req.query as unknown as NotificationListFilters;
      const result = await service.listMyNotifications(req.user.id, query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    unreadCount: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const data = await service.getUnreadCount(req.user.id);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    markRead: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const notificationId = String(req.params.notificationId);
      const data = await service.markAsRead(req.user.id, notificationId);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    markAllRead: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const data = await service.markAllAsRead(req.user.id);
      res.status(200).json({
        success: true,
        data,
      });
    }),
  };
}

export const notificationController = createNotificationController();
