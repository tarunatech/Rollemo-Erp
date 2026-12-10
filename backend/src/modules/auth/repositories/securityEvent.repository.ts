import { getDb, type DbExecutor } from '../../../database/index.js';
import { sanitizeSecurityEventMetadata } from '../../../database/rbac.utils.js';
import { securityEvents, type securityEventTypeEnum } from '../../../database/schema/index.js';

export type SecurityEventType = (typeof securityEventTypeEnum.enumValues)[number];

export interface RecordSecurityEventInput {
  userId?: string | null;
  sessionId?: string | null;
  eventType: SecurityEventType;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

export interface SecurityEventRepositoryContract {
  record(input: RecordSecurityEventInput, tx?: DbExecutor): Promise<void>;
}

export function createSecurityEventRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): SecurityEventRepositoryContract {
  return {
    async record(input: RecordSecurityEventInput, tx?: DbExecutor): Promise<void> {
      const executor = tx ?? getExecutor();
      const sanitizedMetadata = sanitizeSecurityEventMetadata(input.metadata);

      await executor.insert(securityEvents).values({
        userId: input.userId ?? null,
        sessionId: input.sessionId ?? null,
        eventType: input.eventType,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        metadata: sanitizedMetadata,
      });
    },
  };
}

export const securityEventRepository = createSecurityEventRepository();
