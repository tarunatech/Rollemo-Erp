import type { DbExecutor } from '../../database/index.js';
import {
  auditLogRepository,
  type AuditLogItem,
  type AuditLogListFilters,
  type AuditLogRepositoryContract,
  type RecordAuditLogInput,
} from './auditLog.repository.js';

export interface AuditLogServiceDependencies {
  auditLogRepo?: AuditLogRepositoryContract;
}

export function createAuditLogService(deps: AuditLogServiceDependencies = {}) {
  const repo = deps.auditLogRepo ?? auditLogRepository;

  return {
    async record(input: RecordAuditLogInput, tx?: DbExecutor): Promise<AuditLogItem> {
      return repo.insert(input, tx);
    },

    async listAuditLogs(filters: AuditLogListFilters) {
      return repo.list(filters);
    },
  };
}

export const auditLogService = createAuditLogService();
