import { and, asc, desc, eq, ilike, ne, or, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../../database/index.js';
import {
  parts,
  rawMaterials,
  rawMaterialSizes,
} from '../../../database/schema/index.js';
import type { PaginationMeta } from '../../../types/api.types.js';
import { escapeLikePattern } from '../itemMaster.utils.js';

export interface PartListFilters {
  page: number;
  limit: number;
  search?: string;
  partNumber?: string;
  drawingRevision?: string;
  rawMaterialId?: string;
  rawMaterialSizeId?: string;
  isActive?: boolean;
  sortBy: 'partNumber' | 'partDescription' | 'drawingRevisionDate' | 'createdAt';
  sortOrder: 'asc' | 'desc';
}

export interface PartRecord {
  id: string;
  serialNumber: string | null;
  partNumber: string;
  drawingRevision: string | null;
  drawingRevisionDate: string | null;
  codeNumber: string | null;
  partDescription: string;
  rawMaterialId: string;
  rawMaterialSizeId: string;
  weightPerPieceKg: string;
  isActive: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PartWithMaterialSummary {
  id: string;
  serialNumber: string | null;
  partNumber: string;
  drawingRevision: string | null;
  drawingRevisionDate: string | null;
  codeNumber: string | null;
  partDescription: string;
  weightPerPieceKg: string;
  isActive: boolean;
  rawMaterial: {
    id: string;
    materialGrade: string;
    materialNumber: string | null;
    isActive: boolean;
  };
  rawMaterialSize: {
    id: string;
    sizeLabel: string;
    isActive: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

export interface CreatePartRecordInput {
  serialNumber: string | null;
  partNumber: string;
  drawingRevision: string | null;
  drawingRevisionDate: string | null;
  codeNumber: string | null;
  partDescription: string;
  rawMaterialId: string;
  rawMaterialSizeId: string;
  weightPerPieceKg: string;
  createdBy: string;
  updatedBy: string;
}

export interface UpdatePartRecordInput {
  serialNumber?: string | null;
  partNumber?: string;
  drawingRevision?: string | null;
  drawingRevisionDate?: string | null;
  codeNumber?: string | null;
  partDescription?: string;
  rawMaterialId?: string;
  rawMaterialSizeId?: string;
  weightPerPieceKg?: string;
  isActive?: boolean;
  updatedBy: string;
}

export interface PartsRepositoryContract {
  list(
    filters: PartListFilters,
    db?: DbExecutor,
  ): Promise<{ items: PartWithMaterialSummary[]; meta: PaginationMeta }>;
  findById(id: string, db?: DbExecutor): Promise<PartRecord | null>;
  findDetailsById(id: string, db?: DbExecutor): Promise<PartWithMaterialSummary | null>;
  findByNormalizedPartNumber(
    partNumber: string,
    excludeId?: string,
    db?: DbExecutor,
  ): Promise<PartRecord | null>;
  create(input: CreatePartRecordInput, db?: DbExecutor): Promise<PartRecord>;
  update(id: string, input: UpdatePartRecordInput, db?: DbExecutor): Promise<PartRecord | null>;
}

export function createPartsRepository(): PartsRepositoryContract {
  return {
    async list(filters, db = getDb()) {
      const conditions = [];

      if (filters.isActive !== undefined) {
        conditions.push(eq(parts.isActive, filters.isActive));
      }
      if (filters.partNumber) {
        conditions.push(ilike(parts.partNumber, `%${escapeLikePattern(filters.partNumber)}%`));
      }
      if (filters.drawingRevision) {
        conditions.push(eq(parts.drawingRevision, filters.drawingRevision));
      }
      if (filters.rawMaterialId) {
        conditions.push(eq(parts.rawMaterialId, filters.rawMaterialId));
      }
      if (filters.rawMaterialSizeId) {
        conditions.push(eq(parts.rawMaterialSizeId, filters.rawMaterialSizeId));
      }
      if (filters.search) {
        const pattern = `%${escapeLikePattern(filters.search)}%`;
        const searchCond = or(
          ilike(parts.partNumber, pattern),
          ilike(parts.codeNumber, pattern),
          ilike(parts.partDescription, pattern),
          ilike(rawMaterials.materialGrade, pattern),
          ilike(rawMaterials.materialNumber, pattern),
        );
        if (searchCond) {
          conditions.push(searchCond);
        }
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const sortColumn =
        filters.sortBy === 'partDescription'
          ? parts.partDescription
          : filters.sortBy === 'drawingRevisionDate'
            ? parts.drawingRevisionDate
            : filters.sortBy === 'createdAt'
              ? parts.createdAt
              : parts.partNumber;
      const orderExpr = filters.sortOrder === 'desc' ? desc(sortColumn) : asc(sortColumn);

      const [rows, countRows] = await Promise.all([
        db
          .select({
            id: parts.id,
            serialNumber: parts.serialNumber,
            partNumber: parts.partNumber,
            drawingRevision: parts.drawingRevision,
            drawingRevisionDate: parts.drawingRevisionDate,
            codeNumber: parts.codeNumber,
            partDescription: parts.partDescription,
            weightPerPieceKg: parts.weightPerPieceKg,
            isActive: parts.isActive,
            rawMaterialId: rawMaterials.id,
            materialGrade: rawMaterials.materialGrade,
            materialNumber: rawMaterials.materialNumber,
            materialIsActive: rawMaterials.isActive,
            rawMaterialSizeId: rawMaterialSizes.id,
            sizeLabel: rawMaterialSizes.sizeLabel,
            sizeIsActive: rawMaterialSizes.isActive,
            createdAt: parts.createdAt,
            updatedAt: parts.updatedAt,
          })
          .from(parts)
          .innerJoin(rawMaterials, eq(rawMaterials.id, parts.rawMaterialId))
          .innerJoin(rawMaterialSizes, eq(rawMaterialSizes.id, parts.rawMaterialSizeId))
          .where(whereClause)
          .orderBy(orderExpr, asc(parts.id))
          .limit(filters.limit)
          .offset(offset),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(parts)
          .innerJoin(rawMaterials, eq(rawMaterials.id, parts.rawMaterialId))
          .where(whereClause),
      ]);

      const items: PartWithMaterialSummary[] = rows.map((row) => ({
        id: row.id,
        serialNumber: row.serialNumber,
        partNumber: row.partNumber,
        drawingRevision: row.drawingRevision,
        drawingRevisionDate: row.drawingRevisionDate,
        codeNumber: row.codeNumber,
        partDescription: row.partDescription,
        weightPerPieceKg: row.weightPerPieceKg,
        isActive: row.isActive,
        rawMaterial: {
          id: row.rawMaterialId,
          materialGrade: row.materialGrade,
          materialNumber: row.materialNumber,
          isActive: row.materialIsActive,
        },
        rawMaterialSize: {
          id: row.rawMaterialSizeId,
          sizeLabel: row.sizeLabel,
          isActive: row.sizeIsActive,
        },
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

    async findById(id, db = getDb()) {
      const [row] = await db.select().from(parts).where(eq(parts.id, id)).limit(1);
      return row ?? null;
    },

    async findDetailsById(id, db = getDb()) {
      const [row] = await db
        .select({
          id: parts.id,
          serialNumber: parts.serialNumber,
          partNumber: parts.partNumber,
          drawingRevision: parts.drawingRevision,
          drawingRevisionDate: parts.drawingRevisionDate,
          codeNumber: parts.codeNumber,
          partDescription: parts.partDescription,
          weightPerPieceKg: parts.weightPerPieceKg,
          isActive: parts.isActive,
          rawMaterialId: rawMaterials.id,
          materialGrade: rawMaterials.materialGrade,
          materialNumber: rawMaterials.materialNumber,
          materialIsActive: rawMaterials.isActive,
          rawMaterialSizeId: rawMaterialSizes.id,
          sizeLabel: rawMaterialSizes.sizeLabel,
          sizeIsActive: rawMaterialSizes.isActive,
          createdAt: parts.createdAt,
          updatedAt: parts.updatedAt,
        })
        .from(parts)
        .innerJoin(rawMaterials, eq(rawMaterials.id, parts.rawMaterialId))
        .innerJoin(rawMaterialSizes, eq(rawMaterialSizes.id, parts.rawMaterialSizeId))
        .where(eq(parts.id, id))
        .limit(1);

      if (!row) return null;

      return {
        id: row.id,
        serialNumber: row.serialNumber,
        partNumber: row.partNumber,
        drawingRevision: row.drawingRevision,
        drawingRevisionDate: row.drawingRevisionDate,
        codeNumber: row.codeNumber,
        partDescription: row.partDescription,
        weightPerPieceKg: row.weightPerPieceKg,
        isActive: row.isActive,
        rawMaterial: {
          id: row.rawMaterialId,
          materialGrade: row.materialGrade,
          materialNumber: row.materialNumber,
          isActive: row.materialIsActive,
        },
        rawMaterialSize: {
          id: row.rawMaterialSizeId,
          sizeLabel: row.sizeLabel,
          isActive: row.sizeIsActive,
        },
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    },

    async findByNormalizedPartNumber(partNumber, excludeId, db = getDb()) {
      const conditions = [
        sql`lower(btrim(${parts.partNumber})) = lower(btrim(${partNumber}))`,
      ];
      if (excludeId) {
        conditions.push(ne(parts.id, excludeId));
      }

      const [row] = await db
        .select()
        .from(parts)
        .where(and(...conditions))
        .limit(1);
      return row ?? null;
    },

    async create(input, db = getDb()) {
      const [created] = await db
        .insert(parts)
        .values({
          serialNumber: input.serialNumber,
          partNumber: input.partNumber,
          drawingRevision: input.drawingRevision,
          drawingRevisionDate: input.drawingRevisionDate,
          codeNumber: input.codeNumber,
          partDescription: input.partDescription,
          rawMaterialId: input.rawMaterialId,
          rawMaterialSizeId: input.rawMaterialSizeId,
          weightPerPieceKg: input.weightPerPieceKg,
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

      if (input.serialNumber !== undefined) updatePayload.serialNumber = input.serialNumber;
      if (input.partNumber !== undefined) updatePayload.partNumber = input.partNumber;
      if (input.drawingRevision !== undefined) updatePayload.drawingRevision = input.drawingRevision;
      if (input.drawingRevisionDate !== undefined) {
        updatePayload.drawingRevisionDate = input.drawingRevisionDate;
      }
      if (input.codeNumber !== undefined) updatePayload.codeNumber = input.codeNumber;
      if (input.partDescription !== undefined) updatePayload.partDescription = input.partDescription;
      if (input.rawMaterialId !== undefined) updatePayload.rawMaterialId = input.rawMaterialId;
      if (input.rawMaterialSizeId !== undefined) {
        updatePayload.rawMaterialSizeId = input.rawMaterialSizeId;
      }
      if (input.weightPerPieceKg !== undefined) {
        updatePayload.weightPerPieceKg = input.weightPerPieceKg;
      }
      if (input.isActive !== undefined) updatePayload.isActive = input.isActive;

      const [updated] = await db
        .update(parts)
        .set(updatePayload)
        .where(eq(parts.id, id))
        .returning();
      return updated ?? null;
    },
  };
}

export const partsRepository = createPartsRepository();
