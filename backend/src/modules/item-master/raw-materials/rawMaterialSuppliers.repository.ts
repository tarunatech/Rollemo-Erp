import { and, asc, desc, eq, ilike, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../../database/index.js';
import {
  rawMaterialSizes,
  rawMaterialSuppliers,
  vendors,
} from '../../../database/schema/index.js';
import type { PaginationMeta } from '../../../types/api.types.js';
import { escapeLikePattern } from '../itemMaster.utils.js';

export type SupplierMatchStatus = 'VERIFIED' | 'NEEDS_REVIEW';
export type SupplierScopeFilter = 'ALL' | 'MATERIAL_ONLY' | 'SIZE_SPECIFIC';

export interface RawMaterialSupplierListFilters {
  page: number;
  limit: number;
  search?: string;
  vendorId?: string;
  sizeId?: string;
  scope: SupplierScopeFilter;
  matchStatus?: SupplierMatchStatus;
  isActive?: boolean;
  sortBy: 'createdAt' | 'matchStatus';
  sortOrder: 'asc' | 'desc';
}

export interface RawMaterialSupplierRecord {
  id: string;
  rawMaterialId: string;
  rawMaterialSizeId: string | null;
  vendorId: string | null;
  rawSupplierText: string | null;
  matchStatus: SupplierMatchStatus;
  isActive: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RawMaterialSupplierVendorProjection {
  id: string;
  vendorCode: string;
  displayName: string;
  legalName: string;
  gstin: string | null;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface RawMaterialSupplierListItem {
  id: string;
  rawMaterialId: string;
  rawMaterialSizeId: string | null;
  sizeLabel: string | null;
  matchStatus: SupplierMatchStatus;
  rawSupplierText: string | null;
  isActive: boolean;
  vendor: RawMaterialSupplierVendorProjection | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateRawMaterialSupplierRecordInput {
  rawMaterialId: string;
  rawMaterialSizeId: string | null;
  vendorId: string | null;
  rawSupplierText: string | null;
  matchStatus: SupplierMatchStatus;
  createdBy: string;
  updatedBy: string;
}

export interface UpdateRawMaterialSupplierRecordInput {
  rawMaterialSizeId?: string | null;
  vendorId?: string | null;
  rawSupplierText?: string | null;
  matchStatus?: SupplierMatchStatus;
  isActive?: boolean;
  updatedBy: string;
}

export interface RawMaterialSuppliersRepositoryContract {
  listByMaterialId(
    rawMaterialId: string,
    filters: RawMaterialSupplierListFilters,
    db?: DbExecutor,
  ): Promise<{ items: RawMaterialSupplierListItem[]; meta: PaginationMeta }>;
  findByIdAndMaterialId(
    supplierId: string,
    rawMaterialId: string,
    db?: DbExecutor,
  ): Promise<RawMaterialSupplierRecord | null>;
  findVendorSummaryById(
    vendorId: string,
    db?: DbExecutor,
  ): Promise<RawMaterialSupplierVendorProjection | null>;
  findActiveDuplicate(
    params: {
      rawMaterialId: string;
      rawMaterialSizeId: string | null;
      vendorId: string | null;
      rawSupplierText: string | null;
      excludeId?: string;
    },
    db?: DbExecutor,
  ): Promise<RawMaterialSupplierRecord | null>;
  create(
    input: CreateRawMaterialSupplierRecordInput,
    db?: DbExecutor,
  ): Promise<RawMaterialSupplierRecord>;
  update(
    supplierId: string,
    rawMaterialId: string,
    input: UpdateRawMaterialSupplierRecordInput,
    db?: DbExecutor,
  ): Promise<RawMaterialSupplierRecord | null>;
}

export function createRawMaterialSuppliersRepository(): RawMaterialSuppliersRepositoryContract {
  return {
    async listByMaterialId(rawMaterialId, filters, db = getDb()) {
      const conditions = [eq(rawMaterialSuppliers.rawMaterialId, rawMaterialId)];

      if (filters.isActive !== undefined) {
        conditions.push(eq(rawMaterialSuppliers.isActive, filters.isActive));
      }
      if (filters.vendorId) {
        conditions.push(eq(rawMaterialSuppliers.vendorId, filters.vendorId));
      }
      if (filters.sizeId) {
        conditions.push(eq(rawMaterialSuppliers.rawMaterialSizeId, filters.sizeId));
      } else if (filters.scope === 'MATERIAL_ONLY') {
        conditions.push(isNull(rawMaterialSuppliers.rawMaterialSizeId));
      } else if (filters.scope === 'SIZE_SPECIFIC') {
        conditions.push(isNotNull(rawMaterialSuppliers.rawMaterialSizeId));
      }
      if (filters.matchStatus) {
        conditions.push(eq(rawMaterialSuppliers.matchStatus, filters.matchStatus));
      }
      if (filters.search) {
        const pattern = `%${escapeLikePattern(filters.search)}%`;
        const searchCond = or(
          ilike(rawMaterialSuppliers.rawSupplierText, pattern),
          ilike(vendors.displayName, pattern),
          ilike(vendors.legalName, pattern),
          ilike(vendors.vendorCode, pattern),
        );
        if (searchCond) {
          conditions.push(searchCond);
        }
      }

      const whereClause = and(...conditions);
      const offset = (filters.page - 1) * filters.limit;

      const sortColumn =
        filters.sortBy === 'matchStatus'
          ? rawMaterialSuppliers.matchStatus
          : rawMaterialSuppliers.createdAt;
      const orderExpr = filters.sortOrder === 'asc' ? asc(sortColumn) : desc(sortColumn);

      const [rows, countRows] = await Promise.all([
        db
          .select({
            id: rawMaterialSuppliers.id,
            rawMaterialId: rawMaterialSuppliers.rawMaterialId,
            rawMaterialSizeId: rawMaterialSuppliers.rawMaterialSizeId,
            sizeLabel: rawMaterialSizes.sizeLabel,
            matchStatus: rawMaterialSuppliers.matchStatus,
            rawSupplierText: rawMaterialSuppliers.rawSupplierText,
            isActive: rawMaterialSuppliers.isActive,
            vendorId: vendors.id,
            vendorCode: vendors.vendorCode,
            vendorDisplayName: vendors.displayName,
            vendorLegalName: vendors.legalName,
            vendorGstin: vendors.gstin,
            vendorStatus: vendors.status,
            createdAt: rawMaterialSuppliers.createdAt,
            updatedAt: rawMaterialSuppliers.updatedAt,
          })
          .from(rawMaterialSuppliers)
          .leftJoin(vendors, eq(vendors.id, rawMaterialSuppliers.vendorId))
          .leftJoin(
            rawMaterialSizes,
            eq(rawMaterialSizes.id, rawMaterialSuppliers.rawMaterialSizeId),
          )
          .where(whereClause)
          .orderBy(orderExpr, asc(rawMaterialSuppliers.id))
          .limit(filters.limit)
          .offset(offset),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(rawMaterialSuppliers)
          .leftJoin(vendors, eq(vendors.id, rawMaterialSuppliers.vendorId))
          .where(whereClause),
      ]);

      const items: RawMaterialSupplierListItem[] = rows.map((row) => ({
        id: row.id,
        rawMaterialId: row.rawMaterialId,
        rawMaterialSizeId: row.rawMaterialSizeId,
        sizeLabel: row.sizeLabel ?? null,
        matchStatus: row.matchStatus,
        rawSupplierText: row.rawSupplierText,
        isActive: row.isActive,
        vendor: row.vendorId
          ? {
              id: row.vendorId,
              vendorCode: row.vendorCode!,
              displayName: row.vendorDisplayName!,
              legalName: row.vendorLegalName!,
              gstin: row.vendorGstin ?? null,
              status: row.vendorStatus!,
            }
          : null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      }));

      const total = countRows[0]?.count ?? 0;
      const totalPages = Math.max(1, Math.ceil(total / filters.limit));

      return {
        items,
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages,
        },
      };
    },

    async findByIdAndMaterialId(supplierId, rawMaterialId, db = getDb()) {
      const [row] = await db
        .select()
        .from(rawMaterialSuppliers)
        .where(
          and(
            eq(rawMaterialSuppliers.id, supplierId),
            eq(rawMaterialSuppliers.rawMaterialId, rawMaterialId),
          ),
        )
        .limit(1);
      return row ?? null;
    },

    async findVendorSummaryById(vendorId, db = getDb()) {
      const [row] = await db
        .select({
          id: vendors.id,
          vendorCode: vendors.vendorCode,
          displayName: vendors.displayName,
          legalName: vendors.legalName,
          gstin: vendors.gstin,
          status: vendors.status,
        })
        .from(vendors)
        .where(eq(vendors.id, vendorId))
        .limit(1);
      return row ?? null;
    },

    async findActiveDuplicate(params, db = getDb()) {
      const conditions = [
        eq(rawMaterialSuppliers.rawMaterialId, params.rawMaterialId),
        eq(rawMaterialSuppliers.isActive, true),
        params.rawMaterialSizeId
          ? eq(rawMaterialSuppliers.rawMaterialSizeId, params.rawMaterialSizeId)
          : isNull(rawMaterialSuppliers.rawMaterialSizeId),
      ];

      if (params.excludeId) {
        conditions.push(ne(rawMaterialSuppliers.id, params.excludeId));
      }

      if (params.vendorId) {
        conditions.push(eq(rawMaterialSuppliers.vendorId, params.vendorId));
      } else if (params.rawSupplierText) {
        conditions.push(isNull(rawMaterialSuppliers.vendorId));
        conditions.push(
          sql`lower(btrim(${rawMaterialSuppliers.rawSupplierText})) = lower(btrim(${params.rawSupplierText}))`,
        );
      } else {
        return null;
      }

      const [row] = await db
        .select()
        .from(rawMaterialSuppliers)
        .where(and(...conditions))
        .limit(1);
      return row ?? null;
    },

    async create(input, db = getDb()) {
      const [created] = await db
        .insert(rawMaterialSuppliers)
        .values({
          rawMaterialId: input.rawMaterialId,
          rawMaterialSizeId: input.rawMaterialSizeId,
          vendorId: input.vendorId,
          rawSupplierText: input.rawSupplierText,
          matchStatus: input.matchStatus,
          createdBy: input.createdBy,
          updatedBy: input.updatedBy,
        })
        .returning();
      return created!;
    },

    async update(supplierId, rawMaterialId, input, db = getDb()) {
      const updatePayload: Record<string, unknown> = {
        updatedBy: input.updatedBy,
        updatedAt: new Date(),
      };

      if (input.rawMaterialSizeId !== undefined) {
        updatePayload.rawMaterialSizeId = input.rawMaterialSizeId;
      }
      if (input.vendorId !== undefined) {
        updatePayload.vendorId = input.vendorId;
      }
      if (input.rawSupplierText !== undefined) {
        updatePayload.rawSupplierText = input.rawSupplierText;
      }
      if (input.matchStatus !== undefined) {
        updatePayload.matchStatus = input.matchStatus;
      }
      if (input.isActive !== undefined) {
        updatePayload.isActive = input.isActive;
      }

      const [updated] = await db
        .update(rawMaterialSuppliers)
        .set(updatePayload)
        .where(
          and(
            eq(rawMaterialSuppliers.id, supplierId),
            eq(rawMaterialSuppliers.rawMaterialId, rawMaterialId),
          ),
        )
        .returning();
      return updated ?? null;
    },
  };
}

export const rawMaterialSuppliersRepository = createRawMaterialSuppliersRepository();
