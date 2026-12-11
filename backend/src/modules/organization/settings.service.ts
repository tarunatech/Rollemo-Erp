import { z } from 'zod';
import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { notificationService } from '../notifications/notification.service.js';
import type { ActorContext } from './organization.service.js';
import {
  settingsRepository,
  type OrganizationSettingRecord,
  type SettingCategory,
  type SettingsRepositoryContract,
} from './settings.repository.js';

export interface DefaultSettingDefinition {
  category: SettingCategory;
  key: string;
  defaultValue: unknown;
  description: string;
  isPublic: boolean;
  schema: z.ZodTypeAny;
}

export const SYSTEM_SETTING_DEFINITIONS: readonly DefaultSettingDefinition[] = [
  // Organization Settings
  {
    category: 'ORGANIZATION',
    key: 'org.default_currency',
    defaultValue: 'INR',
    description: 'Default currency code for organization operations',
    isPublic: true,
    schema: z.string().trim().min(3).max(10),
  },
  {
    category: 'ORGANIZATION',
    key: 'org.default_timezone',
    defaultValue: 'Asia/Kolkata',
    description: 'Default IANA timezone for timestamps and schedules',
    isPublic: true,
    schema: z.string().trim().min(2).max(80),
  },
  {
    category: 'ORGANIZATION',
    key: 'org.locale',
    defaultValue: 'en-IN',
    description: 'Regional locale for formatting dates and numbers',
    isPublic: true,
    schema: z.string().trim().min(2).max(20),
  },

  // Operational Settings
  {
    category: 'OPERATIONAL',
    key: 'ops.date_format',
    defaultValue: 'DD/MM/YYYY',
    description: 'Default display date format across ERP screens',
    isPublic: true,
    schema: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']),
  },
  {
    category: 'OPERATIONAL',
    key: 'ops.number_format',
    defaultValue: 'en-IN',
    description: 'Default number grouping format',
    isPublic: true,
    schema: z.enum(['en-IN', 'en-US']),
  },
  {
    category: 'OPERATIONAL',
    key: 'ops.measurement_unit',
    defaultValue: 'mm',
    description: 'Default engineering measurement unit',
    isPublic: true,
    schema: z.enum(['mm', 'cm', 'inch', 'kg']),
  },

  // Security Settings
  {
    category: 'SECURITY',
    key: 'security.session_ttl_days',
    defaultValue: 7,
    description: 'Maximum fixed session lifetime in days',
    isPublic: false,
    schema: z.number().int().min(1).max(30),
  },
  {
    category: 'SECURITY',
    key: 'security.password_min_length',
    defaultValue: 12,
    description: 'Minimum required password length for user accounts',
    isPublic: false,
    schema: z.number().int().min(8).max(64),
  },
  {
    category: 'SECURITY',
    key: 'security.max_failed_login_attempts',
    defaultValue: 5,
    description: 'Failed login attempts before temporary lockout',
    isPublic: false,
    schema: z.number().int().min(3).max(20),
  },

  // Financial Settings
  {
    category: 'FINANCIAL',
    key: 'finance.default_currency',
    defaultValue: 'INR',
    description: 'Primary accounting and invoicing currency',
    isPublic: true,
    schema: z.string().trim().min(3).max(10),
  },
  {
    category: 'FINANCIAL',
    key: 'finance.supported_currencies',
    defaultValue: ['INR', 'USD', 'EUR'],
    description: 'List of enabled transaction currencies',
    isPublic: true,
    schema: z.array(z.string().trim().min(3).max(10)).min(1).max(20),
  },
  {
    category: 'FINANCIAL',
    key: 'finance.financial_year_start_month',
    defaultValue: 4,
    description: 'Starting month of financial year (1-12, 4 = April)',
    isPublic: true,
    schema: z.number().int().min(1).max(12),
  },
  {
    category: 'FINANCIAL',
    key: 'finance.tax_regime',
    defaultValue: 'GST',
    description: 'Primary tax regime configuration placeholder',
    isPublic: false,
    schema: z.enum(['GST', 'VAT', 'NONE']),
  },
];

const definitionByKey = new Map(SYSTEM_SETTING_DEFINITIONS.map((d) => [d.key, d]));

export interface UpdateSettingItemInput {
  key: string;
  value: unknown;
}

export interface SettingsServiceDependencies {
  settingsRepo?: SettingsRepositoryContract;
  auditService?: Pick<typeof auditLogService, 'record'>;
  notifyService?: Pick<typeof notificationService, 'notifyAdmins'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

export function createSettingsService(deps: SettingsServiceDependencies = {}) {
  const repo = deps.settingsRepo ?? settingsRepository;
  const audit = deps.auditService ?? auditLogService;
  const notify = deps.notifyService ?? notificationService;
  const runTx = deps.runInTransaction ?? withTransaction;

  async function ensureDefaultsSeeded(category?: SettingCategory): Promise<OrganizationSettingRecord[]> {
    const existing = await repo.list(category);
    const existingKeys = new Set(existing.map((item) => item.key));
    const missing = SYSTEM_SETTING_DEFINITIONS.filter(
      (def) => (!category || def.category === category) && !existingKeys.has(def.key),
    );

    if (missing.length === 0) {
      return existing;
    }

    await runTx(async (tx) => {
      for (const def of missing) {
        const current = await repo.findByKey(def.key, tx);
        if (!current) {
          await repo.upsert(
            {
              category: def.category,
              key: def.key,
              value: def.defaultValue,
              description: def.description,
              isPublic: def.isPublic,
              updatedBy: null,
            },
            tx,
          );
        }
      }
    });

    return repo.list(category);
  }

  return {
    async listSettings(category?: SettingCategory): Promise<OrganizationSettingRecord[]> {
      return ensureDefaultsSeeded(category);
    },

    async updateSettings(
      updates: readonly UpdateSettingItemInput[],
      actor: ActorContext,
    ): Promise<OrganizationSettingRecord[]> {
      if (updates.length === 0) {
        throw ApiError.badRequest('At least one setting update is required');
      }

      const validatedUpdates: Array<{
        def: DefaultSettingDefinition;
        value: unknown;
      }> = [];

      for (const item of updates) {
        const def = definitionByKey.get(item.key);
        if (!def) {
          throw ApiError.badRequest(`Unsupported setting key: ${item.key}`);
        }
        const parsed = def.schema.safeParse(item.value);
        if (!parsed.success) {
          throw ApiError.badRequest(`Invalid value for setting "${item.key}"`, parsed.error.flatten());
        }
        validatedUpdates.push({ def, value: parsed.data });
      }

      const updatedRecords = await runTx(async (tx) => {
        const results: OrganizationSettingRecord[] = [];
        const previousSnapshot: Record<string, unknown> = {};
        const updatedSnapshot: Record<string, unknown> = {};

        for (const { def, value } of validatedUpdates) {
          const previous = await repo.findByKey(def.key, tx);
          previousSnapshot[def.key] = previous ? previous.value : def.defaultValue;
          updatedSnapshot[def.key] = value;

          const saved = await repo.upsert(
            {
              category: def.category,
              key: def.key,
              value,
              description: def.description,
              isPublic: def.isPublic,
              updatedBy: actor.userId,
            },
            tx,
          );
          results.push(saved);
        }

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'SETTINGS_UPDATED',
            module: 'settings',
            entityType: 'organization_settings',
            entityId: validatedUpdates.map((u) => u.def.key).join(','),
            previousValues: previousSnapshot,
            updatedValues: updatedSnapshot,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return results;
      });

      await notify
        .notifyAdmins({
          category: 'ADMIN',
          title: 'System Settings Updated',
          message: `Updated ${updatedRecords.length} system setting(s): ${updatedRecords.map((r) => r.key).join(', ')}.`,
          entityType: 'organization_settings',
          entityId: updatedRecords[0]?.id ?? null,
          excludeUserId: actor.userId,
        })
        .catch(() => {});

      return updatedRecords;
    },
  };
}

export const settingsService = createSettingsService();
