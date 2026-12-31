import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import {
  goodsReceiptNotes,
  organizations,
  purchaseOrders,
  vendorAddresses,
  vendorBankAccounts,
  vendorCategories,
  vendorContacts,
  vendors,
} from '../../database/schema/index.js';
import type { PaginationMeta } from '../../types/api.types.js';

export type VendorStatus = 'ACTIVE' | 'INACTIVE';
export type VendorType =
  | 'MANUFACTURER'
  | 'DISTRIBUTOR'
  | 'SERVICE_PROVIDER'
  | 'JOB_WORK'
  | 'TRADER'
  | 'OTHER';
export type VendorAddressType = 'REGISTERED' | 'BILLING' | 'OFFICE' | 'OTHER';
export type MsmeCategory = 'MICRO' | 'SMALL' | 'MEDIUM';
export type PaymentMethod = 'NEFT' | 'RTGS' | 'IMPS' | 'CHEQUE' | 'UPI' | 'WIRE' | 'OTHER';

export interface VendorListFilters {
  page: number;
  limit: number;
  search?: string;
  categoryId?: string;
  status?: VendorStatus;
  city?: string;
  state?: string;
  gstin?: string;
  vendorCode?: string;
  sortBy: 'displayName' | 'vendorCode' | 'createdAt' | 'status';
  sortOrder: 'asc' | 'desc';
}

export interface VendorListItem {
  id: string;
  vendorCode: string;
  legalName: string;
  displayName: string;
  categoryId: string;
  categoryName: string;
  vendorType: VendorType;
  gstin: string | null;
  status: VendorStatus;
  primaryContactName: string | null;
  primaryContactPhone: string | null;
  primaryCity: string | null;
  primaryState: string | null;
  createdAt: Date;
}

export interface VendorCategoryRecord {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface VendorContactRecord {
  id: string;
  vendorId: string;
  name: string;
  designation: string | null;
  department: string | null;
  email: string | null;
  mobile: string | null;
  alternatePhone: string | null;
  isPrimary: boolean;
  remarks: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface VendorAddressRecord {
  id: string;
  vendorId: string;
  addressType: VendorAddressType;
  addressLine1: string;
  addressLine2: string | null;
  country: string;
  state: string;
  city: string;
  district: string | null;
  pinCode: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface VendorBankAccountRecord {
  id: string;
  vendorId: string;
  bankName: string;
  branchName: string | null;
  accountHolderName: string;
  accountNumber: string;
  ifscCode: string;
  isPrimary: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface VendorRecord {
  id: string;
  vendorCode: string;
  legalName: string;
  displayName: string;
  categoryId: string;
  vendorType: VendorType;
  description: string | null;
  website: string | null;
  registrationDate: Date | null;
  status: VendorStatus;
  statusReason: string | null;
  remarks: string | null;
  gstin: string | null;
  pan: string | null;
  cin: string | null;
  msmeNumber: string | null;
  msmeCategory: MsmeCategory | null;
  otherRegistrations: string | null;
  defaultCurrency: string;
  paymentTerms: string | null;
  creditPeriodDays: number;
  preferredPaymentMethod: PaymentMethod | null;
  taxInfo: string | null;
  tdsApplicable: boolean;
  commercialRemarks: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface VendorProcurementSummary {
  totalPurchaseOrders: number | null;
  activePurchaseOrders: number | null;
  totalGrns: number | null;
  recentPurchaseOrders: Array<{
    id: string;
    poNumber: string;
    status: string;
    orderDate: string;
    grandTotalAmount: string;
    currencyCode: string;
  }>;
}

export interface VendorProcurementSummaryOptions {
  organizationId: string;
  canReadPo: boolean;
  canReadGrn: boolean;
}

export interface VendorRepositoryContract {
  listCategories(tx?: DbExecutor): Promise<VendorCategoryRecord[]>;
  findCategoryById(id: string, tx?: DbExecutor): Promise<VendorCategoryRecord | null>;
  findCategoryByCode(code: string, tx?: DbExecutor): Promise<VendorCategoryRecord | null>;
  createCategory(
    input: { code: string; name: string; description?: string | null; isSystem?: boolean },
    tx: DbExecutor,
  ): Promise<VendorCategoryRecord>;
  updateCategory(
    id: string,
    input: { name?: string; description?: string | null; isActive?: boolean },
    tx: DbExecutor,
  ): Promise<VendorCategoryRecord | null>;

  listVendors(
    filters: VendorListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: VendorListItem[]; meta: PaginationMeta }>;
  findVendorById(id: string, tx?: DbExecutor): Promise<VendorRecord | null>;
  findVendorByGstin(gstin: string, tx?: DbExecutor): Promise<VendorRecord | null>;
  findVendorByPan(pan: string, tx?: DbExecutor): Promise<VendorRecord | null>;
  createVendor(
    input: Omit<VendorRecord, 'id' | 'createdAt' | 'updatedAt'>,
    tx: DbExecutor,
  ): Promise<VendorRecord>;
  updateVendor(
    id: string,
    input: Partial<Omit<VendorRecord, 'id' | 'vendorCode' | 'createdBy' | 'createdAt' | 'updatedAt'>>,
    tx: DbExecutor,
  ): Promise<VendorRecord | null>;

  listContacts(vendorId: string, tx?: DbExecutor): Promise<VendorContactRecord[]>;
  findContactById(contactId: string, vendorId: string, tx?: DbExecutor): Promise<VendorContactRecord | null>;
  clearPrimaryContact(vendorId: string, tx: DbExecutor): Promise<void>;
  createContact(
    input: Omit<VendorContactRecord, 'id' | 'createdAt' | 'updatedAt'>,
    tx: DbExecutor,
  ): Promise<VendorContactRecord>;
  updateContact(
    contactId: string,
    vendorId: string,
    input: Partial<Omit<VendorContactRecord, 'id' | 'vendorId' | 'createdAt' | 'updatedAt'>>,
    tx: DbExecutor,
  ): Promise<VendorContactRecord | null>;
  deleteContact(contactId: string, vendorId: string, tx: DbExecutor): Promise<boolean>;

  listAddresses(vendorId: string, tx?: DbExecutor): Promise<VendorAddressRecord[]>;
  findAddressById(addressId: string, vendorId: string, tx?: DbExecutor): Promise<VendorAddressRecord | null>;
  clearDefaultAddressForType(
    vendorId: string,
    addressType: VendorAddressType,
    tx: DbExecutor,
  ): Promise<void>;
  createAddress(
    input: Omit<VendorAddressRecord, 'id' | 'createdAt' | 'updatedAt'>,
    tx: DbExecutor,
  ): Promise<VendorAddressRecord>;
  updateAddress(
    addressId: string,
    vendorId: string,
    input: Partial<Omit<VendorAddressRecord, 'id' | 'vendorId' | 'createdAt' | 'updatedAt'>>,
    tx: DbExecutor,
  ): Promise<VendorAddressRecord | null>;
  deleteAddress(addressId: string, vendorId: string, tx: DbExecutor): Promise<boolean>;

  listBankAccounts(vendorId: string, tx?: DbExecutor): Promise<VendorBankAccountRecord[]>;
  findBankAccountById(
    bankAccountId: string,
    vendorId: string,
    tx?: DbExecutor,
  ): Promise<VendorBankAccountRecord | null>;
  clearPrimaryBankAccount(vendorId: string, tx: DbExecutor): Promise<void>;
  createBankAccount(
    input: Omit<VendorBankAccountRecord, 'id' | 'createdAt' | 'updatedAt'>,
    tx: DbExecutor,
  ): Promise<VendorBankAccountRecord>;
  updateBankAccount(
    bankAccountId: string,
    vendorId: string,
    input: Partial<Omit<VendorBankAccountRecord, 'id' | 'vendorId' | 'createdAt' | 'updatedAt'>>,
    tx: DbExecutor,
  ): Promise<VendorBankAccountRecord | null>;
  deleteBankAccount(bankAccountId: string, vendorId: string, tx: DbExecutor): Promise<boolean>;
  acquireVendorLock?(vendorId: string, tx: DbExecutor): Promise<void>;
  resolveOrganizationScope?(preferredOrgId?: string | null, tx?: DbExecutor): Promise<string | null>;
  getProcurementSummary?(
    vendorId: string,
    options: VendorProcurementSummaryOptions,
    tx?: DbExecutor,
  ): Promise<VendorProcurementSummary>;
}

export function createVendorRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): VendorRepositoryContract {
  return {
    async listCategories(tx?: DbExecutor): Promise<VendorCategoryRecord[]> {
      const executor = tx ?? getExecutor();
      return executor.select().from(vendorCategories).orderBy(asc(vendorCategories.name));
    },

    async findCategoryById(id: string, tx?: DbExecutor): Promise<VendorCategoryRecord | null> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select()
        .from(vendorCategories)
        .where(eq(vendorCategories.id, id))
        .limit(1);
      return row ?? null;
    },

    async findCategoryByCode(code: string, tx?: DbExecutor): Promise<VendorCategoryRecord | null> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select()
        .from(vendorCategories)
        .where(eq(vendorCategories.code, code.trim().toUpperCase()))
        .limit(1);
      return row ?? null;
    },

    async createCategory(input, tx: DbExecutor): Promise<VendorCategoryRecord> {
      const [row] = await tx
        .insert(vendorCategories)
        .values({
          code: input.code.trim().toUpperCase(),
          name: input.name.trim(),
          description: input.description ?? null,
          isSystem: input.isSystem ?? false,
          isActive: true,
        })
        .returning();
      return row;
    },

    async updateCategory(id, input, tx: DbExecutor): Promise<VendorCategoryRecord | null> {
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (input.name !== undefined) updates.name = input.name.trim();
      if (input.description !== undefined) updates.description = input.description;
      if (input.isActive !== undefined) updates.isActive = input.isActive;

      const [row] = await tx
        .update(vendorCategories)
        .set(updates)
        .where(eq(vendorCategories.id, id))
        .returning();
      return row ?? null;
    },

    async listVendors(
      filters: VendorListFilters,
      tx?: DbExecutor,
    ): Promise<{ items: VendorListItem[]; meta: PaginationMeta }> {
      const executor = tx ?? getExecutor();
      const conditions = [];

      if (filters.categoryId) {
        conditions.push(eq(vendors.categoryId, filters.categoryId));
      }
      if (filters.status) {
        conditions.push(eq(vendors.status, filters.status));
      }
      if (filters.gstin) {
        conditions.push(ilike(vendors.gstin, `%${filters.gstin}%`));
      }
      if (filters.vendorCode) {
        conditions.push(ilike(vendors.vendorCode, `%${filters.vendorCode}%`));
      }
      if (filters.city || filters.state) {
        const addrConditions = [];
        if (filters.city) addrConditions.push(ilike(vendorAddresses.city, `%${filters.city}%`));
        if (filters.state) addrConditions.push(ilike(vendorAddresses.state, `%${filters.state}%`));
        const matchingVendorIds = executor
          .select({ vendorId: vendorAddresses.vendorId })
          .from(vendorAddresses)
          .where(and(...addrConditions));
        conditions.push(inArray(vendors.id, matchingVendorIds));
      }
      if (filters.search) {
        const pattern = `%${filters.search}%`;
        conditions.push(
          or(
            ilike(vendors.vendorCode, pattern),
            ilike(vendors.legalName, pattern),
            ilike(vendors.displayName, pattern),
            ilike(vendors.gstin, pattern),
          ),
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const [countRow] = await executor
        .select({ total: sql<number>`count(*)::int` })
        .from(vendors)
        .where(whereClause);
      const total = countRow?.total ?? 0;

      const sortColumn =
        filters.sortBy === 'displayName'
          ? vendors.displayName
          : filters.sortBy === 'vendorCode'
            ? vendors.vendorCode
            : filters.sortBy === 'status'
              ? vendors.status
              : vendors.createdAt;
      const orderExpr = filters.sortOrder === 'asc' ? asc(sortColumn) : desc(sortColumn);

      const vendorRows = await executor
        .select({
          id: vendors.id,
          vendorCode: vendors.vendorCode,
          legalName: vendors.legalName,
          displayName: vendors.displayName,
          categoryId: vendors.categoryId,
          categoryName: vendorCategories.name,
          vendorType: vendors.vendorType,
          gstin: vendors.gstin,
          status: vendors.status,
          createdAt: vendors.createdAt,
        })
        .from(vendors)
        .innerJoin(vendorCategories, eq(vendorCategories.id, vendors.categoryId))
        .where(whereClause)
        .orderBy(orderExpr)
        .limit(filters.limit)
        .offset(offset);

      const vendorIds = vendorRows.map((v) => v.id);
      const contactByVendor = new Map<string, { name: string; phone: string | null }>();
      const addressByVendor = new Map<string, { city: string; state: string }>();

      if (vendorIds.length > 0) {
        const contactRows = await executor
          .select({
            vendorId: vendorContacts.vendorId,
            name: vendorContacts.name,
            mobile: vendorContacts.mobile,
            alternatePhone: vendorContacts.alternatePhone,
            isPrimary: vendorContacts.isPrimary,
          })
          .from(vendorContacts)
          .where(inArray(vendorContacts.vendorId, vendorIds))
          .orderBy(desc(vendorContacts.isPrimary), asc(vendorContacts.createdAt));

        for (const c of contactRows) {
          if (!contactByVendor.has(c.vendorId)) {
            contactByVendor.set(c.vendorId, {
              name: c.name,
              phone: c.mobile ?? c.alternatePhone ?? null,
            });
          }
        }

        const addrRows = await executor
          .select({
            vendorId: vendorAddresses.vendorId,
            city: vendorAddresses.city,
            state: vendorAddresses.state,
            isDefault: vendorAddresses.isDefault,
          })
          .from(vendorAddresses)
          .where(inArray(vendorAddresses.vendorId, vendorIds))
          .orderBy(desc(vendorAddresses.isDefault), asc(vendorAddresses.createdAt));

        for (const a of addrRows) {
          if (!addressByVendor.has(a.vendorId)) {
            addressByVendor.set(a.vendorId, { city: a.city, state: a.state });
          }
        }
      }

      const items: VendorListItem[] = vendorRows.map((v) => {
        const c = contactByVendor.get(v.id);
        const a = addressByVendor.get(v.id);
        return {
          ...v,
          primaryContactName: c?.name ?? null,
          primaryContactPhone: c?.phone ?? null,
          primaryCity: a?.city ?? null,
          primaryState: a?.state ?? null,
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

    async findVendorById(id: string, tx?: DbExecutor): Promise<VendorRecord | null> {
      const executor = tx ?? getExecutor();
      const [row] = await executor.select().from(vendors).where(eq(vendors.id, id)).limit(1);
      return row ?? null;
    },

    async findVendorByGstin(gstin: string, tx?: DbExecutor): Promise<VendorRecord | null> {
      const executor = tx ?? getExecutor();
      const normalized = gstin.trim().toLowerCase();
      const [row] = await executor
        .select()
        .from(vendors)
        .where(sql`lower(${vendors.gstin}) = ${normalized}`)
        .limit(1);
      return row ?? null;
    },

    async findVendorByPan(pan: string, tx?: DbExecutor): Promise<VendorRecord | null> {
      const executor = tx ?? getExecutor();
      const normalized = pan.trim().toLowerCase();
      const [row] = await executor
        .select()
        .from(vendors)
        .where(sql`lower(${vendors.pan}) = ${normalized}`)
        .limit(1);
      return row ?? null;
    },

    async createVendor(input, tx: DbExecutor): Promise<VendorRecord> {
      const [row] = await tx.insert(vendors).values(input).returning();
      return row;
    },

    async updateVendor(id, input, tx: DbExecutor): Promise<VendorRecord | null> {
      const [row] = await tx
        .update(vendors)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(vendors.id, id))
        .returning();
      return row ?? null;
    },

    async listContacts(vendorId: string, tx?: DbExecutor): Promise<VendorContactRecord[]> {
      const executor = tx ?? getExecutor();
      return executor
        .select()
        .from(vendorContacts)
        .where(eq(vendorContacts.vendorId, vendorId))
        .orderBy(desc(vendorContacts.isPrimary), asc(vendorContacts.createdAt));
    },

    async findContactById(contactId: string, vendorId: string, tx?: DbExecutor) {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select()
        .from(vendorContacts)
        .where(and(eq(vendorContacts.id, contactId), eq(vendorContacts.vendorId, vendorId)))
        .limit(1);
      return row ?? null;
    },

    async clearPrimaryContact(vendorId: string, tx: DbExecutor): Promise<void> {
      await tx
        .update(vendorContacts)
        .set({ isPrimary: false, updatedAt: new Date() })
        .where(and(eq(vendorContacts.vendorId, vendorId), eq(vendorContacts.isPrimary, true)));
    },

    async createContact(input, tx: DbExecutor): Promise<VendorContactRecord> {
      const [row] = await tx.insert(vendorContacts).values(input).returning();
      return row;
    },

    async updateContact(contactId, vendorId, input, tx: DbExecutor) {
      const [row] = await tx
        .update(vendorContacts)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(vendorContacts.id, contactId), eq(vendorContacts.vendorId, vendorId)))
        .returning();
      return row ?? null;
    },

    async deleteContact(contactId: string, vendorId: string, tx: DbExecutor): Promise<boolean> {
      const deleted = await tx
        .delete(vendorContacts)
        .where(and(eq(vendorContacts.id, contactId), eq(vendorContacts.vendorId, vendorId)))
        .returning({ id: vendorContacts.id });
      return deleted.length > 0;
    },

    async listAddresses(vendorId: string, tx?: DbExecutor): Promise<VendorAddressRecord[]> {
      const executor = tx ?? getExecutor();
      return executor
        .select()
        .from(vendorAddresses)
        .where(eq(vendorAddresses.vendorId, vendorId))
        .orderBy(desc(vendorAddresses.isDefault), asc(vendorAddresses.addressType));
    },

    async findAddressById(addressId: string, vendorId: string, tx?: DbExecutor) {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select()
        .from(vendorAddresses)
        .where(and(eq(vendorAddresses.id, addressId), eq(vendorAddresses.vendorId, vendorId)))
        .limit(1);
      return row ?? null;
    },

    async clearDefaultAddressForType(
      vendorId: string,
      addressType: VendorAddressType,
      tx: DbExecutor,
    ): Promise<void> {
      await tx
        .update(vendorAddresses)
        .set({ isDefault: false, updatedAt: new Date() })
        .where(
          and(
            eq(vendorAddresses.vendorId, vendorId),
            eq(vendorAddresses.addressType, addressType),
            eq(vendorAddresses.isDefault, true),
          ),
        );
    },

    async createAddress(input, tx: DbExecutor): Promise<VendorAddressRecord> {
      const [row] = await tx.insert(vendorAddresses).values(input).returning();
      return row;
    },

    async updateAddress(addressId, vendorId, input, tx: DbExecutor) {
      const [row] = await tx
        .update(vendorAddresses)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(vendorAddresses.id, addressId), eq(vendorAddresses.vendorId, vendorId)))
        .returning();
      return row ?? null;
    },

    async deleteAddress(addressId: string, vendorId: string, tx: DbExecutor): Promise<boolean> {
      const deleted = await tx
        .delete(vendorAddresses)
        .where(and(eq(vendorAddresses.id, addressId), eq(vendorAddresses.vendorId, vendorId)))
        .returning({ id: vendorAddresses.id });
      return deleted.length > 0;
    },

    async listBankAccounts(vendorId: string, tx?: DbExecutor): Promise<VendorBankAccountRecord[]> {
      const executor = tx ?? getExecutor();
      return executor
        .select()
        .from(vendorBankAccounts)
        .where(eq(vendorBankAccounts.vendorId, vendorId))
        .orderBy(desc(vendorBankAccounts.isPrimary), asc(vendorBankAccounts.createdAt));
    },

    async findBankAccountById(bankAccountId: string, vendorId: string, tx?: DbExecutor) {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select()
        .from(vendorBankAccounts)
        .where(
          and(eq(vendorBankAccounts.id, bankAccountId), eq(vendorBankAccounts.vendorId, vendorId)),
        )
        .limit(1);
      return row ?? null;
    },

    async clearPrimaryBankAccount(vendorId: string, tx: DbExecutor): Promise<void> {
      await tx
        .update(vendorBankAccounts)
        .set({ isPrimary: false, updatedAt: new Date() })
        .where(
          and(eq(vendorBankAccounts.vendorId, vendorId), eq(vendorBankAccounts.isPrimary, true)),
        );
    },

    async createBankAccount(input, tx: DbExecutor): Promise<VendorBankAccountRecord> {
      const [row] = await tx.insert(vendorBankAccounts).values(input).returning();
      return row;
    },

    async updateBankAccount(bankAccountId, vendorId, input, tx: DbExecutor) {
      const [row] = await tx
        .update(vendorBankAccounts)
        .set({ ...input, updatedAt: new Date() })
        .where(
          and(eq(vendorBankAccounts.id, bankAccountId), eq(vendorBankAccounts.vendorId, vendorId)),
        )
        .returning();
      return row ?? null;
    },

    async deleteBankAccount(
      bankAccountId: string,
      vendorId: string,
      tx: DbExecutor,
    ): Promise<boolean> {
      const deleted = await tx
        .delete(vendorBankAccounts)
        .where(
          and(eq(vendorBankAccounts.id, bankAccountId), eq(vendorBankAccounts.vendorId, vendorId)),
        )
        .returning({ id: vendorBankAccounts.id });
      return deleted.length > 0;
    },

    async acquireVendorLock(vendorId: string, tx: DbExecutor): Promise<void> {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`vendor:${vendorId}`}))`);
    },

    async resolveOrganizationScope(
      preferredOrgId?: string | null,
      tx?: DbExecutor,
    ): Promise<string | null> {
      const executor = tx ?? getDb();
      if (preferredOrgId) {
        const [org] = await executor
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.id, preferredOrgId))
          .limit(1);
        if (org) return org.id;
      }
      const [first] = await executor
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.isActive, true))
        .limit(1);
      return first?.id ?? null;
    },

    async getProcurementSummary(
      vendorId: string,
      options: VendorProcurementSummaryOptions,
      tx?: DbExecutor,
    ): Promise<VendorProcurementSummary> {
      const executor = tx ?? getDb();
      const [poStats, grnStats, recentPos] = await Promise.all([
        options.canReadPo
          ? executor
              .select({
                total: sql<string>`count(*)::text`,
                active: sql<string>`count(*) FILTER (WHERE ${purchaseOrders.status} NOT IN ('CANCELLED', 'REJECTED', 'CLOSED'))::text`,
              })
              .from(purchaseOrders)
              .where(
                and(
                  eq(purchaseOrders.vendorId, vendorId),
                  eq(purchaseOrders.organizationId, options.organizationId),
                ),
              )
          : Promise.resolve([]),
        options.canReadGrn
          ? executor
              .select({ total: sql<string>`count(*)::text` })
              .from(goodsReceiptNotes)
              .where(
                and(
                  eq(goodsReceiptNotes.vendorId, vendorId),
                  eq(goodsReceiptNotes.organizationId, options.organizationId),
                ),
              )
          : Promise.resolve([]),
        options.canReadPo
          ? executor
              .select({
                id: purchaseOrders.id,
                poNumber: purchaseOrders.poNumber,
                status: purchaseOrders.status,
                orderDate: purchaseOrders.orderDate,
                grandTotalAmount: purchaseOrders.grandTotalAmount,
                currencyCode: purchaseOrders.currencyCode,
              })
              .from(purchaseOrders)
              .where(
                and(
                  eq(purchaseOrders.vendorId, vendorId),
                  eq(purchaseOrders.organizationId, options.organizationId),
                ),
              )
              .orderBy(desc(purchaseOrders.createdAt))
              .limit(10)
          : Promise.resolve([]),
      ]);

      return {
        totalPurchaseOrders: options.canReadPo ? Number(poStats[0]?.total ?? 0) : null,
        activePurchaseOrders: options.canReadPo ? Number(poStats[0]?.active ?? 0) : null,
        totalGrns: options.canReadGrn ? Number(grnStats[0]?.total ?? 0) : null,
        recentPurchaseOrders: recentPos,
      };
    },
  };
}

export const vendorRepository = createVendorRepository();
