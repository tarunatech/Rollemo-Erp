import type { DbExecutor } from '../../database/index.js';
import type { AuthenticatedUser } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import {
  auditLogRepository,
  type AuditLedgerFilters,
  type AuditLogItem,
  type AuditLogListFilters,
  type AuditLogRepositoryContract,
  type RecordAuditLogInput,
} from './auditLog.repository.js';

export interface AuditLogServiceDependencies {
  auditLogRepo?: AuditLogRepositoryContract;
}

function canViewSensitiveAuditData(actorUser?: AuthenticatedUser): boolean {
  if (!actorUser) return true;
  return (
    actorUser.roles.some((r) => r.code === 'SUPER_ADMIN') ||
    actorUser.permissions.includes('*') ||
    actorUser.permissions.includes('settings.audit_sensitive.read') ||
    actorUser.permissions.includes('settings.security_events.read')
  );
}

export function createAuditLogService(deps: AuditLogServiceDependencies = {}) {
  const repo = deps.auditLogRepo ?? auditLogRepository;

  return {
    async record(input: RecordAuditLogInput, tx?: DbExecutor): Promise<AuditLogItem> {
      return repo.insert(input, tx);
    },

    async listAuditLogs(filters: AuditLogListFilters) {
      if (filters.fromDate && filters.toDate && filters.fromDate > filters.toDate) {
        throw ApiError.badRequest('fromDate must not be later than toDate');
      }
      return repo.list(filters);
    },

    async listUnifiedLedger(filters: AuditLedgerFilters, actorUser?: AuthenticatedUser) {
      if (filters.fromDate && filters.toDate && filters.fromDate > filters.toDate) {
        throw ApiError.badRequest('fromDate must not be later than toDate');
      }

      const allowSensitive = canViewSensitiveAuditData(actorUser);
      if (
        !allowSensitive &&
        (filters.eventSource === 'SECURITY_EVENT' || filters.eventCategory === 'SECURITY')
      ) {
        throw ApiError.forbidden(
          'Viewing or filtering security audit events requires settings.audit_sensitive.read permission',
        );
      }

      if (repo.listUnifiedLedger) {
        return repo.listUnifiedLedger({
          ...filters,
          includeSecurityEvents: allowSensitive && filters.eventSource !== 'AUDIT_LOG',
          redactSensitivePayloads: !allowSensitive,
        });
      }

      const fallback = await repo.list(filters);
      return {
        items: fallback.items.map((item) => ({
          ...item,
          eventSource: 'AUDIT_LOG' as const,
          eventCategory: 'BUSINESS' as const,
          outcome: 'SUCCESS' as const,
          organizationContext: 'PRIMARY',
          isSensitiveRedacted: false,
        })),
        meta: fallback.meta,
      };
    },
  };
}

export const auditLogService = createAuditLogService();
