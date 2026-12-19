import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  gte,
  sql,
} from 'drizzle-orm';
import { getDb, type DatabaseTransaction, type DbExecutor } from '../../database/index.js';
import {
  organizations,
  shiftBreakIntervals,
  shiftDefinitionRevisions,
  shiftDefinitions,
} from '../../database/schema/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import type { NormalizedShiftBreakItem } from './shifts.time.js';
import type {
  ListShiftsFilters,
  ShiftBreakIntervalRecord,
  ShiftCategory,
  ShiftDefinitionDetail,
  ShiftDefinitionSummary,
  ShiftProductionDateAnchor,
  ShiftRevisionRecord,
} from './shifts.types.js';

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function normalizeDbClockTime(value: string): string {
  return value.slice(0, 5);
}

export interface CreateShiftRepoHeaderInput {
  shiftCode: string;
  shiftName: string;
  category: ShiftCategory;
  description: string | null;
  createdBy: string;
}

export interface CreateShiftRevisionRepoInput {
  shiftDefinitionId: string;
  revisionNumber: number;
  startTime: string;
  endTime: string;
  isOvernight: boolean;
  timezone: string;
  productionDateAnchor: ShiftProductionDateAnchor;
  grossDurationMinutes: number;
  paidBreakMinutes: number;
  unpaidBreakMinutes: number;
  netWorkingMinutes: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  changeReason: string | null;
  createdBy: string;
  breaks: NormalizedShiftBreakItem[];
}

export interface UpdateShiftHeaderMetaInput {
  shiftName?: string;
  category?: ShiftCategory;
  description?: string | null;
  updatedBy: string;
  updatedAt: Date;
}

export interface ShiftRepositoryContract {
  getOrganizationTimezone(tx?: DbExecutor): Promise<string | null>;
  findByCode(shiftCode: string, tx?: DbExecutor): Promise<{ id: string; shiftCode: string } | null>;
  findHeaderById(
    shiftId: string,
    tx?: DbExecutor,
  ): Promise<Omit<ShiftDefinitionSummary, 'currentRevision'> | null>;
  lockHeaderByIdForUpdate(
    shiftId: string,
    tx: DatabaseTransaction,
  ): Promise<Omit<ShiftDefinitionSummary, 'currentRevision'> | null>;
  findDetailById(shiftId: string, tx?: DbExecutor): Promise<ShiftDefinitionDetail | null>;
  listRevisionsByShiftId(shiftId: string, tx?: DbExecutor): Promise<ShiftRevisionRecord[]>;
  listShifts(
    filters: ListShiftsFilters,
    tx?: DbExecutor,
  ): Promise<{ items: ShiftDefinitionSummary[]; meta: PaginationMeta }>;
  createShiftWithInitialRevision(
    header: CreateShiftRepoHeaderInput,
    revision: Omit<CreateShiftRevisionRepoInput, 'shiftDefinitionId' | 'revisionNumber'>,
    tx: DatabaseTransaction,
  ): Promise<string>;
  updateShiftHeaderMeta(
    shiftId: string,
    updates: UpdateShiftHeaderMetaInput,
    tx: DatabaseTransaction,
  ): Promise<void>;
  supersedeAndCreateRevision(
    shiftId: string,
    previousRevisionId: string,
    previousRevisionEffectiveToUpdate: string | null | undefined,
    newRevision: Omit<CreateShiftRevisionRepoInput, 'shiftDefinitionId'>,
    headerUpdates: Partial<Pick<UpdateShiftHeaderMetaInput, 'shiftName' | 'category' | 'description'>> & {
      updatedBy: string;
      updatedAt: Date;
    },
    tx: DatabaseTransaction,
  ): Promise<ShiftRevisionRecord>;
  setShiftActiveState(
    shiftId: string,
    input: {
      isActive: boolean;
      deactivatedEffectiveDate: string | null;
      deactivatedAt: Date | null;
      deactivatedBy: string | null;
      deactivationReason: string | null;
      updatedBy: string;
      updatedAt: Date;
    },
    tx: DatabaseTransaction,
  ): Promise<void>;
}

function mapBreakRow(row: typeof shiftBreakIntervals.$inferSelect): ShiftBreakIntervalRecord {
  return {
    id: row.id,
    shiftRevisionId: row.shiftRevisionId,
    breakName: row.breakName,
    startTime: normalizeDbClockTime(row.startTime),
    endTime: normalizeDbClockTime(row.endTime),
    startOffsetMinutes: row.startOffsetMinutes,
    endOffsetMinutes: row.endOffsetMinutes,
    durationMinutes: row.durationMinutes,
    isPaid: row.isPaid,
    displayOrder: row.displayOrder,
    createdAt: row.createdAt,
  };
}

function mapRevisionRow(
  row: typeof shiftDefinitionRevisions.$inferSelect,
  breaks: ShiftBreakIntervalRecord[],
): ShiftRevisionRecord {
  return {
    id: row.id,
    shiftDefinitionId: row.shiftDefinitionId,
    revisionNumber: row.revisionNumber,
    status: row.status,
    startTime: normalizeDbClockTime(row.startTime),
    endTime: normalizeDbClockTime(row.endTime),
    isOvernight: row.isOvernight,
    timezone: row.timezone,
    productionDateAnchor: row.productionDateAnchor,
    grossDurationMinutes: row.grossDurationMinutes,
    paidBreakMinutes: row.paidBreakMinutes,
    unpaidBreakMinutes: row.unpaidBreakMinutes,
    netWorkingMinutes: row.netWorkingMinutes,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    changeReason: row.changeReason,
    supersededAt: row.supersededAt,
    supersededBy: row.supersededBy,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    breaks,
  };
}

export function createShiftRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): ShiftRepositoryContract {
  const exec = (tx?: DbExecutor) => tx ?? getExecutor();

  async function loadBreaksByRevisionIds(
    revisionIds: string[],
    db: DbExecutor,
  ): Promise<Map<string, ShiftBreakIntervalRecord[]>> {
    const map = new Map<string, ShiftBreakIntervalRecord[]>();
    if (revisionIds.length === 0) return map;

    const rows = await db
      .select()
      .from(shiftBreakIntervals)
      .where(inArray(shiftBreakIntervals.shiftRevisionId, revisionIds))
      .orderBy(asc(shiftBreakIntervals.displayOrder), asc(shiftBreakIntervals.startOffsetMinutes));

    for (const row of rows) {
      const list = map.get(row.shiftRevisionId) ?? [];
      list.push(mapBreakRow(row));
      map.set(row.shiftRevisionId, list);
    }
    return map;
  }

  return {
    async getOrganizationTimezone(tx?: DbExecutor): Promise<string | null> {
      const db = exec(tx);
      const rows = await db
        .select({ timezone: organizations.timezone })
        .from(organizations)
        .where(eq(organizations.isActive, true))
        .limit(10);

      if (rows.length === 0) return null;

      const distinctTimezones = new Set(
        rows.map((r) => (typeof r.timezone === 'string' ? r.timezone.trim() : '')).filter(Boolean),
      );
      if (distinctTimezones.size === 0) return null;
      if (distinctTimezones.size > 1) {
        throw ApiError.conflict(
          'Multiple active organizations have conflicting timezones; shift timezone cannot be resolved safely',
        );
      }
      return [...distinctTimezones][0]!;
    },

    async findByCode(shiftCode: string, tx?: DbExecutor) {
      const db = exec(tx);
      const normalized = shiftCode.trim().toLowerCase();
      const [row] = await db
        .select({ id: shiftDefinitions.id, shiftCode: shiftDefinitions.shiftCode })
        .from(shiftDefinitions)
        .where(sql`lower(${shiftDefinitions.shiftCode}) = ${normalized}`)
        .limit(1);
      return row ?? null;
    },

    async findHeaderById(shiftId: string, tx?: DbExecutor) {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(shiftDefinitions)
        .where(eq(shiftDefinitions.id, shiftId))
        .limit(1);
      return row ?? null;
    },

    async lockHeaderByIdForUpdate(shiftId: string, tx: DatabaseTransaction) {
      const [row] = await tx
        .select()
        .from(shiftDefinitions)
        .where(eq(shiftDefinitions.id, shiftId))
        .for('update');
      return row ?? null;
    },

    async findDetailById(shiftId: string, tx?: DbExecutor): Promise<ShiftDefinitionDetail | null> {
      const db = exec(tx);
      const [header] = await db
        .select()
        .from(shiftDefinitions)
        .where(eq(shiftDefinitions.id, shiftId))
        .limit(1);

      if (!header) return null;

      let currentRevision: ShiftRevisionRecord | null = null;
      if (header.currentRevisionId) {
        const [rev] = await db
          .select()
          .from(shiftDefinitionRevisions)
          .where(eq(shiftDefinitionRevisions.id, header.currentRevisionId))
          .limit(1);
        if (rev) {
          const breaksMap = await loadBreaksByRevisionIds([rev.id], db);
          currentRevision = mapRevisionRow(rev, breaksMap.get(rev.id) ?? []);
        }
      }

      return { ...header, currentRevision };
    },

    async listRevisionsByShiftId(
      shiftId: string,
      tx?: DbExecutor,
    ): Promise<ShiftRevisionRecord[]> {
      const db = exec(tx);
      const revs = await db
        .select()
        .from(shiftDefinitionRevisions)
        .where(eq(shiftDefinitionRevisions.shiftDefinitionId, shiftId))
        .orderBy(desc(shiftDefinitionRevisions.revisionNumber));

      const breaksMap = await loadBreaksByRevisionIds(
        revs.map((r) => r.id),
        db,
      );
      return revs.map((r) => mapRevisionRow(r, breaksMap.get(r.id) ?? []));
    },

    async listShifts(
      filters: ListShiftsFilters,
      tx?: DbExecutor,
    ): Promise<{ items: ShiftDefinitionSummary[]; meta: PaginationMeta }> {
      const db = exec(tx);
      const conditions = [];

      if (filters.category) {
        conditions.push(eq(shiftDefinitions.category, filters.category));
      }
      if (typeof filters.isActive === 'boolean') {
        conditions.push(eq(shiftDefinitions.isActive, filters.isActive));
      }
      if (typeof filters.isOvernight === 'boolean') {
        conditions.push(eq(shiftDefinitionRevisions.isOvernight, filters.isOvernight));
      }
      if (filters.asOfDate) {
        conditions.push(lte(shiftDefinitionRevisions.effectiveFrom, filters.asOfDate));
        conditions.push(
          or(
            isNull(shiftDefinitionRevisions.effectiveTo),
            gte(shiftDefinitionRevisions.effectiveTo, filters.asOfDate),
          ),
        );
      }
      if (filters.search) {
        const pattern = `%${escapeLikePattern(filters.search)}%`;
        conditions.push(
          or(
            ilike(shiftDefinitions.shiftCode, pattern),
            ilike(shiftDefinitions.shiftName, pattern),
          ),
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      // When asOfDate is supplied, resolve whichever revision covers that date (historical or active);
      // otherwise return the current revision pointer directly.
      const revisionJoinCondition = filters.asOfDate
        ? eq(shiftDefinitions.id, shiftDefinitionRevisions.shiftDefinitionId)
        : eq(shiftDefinitions.currentRevisionId, shiftDefinitionRevisions.id);

      const [countRow] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(shiftDefinitions)
        .innerJoin(shiftDefinitionRevisions, revisionJoinCondition)
        .where(whereClause);

      const total = countRow?.total ?? 0;

      const rows = await db
        .select({
          header: shiftDefinitions,
          revision: shiftDefinitionRevisions,
        })
        .from(shiftDefinitions)
        .innerJoin(shiftDefinitionRevisions, revisionJoinCondition)
        .where(whereClause)
        .orderBy(asc(shiftDefinitions.shiftCode), asc(shiftDefinitions.id))
        .limit(filters.limit)
        .offset(offset);

      const breaksMap = await loadBreaksByRevisionIds(
        rows.map((r) => r.revision.id),
        db,
      );

      const items: ShiftDefinitionSummary[] = rows.map(({ header, revision }) => ({
        ...header,
        currentRevision: mapRevisionRow(revision, breaksMap.get(revision.id) ?? []),
      }));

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

    async createShiftWithInitialRevision(header, revision, tx): Promise<string> {
      const [insertedHeader] = await tx
        .insert(shiftDefinitions)
        .values({
          shiftCode: header.shiftCode,
          shiftName: header.shiftName,
          category: header.category,
          description: header.description,
          isActive: true,
          createdBy: header.createdBy,
          updatedBy: header.createdBy,
        })
        .returning();

      const [insertedRev] = await tx
        .insert(shiftDefinitionRevisions)
        .values({
          shiftDefinitionId: insertedHeader!.id,
          revisionNumber: 1,
          status: 'ACTIVE',
          startTime: revision.startTime,
          endTime: revision.endTime,
          isOvernight: revision.isOvernight,
          timezone: revision.timezone,
          productionDateAnchor: revision.productionDateAnchor,
          grossDurationMinutes: revision.grossDurationMinutes,
          paidBreakMinutes: revision.paidBreakMinutes,
          unpaidBreakMinutes: revision.unpaidBreakMinutes,
          netWorkingMinutes: revision.netWorkingMinutes,
          effectiveFrom: revision.effectiveFrom,
          effectiveTo: revision.effectiveTo,
          changeReason: revision.changeReason ?? 'Initial shift definition revision',
          createdBy: revision.createdBy,
        })
        .returning();

      if (revision.breaks.length > 0) {
        await tx.insert(shiftBreakIntervals).values(
          revision.breaks.map((b) => ({
            shiftRevisionId: insertedRev!.id,
            breakName: b.breakName,
            startTime: b.startTime,
            endTime: b.endTime,
            startOffsetMinutes: b.startOffsetMinutes,
            endOffsetMinutes: b.endOffsetMinutes,
            durationMinutes: b.durationMinutes,
            isPaid: b.isPaid,
            displayOrder: b.displayOrder,
          })),
        );
      }

      await tx
        .update(shiftDefinitions)
        .set({ currentRevisionId: insertedRev!.id })
        .where(eq(shiftDefinitions.id, insertedHeader!.id));

      return insertedHeader!.id;
    },

    async updateShiftHeaderMeta(shiftId, updates, tx): Promise<void> {
      await tx
        .update(shiftDefinitions)
        .set({
          ...(updates.shiftName !== undefined ? { shiftName: updates.shiftName } : {}),
          ...(updates.category !== undefined ? { category: updates.category } : {}),
          ...(updates.description !== undefined ? { description: updates.description } : {}),
          updatedBy: updates.updatedBy,
          updatedAt: updates.updatedAt,
        })
        .where(eq(shiftDefinitions.id, shiftId));
    },

    async supersedeAndCreateRevision(
      shiftId,
      previousRevisionId,
      previousRevisionEffectiveToUpdate,
      newRevision,
      headerUpdates,
      tx,
    ): Promise<ShiftRevisionRecord> {
      await tx
        .update(shiftDefinitionRevisions)
        .set({
          status: 'SUPERSEDED',
          supersededAt: headerUpdates.updatedAt,
          supersededBy: headerUpdates.updatedBy,
          ...(previousRevisionEffectiveToUpdate !== undefined
            ? { effectiveTo: previousRevisionEffectiveToUpdate }
            : {}),
        })
        .where(eq(shiftDefinitionRevisions.id, previousRevisionId));

      const [insertedRev] = await tx
        .insert(shiftDefinitionRevisions)
        .values({
          shiftDefinitionId: shiftId,
          revisionNumber: newRevision.revisionNumber,
          status: 'ACTIVE',
          startTime: newRevision.startTime,
          endTime: newRevision.endTime,
          isOvernight: newRevision.isOvernight,
          timezone: newRevision.timezone,
          productionDateAnchor: newRevision.productionDateAnchor,
          grossDurationMinutes: newRevision.grossDurationMinutes,
          paidBreakMinutes: newRevision.paidBreakMinutes,
          unpaidBreakMinutes: newRevision.unpaidBreakMinutes,
          netWorkingMinutes: newRevision.netWorkingMinutes,
          effectiveFrom: newRevision.effectiveFrom,
          effectiveTo: newRevision.effectiveTo,
          changeReason: newRevision.changeReason,
          createdBy: newRevision.createdBy,
        })
        .returning();

      let breakRows: Array<typeof shiftBreakIntervals.$inferSelect> = [];
      if (newRevision.breaks.length > 0) {
        breakRows = await tx
          .insert(shiftBreakIntervals)
          .values(
            newRevision.breaks.map((b) => ({
              shiftRevisionId: insertedRev!.id,
              breakName: b.breakName,
              startTime: b.startTime,
              endTime: b.endTime,
              startOffsetMinutes: b.startOffsetMinutes,
              endOffsetMinutes: b.endOffsetMinutes,
              durationMinutes: b.durationMinutes,
              isPaid: b.isPaid,
              displayOrder: b.displayOrder,
            })),
          )
          .returning();
      }

      await tx
        .update(shiftDefinitions)
        .set({
          currentRevisionId: insertedRev!.id,
          ...(headerUpdates.shiftName !== undefined ? { shiftName: headerUpdates.shiftName } : {}),
          ...(headerUpdates.category !== undefined ? { category: headerUpdates.category } : {}),
          ...(headerUpdates.description !== undefined ? { description: headerUpdates.description } : {}),
          updatedBy: headerUpdates.updatedBy,
          updatedAt: headerUpdates.updatedAt,
        })
        .where(eq(shiftDefinitions.id, shiftId));

      return mapRevisionRow(
        insertedRev!,
        breakRows
          .map(mapBreakRow)
          .sort((a, b) => a.displayOrder - b.displayOrder),
      );
    },

    async setShiftActiveState(shiftId, input, tx): Promise<void> {
      await tx
        .update(shiftDefinitions)
        .set({
          isActive: input.isActive,
          deactivatedEffectiveDate: input.deactivatedEffectiveDate,
          deactivatedAt: input.deactivatedAt,
          deactivatedBy: input.deactivatedBy,
          deactivationReason: input.deactivationReason,
          updatedBy: input.updatedBy,
          updatedAt: input.updatedAt,
        })
        .where(eq(shiftDefinitions.id, shiftId));
    },
  };
}

export const shiftRepository = createShiftRepository();
