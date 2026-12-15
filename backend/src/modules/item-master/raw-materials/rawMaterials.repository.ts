import { and, asc, desc, eq, ilike, ne, or, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../../database/index.js';
import {
  parts,
  rawMaterials,
  rawMaterialSizes,
  rawMaterialSuppliers,
  vendors,
} from '../../../database/schema/index.js';
import type { PaginationMeta } from '../../../types/api.types.js';
import { escapeLikePattern } from '../itemMaster.utils.js';

export interface RawMaterialListFilters {
  page: number;
  limit: number;
  search?: string;
  isActive?: boolean;
  materialGrade?: string;
  materialNumber?: string;
  sortBy: 'materialGrade' | 'materialNumber' | 'createdAt';
  sortOrder: 'asc' | 'desc';
}

export interface RawMaterialRecord {
  id: string;
  materialGrade: string;
  materialNumber: string | null;
  description: string | null;
  isActive: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RawMaterialListItem {
  id: string;
  materialGrade: string;
  materialNumber: string | null;
  description: string | null;
  isActive: boolean;
  activeSizeCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface RawMaterialSizeSummary {
  id: string;
  sizeLabel: string;
  normalizedSize: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface RawMaterialSupplierSummary {
  id: string;
  rawMaterialSizeId: string | null;
  sizeLabel: string | null;
  matchStatus: 'VERIFIED' | 'NEEDS_REVIEW';
  rawSupplierText: string | null;
  isActive: boolean;
  vendor: {
    id: string;
    vendorCode: string;
    displayName: string;
    legalName: string;
    gstin: string | null;
    status: 'ACTIVE' | 'INACTIVE';
  } | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RawMaterialDetails {
  id: string;
  materialGrade: string;
  materialNumber: string | null;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  sizes: RawMaterialSizeSummary[];
  suppliers: RawMaterialSupplierSummary[];
}

export interface CreateRawMaterialRecordInput {
  materialGrade: string;
  materialNumber: string | null;
  description: string | null;
  createdBy: string;
  updatedBy: string;
}

export interface UpdateRawMaterialRecordInput {
  materialGrade?: string;
  materialNumber?: string | null;
  description?: string | null;
  isActive?: boolean;
  updatedBy: string;
}

export interface RawMaterialsRepositoryContract {
  list(
    filters: RawMaterialListFilters,
    db?: DbExecutor,
  ): Promise<{ items: RawMaterialListItem[]; meta: PaginationMeta }>;
  findById(id: string, db?: DbExecutor): Promise<RawMaterialRecord | null>;
  findByIdForUpdate?(id: string, db?: DbExecutor): Promise<RawMaterialRecord | null>;
  countActivePartReferences?(rawMaterialId: string, db?: DbExecutor): Promise<number>;
  findByNormalizedGrade(
    grade: string,
    excludeId?: string,
    db?: DbExecutor,
  ): Promise<RawMaterialRecord | null>;
  findDetailsById(id: string, db?: DbExecutor): Promise<RawMaterialDetails | null>;
  create(input: CreateRawMaterialRecordInput, db?: DbExecutor): Promise<RawMaterialRecord>;
  update(
    id: string,
    input: UpdateRawMaterialRecordInput,
    db?: DbExecutor,
  ): Promise<RawMaterialRecord | null>;
}

export function createRawMaterialsRepository(): RawMaterialsRepositoryContract {
  return {
    async list(filters, db = getDb()) {
      const conditions = [];

      if (filters.isActive !== undefined) {
        conditions.push(eq(rawMaterials.isActive, filters.isActive));
      }
      if (filters.materialGrade) {
        conditions.push(
          ilike(rawMaterials.materialGrade, `%${escapeLikePattern(filters.materialGrade)}%`),
        );
      }
      if (filters.materialNumber) {
        conditions.push(
          ilike(rawMaterials.materialNumber, `%${escapeLikePattern(filters.materialNumber)}%`),
        );
      }
      if (filters.search) {
        const pattern = `%${escapeLikePattern(filters.search)}%`;
        const searchCond = or(
          ilike(rawMaterials.materialGrade, pattern),
          ilike(rawMaterials.materialNumber, pattern),
          ilike(rawMaterials.description, pattern),
        );
        if (searchCond) {
          conditions.push(searchCond);
        }
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const sortColumn =
        filters.sortBy === 'materialNumber'
          ? rawMaterials.materialNumber
          : filters.sortBy === 'createdAt'
            ? rawMaterials.createdAt
            : rawMaterials.materialGrade;

      const orderExpr = filters.sortOrder === 'desc' ? desc(sortColumn) : asc(sortColumn);

      const sizeCountSq = db
        .select({
          rawMaterialId: rawMaterialSizes.rawMaterialId,
          activeSizeCount: sql<number>`count(*)::int`.as('active_size_count'),
        })
        .from(rawMaterialSizes)
        .where(eq(rawMaterialSizes.isActive, true))
        .groupBy(rawMaterialSizes.rawMaterialId)
        .as('size_counts');

      const [rows, countRows] = await Promise.all([
        db
          .select({
            id: rawMaterials.id,
            materialGrade: rawMaterials.materialGrade,
            materialNumber: rawMaterials.materialNumber,
            description: rawMaterials.description,
            isActive: rawMaterials.isActive,
            activeSizeCount: sql<number>`coalesce(${sizeCountSq.activeSizeCount}, 0)::int`,
            createdAt: rawMaterials.createdAt,
            updatedAt: rawMaterials.updatedAt,
          })
          .from(rawMaterials)
          .leftJoin(sizeCountSq, eq(sizeCountSq.rawMaterialId, rawMaterials.id))
          .where(whereClause)
          .orderBy(orderExpr, asc(rawMaterials.id))
          .limit(filters.limit)
          .offset(offset),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(rawMaterials)
          .where(whereClause),
      ]);

      const total = countRows[0]?.count ?? 0;
      const totalPages = Math.max(1, Math.ceil(total / filters.limit));

      return {
        items: rows,
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages,
        },
      };
    },

    async findById(id, db = getDb()) {
      const [row] = await db
        .select()
        .from(rawMaterials)
        .where(eq(rawMaterials.id, id))
        .limit(1);
      return row ?? null;
    },

    async findByIdForUpdate(id, db = getDb()) {
      const [row] = await db
        .select()
        .from(rawMaterials)
        .where(eq(rawMaterials.id, id))
        .for('update')
        .limit(1);
      return row ?? null;
    },

    async countActivePartReferences(rawMaterialId, db = getDb()) {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(parts)
        .where(and(eq(parts.rawMaterialId, rawMaterialId), eq(parts.isActive, true)));
      return row?.count ?? 0;
    },

    async findByNormalizedGrade(grade, excludeId, db = getDb()) {
      const conditions = [
        sql`lower(btrim(${rawMaterials.materialGrade})) = lower(btrim(${grade}))`,
      ];
      if (excludeId) {
        conditions.push(ne(rawMaterials.id, excludeId));
      }

      const [row] = await db
        .select()
        .from(rawMaterials)
        .where(and(...conditions))
        .limit(1);
      return row ?? null;
    },

    async findDetailsById(id, db = getDb()) {
      const [material] = await db
        .select({
          id: rawMaterials.id,
          materialGrade: rawMaterials.materialGrade,
          materialNumber: rawMaterials.materialNumber,
          description: rawMaterials.description,
          isActive: rawMaterials.isActive,
          createdAt: rawMaterials.createdAt,
          updatedAt: rawMaterials.updatedAt,
        })
        .from(rawMaterials)
        .where(eq(rawMaterials.id, id))
        .limit(1);

      if (!material) {
        return null;
      }

      const [sizes, supplierRows] = await Promise.all([
        db
          .select({
            id: rawMaterialSizes.id,
            sizeLabel: rawMaterialSizes.sizeLabel,
            normalizedSize: rawMaterialSizes.normalizedSize,
            isActive: rawMaterialSizes.isActive,
            createdAt: rawMaterialSizes.createdAt,
            updatedAt: rawMaterialSizes.updatedAt,
          })
          .from(rawMaterialSizes)
          .where(
            and(
              eq(rawMaterialSizes.rawMaterialId, id),
              eq(rawMaterialSizes.isActive, true),
            ),
          )
          .orderBy(asc(rawMaterialSizes.sizeLabel), asc(rawMaterialSizes.id)),
        db
          .select({
            id: rawMaterialSuppliers.id,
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
          .leftJoin(rawMaterialSizes, eq(rawMaterialSizes.id, rawMaterialSuppliers.rawMaterialSizeId))
          .where(
            and(
              eq(rawMaterialSuppliers.rawMaterialId, id),
              eq(rawMaterialSuppliers.isActive, true),
            ),
          )
          .orderBy(asc(rawMaterialSuppliers.createdAt), asc(rawMaterialSuppliers.id)),
      ]);

      const suppliers: RawMaterialSupplierSummary[] = supplierRows.map((row) => ({
        id: row.id,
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

      return {
        ...material,
        sizes,
        suppliers,
      };
    },

    async create(input, db = getDb()) {
      const [created] = await db
        .insert(rawMaterials)
        .values({
          materialGrade: input.materialGrade,
          materialNumber: input.materialNumber,
          description: input.description,
          createdBy: input.createdBy,
          updatedBy: input.updatedBy,
        })
        .returning();
      return created!;
    },

    async update(id, input, db = getDb()) {
      const updatePayload: Record<string, unknown> = {
        updatedBy: input.updatedBy,
        updatedAt: new Date(),
      };

      if (input.materialGrade !== undefined) {
        updatePayload.materialGrade = input.materialGrade;
      }
      if (input.materialNumber !== undefined) {
        updatePayload.materialNumber = input.materialNumber;
      }
      if (input.description !== undefined) {
        updatePayload.description = input.description;
      }
      if (input.isActive !== undefined) {
        updatePayload.isActive = input.isActive;
      }

      const [updated] = await db
        .update(rawMaterials)
        .set(updatePayload)
        .where(eq(rawMaterials.id, id))
        .returning();
      return updated ?? null;
    },
  };
}

export const rawMaterialsRepository = createRawMaterialsRepository();
