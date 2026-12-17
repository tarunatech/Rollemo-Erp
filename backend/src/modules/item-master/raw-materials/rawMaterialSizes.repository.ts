import { and, asc, desc, eq, ilike, ne, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../../database/index.js';
import { bomHeaders, bomLines, bomRevisions, parts, rawMaterialSizes } from '../../../database/schema/index.js';
import type { PaginationMeta } from '../../../types/api.types.js';
import { escapeLikePattern } from '../itemMaster.utils.js';

export interface RawMaterialSizeListFilters {
  page: number;
  limit: number;
  search?: string;
  isActive?: boolean;
  sortBy: 'sizeLabel' | 'createdAt';
  sortOrder: 'asc' | 'desc';
}

export interface RawMaterialSizeRecord {
  id: string;
  rawMaterialId: string;
  sizeLabel: string;
  normalizedSize: string;
  isActive: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RawMaterialSizeListItem {
  id: string;
  rawMaterialId: string;
  sizeLabel: string;
  normalizedSize: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateRawMaterialSizeRecordInput {
  rawMaterialId: string;
  sizeLabel: string;
  normalizedSize: string;
  createdBy: string;
  updatedBy: string;
}

export interface UpdateRawMaterialSizeRecordInput {
  sizeLabel?: string;
  normalizedSize?: string;
  isActive?: boolean;
  updatedBy: string;
}

export interface RawMaterialSizesRepositoryContract {
  listByMaterialId(
    rawMaterialId: string,
    filters: RawMaterialSizeListFilters,
    db?: DbExecutor,
  ): Promise<{ items: RawMaterialSizeListItem[]; meta: PaginationMeta }>;
  findByIdAndMaterialId(
    sizeId: string,
    rawMaterialId: string,
    db?: DbExecutor,
  ): Promise<RawMaterialSizeRecord | null>;
  findByIdAndMaterialIdForUpdate?(
    sizeId: string,
    rawMaterialId: string,
    db?: DbExecutor,
  ): Promise<RawMaterialSizeRecord | null>;
  findByNormalizedSize(
    rawMaterialId: string,
    normalizedSize: string,
    excludeSizeId?: string,
    db?: DbExecutor,
  ): Promise<RawMaterialSizeRecord | null>;
  findExistingNormalizedSizes(
    rawMaterialId: string,
    normalizedSizes: readonly string[],
    db?: DbExecutor,
  ): Promise<RawMaterialSizeRecord[]>;
  createMany(
    inputs: readonly CreateRawMaterialSizeRecordInput[],
    db?: DbExecutor,
  ): Promise<RawMaterialSizeRecord[]>;
  update(
    sizeId: string,
    rawMaterialId: string,
    input: UpdateRawMaterialSizeRecordInput,
    db?: DbExecutor,
  ): Promise<RawMaterialSizeRecord | null>;
  countActivePartReferences(sizeId: string, db?: DbExecutor): Promise<number>;
  acquireBomDependencyGraphLock?(db: DbExecutor): Promise<void>;
  countActiveBomReferences?(sizeId: string, db?: DbExecutor): Promise<number>;
}

export function createRawMaterialSizesRepository(): RawMaterialSizesRepositoryContract {
  return {
    async listByMaterialId(rawMaterialId, filters, db = getDb()) {
      const conditions = [eq(rawMaterialSizes.rawMaterialId, rawMaterialId)];

      if (filters.isActive !== undefined) {
        conditions.push(eq(rawMaterialSizes.isActive, filters.isActive));
      }
      if (filters.search) {
        conditions.push(
          ilike(rawMaterialSizes.sizeLabel, `%${escapeLikePattern(filters.search)}%`),
        );
      }

      const whereClause = and(...conditions);
      const offset = (filters.page - 1) * filters.limit;

      const sortColumn =
        filters.sortBy === 'createdAt'
          ? rawMaterialSizes.createdAt
          : rawMaterialSizes.sizeLabel;
      const orderExpr = filters.sortOrder === 'desc' ? desc(sortColumn) : asc(sortColumn);

      const [items, countRows] = await Promise.all([
        db
          .select({
            id: rawMaterialSizes.id,
            rawMaterialId: rawMaterialSizes.rawMaterialId,
            sizeLabel: rawMaterialSizes.sizeLabel,
            normalizedSize: rawMaterialSizes.normalizedSize,
            isActive: rawMaterialSizes.isActive,
            createdAt: rawMaterialSizes.createdAt,
            updatedAt: rawMaterialSizes.updatedAt,
          })
          .from(rawMaterialSizes)
          .where(whereClause)
          .orderBy(orderExpr, asc(rawMaterialSizes.id))
          .limit(filters.limit)
          .offset(offset),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(rawMaterialSizes)
          .where(whereClause),
      ]);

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

    async findByIdAndMaterialId(sizeId, rawMaterialId, db = getDb()) {
      const [row] = await db
        .select()
        .from(rawMaterialSizes)
        .where(
          and(
            eq(rawMaterialSizes.id, sizeId),
            eq(rawMaterialSizes.rawMaterialId, rawMaterialId),
          ),
        )
        .limit(1);
      return row ?? null;
    },

    async findByIdAndMaterialIdForUpdate(sizeId, rawMaterialId, db = getDb()) {
      const [row] = await db
        .select()
        .from(rawMaterialSizes)
        .where(
          and(
            eq(rawMaterialSizes.id, sizeId),
            eq(rawMaterialSizes.rawMaterialId, rawMaterialId),
          ),
        )
        .for('update')
        .limit(1);
      return row ?? null;
    },

    async findByNormalizedSize(rawMaterialId, normalizedSize, excludeSizeId, db = getDb()) {
      const conditions = [
        eq(rawMaterialSizes.rawMaterialId, rawMaterialId),
        sql`lower(btrim(${rawMaterialSizes.normalizedSize})) = lower(btrim(${normalizedSize}))`,
      ];
      if (excludeSizeId) {
        conditions.push(ne(rawMaterialSizes.id, excludeSizeId));
      }

      const [row] = await db
        .select()
        .from(rawMaterialSizes)
        .where(and(...conditions))
        .limit(1);
      return row ?? null;
    },

    async findExistingNormalizedSizes(rawMaterialId, normalizedSizes, db = getDb()) {
      if (normalizedSizes.length === 0) {
        return [];
      }

      const loweredList = normalizedSizes.map((s) => s.trim().toLowerCase());
      return db
        .select()
        .from(rawMaterialSizes)
        .where(
          and(
            eq(rawMaterialSizes.rawMaterialId, rawMaterialId),
            sql`lower(btrim(${rawMaterialSizes.normalizedSize})) IN (${sql.join(
              loweredList.map((val) => sql`${val}`),
              sql`, `,
            )})`,
          ),
        );
    },

    async createMany(inputs, db = getDb()) {
      if (inputs.length === 0) {
        return [];
      }
      return db
        .insert(rawMaterialSizes)
        .values(
          inputs.map((item) => ({
            rawMaterialId: item.rawMaterialId,
            sizeLabel: item.sizeLabel,
            normalizedSize: item.normalizedSize,
            createdBy: item.createdBy,
            updatedBy: item.updatedBy,
          })),
        )
        .returning();
    },

    async update(sizeId, rawMaterialId, input, db = getDb()) {
      const updatePayload: Record<string, unknown> = {
        updatedBy: input.updatedBy,
        updatedAt: new Date(),
      };

      if (input.sizeLabel !== undefined) {
        updatePayload.sizeLabel = input.sizeLabel;
      }
      if (input.normalizedSize !== undefined) {
        updatePayload.normalizedSize = input.normalizedSize;
      }
      if (input.isActive !== undefined) {
        updatePayload.isActive = input.isActive;
      }

      const [updated] = await db
        .update(rawMaterialSizes)
        .set(updatePayload)
        .where(
          and(
            eq(rawMaterialSizes.id, sizeId),
            eq(rawMaterialSizes.rawMaterialId, rawMaterialId),
          ),
        )
        .returning();
      return updated ?? null;
    },

    async countActivePartReferences(sizeId, db = getDb()) {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(parts)
        .where(and(eq(parts.rawMaterialSizeId, sizeId), eq(parts.isActive, true)));
      return row?.count ?? 0;
    },

    async acquireBomDependencyGraphLock(db) {
      await db.execute(sql`SELECT pg_advisory_xact_lock(hashtext('bom_dependency_graph'))`);
    },

    async countActiveBomReferences(sizeId, db = getDb()) {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(bomLines)
        .innerJoin(bomRevisions, eq(bomRevisions.id, bomLines.bomRevisionId))
        .innerJoin(bomHeaders, eq(bomHeaders.id, bomRevisions.bomId))
        .where(
          and(
            eq(bomLines.componentType, 'RAW_MATERIAL_SIZE'),
            eq(bomLines.rawMaterialSizeId, sizeId),
            eq(bomRevisions.status, 'ACTIVE'),
            eq(bomHeaders.isActive, true),
          ),
        );
      return row?.count ?? 0;
    },
  };
}

export const rawMaterialSizesRepository = createRawMaterialSizesRepository();
