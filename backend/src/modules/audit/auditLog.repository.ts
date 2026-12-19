import { and, asc, desc, eq, gte, ilike, lte, or, sql, type SQL } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import { sanitizeSecurityEventMetadata } from '../../database/rbac.utils.js';
import { auditLogs, users } from '../../database/schema/index.js';
import type { PaginationMeta } from '../../types/api.types.js';

export type AuditEventSource = 'AUDIT_LOG' | 'SECURITY_EVENT';
export type AuditEventCategory = 'SYSTEM' | 'RBAC' | 'USER' | 'SECURITY' | 'BUSINESS';
export type AuditEventOutcome = 'SUCCESS' | 'FAILURE' | 'DENIED';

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
  entityId?: string;
  fromDate?: Date;
  toDate?: Date;
  search?: string;
}

export interface AuditLedgerFilters extends AuditLogListFilters {
  eventSource?: 'ALL' | AuditEventSource;
  eventCategory?: 'ALL' | AuditEventCategory;
  outcome?: 'ALL' | AuditEventOutcome;
  sortBy?: 'createdAt' | 'module' | 'action';
  sortDir?: 'asc' | 'desc';
  includeSecurityEvents?: boolean;
  redactSensitivePayloads?: boolean;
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

export interface AuditLedgerItem extends AuditLogItem {
  eventSource: AuditEventSource;
  eventCategory: AuditEventCategory;
  outcome: AuditEventOutcome;
  organizationContext: string;
  isSensitiveRedacted: boolean;
}

export interface AuditLogRepositoryContract {
  insert(input: RecordAuditLogInput, tx?: DbExecutor): Promise<AuditLogItem>;
  list(
    filters: AuditLogListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: AuditLogItem[]; meta: PaginationMeta }>;
  listUnifiedLedger?(
    filters: AuditLedgerFilters,
    tx?: DbExecutor,
  ): Promise<{ items: AuditLedgerItem[]; meta: PaginationMeta }>;
}

function sanitizeNullableRecord(
  record: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return null;
  }
  return sanitizeSecurityEventMetadata(record);
}

function maskSensitiveSettingKeys(
  record: Record<string, unknown> | null,
  redact: boolean,
): Record<string, unknown> | null {
  if (!record) return null;
  const sanitized = sanitizeSecurityEventMetadata(record);
  if (!redact) return sanitized;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(sanitized)) {
    out[k] = k.startsWith('security.') ? '[REDACTED]' : v;
  }
  return out;
}

function parseJsonRecord(val: unknown): Record<string, unknown> | null {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return null;
  return val as Record<string, unknown>;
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
      if (filters.entityId) {
        conditions.push(eq(auditLogs.entityId, filters.entityId));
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
        .orderBy(desc(auditLogs.createdAt), asc(auditLogs.id))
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

    async listUnifiedLedger(
      filters: AuditLedgerFilters,
      tx?: DbExecutor,
    ): Promise<{ items: AuditLedgerItem[]; meta: PaginationMeta }> {
      const executor = tx ?? getExecutor();
      const includeSecurity =
        Boolean(filters.includeSecurityEvents) && filters.eventSource !== 'AUDIT_LOG';
      const onlySecurity = filters.eventSource === 'SECURITY_EVENT';

      const auditBranch = sql`
        SELECT
          al.id::text AS id,
          'AUDIT_LOG'::text AS "eventSource",
          CASE
            WHEN al.module IN ('settings', 'organization', 'document_sequences') THEN 'SYSTEM'
            WHEN al.module = 'roles' THEN 'RBAC'
            WHEN al.module = 'users' THEN 'USER'
            WHEN al.action LIKE 'SECURITY_%' THEN 'SECURITY'
            ELSE 'BUSINESS'
          END AS "eventCategory",
          CASE
            WHEN COALESCE(al.metadata->>'outcome', '') IN ('FAILURE', 'DENIED', 'SUCCESS')
              THEN al.metadata->>'outcome'
            ELSE 'SUCCESS'
          END AS outcome,
          al.actor_user_id::text AS "actorUserId",
          u.email AS "actorEmail",
          al.action AS action,
          al.module AS module,
          al.entity_type AS "entityType",
          al.entity_id AS "entityId",
          al.previous_values AS "previousValues",
          al.updated_values AS "updatedValues",
          al.metadata AS metadata,
          al.ip_address AS "ipAddress",
          al.user_agent AS "userAgent",
          al.created_at AS "createdAt"
        FROM public.audit_logs al
        LEFT JOIN public.users u ON u.id = al.actor_user_id
      `;

      const securityBranch = sql`
        SELECT
          se.id::text AS id,
          'SECURITY_EVENT'::text AS "eventSource",
          'SECURITY'::text AS "eventCategory",
          CASE
            WHEN se.event_type::text IN ('LOGIN_FAILED', 'ACCOUNT_LOCKED') THEN 'FAILURE'
            WHEN se.event_type::text = 'ACCESS_DENIED' THEN 'DENIED'
            ELSE 'SUCCESS'
          END AS outcome,
          se.user_id::text AS "actorUserId",
          su.email AS "actorEmail",
          se.event_type::text AS action,
          'security'::text AS module,
          'security_event'::text AS "entityType",
          COALESCE(se.session_id::text, se.user_id::text) AS "entityId",
          NULL::jsonb AS "previousValues",
          NULL::jsonb AS "updatedValues",
          se.metadata AS metadata,
          se.ip_address AS "ipAddress",
          se.user_agent AS "userAgent",
          se.created_at AS "createdAt"
        FROM public.security_events se
        LEFT JOIN public.users su ON su.id = se.user_id
      `;

      let baseQuery: SQL;
      if (onlySecurity && includeSecurity) {
        baseQuery = securityBranch;
      } else if (onlySecurity && !includeSecurity) {
        return {
          items: [],
          meta: { page: filters.page, limit: filters.limit, total: 0, totalPages: 1 },
        };
      } else if (includeSecurity) {
        baseQuery = sql`(${auditBranch}) UNION ALL (${securityBranch})`;
      } else {
        baseQuery = auditBranch;
      }

      const conditions: SQL[] = [];
      if (filters.actorUserId) {
        conditions.push(sql`ledger."actorUserId" = ${filters.actorUserId}`);
      }
      if (filters.module) {
        conditions.push(sql`ledger.module = ${filters.module}`);
      }
      if (filters.action) {
        conditions.push(sql`ledger.action = ${filters.action}`);
      }
      if (filters.entityType) {
        conditions.push(sql`ledger."entityType" = ${filters.entityType}`);
      }
      if (filters.entityId) {
        conditions.push(sql`ledger."entityId" = ${filters.entityId}`);
      }
      if (filters.eventCategory && filters.eventCategory !== 'ALL') {
        conditions.push(sql`ledger."eventCategory" = ${filters.eventCategory}`);
      }
      if (filters.outcome && filters.outcome !== 'ALL') {
        conditions.push(sql`ledger.outcome = ${filters.outcome}`);
      }
      if (filters.fromDate) {
        conditions.push(sql`ledger."createdAt" >= ${filters.fromDate.toISOString()}::timestamptz`);
      }
      if (filters.toDate) {
        conditions.push(sql`ledger."createdAt" <= ${filters.toDate.toISOString()}::timestamptz`);
      }
      if (filters.search) {
        const pattern = `%${filters.search}%`;
        conditions.push(
          sql`(
            ledger.action ILIKE ${pattern}
            OR ledger.module ILIKE ${pattern}
            OR ledger."entityType" ILIKE ${pattern}
            OR COALESCE(ledger."entityId", '') ILIKE ${pattern}
            OR COALESCE(ledger."actorEmail", '') ILIKE ${pattern}
          )`,
        );
      }

      const whereSql =
        conditions.length > 0 ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``;

      const sortColumn =
        filters.sortBy === 'module'
          ? sql`ledger.module`
          : filters.sortBy === 'action'
            ? sql`ledger.action`
            : sql`ledger."createdAt"`;
      const sortDirection = filters.sortDir === 'asc' ? sql`ASC` : sql`DESC`;
      const offset = (filters.page - 1) * filters.limit;

      const countRes = await executor.execute(sql`
        WITH ledger AS (${baseQuery})
        SELECT count(*)::int AS total FROM ledger ${whereSql}
      `);
      const countRows = Array.isArray(countRes)
        ? countRes
        : ((countRes as { rows?: Array<{ total?: number }> }).rows ?? []);
      const total = Number(countRows[0]?.total ?? 0);

      const rowsRes = await executor.execute(sql`
        WITH ledger AS (${baseQuery})
        SELECT
          ledger.id,
          ledger."eventSource",
          ledger."eventCategory",
          ledger.outcome,
          ledger."actorUserId",
          ledger."actorEmail",
          ledger.action,
          ledger.module,
          ledger."entityType",
          ledger."entityId",
          ledger."previousValues",
          ledger."updatedValues",
          ledger.metadata,
          ledger."ipAddress",
          ledger."userAgent",
          ledger."createdAt"
        FROM ledger
        ${whereSql}
        ORDER BY ${sortColumn} ${sortDirection}, ledger."createdAt" DESC, ledger.id ASC
        LIMIT ${filters.limit}
        OFFSET ${offset}
      `);
      const rawRows = Array.isArray(rowsRes)
        ? rowsRes
        : ((rowsRes as { rows?: Array<Record<string, unknown>> }).rows ?? []);

      const redact = Boolean(filters.redactSensitivePayloads);
      const items: AuditLedgerItem[] = rawRows.map((row) => {
        const action = String(row.action ?? '');
        const eventSource = (row.eventSource as AuditEventSource) ?? 'AUDIT_LOG';
        const eventCategory = (row.eventCategory as AuditEventCategory) ?? 'BUSINESS';
        const prev = parseJsonRecord(row.previousValues);
        const next = parseJsonRecord(row.updatedValues);
        const meta = parseJsonRecord(row.metadata) ?? {};
        const isSensitiveEntry =
          eventSource === 'SECURITY_EVENT' ||
          action === 'SECURITY_SETTINGS_UPDATED' ||
          Object.keys(prev ?? {}).some((k) => k.startsWith('security.')) ||
          Object.keys(next ?? {}).some((k) => k.startsWith('security.'));

        return {
          id: String(row.id),
          eventSource,
          eventCategory,
          outcome: (row.outcome as AuditEventOutcome) ?? 'SUCCESS',
          organizationContext: 'PRIMARY',
          actorUserId: row.actorUserId ? String(row.actorUserId) : null,
          actorEmail: row.actorEmail ? String(row.actorEmail) : null,
          action,
          module: String(row.module ?? ''),
          entityType: String(row.entityType ?? ''),
          entityId: row.entityId ? String(row.entityId) : null,
          previousValues: maskSensitiveSettingKeys(prev, redact),
          updatedValues: maskSensitiveSettingKeys(next, redact),
          metadata: sanitizeSecurityEventMetadata(meta),
          ipAddress: row.ipAddress ? String(row.ipAddress) : null,
          userAgent: row.userAgent ? String(row.userAgent) : null,
          createdAt: row.createdAt instanceof Date ? row.createdAt : new Date(String(row.createdAt)),
          isSensitiveRedacted: redact && isSensitiveEntry,
        };
      });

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
  };
}

export const auditLogRepository = createAuditLogRepository();
