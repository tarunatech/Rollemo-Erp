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
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { getDb, type DatabaseTransaction, type DbExecutor } from '../../database/index.js';
import {
  employeeProfiles,
  employeeShiftAssignments,
  shiftCalendarShiftSchedules,
  shiftCalendars,
  shiftDefinitionRevisions,
  shiftDefinitions,
} from '../../database/schema/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import type { ShiftSummaryRef } from './shiftCalendars.types.js';
import type {
  CalendarSummaryRef,
  EmployeeShiftAssignmentRecord,
  EmployeeSummaryRef,
} from './shiftAssignments.types.js';
import type { ListShiftAssignmentsQuery } from './shiftAssignments.validation.js';

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export interface ShiftAssignmentRepositoryContract {
  findEmployeeById(employeeId: string, tx?: DbExecutor): Promise<EmployeeSummaryRef | null>;
  findEmployeeByUserId(userId: string, tx?: DbExecutor): Promise<EmployeeSummaryRef | null>;
  lockEmployeeByIdForUpdate(
    employeeId: string,
    tx: DatabaseTransaction,
  ): Promise<EmployeeSummaryRef | null>;
  lockShiftByIdForShare(
    shiftId: string,
    tx: DatabaseTransaction,
  ): Promise<(ShiftSummaryRef & { deactivatedEffectiveDate: string | null }) | null>;
  findActiveDefaultCalendar(tx?: DbExecutor): Promise<(typeof shiftCalendars.$inferSelect) | null>;
  lockCalendarByIdForShare(
    calendarId: string,
    tx: DatabaseTransaction,
  ): Promise<(typeof shiftCalendars.$inferSelect) | null>;
  hasApplicableShiftRevision(
    shiftDefinitionId: string,
    date: string,
    tx?: DbExecutor,
  ): Promise<boolean>;
  hasActiveCalendarScheduleOverlapping(
    calendarId: string,
    shiftDefinitionId: string,
    effectiveFrom: string,
    effectiveTo: string | null,
    tx?: DbExecutor,
  ): Promise<boolean>;
  findOverlappingNonCancelledAssignments(
    employeeId: string,
    effectiveFrom: string,
    effectiveTo: string | null,
    excludeAssignmentId?: string,
    tx?: DbExecutor,
  ): Promise<Array<typeof employeeShiftAssignments.$inferSelect>>;
  findAssignmentById(
    assignmentId: string,
    tx?: DbExecutor,
  ): Promise<EmployeeShiftAssignmentRecord | null>;
  lockAssignmentByIdForUpdate(
    assignmentId: string,
    tx: DatabaseTransaction,
  ): Promise<(typeof employeeShiftAssignments.$inferSelect) | null>;
  listAssignments(
    filters: ListShiftAssignmentsQuery,
    tx?: DbExecutor,
  ): Promise<{ items: EmployeeShiftAssignmentRecord[]; meta: PaginationMeta }>;
  findEffectiveAssignmentsForRange(
    employeeId: string,
    fromDate: string,
    toDate: string,
    tx?: DbExecutor,
  ): Promise<EmployeeShiftAssignmentRecord[]>;
  createAssignment(
    input: {
      employeeId: string;
      shiftDefinitionId: string;
      calendarId: string;
      effectiveFrom: string;
      effectiveTo: string | null;
      assignmentReason: string;
      notes: string | null;
      createdBy: string;
    },
    tx: DatabaseTransaction,
  ): Promise<typeof employeeShiftAssignments.$inferSelect>;
  closeAssignment(
    assignmentId: string,
    input: {
      effectiveTo: string;
      closedAt: Date;
      closedBy: string;
      closeReason: string;
    },
    tx: DatabaseTransaction,
  ): Promise<typeof employeeShiftAssignments.$inferSelect>;
  linkSupersededBy(
    assignmentId: string,
    supersededByAssignmentId: string,
    updatedBy: string,
    updatedAt: Date,
    tx: DatabaseTransaction,
  ): Promise<void>;
  cancelAssignment(
    assignmentId: string,
    input: {
      cancelledAt: Date;
      cancelledBy: string;
      cancellationReason: string;
    },
    tx: DatabaseTransaction,
  ): Promise<typeof employeeShiftAssignments.$inferSelect>;
}

export function createShiftAssignmentRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): ShiftAssignmentRepositoryContract {
  const exec = (tx?: DbExecutor) => tx ?? getExecutor();

  async function hydrateAssignments(
    rows: Array<typeof employeeShiftAssignments.$inferSelect>,
    db: DbExecutor,
  ): Promise<EmployeeShiftAssignmentRecord[]> {
    if (rows.length === 0) return [];

    const empIds = [...new Set(rows.map((r) => r.employeeId))];
    const shiftIds = [...new Set(rows.map((r) => r.shiftDefinitionId))];
    const calIds = [...new Set(rows.map((r) => r.calendarId))];

    const [empRows, shiftRows, calRows] = await Promise.all([
      db
        .select({
          id: employeeProfiles.id,
          employeeCode: employeeProfiles.employeeCode,
          firstName: employeeProfiles.firstName,
          lastName: employeeProfiles.lastName,
          designation: employeeProfiles.designation,
          department: employeeProfiles.department,
          employmentStatus: employeeProfiles.employmentStatus,
          isActive: employeeProfiles.isActive,
        })
        .from(employeeProfiles)
        .where(inArray(employeeProfiles.id, empIds)),
      db
        .select({
          id: shiftDefinitions.id,
          shiftCode: shiftDefinitions.shiftCode,
          shiftName: shiftDefinitions.shiftName,
          category: shiftDefinitions.category,
          isActive: shiftDefinitions.isActive,
        })
        .from(shiftDefinitions)
        .where(inArray(shiftDefinitions.id, shiftIds)),
      db
        .select({
          id: shiftCalendars.id,
          calendarCode: shiftCalendars.calendarCode,
          calendarName: shiftCalendars.calendarName,
          timezone: shiftCalendars.timezone,
          isActive: shiftCalendars.isActive,
        })
        .from(shiftCalendars)
        .where(inArray(shiftCalendars.id, calIds)),
    ]);

    const empMap = new Map<string, EmployeeSummaryRef>(empRows.map((e) => [e.id, e]));
    const shiftMap = new Map<string, ShiftSummaryRef>(
      shiftRows.map((s) => [
        s.id,
        {
          shiftDefinitionId: s.id,
          shiftCode: s.shiftCode,
          shiftName: s.shiftName,
          category: s.category,
          isActive: s.isActive,
        },
      ]),
    );
    const calMap = new Map<string, CalendarSummaryRef>(calRows.map((c) => [c.id, c]));

    return rows.map((r) => ({
      ...r,
      employee: empMap.get(r.employeeId)!,
      shift: shiftMap.get(r.shiftDefinitionId)!,
      calendar: calMap.get(r.calendarId)!,
    }));
  }

  return {
    async findEmployeeById(employeeId, tx) {
      const db = exec(tx);
      const [row] = await db
        .select({
          id: employeeProfiles.id,
          employeeCode: employeeProfiles.employeeCode,
          firstName: employeeProfiles.firstName,
          lastName: employeeProfiles.lastName,
          designation: employeeProfiles.designation,
          department: employeeProfiles.department,
          employmentStatus: employeeProfiles.employmentStatus,
          isActive: employeeProfiles.isActive,
        })
        .from(employeeProfiles)
        .where(eq(employeeProfiles.id, employeeId))
        .limit(1);
      return row ?? null;
    },

    async findEmployeeByUserId(userId, tx) {
      const db = exec(tx);
      const [row] = await db
        .select({
          id: employeeProfiles.id,
          employeeCode: employeeProfiles.employeeCode,
          firstName: employeeProfiles.firstName,
          lastName: employeeProfiles.lastName,
          designation: employeeProfiles.designation,
          department: employeeProfiles.department,
          employmentStatus: employeeProfiles.employmentStatus,
          isActive: employeeProfiles.isActive,
        })
        .from(employeeProfiles)
        .where(eq(employeeProfiles.userId, userId))
        .limit(1);
      return row ?? null;
    },

    async lockEmployeeByIdForUpdate(employeeId, tx) {
      const [row] = await tx
        .select({
          id: employeeProfiles.id,
          employeeCode: employeeProfiles.employeeCode,
          firstName: employeeProfiles.firstName,
          lastName: employeeProfiles.lastName,
          designation: employeeProfiles.designation,
          department: employeeProfiles.department,
          employmentStatus: employeeProfiles.employmentStatus,
          isActive: employeeProfiles.isActive,
        })
        .from(employeeProfiles)
        .where(eq(employeeProfiles.id, employeeId))
        .for('update');
      return row ?? null;
    },

    async lockShiftByIdForShare(shiftId, tx) {
      const [row] = await tx
        .select({
          shiftDefinitionId: shiftDefinitions.id,
          shiftCode: shiftDefinitions.shiftCode,
          shiftName: shiftDefinitions.shiftName,
          category: shiftDefinitions.category,
          isActive: shiftDefinitions.isActive,
          deactivatedEffectiveDate: shiftDefinitions.deactivatedEffectiveDate,
        })
        .from(shiftDefinitions)
        .where(eq(shiftDefinitions.id, shiftId))
        .for('share');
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

    async lockCalendarByIdForShare(calendarId, tx) {
      const [row] = await tx
        .select()
        .from(shiftCalendars)
        .where(eq(shiftCalendars.id, calendarId))
        .for('share');
      return row ?? null;
    },

    async hasApplicableShiftRevision(shiftDefinitionId, date, tx) {
      const db = exec(tx);
      const [row] = await db
        .select({ id: shiftDefinitionRevisions.id })
        .from(shiftDefinitionRevisions)
        .where(
          and(
            eq(shiftDefinitionRevisions.shiftDefinitionId, shiftDefinitionId),
            lte(shiftDefinitionRevisions.effectiveFrom, date),
            or(
              isNull(shiftDefinitionRevisions.effectiveTo),
              gte(shiftDefinitionRevisions.effectiveTo, date),
            ),
          ),
        )
        .limit(1);
      return Boolean(row);
    },

    async hasActiveCalendarScheduleOverlapping(
      calendarId,
      shiftDefinitionId,
      effectiveFrom,
      effectiveTo,
      tx,
    ) {
      const db = exec(tx);
      const [row] = await db
        .select({ id: shiftCalendarShiftSchedules.id })
        .from(shiftCalendarShiftSchedules)
        .where(
          and(
            eq(shiftCalendarShiftSchedules.calendarId, calendarId),
            eq(shiftCalendarShiftSchedules.shiftDefinitionId, shiftDefinitionId),
            eq(shiftCalendarShiftSchedules.isActive, true),
            ...(effectiveTo
              ? [lte(shiftCalendarShiftSchedules.effectiveFrom, effectiveTo)]
              : []),
            or(
              isNull(shiftCalendarShiftSchedules.effectiveTo),
              gte(shiftCalendarShiftSchedules.effectiveTo, effectiveFrom),
            ),
          ),
        )
        .limit(1);
      return Boolean(row);
    },

    async findOverlappingNonCancelledAssignments(
      employeeId,
      effectiveFrom,
      effectiveTo,
      excludeAssignmentId,
      tx,
    ) {
      const db = exec(tx);
      const conditions: SQL[] = [
        eq(employeeShiftAssignments.employeeId, employeeId),
        ne(employeeShiftAssignments.status, 'CANCELLED'),
        ...(excludeAssignmentId ? [ne(employeeShiftAssignments.id, excludeAssignmentId)] : []),
        ...(effectiveTo ? [lte(employeeShiftAssignments.effectiveFrom, effectiveTo)] : []),
        or(
          isNull(employeeShiftAssignments.effectiveTo),
          gte(employeeShiftAssignments.effectiveTo, effectiveFrom),
        )!,
      ];
      return db.select().from(employeeShiftAssignments).where(and(...conditions));
    },

    async findAssignmentById(assignmentId, tx) {
      const db = exec(tx);
      const [row] = await db
        .select()
        .from(employeeShiftAssignments)
        .where(eq(employeeShiftAssignments.id, assignmentId))
        .limit(1);
      if (!row) return null;
      const hydrated = await hydrateAssignments([row], db);
      return hydrated[0] ?? null;
    },

    async lockAssignmentByIdForUpdate(assignmentId, tx) {
      const [row] = await tx
        .select()
        .from(employeeShiftAssignments)
        .where(eq(employeeShiftAssignments.id, assignmentId))
        .for('update');
      return row ?? null;
    },

    async listAssignments(filters, tx) {
      const db = exec(tx);
      const conditions: SQL[] = [];

      if (filters.employeeId) {
        conditions.push(eq(employeeShiftAssignments.employeeId, filters.employeeId));
      }
      if (filters.shiftDefinitionId) {
        conditions.push(eq(employeeShiftAssignments.shiftDefinitionId, filters.shiftDefinitionId));
      }
      if (filters.calendarId) {
        conditions.push(eq(employeeShiftAssignments.calendarId, filters.calendarId));
      }
      if (filters.status) {
        conditions.push(eq(employeeShiftAssignments.status, filters.status));
      }
      if (filters.asOfDate) {
        conditions.push(ne(employeeShiftAssignments.status, 'CANCELLED'));
        conditions.push(lte(employeeShiftAssignments.effectiveFrom, filters.asOfDate));
        conditions.push(
          or(
            isNull(employeeShiftAssignments.effectiveTo),
            gte(employeeShiftAssignments.effectiveTo, filters.asOfDate),
          )!,
        );
      } else {
        if (filters.fromDate) {
          conditions.push(
            or(
              isNull(employeeShiftAssignments.effectiveTo),
              gte(employeeShiftAssignments.effectiveTo, filters.fromDate),
            )!,
          );
        }
        if (filters.toDate) {
          conditions.push(lte(employeeShiftAssignments.effectiveFrom, filters.toDate));
        }
      }

      if (filters.department) {
        const deptPat = `%${escapeLikePattern(filters.department)}%`;
        const matchingEmpIds = await db
          .select({ id: employeeProfiles.id })
          .from(employeeProfiles)
          .where(ilike(employeeProfiles.department, deptPat));
        if (matchingEmpIds.length === 0) {
          return {
            items: [],
            meta: { page: filters.page, limit: filters.limit, total: 0, totalPages: 1 },
          };
        }
        conditions.push(
          inArray(
            employeeShiftAssignments.employeeId,
            matchingEmpIds.map((e) => e.id),
          ),
        );
      }

      if (filters.search) {
        const pattern = `%${escapeLikePattern(filters.search)}%`;
        const [matchingEmps, matchingShifts] = await Promise.all([
          db
            .select({ id: employeeProfiles.id })
            .from(employeeProfiles)
            .where(
              or(
                ilike(employeeProfiles.employeeCode, pattern),
                ilike(employeeProfiles.firstName, pattern),
                ilike(employeeProfiles.lastName, pattern),
              ),
            ),
          db
            .select({ id: shiftDefinitions.id })
            .from(shiftDefinitions)
            .where(
              or(ilike(shiftDefinitions.shiftCode, pattern), ilike(shiftDefinitions.shiftName, pattern)),
            ),
        ]);
        const empIds = matchingEmps.map((e) => e.id);
        const sIds = matchingShifts.map((s) => s.id);
        const searchOr: SQL[] = [];
        if (empIds.length > 0) searchOr.push(inArray(employeeShiftAssignments.employeeId, empIds));
        if (sIds.length > 0) searchOr.push(inArray(employeeShiftAssignments.shiftDefinitionId, sIds));
        if (searchOr.length === 0) {
          return {
            items: [],
            meta: { page: filters.page, limit: filters.limit, total: 0, totalPages: 1 },
          };
        }
        conditions.push(or(...searchOr)!);
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const [[countRow], rows] = await Promise.all([
        db
          .select({ total: sql<number>`count(*)::int` })
          .from(employeeShiftAssignments)
          .where(whereClause),
        db
          .select()
          .from(employeeShiftAssignments)
          .where(whereClause)
          .orderBy(
            desc(employeeShiftAssignments.effectiveFrom),
            asc(employeeShiftAssignments.employeeId),
            desc(employeeShiftAssignments.createdAt),
          )
          .limit(filters.limit)
          .offset(offset),
      ]);

      const items = await hydrateAssignments(rows, db);
      const total = countRow?.total ?? 0;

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

    async findEffectiveAssignmentsForRange(employeeId, fromDate, toDate, tx) {
      const db = exec(tx);
      const rows = await db
        .select()
        .from(employeeShiftAssignments)
        .where(
          and(
            eq(employeeShiftAssignments.employeeId, employeeId),
            ne(employeeShiftAssignments.status, 'CANCELLED'),
            lte(employeeShiftAssignments.effectiveFrom, toDate),
            or(
              isNull(employeeShiftAssignments.effectiveTo),
              gte(employeeShiftAssignments.effectiveTo, fromDate),
            ),
          ),
        )
        .orderBy(asc(employeeShiftAssignments.effectiveFrom));
      return hydrateAssignments(rows, db);
    },

    async createAssignment(input, tx) {
      const [inserted] = await tx
        .insert(employeeShiftAssignments)
        .values({
          employeeId: input.employeeId,
          shiftDefinitionId: input.shiftDefinitionId,
          calendarId: input.calendarId,
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo,
          status: 'ACTIVE',
          assignmentReason: input.assignmentReason,
          notes: input.notes,
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
        })
        .returning();
      return inserted!;
    },

    async closeAssignment(assignmentId, input, tx) {
      const [updated] = await tx
        .update(employeeShiftAssignments)
        .set({
          status: 'CLOSED',
          effectiveTo: input.effectiveTo,
          closedAt: input.closedAt,
          closedBy: input.closedBy,
          closeReason: input.closeReason,
          updatedBy: input.closedBy,
          updatedAt: input.closedAt,
        })
        .where(eq(employeeShiftAssignments.id, assignmentId))
        .returning();
      return updated!;
    },

    async linkSupersededBy(assignmentId, supersededByAssignmentId, updatedBy, updatedAt, tx) {
      await tx
        .update(employeeShiftAssignments)
        .set({
          supersededByAssignmentId,
          updatedBy,
          updatedAt,
        })
        .where(eq(employeeShiftAssignments.id, assignmentId));
    },

    async cancelAssignment(assignmentId, input, tx) {
      const [updated] = await tx
        .update(employeeShiftAssignments)
        .set({
          status: 'CANCELLED',
          cancelledAt: input.cancelledAt,
          cancelledBy: input.cancelledBy,
          cancellationReason: input.cancellationReason,
          updatedBy: input.cancelledBy,
          updatedAt: input.cancelledAt,
        })
        .where(eq(employeeShiftAssignments.id, assignmentId))
        .returning();
      return updated!;
    },
  };
}

export const shiftAssignmentRepository = createShiftAssignmentRepository();
