import { asc, eq } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import { organizations } from '../../database/schema/index.js';

export interface OrganizationRecord {
  id: string;
  name: string;
  legalName: string;
  code: string;
  gstin: string | null;
  registeredAddress: string | null;
  country: string;
  state: string | null;
  city: string | null;
  contactEmail: string | null;
  contactNumber: string | null;
  website: string | null;
  defaultCurrency: string;
  timezone: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertOrganizationInput {
  name: string;
  legalName: string;
  code: string;
  gstin?: string | null;
  registeredAddress?: string | null;
  country: string;
  state?: string | null;
  city?: string | null;
  contactEmail?: string | null;
  contactNumber?: string | null;
  website?: string | null;
  defaultCurrency: string;
  timezone: string;
  isActive?: boolean;
}

export interface OrganizationRepositoryContract {
  getPrimary(tx?: DbExecutor): Promise<OrganizationRecord | null>;
  upsertPrimary(input: UpsertOrganizationInput, tx?: DbExecutor): Promise<OrganizationRecord>;
}

export function createOrganizationRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): OrganizationRepositoryContract {
  return {
    async getPrimary(tx?: DbExecutor): Promise<OrganizationRecord | null> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select()
        .from(organizations)
        .orderBy(asc(organizations.createdAt))
        .limit(1);
      return row ?? null;
    },

    async upsertPrimary(
      input: UpsertOrganizationInput,
      tx?: DbExecutor,
    ): Promise<OrganizationRecord> {
      const executor = tx ?? getExecutor();
      const existing = await this.getPrimary(executor);

      if (existing) {
        const [updated] = await executor
          .update(organizations)
          .set({
            name: input.name,
            legalName: input.legalName,
            code: input.code,
            gstin: input.gstin ?? null,
            registeredAddress: input.registeredAddress ?? null,
            country: input.country,
            state: input.state ?? null,
            city: input.city ?? null,
            contactEmail: input.contactEmail ?? null,
            contactNumber: input.contactNumber ?? null,
            website: input.website ?? null,
            defaultCurrency: input.defaultCurrency,
            timezone: input.timezone,
            isActive: input.isActive ?? existing.isActive,
            updatedAt: new Date(),
          })
          .where(eq(organizations.id, existing.id))
          .returning();
        return updated;
      }

      const [inserted] = await executor
        .insert(organizations)
        .values({
          name: input.name,
          legalName: input.legalName,
          code: input.code,
          gstin: input.gstin ?? null,
          registeredAddress: input.registeredAddress ?? null,
          country: input.country,
          state: input.state ?? null,
          city: input.city ?? null,
          contactEmail: input.contactEmail ?? null,
          contactNumber: input.contactNumber ?? null,
          website: input.website ?? null,
          defaultCurrency: input.defaultCurrency,
          timezone: input.timezone,
          isActive: input.isActive ?? true,
        })
        .returning();
      return inserted;
    },
  };
}

export const organizationRepository = createOrganizationRepository();
