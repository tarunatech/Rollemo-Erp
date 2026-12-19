import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import { getDb, type DatabaseTransaction, type DbExecutor } from '../../database/index.js';
import {
  organizations,
  shiftBreakIntervals,
  shiftCalendarExceptions,
  shiftCalendarHolidays,
  shiftCalendarShiftSchedules,
  shiftCalendarWeeklyOffRules,
  shiftCalendars,
  employeeShiftAssignments,
  shiftDefinitionRevisions,
  shiftDefinitions,
} from '../../database/schema/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import type {
  ShiftBreakIntervalRecord,
  ShiftRevisionRecord,
} from './shifts.types.js';
import type {
  ShiftCalendarDetail,
  ShiftCalendarExceptionRecord,
  ShiftCalendarExceptionType,
  ShiftCalendarHolidayRecord,
  ShiftCalendarRecord,
  ShiftCalendarScheduleRecord,
  ShiftHolidayType,
  ShiftSummaryRef,
  ShiftWeeklyOffRecurrence,
  ShiftWithRevisionsForResolution,
  WeeklyOffRuleRecord,
} from './shiftCalendars.types.js';
import type { ListCalendarRulesQuery, ListCalendarsQuery } from './shiftCalendars.validation.js';

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function normalizeDbClockTime(value: string): string {
  return value.slice(0, 5);
}

export interface CreateCalendarRepoInput {
  calendarCode: string;
  calendarName: string;
  description: string | null;
  isDefault: boolean;
  timezone: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdBy: string;
}

export interface UpdateCalendarRepoInput {
  calendarName?: string;
  description?: string | null;
  isDefault?: boolean;
  effectiveTo?: string | null;
  updatedBy: string;
  updatedAt: Date;
}

export interface ShiftCalendarRepositoryContract {
  getOrganizationTimezone(tx?: DbExecutor): Promise<string | null>;
  findCalendarByCode(calendarCode: string, tx?: DbExecutor): Promise<ShiftCalendarRecord | null>;
  findCalendarById(calendarId: string, tx?: DbExecutor): Promise<ShiftCalendarRecord | null>;
  findActiveDefaultCalendar(tx?: DbExecutor): Promise<ShiftCalendarRecord | null>;
  lockCalendarByIdForUpdate(
    calendarId: string,
    tx: DatabaseTransaction,
  ): Promise<ShiftCalendarRecord | null>;
  findShiftSummaryById(shiftId: string, tx?: DbExecutor): Promise<ShiftSummaryRef | null>;
  listCalendars(
    filters: ListCalendarsQuery,
    tx?: DbExecutor,
  ): Promise<{ items: ShiftCalendarRecord[]; meta: PaginationMeta }>;
  findCalendarDetailById(calendarId: string, tx?: DbExecutor): Promise<ShiftCalendarDetail | null>;
  createCalendar(input: CreateCalendarRepoInput, tx: DatabaseTransaction): Promise<ShiftCalendarRecord>;
  updateCalendar(
    calendarId: string,
    updates: UpdateCalendarRepoInput,
    tx: DatabaseTransaction,
  ): Promise<ShiftCalendarRecord>;
  setCalendarActiveState(
    calendarId: string,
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
  ): Promise<ShiftCalendarRecord>;
  countActiveChildrenExceedingEffectiveTo(
    calendarId: string,
    effectiveTo: string,
    tx: DatabaseTransaction,
  ): Promise<{
    holidays: number;
    exceptions: number;
    weeklyOffRules: number;
    shiftSchedules: number;
    shiftAssignments: number;
  }>;
  listWeeklyOffRules(
    calendarId: string,
    filters: ListCalendarRulesQuery,
    tx?: DbExecutor,
  ): Promise<{ items: WeeklyOffRuleRecord[]; meta: PaginationMeta }>;
  findWeeklyOffRuleById(
    calendarId: string,
    ruleId: string,
    tx?: DbExecutor,
  ): Promise<WeeklyOffRuleRecord | null>;
  createWeeklyOffRule(
    input: {
      calendarId: string;
      shiftDefinitionId: string | null;
      isoWeekday: number;
      recurrencePattern: ShiftWeeklyOffRecurrence;
      effectiveFrom: string;
      effectiveTo: string | null;
      reason: string;
      createdBy: string;
    },
    tx: DatabaseTransaction,
  ): Promise<WeeklyOffRuleRecord>;
  closeWeeklyOffRule(
    ruleId: string,
    input: {
      effectiveTo: string;
      closedAt: Date;
      closedBy: string;
      closeReason: string;
    },
    tx: DatabaseTransaction,
  ): Promise<WeeklyOffRuleRecord>;
  listShiftSchedules(
    calendarId: string,
    filters: ListCalendarRulesQuery,
    tx?: DbExecutor,
  ): Promise<{ items: ShiftCalendarScheduleRecord[]; meta: PaginationMeta }>;
  findShiftScheduleById(
    calendarId: string,
    scheduleId: string,
    tx?: DbExecutor,
  ): Promise<ShiftCalendarScheduleRecord | null>;
  createShiftSchedule(
    input: {
      calendarId: string;
      shiftDefinitionId: string;
      isoWeekday: number | null;
      effectiveFrom: string;
      effectiveTo: string | null;
      reason: string;
      createdBy: string;
    },
    tx: DatabaseTransaction,
  ): Promise<ShiftCalendarScheduleRecord>;
  closeShiftSchedule(
    scheduleId: string,
    input: {
      effectiveTo: string;
      closedAt: Date;
      closedBy: string;
      closeReason: string;
    },
    tx: DatabaseTransaction,
  ): Promise<ShiftCalendarScheduleRecord>;
  listHolidays(
    calendarId: string,
    filters: ListCalendarRulesQuery,
    tx?: DbExecutor,
  ): Promise<{ items: ShiftCalendarHolidayRecord[]; meta: PaginationMeta }>;
  findHolidayById(
    calendarId: string,
    holidayId: string,
    tx?: DbExecutor,
  ): Promise<ShiftCalendarHolidayRecord | null>;
  createHoliday(
    input: {
      calendarId: string;
      holidayDate: string;
      holidayName: string;
      description: string | null;
      holidayType: ShiftHolidayType;
      shiftDefinitionId: string | null;
      createdBy: string;
    },
    tx: DatabaseTransaction,
  ): Promise<ShiftCalendarHolidayRecord>;
  cancelHoliday(
    holidayId: string,
    input: {
      cancelledAt: Date;
      cancelledBy: string;
      cancellationReason: string;
    },
    tx: DatabaseTransaction,
  ): Promise<ShiftCalendarHolidayRecord>;
  listExceptions(
    calendarId: string,
    filters: ListCalendarRulesQuery,
    tx?: DbExecutor,
  ): Promise<{ items: ShiftCalendarExceptionRecord[]; meta: PaginationMeta }>;
  findExceptionById(
    calendarId: string,
    exceptionId: string,
    tx?: DbExecutor,
  ): Promise<ShiftCalendarExceptionRecord | null>;
  createException(
    input: {
      calendarId: string;
      exceptionDate: string;
      exceptionType: ShiftCalendarExceptionType;
      targetShiftDefinitionId: string | null;
      substituteShiftDefinitionId: string | null;
      reason: string;
      createdBy: string;
    },
    tx: DatabaseTransaction,
  ): Promise<ShiftCalendarExceptionRecord>;
  revokeException(
    exceptionId: string,
    input: {
      revokedAt: Date;
      revokedBy: string;
      revocationReason: string;
    },
    tx: DatabaseTransaction,
  ): Promise<ShiftCalendarExceptionRecord>;
  loadResolutionDataForRange(
    calendarId: string,
    fromDate: string,
    toDate: string,
    explicitShiftId?: string,
    tx?: DbExecutor,
  ): Promise<{
    weeklyOffRules: WeeklyOffRuleRecord[];
    shiftSchedules: ShiftCalendarScheduleRecord[];
    holidays: ShiftCalendarHolidayRecord[];
    exceptions: ShiftCalendarExceptionRecord[];
    shiftsById: Map<string, ShiftWithRevisionsForResolution>;
  }>;
}

export function createShiftCalendarRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): ShiftCalendarRepositoryContract {
  const exec = (tx?: DbExecutor) => tx ?? getExecutor();

  async function loadShiftSummariesMap(
    shiftIds: string[],
    db: DbExecutor,
  ): Promise<Map<string, ShiftSummaryRef>> {
    const map = new Map<string, ShiftSummaryRef>();
    const uniqueIds = [...new Set(shiftIds.filter(Boolean))];
    if (uniqueIds.length === 0) return map;

    const rows = await db
      .select({
        id: shiftDefinitions.id,
        shiftCode: shiftDefinitions.shiftCode,
        shiftName: shiftDefinitions.shiftName,
        category: shiftDefinitions.category,
        isActive: shiftDefinitions.isActive,
      })
      .from(shiftDefinitions)
      .where(inArray(shiftDefinitions.id, uniqueIds));

    for (const r of rows) {
      map.set(r.id, {
        shiftDefinitionId: r.id,
        shiftCode: r.shiftCode,
        shiftName: r.shiftName,
        category: r.category,
        isActive: r.isActive,
      });
    }
    return map;
  }

  async function loadShiftsWithRevisionsMap(
    shiftIds: string[],
    db: DbExecutor,
  ): Promise<Map<string, ShiftWithRevisionsForResolution>> {
    const map = new Map<string, ShiftWithRevisionsForResolution>();
    const uniqueIds = [...new Set(shiftIds.filter(Boolean))];
    if (uniqueIds.length === 0) return map;

    const shiftRows = await db
      .select()
      .from(shiftDefinitions)
      .where(inArray(shiftDefinitions.id, uniqueIds));

    if (shiftRows.length === 0) return map;

    const revRows = await db
      .select()
      .from(shiftDefinitionRevisions)
      .where(inArray(shiftDefinitionRevisions.shiftDefinitionId, uniqueIds))
      .orderBy(desc(shiftDefinitionRevisions.revisionNumber));

    const revIds = revRows.map((r) => r.id);
    const breaksMap = new Map<string, ShiftBreakIntervalRecord[]>();
    if (revIds.length > 0) {
      const breakRows = await db
        .select()
        .from(shiftBreakIntervals)
        .where(inArray(shiftBreakIntervals.shiftRevisionId, revIds))
        .orderBy(asc(shiftBreakIntervals.displayOrder), asc(shiftBreakIntervals.startOffsetMinutes));

      for (const b of breakRows) {
        const list = breaksMap.get(b.shiftRevisionId) ?? [];
        list.push({
          id: b.id,
          shiftRevisionId: b.shiftRevisionId,
          breakName: b.breakName,
          startTime: normalizeDbClockTime(b.startTime),
          endTime: normalizeDbClockTime(b.endTime),
          startOffsetMinutes: b.startOffsetMinutes,
          endOffsetMinutes: b.endOffsetMinutes,
          durationMinutes: b.durationMinutes,
          isPaid: b.isPaid,
          displayOrder: b.displayOrder,
          createdAt: b.createdAt,
        });
        breaksMap.set(b.shiftRevisionId, list);
      }
    }

    const revsByShift = new Map<string, ShiftRevisionRecord[]>();
    for (const r of revRows) {
      const list = revsByShift.get(r.shiftDefinitionId) ?? [];
      list.push({
        id: r.id,
        shiftDefinitionId: r.shiftDefinitionId,
        revisionNumber: r.revisionNumber,
        status: r.status,
        startTime: normalizeDbClockTime(r.startTime),
        endTime: normalizeDbClockTime(r.endTime),
        isOvernight: r.isOvernight,
        timezone: r.timezone,
        productionDateAnchor: r.productionDateAnchor,
        grossDurationMinutes: r.grossDurationMinutes,
        paidBreakMinutes: r.paidBreakMinutes,
        unpaidBreakMinutes: r.unpaidBreakMinutes,
        netWorkingMinutes: r.netWorkingMinutes,
        effectiveFrom: r.effectiveFrom,
        effectiveTo: r.effectiveTo,
        changeReason: r.changeReason,
        supersededAt: r.supersededAt,
        supersededBy: r.supersededBy,
        createdBy: r.createdBy,
        createdAt: r.createdAt,
        breaks: breaksMap.get(r.id) ?? [],
      });
      revsByShift.set(r.shiftDefinitionId, list);
    }

    for (const s of shiftRows) {
      map.set(s.id, {
        id: s.id,
        shiftCode: s.shiftCode,
        shiftName: s.shiftName,
        category: s.category,
        isActive: s.isActive,
        deactivatedEffectiveDate: s.deactivatedEffectiveDate,
        deactivatedAt: s.deactivatedAt,
        revisions: revsByShift.get(s.id) ?? [],
      });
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
      const distinct = new Set(
        rows.map((r) => (typeof r.timezone === 'string' ? r.timezone.trim() : '')).filter(Boolean),
      );
      if (distinct.size === 0) return null;
      if (distinct.size > 1) {
        throw ApiError.conflict(
          'Multiple active organizations have conflicting timezones; calendar timezone cannot be resolved safely',
        );
      }
      return [...distinct][0]!;
    },

    async findCalendarByCode(calendarCode, tx) {
      const db = exec(tx);
      const norm = calendarCode.trim().toLowerCase();
      const [row] = await db
        .select()
        .from(shiftCalendars)
        .where(sql`lower(${shiftCalendars.calendarCode}) = ${norm}`)
        .limit(1);
      return row ?? null;
    },

    async findCalendarById(calendarId, tx) {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(shiftCalendars)
        .where(eq(shiftCalendars.id, calendarId))
        .limit(1);
      return row ?? null;
    },

    async findActiveDefaultCalendar(tx) {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(shiftCalendars)
        .where(and(eq(shiftCalendars.isDefault, true), eq(shiftCalendars.isActive, true)))
        .limit(1);
      return row ?? null;
    },

    async lockCalendarByIdForUpdate(calendarId, tx) {
      const [row] = await tx
        .select()
        .from(shiftCalendars)
        .where(eq(shiftCalendars.id, calendarId))
        .for('update');
      return row ?? null;
    },

    async findShiftSummaryById(shiftId, tx) {
      const db = exec(tx);
      const map = await loadShiftSummariesMap([shiftId], db);
      return map.get(shiftId) ?? null;
    },

    async listCalendars(filters, tx) {
      const db = exec(tx);
      const conditions = [];
      if (typeof filters.isActive === 'boolean') {
        conditions.push(eq(shiftCalendars.isActive, filters.isActive));
      }
      if (typeof filters.isDefault === 'boolean') {
        conditions.push(eq(shiftCalendars.isDefault, filters.isDefault));
      }
      if (filters.asOfDate) {
        conditions.push(lte(shiftCalendars.effectiveFrom, filters.asOfDate));
        conditions.push(
          or(isNull(shiftCalendars.effectiveTo), gte(shiftCalendars.effectiveTo, filters.asOfDate)),
        );
      }
      if (filters.search) {
        const pattern = `%${escapeLikePattern(filters.search)}%`;
        conditions.push(
          or(
            ilike(shiftCalendars.calendarCode, pattern),
            ilike(shiftCalendars.calendarName, pattern),
          ),
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const [countRow] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(shiftCalendars)
        .where(whereClause);
      const total = countRow?.total ?? 0;

      const items = await db
        .select()
        .from(shiftCalendars)
        .where(whereClause)
        .orderBy(desc(shiftCalendars.isDefault), asc(shiftCalendars.calendarCode), asc(shiftCalendars.id))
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

    async findCalendarDetailById(calendarId, tx) {
      const db = exec(tx);
      const cal = await this.findCalendarById(calendarId, db);
      if (!cal) return null;

      const [woRes, schedRes, holRes, excRes] = await Promise.all([
        this.listWeeklyOffRules(calendarId, { page: 1, limit: 200 }, db),
        this.listShiftSchedules(calendarId, { page: 1, limit: 200 }, db),
        this.listHolidays(calendarId, { page: 1, limit: 200 }, db),
        this.listExceptions(calendarId, { page: 1, limit: 200 }, db),
      ]);

      return {
        ...cal,
        weeklyOffRules: woRes.items,
        shiftSchedules: schedRes.items,
        holidays: holRes.items,
        exceptions: excRes.items,
      };
    },

    async createCalendar(input, tx) {
      const [inserted] = await tx
        .insert(shiftCalendars)
        .values({
          calendarCode: input.calendarCode,
          calendarName: input.calendarName,
          description: input.description,
          isDefault: input.isDefault,
          timezone: input.timezone,
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo,
          isActive: true,
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
        })
        .returning();
      return inserted!;
    },

    async updateCalendar(calendarId, updates, tx) {
      const [updated] = await tx
        .update(shiftCalendars)
        .set({
          ...(updates.calendarName !== undefined ? { calendarName: updates.calendarName } : {}),
          ...(updates.description !== undefined ? { description: updates.description } : {}),
          ...(updates.isDefault !== undefined ? { isDefault: updates.isDefault } : {}),
          ...(updates.effectiveTo !== undefined ? { effectiveTo: updates.effectiveTo } : {}),
          updatedBy: updates.updatedBy,
          updatedAt: updates.updatedAt,
        })
        .where(eq(shiftCalendars.id, calendarId))
        .returning();
      return updated!;
    },

    async setCalendarActiveState(calendarId, input, tx) {
      const [updated] = await tx
        .update(shiftCalendars)
        .set({
          isActive: input.isActive,
          deactivatedEffectiveDate: input.deactivatedEffectiveDate,
          deactivatedAt: input.deactivatedAt,
          deactivatedBy: input.deactivatedBy,
          deactivationReason: input.deactivationReason,
          updatedBy: input.updatedBy,
          updatedAt: input.updatedAt,
        })
        .where(eq(shiftCalendars.id, calendarId))
        .returning();
      return updated!;
    },

    async countActiveChildrenExceedingEffectiveTo(calendarId, effectiveTo, tx) {
      const [[hol], [exc], [wo], [sched], [assign]] = await Promise.all([
        tx
          .select({ count: sql<number>`count(*)::int` })
          .from(shiftCalendarHolidays)
          .where(
            and(
              eq(shiftCalendarHolidays.calendarId, calendarId),
              eq(shiftCalendarHolidays.isActive, true),
              sql`${shiftCalendarHolidays.holidayDate} > ${effectiveTo}`,
            ),
          ),
        tx
          .select({ count: sql<number>`count(*)::int` })
          .from(shiftCalendarExceptions)
          .where(
            and(
              eq(shiftCalendarExceptions.calendarId, calendarId),
              eq(shiftCalendarExceptions.isActive, true),
              sql`${shiftCalendarExceptions.exceptionDate} > ${effectiveTo}`,
            ),
          ),
        tx
          .select({ count: sql<number>`count(*)::int` })
          .from(shiftCalendarWeeklyOffRules)
          .where(
            and(
              eq(shiftCalendarWeeklyOffRules.calendarId, calendarId),
              eq(shiftCalendarWeeklyOffRules.isActive, true),
              sql`(${shiftCalendarWeeklyOffRules.effectiveFrom} > ${effectiveTo} OR (${shiftCalendarWeeklyOffRules.effectiveTo} IS NOT NULL AND ${shiftCalendarWeeklyOffRules.effectiveTo} > ${effectiveTo}))`,
            ),
          ),
        tx
          .select({ count: sql<number>`count(*)::int` })
          .from(shiftCalendarShiftSchedules)
          .where(
            and(
              eq(shiftCalendarShiftSchedules.calendarId, calendarId),
              eq(shiftCalendarShiftSchedules.isActive, true),
              sql`(${shiftCalendarShiftSchedules.effectiveFrom} > ${effectiveTo} OR (${shiftCalendarShiftSchedules.effectiveTo} IS NOT NULL AND ${shiftCalendarShiftSchedules.effectiveTo} > ${effectiveTo}))`,
            ),
          ),
        tx
          .select({ count: sql<number>`count(*)::int` })
          .from(employeeShiftAssignments)
          .where(
            and(
              eq(employeeShiftAssignments.calendarId, calendarId),
              eq(employeeShiftAssignments.status, 'ACTIVE'),
              sql`(${employeeShiftAssignments.effectiveFrom} > ${effectiveTo} OR (${employeeShiftAssignments.effectiveTo} IS NOT NULL AND ${employeeShiftAssignments.effectiveTo} > ${effectiveTo}))`,
            ),
          ),
      ]);
      return {
        holidays: hol?.count ?? 0,
        exceptions: exc?.count ?? 0,
        weeklyOffRules: wo?.count ?? 0,
        shiftSchedules: sched?.count ?? 0,
        shiftAssignments: assign?.count ?? 0,
      };
    },

    async listWeeklyOffRules(calendarId, filters, tx) {
      const db = exec(tx);
      const conditions = [eq(shiftCalendarWeeklyOffRules.calendarId, calendarId)];
      if (typeof filters.isActive === 'boolean') {
        conditions.push(eq(shiftCalendarWeeklyOffRules.isActive, filters.isActive));
      }
      if (filters.fromDate) {
        conditions.push(
          or(
            isNull(shiftCalendarWeeklyOffRules.effectiveTo),
            gte(shiftCalendarWeeklyOffRules.effectiveTo, filters.fromDate),
          )!,
        );
      }
      if (filters.toDate) {
        conditions.push(lte(shiftCalendarWeeklyOffRules.effectiveFrom, filters.toDate));
      }

      const whereClause = and(...conditions);
      const offset = (filters.page - 1) * filters.limit;
      const [countRow] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(shiftCalendarWeeklyOffRules)
        .where(whereClause);

      const rows = await db
        .select()
        .from(shiftCalendarWeeklyOffRules)
        .where(whereClause)
        .orderBy(
          desc(shiftCalendarWeeklyOffRules.isActive),
          asc(shiftCalendarWeeklyOffRules.isoWeekday),
          desc(shiftCalendarWeeklyOffRules.effectiveFrom),
        )
        .limit(filters.limit)
        .offset(offset);

      const shiftMap = await loadShiftSummariesMap(
        rows.map((r) => r.shiftDefinitionId ?? ''),
        db,
      );

      const total = countRow?.total ?? 0;
      return {
        items: rows.map((r) => ({
          ...r,
          shift: r.shiftDefinitionId ? (shiftMap.get(r.shiftDefinitionId) ?? null) : null,
        })),
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async findWeeklyOffRuleById(calendarId, ruleId, tx) {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(shiftCalendarWeeklyOffRules)
        .where(
          and(
            eq(shiftCalendarWeeklyOffRules.id, ruleId),
            eq(shiftCalendarWeeklyOffRules.calendarId, calendarId),
          ),
        )
        .limit(1);
      if (!row) return null;
      const shift = row.shiftDefinitionId
        ? await this.findShiftSummaryById(row.shiftDefinitionId, db)
        : null;
      return { ...row, shift };
    },

    async createWeeklyOffRule(input, tx) {
      const [inserted] = await tx
        .insert(shiftCalendarWeeklyOffRules)
        .values({
          calendarId: input.calendarId,
          shiftDefinitionId: input.shiftDefinitionId,
          isoWeekday: input.isoWeekday,
          recurrencePattern: input.recurrencePattern,
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo,
          reason: input.reason,
          isActive: true,
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
        })
        .returning();
      const shift = inserted!.shiftDefinitionId
        ? await this.findShiftSummaryById(inserted!.shiftDefinitionId, tx)
        : null;
      return { ...inserted!, shift };
    },

    async closeWeeklyOffRule(ruleId, input, tx) {
      const [updated] = await tx
        .update(shiftCalendarWeeklyOffRules)
        .set({
          effectiveTo: input.effectiveTo,
          isActive: false,
          closedAt: input.closedAt,
          closedBy: input.closedBy,
          closeReason: input.closeReason,
          updatedBy: input.closedBy,
          updatedAt: input.closedAt,
        })
        .where(eq(shiftCalendarWeeklyOffRules.id, ruleId))
        .returning();
      const shift = updated!.shiftDefinitionId
        ? await this.findShiftSummaryById(updated!.shiftDefinitionId, tx)
        : null;
      return { ...updated!, shift };
    },

    async listShiftSchedules(calendarId, filters, tx) {
      const db = exec(tx);
      const conditions = [eq(shiftCalendarShiftSchedules.calendarId, calendarId)];
      if (typeof filters.isActive === 'boolean') {
        conditions.push(eq(shiftCalendarShiftSchedules.isActive, filters.isActive));
      }
      if (filters.fromDate) {
        conditions.push(
          or(
            isNull(shiftCalendarShiftSchedules.effectiveTo),
            gte(shiftCalendarShiftSchedules.effectiveTo, filters.fromDate),
          )!,
        );
      }
      if (filters.toDate) {
        conditions.push(lte(shiftCalendarShiftSchedules.effectiveFrom, filters.toDate));
      }

      const whereClause = and(...conditions);
      const offset = (filters.page - 1) * filters.limit;
      const [countRow] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(shiftCalendarShiftSchedules)
        .where(whereClause);

      const rows = await db
        .select()
        .from(shiftCalendarShiftSchedules)
        .where(whereClause)
        .orderBy(
          desc(shiftCalendarShiftSchedules.isActive),
          desc(shiftCalendarShiftSchedules.effectiveFrom),
        )
        .limit(filters.limit)
        .offset(offset);

      const shiftMap = await loadShiftSummariesMap(
        rows.map((r) => r.shiftDefinitionId),
        db,
      );

      const total = countRow?.total ?? 0;
      return {
        items: rows.map((r) => ({
          ...r,
          shift: shiftMap.get(r.shiftDefinitionId) ?? null,
        })),
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async findShiftScheduleById(calendarId, scheduleId, tx) {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(shiftCalendarShiftSchedules)
        .where(
          and(
            eq(shiftCalendarShiftSchedules.id, scheduleId),
            eq(shiftCalendarShiftSchedules.calendarId, calendarId),
          ),
        )
        .limit(1);
      if (!row) return null;
      const shift = await this.findShiftSummaryById(row.shiftDefinitionId, db);
      return { ...row, shift };
    },

    async createShiftSchedule(input, tx) {
      const [inserted] = await tx
        .insert(shiftCalendarShiftSchedules)
        .values({
          calendarId: input.calendarId,
          shiftDefinitionId: input.shiftDefinitionId,
          isoWeekday: input.isoWeekday,
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo,
          reason: input.reason,
          isActive: true,
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
        })
        .returning();
      const shift = await this.findShiftSummaryById(inserted!.shiftDefinitionId, tx);
      return { ...inserted!, shift };
    },

    async closeShiftSchedule(scheduleId, input, tx) {
      const [updated] = await tx
        .update(shiftCalendarShiftSchedules)
        .set({
          effectiveTo: input.effectiveTo,
          isActive: false,
          closedAt: input.closedAt,
          closedBy: input.closedBy,
          closeReason: input.closeReason,
          updatedBy: input.closedBy,
          updatedAt: input.closedAt,
        })
        .where(eq(shiftCalendarShiftSchedules.id, scheduleId))
        .returning();
      const shift = await this.findShiftSummaryById(updated!.shiftDefinitionId, tx);
      return { ...updated!, shift };
    },

    async listHolidays(calendarId, filters, tx) {
      const db = exec(tx);
      const conditions = [eq(shiftCalendarHolidays.calendarId, calendarId)];
      if (typeof filters.isActive === 'boolean') {
        conditions.push(eq(shiftCalendarHolidays.isActive, filters.isActive));
      }
      if (filters.fromDate) {
        conditions.push(gte(shiftCalendarHolidays.holidayDate, filters.fromDate));
      }
      if (filters.toDate) {
        conditions.push(lte(shiftCalendarHolidays.holidayDate, filters.toDate));
      }

      const whereClause = and(...conditions);
      const offset = (filters.page - 1) * filters.limit;
      const [countRow] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(shiftCalendarHolidays)
        .where(whereClause);

      const rows = await db
        .select()
        .from(shiftCalendarHolidays)
        .where(whereClause)
        .orderBy(asc(shiftCalendarHolidays.holidayDate), desc(shiftCalendarHolidays.isActive))
        .limit(filters.limit)
        .offset(offset);

      const shiftMap = await loadShiftSummariesMap(
        rows.map((r) => r.shiftDefinitionId ?? ''),
        db,
      );

      const total = countRow?.total ?? 0;
      return {
        items: rows.map((r) => ({
          ...r,
          shift: r.shiftDefinitionId ? (shiftMap.get(r.shiftDefinitionId) ?? null) : null,
        })),
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async findHolidayById(calendarId, holidayId, tx) {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(shiftCalendarHolidays)
        .where(
          and(
            eq(shiftCalendarHolidays.id, holidayId),
            eq(shiftCalendarHolidays.calendarId, calendarId),
          ),
        )
        .limit(1);
      if (!row) return null;
      const shift = row.shiftDefinitionId
        ? await this.findShiftSummaryById(row.shiftDefinitionId, db)
        : null;
      return { ...row, shift };
    },

    async createHoliday(input, tx) {
      const [inserted] = await tx
        .insert(shiftCalendarHolidays)
        .values({
          calendarId: input.calendarId,
          holidayDate: input.holidayDate,
          holidayName: input.holidayName,
          description: input.description,
          holidayType: input.holidayType,
          shiftDefinitionId: input.shiftDefinitionId,
          isActive: true,
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
        })
        .returning();
      const shift = inserted!.shiftDefinitionId
        ? await this.findShiftSummaryById(inserted!.shiftDefinitionId, tx)
        : null;
      return { ...inserted!, shift };
    },

    async cancelHoliday(holidayId, input, tx) {
      const [updated] = await tx
        .update(shiftCalendarHolidays)
        .set({
          isActive: false,
          cancelledAt: input.cancelledAt,
          cancelledBy: input.cancelledBy,
          cancellationReason: input.cancellationReason,
          updatedBy: input.cancelledBy,
          updatedAt: input.cancelledAt,
        })
        .where(eq(shiftCalendarHolidays.id, holidayId))
        .returning();
      const shift = updated!.shiftDefinitionId
        ? await this.findShiftSummaryById(updated!.shiftDefinitionId, tx)
        : null;
      return { ...updated!, shift };
    },

    async listExceptions(calendarId, filters, tx) {
      const db = exec(tx);
      const conditions = [eq(shiftCalendarExceptions.calendarId, calendarId)];
      if (typeof filters.isActive === 'boolean') {
        conditions.push(eq(shiftCalendarExceptions.isActive, filters.isActive));
      }
      if (filters.fromDate) {
        conditions.push(gte(shiftCalendarExceptions.exceptionDate, filters.fromDate));
      }
      if (filters.toDate) {
        conditions.push(lte(shiftCalendarExceptions.exceptionDate, filters.toDate));
      }

      const whereClause = and(...conditions);
      const offset = (filters.page - 1) * filters.limit;
      const [countRow] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(shiftCalendarExceptions)
        .where(whereClause);

      const rows = await db
        .select()
        .from(shiftCalendarExceptions)
        .where(whereClause)
        .orderBy(asc(shiftCalendarExceptions.exceptionDate), desc(shiftCalendarExceptions.isActive))
        .limit(filters.limit)
        .offset(offset);

      const shiftMap = await loadShiftSummariesMap(
        rows.flatMap((r) => [
          r.targetShiftDefinitionId ?? '',
          r.substituteShiftDefinitionId ?? '',
        ]),
        db,
      );

      const total = countRow?.total ?? 0;
      return {
        items: rows.map((r) => ({
          ...r,
          targetShift: r.targetShiftDefinitionId
            ? (shiftMap.get(r.targetShiftDefinitionId) ?? null)
            : null,
          substituteShift: r.substituteShiftDefinitionId
            ? (shiftMap.get(r.substituteShiftDefinitionId) ?? null)
            : null,
        })),
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async findExceptionById(calendarId, exceptionId, tx) {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(shiftCalendarExceptions)
        .where(
          and(
            eq(shiftCalendarExceptions.id, exceptionId),
            eq(shiftCalendarExceptions.calendarId, calendarId),
          ),
        )
        .limit(1);
      if (!row) return null;
      const shiftMap = await loadShiftSummariesMap(
        [row.targetShiftDefinitionId ?? '', row.substituteShiftDefinitionId ?? ''],
        db,
      );
      return {
        ...row,
        targetShift: row.targetShiftDefinitionId
          ? (shiftMap.get(row.targetShiftDefinitionId) ?? null)
          : null,
        substituteShift: row.substituteShiftDefinitionId
          ? (shiftMap.get(row.substituteShiftDefinitionId) ?? null)
          : null,
      };
    },

    async createException(input, tx) {
      const [inserted] = await tx
        .insert(shiftCalendarExceptions)
        .values({
          calendarId: input.calendarId,
          exceptionDate: input.exceptionDate,
          exceptionType: input.exceptionType,
          targetShiftDefinitionId: input.targetShiftDefinitionId,
          substituteShiftDefinitionId: input.substituteShiftDefinitionId,
          reason: input.reason,
          isActive: true,
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
        })
        .returning();
      const shiftMap = await loadShiftSummariesMap(
        [inserted!.targetShiftDefinitionId ?? '', inserted!.substituteShiftDefinitionId ?? ''],
        tx,
      );
      return {
        ...inserted!,
        targetShift: inserted!.targetShiftDefinitionId
          ? (shiftMap.get(inserted!.targetShiftDefinitionId) ?? null)
          : null,
        substituteShift: inserted!.substituteShiftDefinitionId
          ? (shiftMap.get(inserted!.substituteShiftDefinitionId) ?? null)
          : null,
      };
    },

    async revokeException(exceptionId, input, tx) {
      const [updated] = await tx
        .update(shiftCalendarExceptions)
        .set({
          isActive: false,
          revokedAt: input.revokedAt,
          revokedBy: input.revokedBy,
          revocationReason: input.revocationReason,
          updatedBy: input.revokedBy,
          updatedAt: input.revokedAt,
        })
        .where(eq(shiftCalendarExceptions.id, exceptionId))
        .returning();
      const shiftMap = await loadShiftSummariesMap(
        [updated!.targetShiftDefinitionId ?? '', updated!.substituteShiftDefinitionId ?? ''],
        tx,
      );
      return {
        ...updated!,
        targetShift: updated!.targetShiftDefinitionId
          ? (shiftMap.get(updated!.targetShiftDefinitionId) ?? null)
          : null,
        substituteShift: updated!.substituteShiftDefinitionId
          ? (shiftMap.get(updated!.substituteShiftDefinitionId) ?? null)
          : null,
      };
    },

    async loadResolutionDataForRange(calendarId, fromDate, toDate, explicitShiftId, tx) {
      const db = exec(tx);

      const [woRows, schedRows, holRows, excRows] = await Promise.all([
        db
          .select()
          .from(shiftCalendarWeeklyOffRules)
          .where(
            and(
              eq(shiftCalendarWeeklyOffRules.calendarId, calendarId),
              lte(shiftCalendarWeeklyOffRules.effectiveFrom, toDate),
              or(
                isNull(shiftCalendarWeeklyOffRules.effectiveTo),
                gte(shiftCalendarWeeklyOffRules.effectiveTo, fromDate),
              ),
            ),
          ),
        db
          .select()
          .from(shiftCalendarShiftSchedules)
          .where(
            and(
              eq(shiftCalendarShiftSchedules.calendarId, calendarId),
              lte(shiftCalendarShiftSchedules.effectiveFrom, toDate),
              or(
                isNull(shiftCalendarShiftSchedules.effectiveTo),
                gte(shiftCalendarShiftSchedules.effectiveTo, fromDate),
              ),
            ),
          ),
        db
          .select()
          .from(shiftCalendarHolidays)
          .where(
            and(
              eq(shiftCalendarHolidays.calendarId, calendarId),
              eq(shiftCalendarHolidays.isActive, true),
              gte(shiftCalendarHolidays.holidayDate, fromDate),
              lte(shiftCalendarHolidays.holidayDate, toDate),
            ),
          ),
        db
          .select()
          .from(shiftCalendarExceptions)
          .where(
            and(
              eq(shiftCalendarExceptions.calendarId, calendarId),
              eq(shiftCalendarExceptions.isActive, true),
              gte(shiftCalendarExceptions.exceptionDate, fromDate),
              lte(shiftCalendarExceptions.exceptionDate, toDate),
            ),
          ),
      ]);

      const referencedShiftIds = [
        ...(explicitShiftId ? [explicitShiftId] : []),
        ...woRows.map((r) => r.shiftDefinitionId ?? ''),
        ...schedRows.map((r) => r.shiftDefinitionId),
        ...holRows.map((r) => r.shiftDefinitionId ?? ''),
        ...excRows.flatMap((r) => [
          r.targetShiftDefinitionId ?? '',
          r.substituteShiftDefinitionId ?? '',
        ]),
      ];

      const shiftsById = await loadShiftsWithRevisionsMap(referencedShiftIds, db);

      return {
        weeklyOffRules: woRows,
        shiftSchedules: schedRows,
        holidays: holRows,
        exceptions: excRows,
        shiftsById,
      };
    },
  };
}

export const shiftCalendarRepository = createShiftCalendarRepository();
