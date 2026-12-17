import { and, asc, desc, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import {
  bomHeaders,
  bomLines,
  bomRevisions,
  parts,
  rawMaterials,
  rawMaterialSizes,
} from '../../database/schema/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { escapeLikePattern } from '../item-master/itemMaster.utils.js';
import type {
  BomComponentType,
  BomDependencyEdge,
  BomDetailView,
  BomHeaderRecord,
  BomLineRecord,
  BomLineView,
  BomListFilters,
  BomListItem,
  BomMakeBuy,
  BomMaterialSizeLookup,
  BomParentPartSummary,
  BomPartLookup,
  BomRevisionDetailView,
  BomRevisionRecord,
  BomRevisionStatus,
  BomRevisionSummary,
  WhereUsedEntry,
} from './bom.types.js';

export interface CreateBomHeaderInput {
  bomNumber: string;
  parentPartId: string;
  description: string | null;
  createdBy: string;
  updatedBy: string;
}

export interface CreateBomRevisionInput {
  bomId: string;
  revisionNumber: number;
  status: BomRevisionStatus;
  effectiveFrom: string | null;
  notes: string | null;
  createdBy: string;
  updatedBy: string;
}

export interface CreateBomLineInput {
  bomRevisionId: string;
  lineNumber: number;
  componentType: BomComponentType;
  componentPartId: string | null;
  rawMaterialId: string | null;
  rawMaterialSizeId: string | null;
  quantityPerParent: string;
  uom: string;
  scrapPct: string;
  makeBuy: BomMakeBuy;
  notes: string | null;
  createdBy: string;
  updatedBy: string;
}

export interface UpdateBomLineInput {
  lineNumber?: number;
  componentType?: BomComponentType;
  componentPartId?: string | null;
  rawMaterialId?: string | null;
  rawMaterialSizeId?: string | null;
  quantityPerParent?: string;
  uom?: string;
  scrapPct?: string;
  makeBuy?: BomMakeBuy;
  notes?: string | null;
  updatedBy: string;
}

export interface BomRepositoryContract {
  acquireDependencyGraphLock(db: DbExecutor): Promise<void>;
  lockHeaderForUpdate(bomId: string, db?: DbExecutor): Promise<BomHeaderRecord | null>;
  findHeaderById(bomId: string, db?: DbExecutor): Promise<BomHeaderRecord | null>;
  findHeaderByParentPartId(parentPartId: string, db?: DbExecutor): Promise<BomHeaderRecord | null>;
  listHeaders(
    filters: BomListFilters,
    db?: DbExecutor,
  ): Promise<{ items: BomListItem[]; meta: PaginationMeta }>;
  getDetailById(bomId: string, db?: DbExecutor): Promise<BomDetailView | null>;
  createHeader(input: CreateBomHeaderInput, db?: DbExecutor): Promise<BomHeaderRecord>;
  updateHeaderDescription(
    bomId: string,
    description: string | null,
    updatedBy: string,
    db?: DbExecutor,
  ): Promise<BomHeaderRecord | null>;
  updateHeaderActiveStatus(
    bomId: string,
    isActive: boolean,
    updatedBy: string,
    db?: DbExecutor,
  ): Promise<BomHeaderRecord | null>;
  setHeaderActiveRevisionId(
    bomId: string,
    activeRevisionId: string | null,
    updatedBy: string,
    db?: DbExecutor,
  ): Promise<BomHeaderRecord | null>;

  findRevisionById(
    revisionId: string,
    bomId: string,
    db?: DbExecutor,
  ): Promise<BomRevisionRecord | null>;
  findLatestRevisionByBomId(bomId: string, db?: DbExecutor): Promise<BomRevisionRecord | null>;
  findActiveRevisionByBomId(bomId: string, db?: DbExecutor): Promise<BomRevisionRecord | null>;
  findActiveRevisionByParentPartIds(
    parentPartIds: readonly string[],
    db?: DbExecutor,
  ): Promise<Array<{ parentPartId: string; bomId: string; bomNumber: string; revision: BomRevisionRecord }>>;
  listRevisionsByBomId(bomId: string, db?: DbExecutor): Promise<BomRevisionSummary[]>;
  getRevisionDetail(
    bomId: string,
    revisionId: string,
    db?: DbExecutor,
  ): Promise<BomRevisionDetailView | null>;
  getMaxRevisionNumber(bomId: string, db?: DbExecutor): Promise<number>;
  createRevision(input: CreateBomRevisionInput, db?: DbExecutor): Promise<BomRevisionRecord>;
  updateRevisionStatus(
    revisionId: string,
    input: {
      status: BomRevisionStatus;
      effectiveFrom?: string | null;
      activatedBy?: string | null;
      activatedAt?: Date | null;
      updatedBy: string;
    },
    db?: DbExecutor,
  ): Promise<BomRevisionRecord | null>;

  listLinesByRevisionId(revisionId: string, db?: DbExecutor): Promise<BomLineView[]>;
  listRawLinesByRevisionIds(
    revisionIds: readonly string[],
    db?: DbExecutor,
  ): Promise<BomLineRecord[]>;
  findLineById(
    lineId: string,
    revisionId: string,
    db?: DbExecutor,
  ): Promise<BomLineRecord | null>;
  createLine(input: CreateBomLineInput, db?: DbExecutor): Promise<BomLineRecord>;
  createManyLines(inputs: readonly CreateBomLineInput[], db?: DbExecutor): Promise<BomLineRecord[]>;
  updateLine(
    lineId: string,
    revisionId: string,
    input: UpdateBomLineInput,
    db?: DbExecutor,
  ): Promise<BomLineRecord | null>;
  deleteLine(lineId: string, revisionId: string, db?: DbExecutor): Promise<boolean>;

  findPartById(partId: string, db?: DbExecutor): Promise<BomPartLookup | null>;
  findMaterialSizeById(sizeId: string, db?: DbExecutor): Promise<{ id: string } | null>;
  findMaterialAndSize(
    rawMaterialId: string,
    rawMaterialSizeId: string,
    db?: DbExecutor,
  ): Promise<BomMaterialSizeLookup | null>;
  listAllRelevantDependencyEdges(db?: DbExecutor): Promise<BomDependencyEdge[]>;
  countActiveBomUsagesOfPart(
    partId: string,
    excludeBomId?: string,
    db?: DbExecutor,
  ): Promise<number>;
  findDirectWhereUsedForParts(
    partIds: readonly string[],
    includeHistorical: boolean,
    db?: DbExecutor,
  ): Promise<WhereUsedEntry[]>;
  findDirectWhereUsedForMaterialSize(
    sizeId: string,
    includeHistorical: boolean,
    db?: DbExecutor,
  ): Promise<WhereUsedEntry[]>;
}

export function createBomRepository(): BomRepositoryContract {
  return {
    async acquireDependencyGraphLock(db) {
      await db.execute(sql`SELECT pg_advisory_xact_lock(hashtext('bom_dependency_graph'))`);
    },

    async lockHeaderForUpdate(bomId, db = getDb()) {
      const [row] = await db
        .select()
        .from(bomHeaders)
        .where(eq(bomHeaders.id, bomId))
        .for('update')
        .limit(1);
      return row ?? null;
    },

    async findHeaderById(bomId, db = getDb()) {
      const [row] = await db
        .select()
        .from(bomHeaders)
        .where(eq(bomHeaders.id, bomId))
        .limit(1);
      return row ?? null;
    },

    async findHeaderByParentPartId(parentPartId, db = getDb()) {
      const [row] = await db
        .select()
        .from(bomHeaders)
        .where(eq(bomHeaders.parentPartId, parentPartId))
        .limit(1);
      return row ?? null;
    },

    async listHeaders(filters, db = getDb()) {
      const conditions = [];

      if (filters.isActive !== undefined) {
        conditions.push(eq(bomHeaders.isActive, filters.isActive));
      }
      if (filters.parentPartId) {
        conditions.push(eq(bomHeaders.parentPartId, filters.parentPartId));
      }
      if (filters.search) {
        const pattern = `%${escapeLikePattern(filters.search)}%`;
        const searchCond = or(
          ilike(bomHeaders.bomNumber, pattern),
          ilike(parts.partNumber, pattern),
          ilike(parts.partDescription, pattern),
        );
        if (searchCond) conditions.push(searchCond);
      }
      if (filters.revisionStatus) {
        conditions.push(
          sql`EXISTS (SELECT 1 FROM bom_revisions br WHERE br.bom_id = ${bomHeaders.id} AND br.status = ${filters.revisionStatus})`,
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const sortColumn =
        filters.sortBy === 'partNumber'
          ? parts.partNumber
          : filters.sortBy === 'createdAt'
            ? bomHeaders.createdAt
            : filters.sortBy === 'updatedAt'
              ? bomHeaders.updatedAt
              : bomHeaders.bomNumber;
      const orderExpr = filters.sortOrder === 'desc' ? desc(sortColumn) : asc(sortColumn);

      const [rows, countRows] = await Promise.all([
        db
          .select({
            id: bomHeaders.id,
            bomNumber: bomHeaders.bomNumber,
            description: bomHeaders.description,
            isActive: bomHeaders.isActive,
            activeRevisionId: bomHeaders.activeRevisionId,
            createdAt: bomHeaders.createdAt,
            updatedAt: bomHeaders.updatedAt,
            partId: parts.id,
            partNumber: parts.partNumber,
            partDescription: parts.partDescription,
            partItemType: parts.itemType,
            partUom: parts.uom,
            partDrawingRevision: parts.drawingRevision,
            partIsActive: parts.isActive,
            activeRevNumber: bomRevisions.revisionNumber,
            activeRevStatus: bomRevisions.status,
            activeRevEffectiveFrom: bomRevisions.effectiveFrom,
            activeRevActivatedAt: bomRevisions.activatedAt,
          })
          .from(bomHeaders)
          .innerJoin(parts, eq(parts.id, bomHeaders.parentPartId))
          .leftJoin(bomRevisions, eq(bomRevisions.id, bomHeaders.activeRevisionId))
          .where(whereClause)
          .orderBy(orderExpr, asc(bomHeaders.id))
          .limit(filters.limit)
          .offset(offset),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(bomHeaders)
          .innerJoin(parts, eq(parts.id, bomHeaders.parentPartId))
          .where(whereClause),
      ]);

      const bomIds = rows.map((r) => r.id);
      const revStats =
        bomIds.length > 0
          ? await db
              .select({
                bomId: bomRevisions.bomId,
                revisionCount: sql<number>`count(*)::int`,
                latestRevisionNumber: sql<number>`max(${bomRevisions.revisionNumber})::int`,
              })
              .from(bomRevisions)
              .where(inArray(bomRevisions.bomId, bomIds))
              .groupBy(bomRevisions.bomId)
          : [];

      const latestStatuses =
        bomIds.length > 0
          ? await db
              .select({
                bomId: bomRevisions.bomId,
                revisionNumber: bomRevisions.revisionNumber,
                status: bomRevisions.status,
              })
              .from(bomRevisions)
              .where(inArray(bomRevisions.bomId, bomIds))
          : [];

      const statsMap = new Map(revStats.map((s) => [s.bomId, s]));
      const latestStatusMap = new Map<string, BomRevisionStatus>();
      for (const s of latestStatuses) {
        const stat = statsMap.get(s.bomId);
        if (stat && s.revisionNumber === stat.latestRevisionNumber) {
          latestStatusMap.set(s.bomId, s.status);
        }
      }

      const items: BomListItem[] = rows.map((r) => ({
        id: r.id,
        bomNumber: r.bomNumber,
        description: r.description,
        isActive: r.isActive,
        parentPart: {
          id: r.partId,
          partNumber: r.partNumber,
          partDescription: r.partDescription,
          itemType: r.partItemType,
          uom: r.partUom,
          drawingRevision: r.partDrawingRevision,
          isActive: r.partIsActive,
        },
        activeRevision:
          r.activeRevisionId && r.activeRevNumber !== null && r.activeRevStatus
            ? {
                id: r.activeRevisionId,
                revisionNumber: r.activeRevNumber,
                status: r.activeRevStatus,
                effectiveFrom: r.activeRevEffectiveFrom,
                activatedAt: r.activeRevActivatedAt,
              }
            : null,
        revisionCount: statsMap.get(r.id)?.revisionCount ?? 0,
        latestRevisionStatus: latestStatusMap.get(r.id) ?? null,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));

      const total = countRows[0]?.count ?? 0;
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

    async getDetailById(bomId, db = getDb()) {
      const [row] = await db
        .select({
          id: bomHeaders.id,
          bomNumber: bomHeaders.bomNumber,
          description: bomHeaders.description,
          isActive: bomHeaders.isActive,
          activeRevisionId: bomHeaders.activeRevisionId,
          createdAt: bomHeaders.createdAt,
          updatedAt: bomHeaders.updatedAt,
          partId: parts.id,
          partNumber: parts.partNumber,
          partDescription: parts.partDescription,
          partItemType: parts.itemType,
          partUom: parts.uom,
          partDrawingRevision: parts.drawingRevision,
          partIsActive: parts.isActive,
        })
        .from(bomHeaders)
        .innerJoin(parts, eq(parts.id, bomHeaders.parentPartId))
        .where(eq(bomHeaders.id, bomId))
        .limit(1);

      if (!row) return null;

      const revisions = await this.listRevisionsByBomId(bomId, db);
      const activeRevision =
        revisions.find((r) => r.id === row.activeRevisionId) ??
        revisions.find((r) => r.status === 'ACTIVE') ??
        null;
      const latestRevision = revisions[0] ?? null;

      return {
        id: row.id,
        bomNumber: row.bomNumber,
        description: row.description,
        isActive: row.isActive,
        parentPart: {
          id: row.partId,
          partNumber: row.partNumber,
          partDescription: row.partDescription,
          itemType: row.partItemType,
          uom: row.partUom,
          drawingRevision: row.partDrawingRevision,
          isActive: row.partIsActive,
        },
        activeRevision,
        revisions,
        componentCount: activeRevision?.lineCount ?? latestRevision?.lineCount ?? 0,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    },

    async createHeader(input, db = getDb()) {
      const [created] = await db.insert(bomHeaders).values(input).returning();
      if (!created) throw new Error('Failed to insert bom_headers row');
      return created;
    },

    async updateHeaderDescription(bomId, description, updatedBy, db = getDb()) {
      const [updated] = await db
        .update(bomHeaders)
        .set({ description, updatedBy, updatedAt: new Date() })
        .where(eq(bomHeaders.id, bomId))
        .returning();
      return updated ?? null;
    },

    async updateHeaderActiveStatus(bomId, isActive, updatedBy, db = getDb()) {
      const [updated] = await db
        .update(bomHeaders)
        .set({ isActive, updatedBy, updatedAt: new Date() })
        .where(eq(bomHeaders.id, bomId))
        .returning();
      return updated ?? null;
    },

    async setHeaderActiveRevisionId(bomId, activeRevisionId, updatedBy, db = getDb()) {
      const [updated] = await db
        .update(bomHeaders)
        .set({ activeRevisionId, updatedBy, updatedAt: new Date() })
        .where(eq(bomHeaders.id, bomId))
        .returning();
      return updated ?? null;
    },

    async findRevisionById(revisionId, bomId, db = getDb()) {
      const [row] = await db
        .select()
        .from(bomRevisions)
        .where(and(eq(bomRevisions.id, revisionId), eq(bomRevisions.bomId, bomId)))
        .limit(1);
      return row ?? null;
    },

    async findLatestRevisionByBomId(bomId, db = getDb()) {
      const [row] = await db
        .select()
        .from(bomRevisions)
        .where(eq(bomRevisions.bomId, bomId))
        .orderBy(desc(bomRevisions.revisionNumber))
        .limit(1);
      return row ?? null;
    },

    async findActiveRevisionByBomId(bomId, db = getDb()) {
      const [row] = await db
        .select()
        .from(bomRevisions)
        .where(and(eq(bomRevisions.bomId, bomId), eq(bomRevisions.status, 'ACTIVE')))
        .limit(1);
      return row ?? null;
    },

    async findActiveRevisionByParentPartIds(parentPartIds, db = getDb()) {
      if (parentPartIds.length === 0) return [];
      const rows = await db
        .select({
          parentPartId: bomHeaders.parentPartId,
          bomId: bomHeaders.id,
          bomNumber: bomHeaders.bomNumber,
          revision: bomRevisions,
        })
        .from(bomHeaders)
        .innerJoin(
          bomRevisions,
          and(
            eq(bomRevisions.bomId, bomHeaders.id),
            eq(bomRevisions.status, 'ACTIVE'),
          ),
        )
        .where(
          and(
            inArray(bomHeaders.parentPartId, [...parentPartIds]),
            eq(bomHeaders.isActive, true),
          ),
        );
      return rows;
    },

    async listRevisionsByBomId(bomId, db = getDb()) {
      const rows = await db
        .select({
          id: bomRevisions.id,
          bomId: bomRevisions.bomId,
          revisionNumber: bomRevisions.revisionNumber,
          status: bomRevisions.status,
          effectiveFrom: bomRevisions.effectiveFrom,
          notes: bomRevisions.notes,
          activatedBy: bomRevisions.activatedBy,
          activatedAt: bomRevisions.activatedAt,
          createdAt: bomRevisions.createdAt,
          updatedAt: bomRevisions.updatedAt,
          lineCount: sql<number>`(SELECT count(*)::int FROM bom_lines bl WHERE bl.bom_revision_id = ${bomRevisions.id})`,
        })
        .from(bomRevisions)
        .where(eq(bomRevisions.bomId, bomId))
        .orderBy(desc(bomRevisions.revisionNumber));
      return rows;
    },

    async getRevisionDetail(bomId, revisionId, db = getDb()) {
      const [rev] = await db
        .select({
          id: bomRevisions.id,
          bomId: bomRevisions.bomId,
          bomNumber: bomHeaders.bomNumber,
          parentPartId: bomHeaders.parentPartId,
          revisionNumber: bomRevisions.revisionNumber,
          status: bomRevisions.status,
          effectiveFrom: bomRevisions.effectiveFrom,
          notes: bomRevisions.notes,
          activatedBy: bomRevisions.activatedBy,
          activatedAt: bomRevisions.activatedAt,
          createdAt: bomRevisions.createdAt,
          updatedAt: bomRevisions.updatedAt,
        })
        .from(bomRevisions)
        .innerJoin(bomHeaders, eq(bomHeaders.id, bomRevisions.bomId))
        .where(and(eq(bomRevisions.id, revisionId), eq(bomRevisions.bomId, bomId)))
        .limit(1);

      if (!rev) return null;

      const lines = await this.listLinesByRevisionId(revisionId, db);
      return {
        ...rev,
        lineCount: lines.length,
        lines,
      };
    },

    async getMaxRevisionNumber(bomId, db = getDb()) {
      const [row] = await db
        .select({
          maxRev: sql<number>`coalesce(max(${bomRevisions.revisionNumber}), 0)::int`,
        })
        .from(bomRevisions)
        .where(eq(bomRevisions.bomId, bomId));
      return row?.maxRev ?? 0;
    },

    async createRevision(input, db = getDb()) {
      const [created] = await db.insert(bomRevisions).values(input).returning();
      if (!created) throw new Error('Failed to insert bom_revisions row');
      return created;
    },

    async updateRevisionStatus(revisionId, input, db = getDb()) {
      const [updated] = await db
        .update(bomRevisions)
        .set({
          status: input.status,
          ...(input.effectiveFrom !== undefined ? { effectiveFrom: input.effectiveFrom } : {}),
          ...(input.activatedBy !== undefined ? { activatedBy: input.activatedBy } : {}),
          ...(input.activatedAt !== undefined ? { activatedAt: input.activatedAt } : {}),
          updatedBy: input.updatedBy,
          updatedAt: new Date(),
        })
        .where(eq(bomRevisions.id, revisionId))
        .returning();
      return updated ?? null;
    },

    async listLinesByRevisionId(revisionId, db = getDb()) {
      const rows = await db
        .select({
          id: bomLines.id,
          bomRevisionId: bomLines.bomRevisionId,
          lineNumber: bomLines.lineNumber,
          componentType: bomLines.componentType,
          quantityPerParent: bomLines.quantityPerParent,
          uom: bomLines.uom,
          scrapPct: bomLines.scrapPct,
          makeBuy: bomLines.makeBuy,
          notes: bomLines.notes,
          createdAt: bomLines.createdAt,
          updatedAt: bomLines.updatedAt,
          compPartId: parts.id,
          compPartNumber: parts.partNumber,
          compPartDesc: parts.partDescription,
          compPartItemType: parts.itemType,
          compPartUom: parts.uom,
          compPartActive: parts.isActive,
          rmId: rawMaterials.id,
          rmGrade: rawMaterials.materialGrade,
          rmNumber: rawMaterials.materialNumber,
          rmActive: rawMaterials.isActive,
          rmSizeId: rawMaterialSizes.id,
          rmSizeLabel: rawMaterialSizes.sizeLabel,
          rmSizeActive: rawMaterialSizes.isActive,
        })
        .from(bomLines)
        .leftJoin(parts, eq(parts.id, bomLines.componentPartId))
        .leftJoin(rawMaterials, eq(rawMaterials.id, bomLines.rawMaterialId))
        .leftJoin(rawMaterialSizes, eq(rawMaterialSizes.id, bomLines.rawMaterialSizeId))
        .where(eq(bomLines.bomRevisionId, revisionId))
        .orderBy(asc(bomLines.lineNumber), asc(bomLines.id));

      return rows.map((r) => ({
        id: r.id,
        bomRevisionId: r.bomRevisionId,
        lineNumber: r.lineNumber,
        componentType: r.componentType,
        quantityPerParent: r.quantityPerParent,
        uom: r.uom,
        scrapPct: r.scrapPct,
        makeBuy: r.makeBuy,
        notes: r.notes,
        componentPart: r.compPartId
          ? {
              id: r.compPartId,
              partNumber: r.compPartNumber ?? '',
              partDescription: r.compPartDesc ?? '',
              itemType: r.compPartItemType ?? 'MANUFACTURED',
              uom: r.compPartUom ?? 'NOS',
              isActive: r.compPartActive ?? false,
            }
          : null,
        rawMaterial: r.rmId
          ? {
              id: r.rmId,
              materialGrade: r.rmGrade ?? '',
              materialNumber: r.rmNumber,
              isActive: r.rmActive ?? false,
            }
          : null,
        rawMaterialSize: r.rmSizeId
          ? {
              id: r.rmSizeId,
              sizeLabel: r.rmSizeLabel ?? '',
              isActive: r.rmSizeActive ?? false,
            }
          : null,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));
    },

    async listRawLinesByRevisionIds(revisionIds, db = getDb()) {
      if (revisionIds.length === 0) return [];
      return db
        .select()
        .from(bomLines)
        .where(inArray(bomLines.bomRevisionId, [...revisionIds]))
        .orderBy(asc(bomLines.lineNumber), asc(bomLines.id));
    },

    async findLineById(lineId, revisionId, db = getDb()) {
      const [row] = await db
        .select()
        .from(bomLines)
        .where(and(eq(bomLines.id, lineId), eq(bomLines.bomRevisionId, revisionId)))
        .limit(1);
      return row ?? null;
    },

    async createLine(input, db = getDb()) {
      const [created] = await db.insert(bomLines).values(input).returning();
      if (!created) throw new Error('Failed to insert bom_lines row');
      return created;
    },

    async createManyLines(inputs, db = getDb()) {
      if (inputs.length === 0) return [];
      return db.insert(bomLines).values([...inputs]).returning();
    },

    async updateLine(lineId, revisionId, input, db = getDb()) {
      const [updated] = await db
        .update(bomLines)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(bomLines.id, lineId), eq(bomLines.bomRevisionId, revisionId)))
        .returning();
      return updated ?? null;
    },

    async deleteLine(lineId, revisionId, db = getDb()) {
      const deleted = await db
        .delete(bomLines)
        .where(and(eq(bomLines.id, lineId), eq(bomLines.bomRevisionId, revisionId)))
        .returning({ id: bomLines.id });
      return deleted.length > 0;
    },

    async findPartById(partId, db = getDb()) {
      const [row] = await db
        .select({
          id: parts.id,
          partNumber: parts.partNumber,
          partDescription: parts.partDescription,
          itemType: parts.itemType,
          uom: parts.uom,
          isActive: parts.isActive,
        })
        .from(parts)
        .where(eq(parts.id, partId))
        .limit(1);
      return row ?? null;
    },

    async findMaterialSizeById(sizeId, db = getDb()) {
      const [row] = await db
        .select({ id: rawMaterialSizes.id })
        .from(rawMaterialSizes)
        .where(eq(rawMaterialSizes.id, sizeId))
        .limit(1);
      return row ?? null;
    },

    async findMaterialAndSize(rawMaterialId, rawMaterialSizeId, db = getDb()) {
      const [row] = await db
        .select({
          rawMaterialId: rawMaterials.id,
          materialGrade: rawMaterials.materialGrade,
          materialNumber: rawMaterials.materialNumber,
          materialIsActive: rawMaterials.isActive,
          rawMaterialSizeId: rawMaterialSizes.id,
          sizeLabel: rawMaterialSizes.sizeLabel,
          sizeIsActive: rawMaterialSizes.isActive,
        })
        .from(rawMaterialSizes)
        .innerJoin(rawMaterials, eq(rawMaterials.id, rawMaterialSizes.rawMaterialId))
        .where(
          and(
            eq(rawMaterialSizes.id, rawMaterialSizeId),
            eq(rawMaterialSizes.rawMaterialId, rawMaterialId),
          ),
        )
        .limit(1);
      return row ?? null;
    },

    async listAllRelevantDependencyEdges(db = getDb()) {
      const rows = await db
        .select({
          parentBomId: bomHeaders.id,
          parentPartId: bomHeaders.parentPartId,
          revisionId: bomRevisions.id,
          revisionNumber: bomRevisions.revisionNumber,
          revisionStatus: bomRevisions.status,
          componentPartId: bomLines.componentPartId,
        })
        .from(bomLines)
        .innerJoin(bomRevisions, eq(bomRevisions.id, bomLines.bomRevisionId))
        .innerJoin(bomHeaders, eq(bomHeaders.id, bomRevisions.bomId))
        .where(
          and(
            eq(bomLines.componentType, 'PART'),
            sql`${bomLines.componentPartId} IS NOT NULL`,
            inArray(bomRevisions.status, ['ACTIVE', 'DRAFT']),
          ),
        );

      return rows
        .filter((r): r is typeof r & { componentPartId: string } => r.componentPartId !== null)
        .map((r) => ({
          parentBomId: r.parentBomId,
          parentPartId: r.parentPartId,
          revisionId: r.revisionId,
          revisionNumber: r.revisionNumber,
          revisionStatus: r.revisionStatus,
          componentPartId: r.componentPartId,
        }));
    },

    async countActiveBomUsagesOfPart(partId, excludeBomId, db = getDb()) {
      const conditions = [
        eq(bomLines.componentType, 'PART'),
        eq(bomLines.componentPartId, partId),
        eq(bomRevisions.status, 'ACTIVE'),
        eq(bomHeaders.isActive, true),
      ];
      if (excludeBomId) {
        conditions.push(ne(bomHeaders.id, excludeBomId));
      }
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(bomLines)
        .innerJoin(bomRevisions, eq(bomRevisions.id, bomLines.bomRevisionId))
        .innerJoin(bomHeaders, eq(bomHeaders.id, bomRevisions.bomId))
        .where(and(...conditions));
      return row?.count ?? 0;
    },

    async findDirectWhereUsedForParts(partIds, includeHistorical, db = getDb()) {
      if (partIds.length === 0) return [];
      const statusFilter = includeHistorical
        ? inArray(bomRevisions.status, ['ACTIVE', 'DRAFT', 'SUPERSEDED'])
        : eq(bomRevisions.status, 'ACTIVE');

      const rows = await db
        .select({
          bomId: bomHeaders.id,
          bomNumber: bomHeaders.bomNumber,
          bomIsActive: bomHeaders.isActive,
          parentPartId: parts.id,
          parentPartNumber: parts.partNumber,
          parentPartDesc: parts.partDescription,
          parentPartItemType: parts.itemType,
          parentPartUom: parts.uom,
          parentPartRev: parts.drawingRevision,
          parentPartActive: parts.isActive,
          revisionId: bomRevisions.id,
          revisionNumber: bomRevisions.revisionNumber,
          revisionStatus: bomRevisions.status,
          lineId: bomLines.id,
          lineNumber: bomLines.lineNumber,
          quantityPerParent: bomLines.quantityPerParent,
          uom: bomLines.uom,
          scrapPct: bomLines.scrapPct,
          makeBuy: bomLines.makeBuy,
        })
        .from(bomLines)
        .innerJoin(bomRevisions, eq(bomRevisions.id, bomLines.bomRevisionId))
        .innerJoin(bomHeaders, eq(bomHeaders.id, bomRevisions.bomId))
        .innerJoin(parts, eq(parts.id, bomHeaders.parentPartId))
        .where(
          and(
            eq(bomLines.componentType, 'PART'),
            inArray(bomLines.componentPartId, [...partIds]),
            statusFilter,
            ...(includeHistorical ? [] : [eq(bomHeaders.isActive, true)]),
          ),
        )
        .orderBy(asc(bomHeaders.bomNumber), desc(bomRevisions.revisionNumber), asc(bomLines.lineNumber));

      return rows.map((r) => ({
        level: 1,
        bomId: r.bomId,
        bomNumber: r.bomNumber,
        bomIsActive: r.bomIsActive,
        parentPart: {
          id: r.parentPartId,
          partNumber: r.parentPartNumber,
          partDescription: r.parentPartDesc,
          itemType: r.parentPartItemType,
          uom: r.parentPartUom,
          drawingRevision: r.parentPartRev,
          isActive: r.parentPartActive,
        },
        revisionId: r.revisionId,
        revisionNumber: r.revisionNumber,
        revisionStatus: r.revisionStatus,
        lineId: r.lineId,
        lineNumber: r.lineNumber,
        quantityPerParent: r.quantityPerParent,
        uom: r.uom,
        scrapPct: r.scrapPct,
        makeBuy: r.makeBuy,
      }));
    },

    async findDirectWhereUsedForMaterialSize(sizeId, includeHistorical, db = getDb()) {
      const statusFilter = includeHistorical
        ? inArray(bomRevisions.status, ['ACTIVE', 'DRAFT', 'SUPERSEDED'])
        : eq(bomRevisions.status, 'ACTIVE');

      const rows = await db
        .select({
          bomId: bomHeaders.id,
          bomNumber: bomHeaders.bomNumber,
          bomIsActive: bomHeaders.isActive,
          parentPartId: parts.id,
          parentPartNumber: parts.partNumber,
          parentPartDesc: parts.partDescription,
          parentPartItemType: parts.itemType,
          parentPartUom: parts.uom,
          parentPartRev: parts.drawingRevision,
          parentPartActive: parts.isActive,
          revisionId: bomRevisions.id,
          revisionNumber: bomRevisions.revisionNumber,
          revisionStatus: bomRevisions.status,
          lineId: bomLines.id,
          lineNumber: bomLines.lineNumber,
          quantityPerParent: bomLines.quantityPerParent,
          uom: bomLines.uom,
          scrapPct: bomLines.scrapPct,
          makeBuy: bomLines.makeBuy,
        })
        .from(bomLines)
        .innerJoin(bomRevisions, eq(bomRevisions.id, bomLines.bomRevisionId))
        .innerJoin(bomHeaders, eq(bomHeaders.id, bomRevisions.bomId))
        .innerJoin(parts, eq(parts.id, bomHeaders.parentPartId))
        .where(
          and(
            eq(bomLines.componentType, 'RAW_MATERIAL_SIZE'),
            eq(bomLines.rawMaterialSizeId, sizeId),
            statusFilter,
            ...(includeHistorical ? [] : [eq(bomHeaders.isActive, true)]),
          ),
        )
        .orderBy(asc(bomHeaders.bomNumber), desc(bomRevisions.revisionNumber), asc(bomLines.lineNumber));

      return rows.map((r) => ({
        level: 1,
        bomId: r.bomId,
        bomNumber: r.bomNumber,
        bomIsActive: r.bomIsActive,
        parentPart: {
          id: r.parentPartId,
          partNumber: r.parentPartNumber,
          partDescription: r.parentPartDesc,
          itemType: r.parentPartItemType,
          uom: r.parentPartUom,
          drawingRevision: r.parentPartRev,
          isActive: r.parentPartActive,
        },
        revisionId: r.revisionId,
        revisionNumber: r.revisionNumber,
        revisionStatus: r.revisionStatus,
        lineId: r.lineId,
        lineNumber: r.lineNumber,
        quantityPerParent: r.quantityPerParent,
        uom: r.uom,
        scrapPct: r.scrapPct,
        makeBuy: r.makeBuy,
      }));
    },
  };
}

export const bomRepository = createBomRepository();
