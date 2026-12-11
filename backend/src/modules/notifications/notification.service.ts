import type { DbExecutor } from '../../database/index.js';
import { getSocketServer } from '../../sockets/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import {
  notificationRepository,
  type CreateNotificationInput,
  type NotificationCategory,
  type NotificationItem,
  type NotificationListFilters,
  type NotificationRepositoryContract,
} from './notification.repository.js';

export interface NotificationServiceDependencies {
  notificationRepo?: NotificationRepositoryContract;
  emitToUser?: (userId: string, event: string, payload: unknown) => void;
}

export function createNotificationService(deps: NotificationServiceDependencies = {}) {
  const repo = deps.notificationRepo ?? notificationRepository;
  const emitToUser =
    deps.emitToUser ??
    ((userId: string, event: string, payload: unknown) => {
      try {
        const io = getSocketServer();
        io?.to(`user:${userId}`).emit(event, payload);
      } catch (err) {
        logger.warn(
          { userId, event, errMessage: err instanceof Error ? err.message : 'Socket emit failed' },
          'Failed emitting real-time notification',
        );
      }
    });

  return {
    async createNotification(
      input: CreateNotificationInput,
      tx?: DbExecutor,
    ): Promise<NotificationItem> {
      const created = await repo.insert(input, tx);
      emitToUser(created.recipientUserId, 'notification:new', created);
      return created;
    },

    async notifyAdmins(
      input: {
        category?: NotificationCategory;
        title: string;
        message: string;
        entityType?: string | null;
        entityId?: string | null;
        excludeUserId?: string | null;
      },
      tx?: DbExecutor,
    ): Promise<NotificationItem[]> {
      const adminIds = await repo.findAdminRecipientIds(tx);
      const recipients = input.excludeUserId
        ? adminIds.filter((id) => id !== input.excludeUserId)
        : adminIds;

      if (recipients.length === 0) {
        return [];
      }

      const created = await repo.insertMany(
        recipients.map((recipientUserId) => ({
          recipientUserId,
          category: input.category ?? 'ADMIN',
          title: input.title,
          message: input.message,
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
        })),
        tx,
      );

      for (const item of created) {
        emitToUser(item.recipientUserId, 'notification:new', item);
      }

      return created;
    },

    async listMyNotifications(userId: string, filters: NotificationListFilters) {
      return repo.listForUser(userId, filters);
    },

    async getUnreadCount(userId: string): Promise<{ unreadCount: number }> {
      const unreadCount = await repo.countUnreadForUser(userId);
      return { unreadCount };
    },

    async markAsRead(userId: string, notificationId: string): Promise<NotificationItem> {
      const updated = await repo.markRead(userId, notificationId);
      if (!updated) {
        throw ApiError.notFound('Notification not found');
      }
      return updated;
    },

    async markAllAsRead(userId: string): Promise<{ updatedCount: number }> {
      const updatedCount = await repo.markAllRead(userId);
      return { updatedCount };
    },
  };
}

export const notificationService = createNotificationService();
