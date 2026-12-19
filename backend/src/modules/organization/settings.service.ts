import { z } from 'zod';
import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import type { AuthenticatedUser } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { notificationService } from '../notifications/notification.service.js';
import { organizationRepository, type OrganizationRepositoryContract } from './organization.repository.js';
import type { ActorContext } from './organization.service.js';
import {
  settingsRepository,
  type OrganizationSettingRecord,
  type SettingCategory,
  type SettingsRepositoryContract,
} from './settings.repository.js';

function isValidIanaTimezone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone });
    return true;
  } catch {
    return false;
  }
}

export interface DefaultSettingDefinition {
  category: SettingCategory;
  key: string;
  defaultValue: unknown;
  description: string;
  isPublic: boolean;
  isSensitive?: boolean;
  schema: z.ZodTypeAny;
}

export interface SettingRecordWithSensitivity extends OrganizationSettingRecord {
  isSensitive: boolean;
}

export const SYSTEM_SETTING_DEFINITIONS: readonly DefaultSettingDefinition[] = [
  // Organization Settings
  {
    category: 'ORGANIZATION',
    key: 'org.default_currency',
    defaultValue: 'INR',
    description: 'Default currency code for organization operations',
    isPublic: true,
    isSensitive: false,
    schema: z.string().trim().min(3).max(10).transform((v) => v.toUpperCase()),
  },
  {
    category: 'ORGANIZATION',
    key: 'org.default_timezone',
    defaultValue: 'Asia/Kolkata',
    description: 'Default IANA timezone for timestamps and schedules',
    isPublic: true,
    isSensitive: false,
    schema: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .refine(isValidIanaTimezone, 'Invalid IANA timezone identifier (e.g. Asia/Kolkata)'),
  },
  {
    category: 'ORGANIZATION',
    key: 'org.locale',
    defaultValue: 'en-IN',
    description: 'Regional locale for formatting dates and numbers',
    isPublic: true,
    isSensitive: false,
    schema: z.string().trim().min(2).max(20),
  },

  // Operational Settings
  {
    category: 'OPERATIONAL',
    key: 'ops.date_format',
    defaultValue: 'DD/MM/YYYY',
    description: 'Default display date format across ERP screens',
    isPublic: true,
    isSensitive: false,
    schema: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']),
  },
  {
    category: 'OPERATIONAL',
    key: 'ops.number_format',
    defaultValue: 'en-IN',
    description: 'Default number grouping format',
    isPublic: true,
    isSensitive: false,
    schema: z.enum(['en-IN', 'en-US']),
  },
  {
    category: 'OPERATIONAL',
    key: 'ops.measurement_unit',
    defaultValue: 'mm',
    description: 'Default engineering measurement unit',
    isPublic: true,
    isSensitive: false,
    schema: z.enum(['mm', 'cm', 'inch', 'kg']),
  },
  {
    category: 'OPERATIONAL',
    key: 'ops.default_page_size',
    defaultValue: 25,
    description: 'Default server-side table pagination size (10-100 rows)',
    isPublic: true,
    isSensitive: false,
    schema: z.number().int().min(10).max(100),
  },
  {
    category: 'OPERATIONAL',
    key: 'ops.upload_max_file_mb',
    defaultValue: 10,
    description: 'Maximum document upload size limit in MB (1-50 MB)',
    isPublic: true,
    isSensitive: false,
    schema: z.number().int().min(1).max(50),
  },
  {
    category: 'OPERATIONAL',
    key: 'ops.notifications_enabled',
    defaultValue: true,
    description: 'Enable administrative operational alert notifications',
    isPublic: false,
    isSensitive: false,
    schema: z.boolean(),
  },

  // Security Settings (sensitive — isolated behind settings.security.*)
  {
    category: 'SECURITY',
    key: 'security.session_ttl_days',
    defaultValue: 7,
    description: 'Maximum fixed session lifetime in days',
    isPublic: false,
    isSensitive: true,
    schema: z.number().int().min(1).max(30),
  },
  {
    category: 'SECURITY',
    key: 'security.password_min_length',
    defaultValue: 12,
    description: 'Minimum required password length for user accounts',
    isPublic: false,
    isSensitive: true,
    schema: z.number().int().min(8).max(64),
  },
  {
    category: 'SECURITY',
    key: 'security.max_failed_login_attempts',
    defaultValue: 5,
    description: 'Failed login attempts before temporary lockout',
    isPublic: false,
    isSensitive: true,
    schema: z.number().int().min(3).max(20),
  },
  {
    category: 'SECURITY',
    key: 'security.lockout_duration_minutes',
    defaultValue: 15,
    description: 'Temporary account lockout duration in minutes after max failures',
    isPublic: false,
    isSensitive: true,
    schema: z.number().int().min(5).max(120),
  },

  // Financial Settings
  {
    category: 'FINANCIAL',
    key: 'finance.default_currency',
    defaultValue: 'INR',
    description: 'Primary accounting and invoicing currency',
    isPublic: true,
    isSensitive: false,
    schema: z.string().trim().min(3).max(10).transform((v) => v.toUpperCase()),
  },
  {
    category: 'FINANCIAL',
    key: 'finance.supported_currencies',
    defaultValue: ['INR', 'USD', 'EUR'],
    description: 'List of enabled transaction currencies',
    isPublic: true,
    isSensitive: false,
    schema: z.array(z.string().trim().min(3).max(10).transform((v) => v.toUpperCase())).min(1).max(20),
  },
  {
    category: 'FINANCIAL',
    key: 'finance.financial_year_start_month',
    defaultValue: 4,
    description: 'Starting month of financial year (1-12, 4 = April)',
    isPublic: true,
    isSensitive: false,
    schema: z.number().int().min(1).max(12),
  },
  {
    category: 'FINANCIAL',
    key: 'finance.tax_regime',
    defaultValue: 'GST',
    description: 'Primary tax regime configuration placeholder',
    isPublic: false,
    isSensitive: false,
    schema: z.enum(['GST', 'VAT', 'NONE']),
  },
  {
    category: 'FINANCIAL',
    key: 'finance.quantity_decimal_precision',
    defaultValue: 3,
    description: 'Standard decimal precision for quantities and weights (0-6)',
    isPublic: true,
    isSensitive: false,
    schema: z.number().int().min(0).max(6),
  },
];

const definitionByKey = new Map(SYSTEM_SETTING_DEFINITIONS.map((d) => [d.key, d]));

function hasPermission(actorUser: AuthenticatedUser | undefined, permissionKey: string): boolean {
  if (!actorUser) return true;
  return (
    actorUser.roles.some((r) => r.code === 'SUPER_ADMIN') ||
    actorUser.permissions.includes('*') ||
    actorUser.permissions.includes(permissionKey)
  );
}

function isSettingSensitive(key: string, category: SettingCategory): boolean {
  const def = definitionByKey.get(key);
  return Boolean(def?.isSensitive) || category === 'SECURITY';
}

function withSensitivityFlag(record: OrganizationSettingRecord): SettingRecordWithSensitivity {
  return {
    ...record,
    isSensitive: isSettingSensitive(record.key, record.category),
  };
}

function redactSecuritySettingsDiff(
  record: Record<string, unknown> | null,
  allowSensitive: boolean,
): Record<string, unknown> | null {
  if (!record) return null;
  if (allowSensitive) return record;
  const output: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) {
    const def = definitionByKey.get(k);
    if (k.startsWith('security.') || def?.isSensitive || def?.category === 'SECURITY') {
      output[k] = '[REDACTED]';
    } else {
      output[k] = v;
    }
  }
  return output;
}

export interface UpdateSettingItemInput {
  key: string;
  value: unknown;
}

export interface UpdateSettingsOptions {
  actorUser?: AuthenticatedUser;
  reason?: string;
}

export interface SettingsHistoryFilters {
  page: number;
  limit: number;
  fromDate?: Date;
  toDate?: Date;
  actorUserId?: string;
  search?: string;
}

export interface SettingsServiceDependencies {
  settingsRepo?: SettingsRepositoryContract;
  orgRepo?: Pick<OrganizationRepositoryContract, 'getPrimary'>;
  auditService?: Pick<typeof auditLogService, 'record'>;
  auditQueryService?: Pick<typeof auditLogService, 'listAuditLogs'>;
  notifyService?: Pick<typeof notificationService, 'notifyAdmins'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

export function createSettingsService(deps: SettingsServiceDependencies = {}) {
  const repo = deps.settingsRepo ?? settingsRepository;
  const orgRepo = deps.orgRepo ?? organizationRepository;
  const audit = deps.auditService ?? auditLogService;
  const auditQuery = deps.auditQueryService ?? auditLogService;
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
    async listSettings(
      category?: SettingCategory,
      actorUser?: AuthenticatedUser,
    ): Promise<SettingRecordWithSensitivity[]> {
      const canReadSensitive = hasPermission(actorUser, 'settings.security.read');
      if (category === 'SECURITY' && !canReadSensitive) {
        throw ApiError.forbidden('Viewing security policy settings requires settings.security.read permission');
      }

      const records = await ensureDefaultsSeeded(category);
      return records
        .map(withSensitivityFlag)
        .filter((item) => canReadSensitive || !item.isSensitive);
    },

    async updateSettings(
      updates: readonly UpdateSettingItemInput[],
      actor: ActorContext,
      options: UpdateSettingsOptions = {},
    ): Promise<SettingRecordWithSensitivity[]> {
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

      const touchesSensitive = validatedUpdates.some(
        ({ def }) => Boolean(def.isSensitive) || def.category === 'SECURITY',
      );
      const touchesGeneral = validatedUpdates.some(
        ({ def }) => !def.isSensitive && def.category !== 'SECURITY',
      );

      if (options.actorUser) {
        if (
          touchesGeneral &&
          !hasPermission(options.actorUser, 'admin.settings.manage') &&
          !hasPermission(options.actorUser, 'settings.system.update')
        ) {
          throw ApiError.forbidden('Updating system settings requires settings.system.update permission');
        }
        if (touchesSensitive && !hasPermission(options.actorUser, 'settings.security.update')) {
          throw ApiError.forbidden('Updating sensitive security settings requires settings.security.update permission');
        }
      }

      const trimmedReason = options.reason?.trim() ?? '';
      if (touchesSensitive && options.actorUser && trimmedReason.length < 3) {
        throw ApiError.badRequest(
          'A clear change reason (at least 3 characters) is required when modifying security policy settings',
        );
      }

      const updatedRecords = await runTx(async (tx) => {
        const results: SettingRecordWithSensitivity[] = [];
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
          results.push(withSensitivityFlag(saved));
        }

        await audit.record(
          {
            actorUserId: actor.userId,
            action: touchesSensitive ? 'SECURITY_SETTINGS_UPDATED' : 'SETTINGS_UPDATED',
            module: 'settings',
            entityType: 'organization_settings',
            entityId: validatedUpdates.map((u) => u.def.key).join(','),
            previousValues: previousSnapshot,
            updatedValues: updatedSnapshot,
            metadata: {
              categories: Array.from(new Set(validatedUpdates.map((u) => u.def.category))),
              touchesSensitive,
              ...(trimmedReason ? { reason: trimmedReason } : {}),
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return results;
      });

      await notify
        .notifyAdmins({
          category: touchesSensitive ? 'SECURITY' : 'ADMIN',
          title: touchesSensitive ? 'Security Settings Updated' : 'System Settings Updated',
          message: `Updated ${updatedRecords.length} system setting(s): ${updatedRecords.map((r) => r.key).join(', ')}.`,
          entityType: 'organization_settings',
          entityId: updatedRecords[0]?.id ?? null,
          excludeUserId: actor.userId,
        })
        .catch(() => {});

      return updatedRecords;
    },

    async getSystemInfo() {
      const [org, settingsList] = await Promise.all([
        orgRepo.getPrimary(),
        ensureDefaultsSeeded(),
      ]);
      const getVal = (key: string) => settingsList.find((s) => s.key === key)?.value ?? null;
      return {
        application: 'Rollamo Engineering ERP',
        architectureVersion: 'v3.0',
        environment: process.env.NODE_ENV ?? 'development',
        organizationCode: org?.code ?? 'ROLLAMO-ENG',
        organizationName: org?.name ?? 'Rollamo Die & Tool',
        timezone: (getVal('org.default_timezone') as string | null) ?? org?.timezone ?? 'Asia/Kolkata',
        locale: (getVal('org.locale') as string | null) ?? 'en-IN',
        defaultCurrency: (getVal('org.default_currency') as string | null) ?? org?.defaultCurrency ?? 'INR',
        securityPosture: {
          csrfProtectionEnabled: true,
          httpOnlySessionCookies: true,
          cookieSameSitePolicy: 'lax',
          appendOnlyAuditTriggersEnabled: true,
        },
      };
    },

    async getSettingsHistory(
      filters: SettingsHistoryFilters,
      actorUser?: AuthenticatedUser,
    ) {
      if (filters.fromDate && filters.toDate && filters.fromDate > filters.toDate) {
        throw ApiError.badRequest('fromDate must not be later than toDate');
      }
      const allowSensitive =
        hasPermission(actorUser, 'settings.audit_sensitive.read') ||
        hasPermission(actorUser, 'settings.security.read');
      const result = await auditQuery.listAuditLogs({
        page: filters.page,
        limit: filters.limit,
        module: 'settings',
        fromDate: filters.fromDate,
        toDate: filters.toDate,
        actorUserId: filters.actorUserId,
        search: filters.search,
      });

      return {
        items: result.items.map((entry) => ({
          ...entry,
          previousValues: redactSecuritySettingsDiff(entry.previousValues, allowSensitive),
          updatedValues: redactSecuritySettingsDiff(entry.updatedValues, allowSensitive),
          isSensitiveRedacted: !allowSensitive && entry.action === 'SECURITY_SETTINGS_UPDATED',
        })),
        meta: result.meta,
      };
    },
  };
}

export const settingsService = createSettingsService();
