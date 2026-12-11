import { asc, eq } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import { organizationSettings } from '../../database/schema/index.js';

export type SettingCategory = 'ORGANIZATION' | 'OPERATIONAL' | 'SECURITY' | 'FINANCIAL';

export interface OrganizationSettingRecord {
  id: string;
  category: SettingCategory;
  key: string;
  value: unknown;
  description: string | null;
  isPublic: boolean;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertSettingInput {
  category: SettingCategory;
  key: string;
  value: unknown;
  description?: string | null;
  isPublic?: boolean;
  updatedBy?: string | null;
}

export interface SettingsRepositoryContract {
  list(category?: SettingCategory, tx?: DbExecutor): Promise<OrganizationSettingRecord[]>;
  findByKey(key: string, tx?: DbExecutor): Promise<OrganizationSettingRecord | null>;
  upsert(input: UpsertSettingInput, tx?: DbExecutor): Promise<OrganizationSettingRecord>;
}

export function createSettingsRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): SettingsRepositoryContract {
  return {
    async list(category?: SettingCategory, tx?: DbExecutor): Promise<OrganizationSettingRecord[]> {
      const executor = tx ?? getExecutor();
      const query = executor
        .select()
        .from(organizationSettings)
        .orderBy(asc(organizationSettings.category), asc(organizationSettings.key));

      if (category) {
        return executor
          .select()
          .from(organizationSettings)
          .where(eq(organizationSettings.category, category))
          .orderBy(asc(organizationSettings.key));
      }

      return query;
    },

    async findByKey(key: string, tx?: DbExecutor): Promise<OrganizationSettingRecord | null> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select()
        .from(organizationSettings)
        .where(eq(organizationSettings.key, key))
        .limit(1);
      return row ?? null;
    },

    async upsert(input: UpsertSettingInput, tx?: DbExecutor): Promise<OrganizationSettingRecord> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .insert(organizationSettings)
        .values({
          category: input.category,
          key: input.key,
          value: input.value,
          description: input.description ?? null,
          isPublic: input.isPublic ?? false,
          updatedBy: input.updatedBy ?? null,
        })
        .onConflictDoUpdate({
          target: organizationSettings.key,
          set: {
            category: input.category,
            value: input.value,
            description: input.description ?? null,
            isPublic: input.isPublic ?? false,
            updatedBy: input.updatedBy ?? null,
            updatedAt: new Date(),
          },
        })
        .returning();
      return row;
    },
  };
}

export const settingsRepository = createSettingsRepository();
