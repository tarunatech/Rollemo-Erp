import { and, asc, desc, eq, ilike, ne, or, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import { customerContacts, customers } from '../../database/schema/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';

export type CustomerType = 'PROSPECT' | 'ACTIVE_CUSTOMER';
export type CustomerSortField = 'createdAt' | 'updatedAt' | 'name' | 'customerCode';
export type SortDirection = 'asc' | 'desc';

export interface CustomerRecord {
  id: string;
  customerCode: string;
  name: string;
  legalName: string | null;
  customerType: CustomerType;
  gstin: string | null;
  taxRegistrationNumber: string | null;
  pan: string | null;
  billingAddress: string | null;
  billingCity: string | null;
  billingState: string | null;
  billingCountry: string;
  billingPostalCode: string | null;
  shippingAddress: string | null;
  shippingCity: string | null;
  shippingState: string | null;
  shippingCountry: string | null;
  shippingPostalCode: string | null;
  currency: string;
  paymentTerms: string | null;
  creditDays: number | null;
  isActive: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CustomerContactRecord {
  id: string;
  customerId: string;
  name: string;
  designation: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
  isActive: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CustomerDetailRecord extends CustomerRecord {
  contacts: CustomerContactRecord[];
}

export interface CustomerListFilters {
  page: number;
  limit: number;
  search?: string;
  customerType?: CustomerType;
  isActive?: boolean;
  sortBy?: CustomerSortField;
  sortOrder?: SortDirection;
}

export interface CustomerContactListFilters {
  isActive?: boolean;
  search?: string;
}

export interface CreateCustomerInput {
  customerCode: string;
  name: string;
  legalName?: string | null;
  customerType?: CustomerType;
  gstin?: string | null;
  taxRegistrationNumber?: string | null;
  pan?: string | null;
  billingAddress?: string | null;
  billingCity?: string | null;
  billingState?: string | null;
  billingCountry?: string;
  billingPostalCode?: string | null;
  shippingAddress?: string | null;
  shippingCity?: string | null;
  shippingState?: string | null;
  shippingCountry?: string | null;
  shippingPostalCode?: string | null;
  currency?: string;
  paymentTerms?: string | null;
  creditDays?: number | null;
  isActive?: boolean;
}

export interface UpdateCustomerInput {
  customerCode?: string;
  name?: string;
  legalName?: string | null;
  customerType?: CustomerType;
  gstin?: string | null;
  taxRegistrationNumber?: string | null;
  pan?: string | null;
  billingAddress?: string | null;
  billingCity?: string | null;
  billingState?: string | null;
  billingCountry?: string;
  billingPostalCode?: string | null;
  shippingAddress?: string | null;
  shippingCity?: string | null;
  shippingState?: string | null;
  shippingCountry?: string | null;
  shippingPostalCode?: string | null;
  currency?: string;
  paymentTerms?: string | null;
  creditDays?: number | null;
  isActive?: boolean;
}

export interface CreateCustomerContactInput {
  name: string;
  designation?: string | null;
  email?: string | null;
  phone?: string | null;
  isPrimary?: boolean;
  isActive?: boolean;
}

export interface UpdateCustomerContactInput {
  name?: string;
  designation?: string | null;
  email?: string | null;
  phone?: string | null;
  isPrimary?: boolean;
  isActive?: boolean;
}

export interface CustomerRepositoryContract {
  list(
    filters: CustomerListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: CustomerRecord[]; meta: PaginationMeta }>;
  findById(customerId: string, tx?: DbExecutor): Promise<CustomerRecord | null>;
  findByIdForUpdate(customerId: string, tx: DbExecutor): Promise<CustomerRecord | null>;
  findByCode(customerCode: string, tx?: DbExecutor): Promise<CustomerRecord | null>;
  create(input: CreateCustomerInput, actorUserId: string, tx: DbExecutor): Promise<CustomerRecord>;
  update(
    customerId: string,
    input: UpdateCustomerInput,
    actorUserId: string,
    tx: DbExecutor,
  ): Promise<CustomerRecord | null>;

  listContactsByCustomer(
    customerId: string,
    filters?: CustomerContactListFilters,
    tx?: DbExecutor,
  ): Promise<CustomerContactRecord[]>;
  findContactByIdAndCustomer(
    customerId: string,
    contactId: string,
    tx?: DbExecutor,
  ): Promise<CustomerContactRecord | null>;
  findPrimaryActiveContact(
    customerId: string,
    tx?: DbExecutor,
  ): Promise<CustomerContactRecord | null>;
  clearActivePrimaryContacts(
    customerId: string,
    excludeContactId: string | null,
    actorUserId: string,
    tx: DbExecutor,
  ): Promise<CustomerContactRecord[]>;
  createContact(
    customerId: string,
    input: CreateCustomerContactInput,
    actorUserId: string,
    tx: DbExecutor,
  ): Promise<CustomerContactRecord>;
  updateContact(
    customerId: string,
    contactId: string,
    input: UpdateCustomerContactInput,
    actorUserId: string,
    tx: DbExecutor,
  ): Promise<CustomerContactRecord | null>;
}

function getPgConstraintError(err: unknown): { code?: string; constraint?: string } {
  if (!err || typeof err !== 'object') return {};
  const direct = err as { code?: unknown; constraint?: unknown; cause?: unknown };
  if (typeof direct.code === 'string') {
    return {
      code: direct.code,
      constraint: typeof direct.constraint === 'string' ? direct.constraint : undefined,
    };
  }
  if (direct.cause && typeof direct.cause === 'object') {
    const nested = direct.cause as { code?: unknown; constraint?: unknown };
    return {
      code: typeof nested.code === 'string' ? nested.code : undefined,
      constraint: typeof nested.constraint === 'string' ? nested.constraint : undefined,
    };
  }
  return {};
}

function translateUniqueConstraintError(err: unknown, contextCode?: string): never {
  const { code, constraint } = getPgConstraintError(err);
  if (code === '23505') {
    if (constraint === 'customers_code_lower_uq') {
      throw ApiError.conflict(
        contextCode
          ? `Customer code "${contextCode}" already exists`
          : 'Customer code already exists',
      );
    }
    if (constraint === 'customer_contacts_primary_active_uq') {
      throw ApiError.conflict(
        'Customer already has an active primary contact; retry primary assignment',
      );
    }
    throw ApiError.conflict('Record conflicts with an existing unique constraint');
  }
  throw err;
}

function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function resolveSortOrder(sortBy?: CustomerSortField, sortOrder?: SortDirection) {
  const direction = sortOrder === 'asc' ? asc : desc;
  switch (sortBy) {
    case 'name':
      return [direction(customers.name), asc(customers.id)];
    case 'customerCode':
      return [direction(customers.customerCode), asc(customers.id)];
    case 'updatedAt':
      return [direction(customers.updatedAt), asc(customers.id)];
    case 'createdAt':
    default:
      return [direction(customers.createdAt), asc(customers.id)];
  }
}

export function createCustomerRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): CustomerRepositoryContract {
  return {
    async list(
      filters: CustomerListFilters,
      tx?: DbExecutor,
    ): Promise<{ items: CustomerRecord[]; meta: PaginationMeta }> {
      const executor = tx ?? getExecutor();
      const conditions = [];

      if (filters.customerType !== undefined) {
        conditions.push(eq(customers.customerType, filters.customerType));
      }
      if (filters.isActive !== undefined) {
        conditions.push(eq(customers.isActive, filters.isActive));
      }
      if (filters.search) {
        const pattern = `%${escapeIlikePattern(filters.search)}%`;
        conditions.push(
          or(
            ilike(customers.customerCode, pattern),
            ilike(customers.name, pattern),
            ilike(customers.legalName, pattern),
            ilike(customers.gstin, pattern),
            ilike(customers.pan, pattern),
            ilike(customers.taxRegistrationNumber, pattern),
            ilike(customers.billingCity, pattern),
            ilike(customers.billingState, pattern),
          ),
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const [countRow] = await executor
        .select({ total: sql<number>`count(*)::int` })
        .from(customers)
        .where(whereClause);

      const total = countRow?.total ?? 0;

      const items = await executor
        .select()
        .from(customers)
        .where(whereClause)
        .orderBy(...resolveSortOrder(filters.sortBy, filters.sortOrder))
        .limit(filters.limit)
        .offset(offset);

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

    async findById(customerId: string, tx?: DbExecutor): Promise<CustomerRecord | null> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select()
        .from(customers)
        .where(eq(customers.id, customerId))
        .limit(1);
      return row ?? null;
    },

    async findByIdForUpdate(customerId: string, tx: DbExecutor): Promise<CustomerRecord | null> {
      const [row] = await tx
        .select()
        .from(customers)
        .where(eq(customers.id, customerId))
        .for('update')
        .limit(1);
      return row ?? null;
    },

    async findByCode(customerCode: string, tx?: DbExecutor): Promise<CustomerRecord | null> {
      const executor = tx ?? getExecutor();
      const normalized = customerCode.trim().toLowerCase();
      if (!normalized) return null;
      const [row] = await executor
        .select()
        .from(customers)
        .where(sql`lower(${customers.customerCode}) = ${normalized}`)
        .limit(1);
      return row ?? null;
    },

    async create(
      input: CreateCustomerInput,
      actorUserId: string,
      tx: DbExecutor,
    ): Promise<CustomerRecord> {
      try {
        const [inserted] = await tx
          .insert(customers)
          .values({
            customerCode: input.customerCode,
            name: input.name,
            legalName: input.legalName ?? null,
            customerType: input.customerType ?? 'PROSPECT',
            gstin: input.gstin ?? null,
            taxRegistrationNumber: input.taxRegistrationNumber ?? null,
            pan: input.pan ?? null,
            billingAddress: input.billingAddress ?? null,
            billingCity: input.billingCity ?? null,
            billingState: input.billingState ?? null,
            billingCountry: input.billingCountry ?? 'India',
            billingPostalCode: input.billingPostalCode ?? null,
            shippingAddress: input.shippingAddress ?? null,
            shippingCity: input.shippingCity ?? null,
            shippingState: input.shippingState ?? null,
            shippingCountry: input.shippingCountry ?? null,
            shippingPostalCode: input.shippingPostalCode ?? null,
            currency: input.currency ?? 'INR',
            paymentTerms: input.paymentTerms ?? null,
            creditDays: input.creditDays ?? null,
            isActive: input.isActive ?? true,
            createdBy: actorUserId,
            updatedBy: actorUserId,
          })
          .returning();
        return inserted;
      } catch (err) {
        translateUniqueConstraintError(err, input.customerCode);
      }
    },

    async update(
      customerId: string,
      input: UpdateCustomerInput,
      actorUserId: string,
      tx: DbExecutor,
    ): Promise<CustomerRecord | null> {
      const updates: Record<string, unknown> = {
        updatedBy: actorUserId,
        updatedAt: new Date(),
      };

      if (input.customerCode !== undefined) updates.customerCode = input.customerCode;
      if (input.name !== undefined) updates.name = input.name;
      if (input.legalName !== undefined) updates.legalName = input.legalName;
      if (input.customerType !== undefined) updates.customerType = input.customerType;
      if (input.gstin !== undefined) updates.gstin = input.gstin;
      if (input.taxRegistrationNumber !== undefined) {
        updates.taxRegistrationNumber = input.taxRegistrationNumber;
      }
      if (input.pan !== undefined) updates.pan = input.pan;
      if (input.billingAddress !== undefined) updates.billingAddress = input.billingAddress;
      if (input.billingCity !== undefined) updates.billingCity = input.billingCity;
      if (input.billingState !== undefined) updates.billingState = input.billingState;
      if (input.billingCountry !== undefined) updates.billingCountry = input.billingCountry;
      if (input.billingPostalCode !== undefined) updates.billingPostalCode = input.billingPostalCode;
      if (input.shippingAddress !== undefined) updates.shippingAddress = input.shippingAddress;
      if (input.shippingCity !== undefined) updates.shippingCity = input.shippingCity;
      if (input.shippingState !== undefined) updates.shippingState = input.shippingState;
      if (input.shippingCountry !== undefined) updates.shippingCountry = input.shippingCountry;
      if (input.shippingPostalCode !== undefined) updates.shippingPostalCode = input.shippingPostalCode;
      if (input.currency !== undefined) updates.currency = input.currency;
      if (input.paymentTerms !== undefined) updates.paymentTerms = input.paymentTerms;
      if (input.creditDays !== undefined) updates.creditDays = input.creditDays;
      if (input.isActive !== undefined) updates.isActive = input.isActive;

      try {
        const [updated] = await tx
          .update(customers)
          .set(updates)
          .where(eq(customers.id, customerId))
          .returning();
        return updated ?? null;
      } catch (err) {
        translateUniqueConstraintError(err, input.customerCode);
      }
    },

    async listContactsByCustomer(
      customerId: string,
      filters: CustomerContactListFilters = {},
      tx?: DbExecutor,
    ): Promise<CustomerContactRecord[]> {
      const executor = tx ?? getExecutor();
      const conditions = [eq(customerContacts.customerId, customerId)];

      if (filters.isActive !== undefined) {
        conditions.push(eq(customerContacts.isActive, filters.isActive));
      }
      if (filters.search) {
        const pattern = `%${escapeIlikePattern(filters.search)}%`;
        const searchCondition = or(
          ilike(customerContacts.name, pattern),
          ilike(customerContacts.designation, pattern),
          ilike(customerContacts.email, pattern),
          ilike(customerContacts.phone, pattern),
        );
        if (searchCondition) {
          conditions.push(searchCondition);
        }
      }

      return executor
        .select()
        .from(customerContacts)
        .where(and(...conditions))
        .orderBy(
          desc(customerContacts.isPrimary),
          desc(customerContacts.isActive),
          asc(customerContacts.name),
          asc(customerContacts.id),
        );
    },

    async findContactByIdAndCustomer(
      customerId: string,
      contactId: string,
      tx?: DbExecutor,
    ): Promise<CustomerContactRecord | null> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select()
        .from(customerContacts)
        .where(
          and(eq(customerContacts.id, contactId), eq(customerContacts.customerId, customerId)),
        )
        .limit(1);
      return row ?? null;
    },

    async findPrimaryActiveContact(
      customerId: string,
      tx?: DbExecutor,
    ): Promise<CustomerContactRecord | null> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select()
        .from(customerContacts)
        .where(
          and(
            eq(customerContacts.customerId, customerId),
            eq(customerContacts.isPrimary, true),
            eq(customerContacts.isActive, true),
          ),
        )
        .limit(1);
      return row ?? null;
    },

    async clearActivePrimaryContacts(
      customerId: string,
      excludeContactId: string | null,
      actorUserId: string,
      tx: DbExecutor,
    ): Promise<CustomerContactRecord[]> {
      const baseWhere = and(
        eq(customerContacts.customerId, customerId),
        eq(customerContacts.isPrimary, true),
        eq(customerContacts.isActive, true),
      );
      const whereClause = excludeContactId
        ? and(baseWhere, ne(customerContacts.id, excludeContactId))
        : baseWhere;

      return tx
        .update(customerContacts)
        .set({
          isPrimary: false,
          updatedBy: actorUserId,
          updatedAt: new Date(),
        })
        .where(whereClause)
        .returning();
    },

    async createContact(
      customerId: string,
      input: CreateCustomerContactInput,
      actorUserId: string,
      tx: DbExecutor,
    ): Promise<CustomerContactRecord> {
      try {
        const [inserted] = await tx
          .insert(customerContacts)
          .values({
            customerId,
            name: input.name,
            designation: input.designation ?? null,
            email: input.email ?? null,
            phone: input.phone ?? null,
            isPrimary: input.isPrimary ?? false,
            isActive: input.isActive ?? true,
            createdBy: actorUserId,
            updatedBy: actorUserId,
          })
          .returning();
        return inserted;
      } catch (err) {
        translateUniqueConstraintError(err);
      }
    },

    async updateContact(
      customerId: string,
      contactId: string,
      input: UpdateCustomerContactInput,
      actorUserId: string,
      tx: DbExecutor,
    ): Promise<CustomerContactRecord | null> {
      const updates: Record<string, unknown> = {
        updatedBy: actorUserId,
        updatedAt: new Date(),
      };

      if (input.name !== undefined) updates.name = input.name;
      if (input.designation !== undefined) updates.designation = input.designation;
      if (input.email !== undefined) updates.email = input.email;
      if (input.phone !== undefined) updates.phone = input.phone;
      if (input.isPrimary !== undefined) updates.isPrimary = input.isPrimary;
      if (input.isActive !== undefined) updates.isActive = input.isActive;

      try {
        const [updated] = await tx
          .update(customerContacts)
          .set(updates)
          .where(
            and(eq(customerContacts.id, contactId), eq(customerContacts.customerId, customerId)),
          )
          .returning();
        return updated ?? null;
      } catch (err) {
        translateUniqueConstraintError(err);
      }
    },
  };
}

export const customerRepository = createCustomerRepository();
