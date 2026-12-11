import { and, desc, eq, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import { notifications, roles, userRoles, users } from '../../database/schema/index.js';
import type { PaginationMeta } from '../../types/api.types.js';

export type NotificationCategory = 'ADMIN' | 'SECURITY' | 'SYSTEM';

export interface CreateNotificationInput {
  recipientUserId: string;
  category?: NotificationCategory;
  title: string;
  message: string;
  entityType?: string | null;
  entityId?: string | null;
}

export interface NotificationListFilters {
  page: number;
  limit: number;
  unreadOnly?: boolean;
  category?: NotificationCategory;
}

export interface NotificationItem {
  id: string;
  recipientUserId: string;
  category: NotificationCategory;
  title: string;
  message: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  readAt: Date | null;
  createdAt: Date;
}

export interface NotificationRepositoryContract {
  insert(input: CreateNotificationInput, tx?: DbExecutor): Promise<NotificationItem>;
  insertMany(
    inputs: readonly CreateNotificationInput[],
    tx?: DbExecutor,
  ): Promise<NotificationItem[]>;
  listForUser(
    userId: string,
    filters: NotificationListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: NotificationItem[]; meta: PaginationMeta }>;
  countUnreadForUser(userId: string, tx?: DbExecutor): Promise<number>;
  markRead(
    userId: string,
    notificationId: string,
    tx?: DbExecutor,
  ): Promise<NotificationItem | null>;
  markAllRead(userId: string, tx?: DbExecutor): Promise<number>;
  findAdminRecipientIds(tx?: DbExecutor): Promise<string[]>;
}

export function createNotificationRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): NotificationRepositoryContract {
  return {
    async insert(input: CreateNotificationInput, tx?: DbExecutor): Promise<NotificationItem> {
      const executor = tx ?? getExecutor();
      const [inserted] = await executor
        .insert(notifications)
        .values({
          recipientUserId: input.recipientUserId,
          category: input.category ?? 'ADMIN',
          title: input.title,
          message: input.message,
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
        })
        .returning();
      return inserted;
    },

    async insertMany(
      inputs: readonly CreateNotificationInput[],
      tx?: DbExecutor,
    ): Promise<NotificationItem[]> {
      if (inputs.length === 0) return [];
      const executor = tx ?? getExecutor();
      return executor
        .insert(notifications)
        .values(
          inputs.map((input) => ({
            recipientUserId: input.recipientUserId,
            category: input.category ?? 'ADMIN',
            title: input.title,
            message: input.message,
            entityType: input.entityType ?? null,
            entityId: input.entityId ?? null,
          })),
        )
        .returning();
    },

    async listForUser(
      userId: string,
      filters: NotificationListFilters,
      tx?: DbExecutor,
    ): Promise<{ items: NotificationItem[]; meta: PaginationMeta }> {
      const executor = tx ?? getExecutor();
      const conditions = [eq(notifications.recipientUserId, userId)];

      if (filters.unreadOnly) {
        conditions.push(eq(notifications.isRead, false));
      }
      if (filters.category) {
        conditions.push(eq(notifications.category, filters.category));
      }

      const whereClause = and(...conditions);
      const offset = (filters.page - 1) * filters.limit;

      const [countRow] = await executor
        .select({ total: sql<number>`count(*)::int` })
        .from(notifications)
        .where(whereClause);

      const total = countRow?.total ?? 0;

      const items = await executor
        .select()
        .from(notifications)
        .where(whereClause)
        .orderBy(desc(notifications.createdAt))
        .limit(filters.limit)
        .offset(offset);

      return {
        items,
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async countUnreadForUser(userId: string, tx?: DbExecutor): Promise<number> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select({ total: sql<number>`count(*)::int` })
        .from(notifications)
        .where(
          and(eq(notifications.recipientUserId, userId), eq(notifications.isRead, false)),
        );
      return row?.total ?? 0;
    },

    async markRead(
      userId: string,
      notificationId: string,
      tx?: DbExecutor,
    ): Promise<NotificationItem | null> {
      const executor = tx ?? getExecutor();
      const [updated] = await executor
        .update(notifications)
        .set({
          isRead: true,
          readAt: new Date(),
        })
        .where(
          and(
            eq(notifications.id, notificationId),
            eq(notifications.recipientUserId, userId),
          ),
        )
        .returning();
      return updated ?? null;
    },

    async markAllRead(userId: string, tx?: DbExecutor): Promise<number> {
      const executor = tx ?? getExecutor();
      const updated = await executor
        .update(notifications)
        .set({
          isRead: true,
          readAt: new Date(),
        })
        .where(
          and(eq(notifications.recipientUserId, userId), eq(notifications.isRead, false)),
        )
        .returning({ id: notifications.id });
      return updated.length;
    },

    async findAdminRecipientIds(tx?: DbExecutor): Promise<string[]> {
      const executor = tx ?? getExecutor();
      const rows = await executor
        .selectDistinct({ userId: users.id })
        .from(users)
        .innerJoin(userRoles, eq(userRoles.userId, users.id))
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
        .where(
          and(
            eq(users.status, 'ACTIVE'),
            eq(roles.isActive, true),
            eq(roles.code, 'SUPER_ADMIN'),
          ),
        );
      return rows.map((r) => r.userId);
    },
  };
}

export const notificationRepository = createNotificationRepository();
