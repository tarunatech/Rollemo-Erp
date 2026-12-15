import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { notificationService } from '../notifications/notification.service.js';
import {
  organizationRepository,
  type OrganizationRecord,
  type OrganizationRepositoryContract,
  type UpsertOrganizationInput,
} from './organization.repository.js';

export const DEFAULT_ORGANIZATION_SEED: UpsertOrganizationInput = {
  name: 'Rollamo Die & Tool',
  legalName: 'Rollamo Die & Tool Pvt. Ltd.',
  code: 'ROLLAMO-ENG',
  gstin: null,
  registeredAddress: null,
  country: 'India',
  state: 'Gujarat',
  city: 'Vadodara',
  contactEmail: null,
  contactNumber: null,
  website: null,
  defaultCurrency: 'INR',
  timezone: 'Asia/Kolkata',
  isActive: true,
};

export interface ActorContext {
  userId: string;
  isSuperAdmin?: boolean;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface OrganizationServiceDependencies {
  orgRepo?: OrganizationRepositoryContract;
  auditService?: Pick<typeof auditLogService, 'record'>;
  notifyService?: Pick<typeof notificationService, 'notifyAdmins'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

export function createOrganizationService(deps: OrganizationServiceDependencies = {}) {
  const orgRepo = deps.orgRepo ?? organizationRepository;
  const audit = deps.auditService ?? auditLogService;
  const notify = deps.notifyService ?? notificationService;
  const runTx = deps.runInTransaction ?? withTransaction;

  return {
    async getOrganization(): Promise<OrganizationRecord> {
      const existing = await orgRepo.getPrimary();
      if (existing) {
        return existing;
      }
      return runTx(async (tx) => {
        const current = await orgRepo.getPrimary(tx);
        if (current) return current;
        return orgRepo.upsertPrimary(DEFAULT_ORGANIZATION_SEED, tx);
      });
    },

    async updateOrganization(
      input: UpsertOrganizationInput,
      actor: ActorContext,
    ): Promise<OrganizationRecord> {
      const result = await runTx(async (tx) => {
        const previous = await orgRepo.getPrimary(tx);
        const updated = await orgRepo.upsertPrimary(input, tx);

        await audit.record(
          {
            actorUserId: actor.userId,
            action: previous ? 'ORGANIZATION_UPDATED' : 'ORGANIZATION_CREATED',
            module: 'organization',
            entityType: 'organization',
            entityId: updated.id,
            previousValues: previous
              ? (previous as unknown as Record<string, unknown>)
              : null,
            updatedValues: updated as unknown as Record<string, unknown>,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return updated;
      });

      await notify
        .notifyAdmins({
          category: 'ADMIN',
          title: 'Organization Profile Updated',
          message: `Organization profile for ${result.legalName} was updated.`,
          entityType: 'organization',
          entityId: result.id,
          excludeUserId: actor.userId,
        })
        .catch(() => {});

      return result;
    },
  };
}

export const organizationService = createOrganizationService();
