import { and, desc, eq, gte, ilike, lte, or, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import { sanitizeSecurityEventMetadata } from '../../database/rbac.utils.js';
import { auditLogs, users } from '../../database/schema/index.js';
import type { PaginationMeta } from '../../types/api.types.js';

export interface RecordAuditLogInput {
  actorUserId?: string | null;
  action: string;
  module: string;
  entityType: string;
  entityId?: string | null;
  previousValues?: Record<string, unknown> | null;
  updatedValues?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface AuditLogListFilters {
  page: number;
  limit: number;
  actorUserId?: string;
  module?: string;
  action?: string;
  entityType?: string;
  fromDate?: Date;
  toDate?: Date;
  search?: string;
}

export interface AuditLogItem {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  action: string;
  module: string;
  entityType: string;
  entityId: string | null;
  previousValues: Record<string, unknown> | null;
  updatedValues: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export interface AuditLogRepositoryContract {
  insert(input: RecordAuditLogInput, tx?: DbExecutor): Promise<AuditLogItem>;
  list(
    filters: AuditLogListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: AuditLogItem[]; meta: PaginationMeta }>;
}

function sanitizeNullableRecord(
  record: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return null;
  }
  return sanitizeSecurityEventMetadata(record);
}

export function createAuditLogRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): AuditLogRepositoryContract {
  return {
    async insert(input: RecordAuditLogInput, tx?: DbExecutor): Promise<AuditLogItem> {
      const executor = tx ?? getExecutor();
      const [inserted] = await executor
        .insert(auditLogs)
        .values({
          actorUserId: input.actorUserId ?? null,
          action: input.action,
          module: input.module,
          entityType: input.entityType,
          entityId: input.entityId ?? null,
          previousValues: sanitizeNullableRecord(input.previousValues),
          updatedValues: sanitizeNullableRecord(input.updatedValues),
          metadata: sanitizeSecurityEventMetadata(input.metadata),
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
        })
        .returning();

      return {
        ...inserted,
        actorEmail: null,
      };
    },

    async list(
      filters: AuditLogListFilters,
      tx?: DbExecutor,
    ): Promise<{ items: AuditLogItem[]; meta: PaginationMeta }> {
      const executor = tx ?? getExecutor();
      const conditions = [];

      if (filters.actorUserId) {
        conditions.push(eq(auditLogs.actorUserId, filters.actorUserId));
      }
      if (filters.module) {
        conditions.push(eq(auditLogs.module, filters.module));
      }
      if (filters.action) {
        conditions.push(eq(auditLogs.action, filters.action));
      }
      if (filters.entityType) {
        conditions.push(eq(auditLogs.entityType, filters.entityType));
      }
      if (filters.fromDate) {
        conditions.push(gte(auditLogs.createdAt, filters.fromDate));
      }
      if (filters.toDate) {
        conditions.push(lte(auditLogs.createdAt, filters.toDate));
      }
      if (filters.search) {
        const pattern = `%${filters.search}%`;
        conditions.push(
          or(
            ilike(auditLogs.action, pattern),
            ilike(auditLogs.module, pattern),
            ilike(auditLogs.entityType, pattern),
            ilike(auditLogs.entityId, pattern),
            ilike(users.email, pattern),
          ),
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const [countRow] = await executor
        .select({ total: sql<number>`count(*)::int` })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.actorUserId, users.id))
        .where(whereClause);

      const total = countRow?.total ?? 0;

      const rows = await executor
        .select({
          id: auditLogs.id,
          actorUserId: auditLogs.actorUserId,
          actorEmail: users.email,
          action: auditLogs.action,
          module: auditLogs.module,
          entityType: auditLogs.entityType,
          entityId: auditLogs.entityId,
          previousValues: auditLogs.previousValues,
          updatedValues: auditLogs.updatedValues,
          metadata: auditLogs.metadata,
          ipAddress: auditLogs.ipAddress,
          userAgent: auditLogs.userAgent,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.actorUserId, users.id))
        .where(whereClause)
        .orderBy(desc(auditLogs.createdAt))
        .limit(filters.limit)
        .offset(offset);

      return {
        items: rows,
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },
  };
}

export const auditLogRepository = createAuditLogRepository();
