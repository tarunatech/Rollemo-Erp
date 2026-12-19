import { z } from 'zod';
import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { assertActorHasAnyPermission, type PeopleActorContext } from './people.authz.js';
import {
  shiftCalendarRepository,
  type ShiftCalendarRepositoryContract,
} from './shiftCalendars.repository.js';
import { resolveShiftCalendarDate } from './shiftCalendars.resolver.js';
import { addDaysIsoDate } from './shifts.time.js';
import {
  shiftAssignmentRepository,
  type ShiftAssignmentRepositoryContract,
} from './shiftAssignments.repository.js';
import type {
  BulkShiftAssignmentResult,
  EmployeeShiftAssignmentDateResolution,
  EmployeeShiftAssignmentRecord,
} from './shiftAssignments.types.js';
import {
  bulkCreateShiftAssignmentBodySchema,
  cancelShiftAssignmentBodySchema,
  closeShiftAssignmentBodySchema,
  createShiftAssignmentBodySchema,
  listShiftAssignmentsQuerySchema,
  resolveSelfShiftAssignmentQuerySchema,
  resolveShiftAssignmentQuerySchema,
  supersedeShiftAssignmentBodySchema,
  type BulkCreateShiftAssignmentInput,
  type CancelShiftAssignmentInput,
  type CloseShiftAssignmentInput,
  type CreateShiftAssignmentInput,
  type ListShiftAssignmentsQuery,
  type ResolveSelfShiftAssignmentQuery,
  type ResolveShiftAssignmentQuery,
  type SupersedeShiftAssignmentInput,
} from './shiftAssignments.validation.js';

function parseServiceInput<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw ApiError.badRequest('Validation failed', parsed.error.flatten());
  }
  return parsed.data;
}

function findPgCauseField(err: unknown, key: 'code' | 'constraint'): string | undefined {
  let current: unknown = err;
  for (let depth = 0; depth < 4 && typeof current === 'object' && current !== null; depth++) {
    if (key in current) {
      const val = (current as Record<string, unknown>)[key];
      if (typeof val === 'string' && val.length > 0) return val;
    }
    current = 'cause' in current ? (current as { cause?: unknown }).cause : null;
  }
  return undefined;
}

function mapPgAssignmentError(err: unknown): never {
  const code = findPgCauseField(err, 'code');
  if (code === '23P01' || code === '23505') {
    throw ApiError.conflict(
      'Employee already has an active or overlapping shift assignment in this effective period',
    );
  }
  if (code === '23514') {
    throw ApiError.conflict(
      err instanceof Error ? err.message : 'Assignment violates database lifecycle constraints',
    );
  }
  throw err;
}

export interface ShiftAssignmentServiceDependencies {
  assignRepo?: ShiftAssignmentRepositoryContract;
  calendarRepo?: ShiftCalendarRepositoryContract;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  now?: () => Date;
}

export function createShiftAssignmentService(deps: ShiftAssignmentServiceDependencies = {}) {
  const repo = deps.assignRepo ?? shiftAssignmentRepository;
  const calRepo = deps.calendarRepo ?? shiftCalendarRepository;
  const audit = deps.auditService ?? auditLogService;
  const runTx = deps.runInTransaction ?? withTransaction;
  const nowFn = deps.now ?? (() => new Date());

  async function resolveAndValidateTargetCalendar(
    calendarId: string | undefined,
    effectiveFrom: string,
    effectiveTo: string | null,
    shiftDefinitionId: string,
    tx: DatabaseTransaction,
  ) {
    const cal = calendarId
      ? await repo.lockCalendarByIdForShare(calendarId, tx)
      : await repo.findActiveDefaultCalendar(tx);

    if (!cal) {
      throw ApiError.conflict(
        calendarId
          ? 'Referenced shift calendar does not exist'
          : 'No active default shift calendar is configured; specify calendarId explicitly',
      );
    }
    if (!cal.isActive) {
      throw ApiError.conflict(`Shift calendar "${cal.calendarCode}" is inactive`);
    }
    if (effectiveFrom < cal.effectiveFrom) {
      throw ApiError.conflict(
        `Assignment effectiveFrom (${effectiveFrom}) precedes calendar "${cal.calendarCode}" effectiveFrom (${cal.effectiveFrom})`,
      );
    }
    if (cal.effectiveTo !== null && (effectiveFrom > cal.effectiveTo || (effectiveTo && effectiveTo > cal.effectiveTo))) {
      throw ApiError.conflict(
        `Assignment effective range [${effectiveFrom}, ${effectiveTo ?? 'open'}] exceeds calendar "${cal.calendarCode}" effectiveTo (${cal.effectiveTo})`,
      );
    }

    const hasSched = await repo.hasActiveCalendarScheduleOverlapping(
      cal.id,
      shiftDefinitionId,
      effectiveFrom,
      effectiveTo,
      tx,
    );
    if (!hasSched) {
      throw ApiError.conflict(
        `Shift is not actively scheduled on calendar "${cal.calendarCode}" for [${effectiveFrom}, ${effectiveTo ?? 'open'}]`,
      );
    }

    // Validate working calendar status for single-day or short bounded spans (<= 62 days)
    if (effectiveTo !== null) {
      const [y1, m1, d1] = effectiveFrom.split('-').map(Number);
      const [y2, m2, d2] = effectiveTo.split('-').map(Number);
      const spanDays = Math.floor((Date.UTC(y2!, m2! - 1, d2!) - Date.UTC(y1!, m1! - 1, d1!)) / 86_400_000) + 1;
      if (spanDays >= 1 && spanDays <= 62) {
        const resData = await calRepo.loadResolutionDataForRange(
          cal.id,
          effectiveFrom,
          effectiveTo,
          shiftDefinitionId,
          tx,
        );
        let workingCount = 0;
        let lastNonWorkingReason = 'Non-working calendar date';
        let cur = effectiveFrom;
        while (cur <= effectiveTo) {
          const dayRes = resolveShiftCalendarDate({
            calendar: cal,
            productionDate: cur,
            shiftId: shiftDefinitionId,
            weeklyOffRules: resData.weeklyOffRules,
            shiftSchedules: resData.shiftSchedules,
            holidays: resData.holidays,
            exceptions: resData.exceptions,
            shiftsById: resData.shiftsById,
          });
          if (dayRes.isWorking) {
            workingCount++;
          } else {
            lastNonWorkingReason = dayRes.explanation;
          }
          cur = addDaysIsoDate(cur, 1);
        }
        if (workingCount === 0) {
          throw ApiError.conflict(
            `Assignment window [${effectiveFrom}, ${effectiveTo}] contains zero working days for this shift (${lastNonWorkingReason})`,
          );
        }
      }
    }

    return cal;
  }

  async function validateShiftEligible(
    shiftDefinitionId: string,
    effectiveFrom: string,
    tx: DatabaseTransaction,
  ) {
    const shift = await repo.lockShiftByIdForShare(shiftDefinitionId, tx);
    if (!shift) {
      throw ApiError.badRequest('Referenced shift definition does not exist');
    }
    if (!shift.isActive) {
      throw ApiError.conflict(`Shift definition "${shift.shiftCode}" is inactive`);
    }
    const hasRev = await repo.hasApplicableShiftRevision(shiftDefinitionId, effectiveFrom, tx);
    if (!hasRev) {
      throw ApiError.conflict(
        `Shift "${shift.shiftCode}" has no applicable timing revision on effectiveFrom ${effectiveFrom}`,
      );
    }
    return shift;
  }

  async function resolveEmployeeDatesInternal(
    employeeId: string,
    fromDate: string,
    toDate: string,
  ): Promise<{
    employeeId: string;
    from: string;
    to: string;
    days: EmployeeShiftAssignmentDateResolution[];
  }> {
    const employee = await repo.findEmployeeById(employeeId);
    if (!employee) {
      throw ApiError.notFound('Employee profile not found');
    }

    const assignments = await repo.findEffectiveAssignmentsForRange(employeeId, fromDate, toDate);
    const calCache = new Map<
      string,
      {
        cal: NonNullable<Awaited<ReturnType<typeof calRepo.findCalendarById>>>;
        data: Awaited<ReturnType<typeof calRepo.loadResolutionDataForRange>>;
      }
    >();

    for (const a of assignments) {
      if (!calCache.has(a.calendarId)) {
        const cal = await calRepo.findCalendarById(a.calendarId);
        if (cal) {
          const data = await calRepo.loadResolutionDataForRange(cal.id, fromDate, toDate);
          calCache.set(a.calendarId, { cal, data });
        }
      }
    }

    const days: EmployeeShiftAssignmentDateResolution[] = [];
    let cur = fromDate;
    while (cur <= toDate) {
      const activeForDate = assignments.find(
        (a) => a.effectiveFrom <= cur && (a.effectiveTo === null || a.effectiveTo >= cur),
      );
      if (!activeForDate) {
        days.push({
          productionDate: cur,
          employee,
          assignmentId: null,
          assignmentStatus: 'UNASSIGNED',
          assignmentRecordStatus: null,
          calendarId: null,
          calendarCode: null,
          calendarName: null,
          timezone: null,
          shiftDefinition: null,
          originalShift: null,
          substituteShift: null,
          applicableShiftRevision: null,
          startsAtUtc: null,
          endsAtUtc: null,
          endLocalDate: null,
          calendarWorkingStatus: 'UNASSIGNED',
          isWorking: false,
          winningCalendarRule: 'UNASSIGNED',
          winningRuleSource: null,
          winningRuleId: null,
          explanation: `No effective shift assignment for ${employee.employeeCode} on ${cur}.`,
          applicableHoliday: null,
          applicableWeeklyOff: null,
        });
      } else {
        const cached = calCache.get(activeForDate.calendarId);
        if (!cached) {
          throw ApiError.conflict(`Calendar ${activeForDate.calendarId} not found`);
        }
        const calRes = resolveShiftCalendarDate({
          calendar: cached.cal,
          productionDate: cur,
          shiftId: activeForDate.shiftDefinitionId,
          weeklyOffRules: cached.data.weeklyOffRules,
          shiftSchedules: cached.data.shiftSchedules,
          holidays: cached.data.holidays,
          exceptions: cached.data.exceptions,
          shiftsById: cached.data.shiftsById,
        });

        const assignmentStatus = calRes.isWorking
          ? 'ASSIGNED_WORKING'
          : calRes.calendarStatus === 'NON_WORKING' || calRes.calendarStatus === 'CALENDAR_INACTIVE'
            ? 'ASSIGNED_NON_WORKING_CALENDAR'
            : 'ASSIGNED_UNSCHEDULED';

        days.push({
          productionDate: cur,
          employee,
          assignmentId: activeForDate.id,
          assignmentStatus,
          assignmentRecordStatus: activeForDate.status,
          calendarId: cached.cal.id,
          calendarCode: cached.cal.calendarCode,
          calendarName: cached.cal.calendarName,
          timezone: cached.cal.timezone,
          shiftDefinition: calRes.substituteShift ?? calRes.originalShift ?? activeForDate.shift,
          originalShift: calRes.originalShift,
          substituteShift: calRes.substituteShift,
          applicableShiftRevision: calRes.isWorking ? calRes.applicableShiftRevision : null,
          startsAtUtc: calRes.isWorking ? (calRes.resolvedWindow?.startsAtUtc ?? null) : null,
          endsAtUtc: calRes.isWorking ? (calRes.resolvedWindow?.endsAtUtc ?? null) : null,
          endLocalDate: calRes.isWorking ? (calRes.resolvedWindow?.endLocalDate ?? null) : null,
          calendarWorkingStatus: calRes.calendarStatus,
          isWorking: calRes.isWorking,
          winningCalendarRule: calRes.winningRule,
          winningRuleSource: calRes.winningRuleSource,
          winningRuleId: calRes.winningRuleId,
          explanation: calRes.explanation,
          applicableHoliday: calRes.applicableHoliday,
          applicableWeeklyOff: calRes.applicableWeeklyOff,
        });
      }
      cur = addDaysIsoDate(cur, 1);
    }

    return {
      employeeId,
      from: fromDate,
      to: toDate,
      days,
    };
  }

  return {
    async listAssignments(
      rawFilters: Partial<ListShiftAssignmentsQuery> = {},
      actor?: PeopleActorContext,
    ): Promise<{ items: EmployeeShiftAssignmentRecord[]; meta: PaginationMeta }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_assignments.read'],
        'Viewing employee shift assignments requires people.shift_assignments.read permission',
      );
      const filters = parseServiceInput(listShiftAssignmentsQuerySchema, rawFilters);
      return repo.listAssignments(filters);
    },

    async getAssignmentById(
      assignmentId: string,
      actor?: PeopleActorContext,
    ): Promise<EmployeeShiftAssignmentRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_assignments.read'],
        'Viewing employee shift assignment requires people.shift_assignments.read permission',
      );
      const record = await repo.findAssignmentById(assignmentId);
      if (!record) throw ApiError.notFound('Employee shift assignment not found');
      return record;
    },

    async listAssignmentsByEmployee(
      employeeId: string,
      rawFilters: Partial<ListShiftAssignmentsQuery> = {},
      actor?: PeopleActorContext,
    ): Promise<{ items: EmployeeShiftAssignmentRecord[]; meta: PaginationMeta }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_assignments.read'],
        'Viewing employee shift assignments requires people.shift_assignments.read permission',
      );
      const emp = await repo.findEmployeeById(employeeId);
      if (!emp) throw ApiError.notFound('Employee profile not found');
      const filters = parseServiceInput(listShiftAssignmentsQuerySchema, {
        ...rawFilters,
        employeeId,
      });
      return repo.listAssignments(filters);
    },

    async listAssignmentsByShift(
      shiftDefinitionId: string,
      rawFilters: Partial<ListShiftAssignmentsQuery> = {},
      actor?: PeopleActorContext,
    ): Promise<{ items: EmployeeShiftAssignmentRecord[]; meta: PaginationMeta }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_assignments.read'],
        'Viewing shift assignment roster requires people.shift_assignments.read permission',
      );
      const filters = parseServiceInput(listShiftAssignmentsQuerySchema, {
        ...rawFilters,
        shiftDefinitionId,
      });
      return repo.listAssignments(filters);
    },

    async listMyAssignments(
      rawFilters: Partial<ListShiftAssignmentsQuery> = {},
      actor?: PeopleActorContext,
    ): Promise<{ employee: Awaited<ReturnType<typeof repo.findEmployeeByUserId>>; items: EmployeeShiftAssignmentRecord[]; meta: PaginationMeta }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_assignments.read', 'people.shift_assignments.read_self'],
        'Viewing your shift assignments requires people.shift_assignments.read_self permission',
      );
      const emp = await repo.findEmployeeByUserId(actor!.userId);
      if (!emp) {
        return {
          employee: null,
          items: [],
          meta: { page: 1, limit: 25, total: 0, totalPages: 1 },
        };
      }
      const filters = parseServiceInput(listShiftAssignmentsQuerySchema, {
        ...rawFilters,
        employeeId: emp.id,
      });
      const res = await repo.listAssignments(filters);
      return { employee: emp, ...res };
    },

    async resolveAssignmentDates(
      rawQuery: ResolveShiftAssignmentQuery,
      actor?: PeopleActorContext,
    ) {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_assignments.read'],
        'Resolving employee shift assignments requires people.shift_assignments.read permission',
      );
      const query = parseServiceInput(resolveShiftAssignmentQuerySchema, rawQuery);
      return resolveEmployeeDatesInternal(
        query.employeeId,
        query.date ?? query.from!,
        query.date ?? query.to!,
      );
    },

    async resolveMyAssignmentDates(
      rawQuery: ResolveSelfShiftAssignmentQuery,
      actor?: PeopleActorContext,
    ) {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_assignments.read', 'people.shift_assignments.read_self'],
        'Resolving your shift assignments requires people.shift_assignments.read_self permission',
      );
      const query = parseServiceInput(resolveSelfShiftAssignmentQuerySchema, rawQuery);
      const emp = await repo.findEmployeeByUserId(actor!.userId);
      if (!emp) {
        throw ApiError.notFound('No employee profile is linked to the signed-in user account');
      }
      return resolveEmployeeDatesInternal(emp.id, query.date ?? query.from!, query.date ?? query.to!);
    },

    async createAssignment(
      rawInput: CreateShiftAssignmentInput,
      actor: PeopleActorContext,
    ): Promise<EmployeeShiftAssignmentRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_assignments.manage'],
        'Creating employee shift assignments requires people.shift_assignments.manage permission',
      );
      const input = parseServiceInput(createShiftAssignmentBodySchema, rawInput);
      const effectiveTo = input.effectiveTo ?? null;

      try {
        const assignmentId = await runTx(async (tx) => {
          const emp = await repo.lockEmployeeByIdForUpdate(input.employeeId, tx);
          if (!emp) throw ApiError.notFound('Employee profile not found');
          if (!emp.isActive || emp.employmentStatus !== 'ACTIVE') {
            throw ApiError.conflict(
              `Employee "${emp.employeeCode}" cannot be assigned a shift in status ${emp.employmentStatus}`,
            );
          }

          const shift = await validateShiftEligible(input.shiftDefinitionId, input.effectiveFrom, tx);
          const cal = await resolveAndValidateTargetCalendar(
            input.calendarId,
            input.effectiveFrom,
            effectiveTo,
            shift.shiftDefinitionId,
            tx,
          );

          const overlaps = await repo.findOverlappingNonCancelledAssignments(
            emp.id,
            input.effectiveFrom,
            effectiveTo,
            undefined,
            tx,
          );
          if (overlaps.length > 0) {
            throw ApiError.conflict(
              `Employee "${emp.employeeCode}" already has an overlapping assignment (${overlaps[0]!.effectiveFrom} to ${overlaps[0]!.effectiveTo ?? 'open'})`,
            );
          }

          const created = await repo.createAssignment(
            {
              employeeId: emp.id,
              shiftDefinitionId: shift.shiftDefinitionId,
              calendarId: cal.id,
              effectiveFrom: input.effectiveFrom,
              effectiveTo,
              assignmentReason: input.assignmentReason,
              notes: input.notes ?? null,
              createdBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SHIFT_ASSIGNMENT_CREATED',
              module: 'people',
              entityType: 'employee_shift_assignment',
              entityId: created.id,
              updatedValues: {
                employeeId: emp.id,
                employeeCode: emp.employeeCode,
                shiftDefinitionId: shift.shiftDefinitionId,
                shiftCode: shift.shiftCode,
                calendarId: cal.id,
                calendarCode: cal.calendarCode,
                effectiveFrom: created.effectiveFrom,
                effectiveTo: created.effectiveTo,
                reason: created.assignmentReason,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return created.id;
        });

        const detail = await repo.findAssignmentById(assignmentId);
        if (!detail) throw ApiError.notFound('Employee shift assignment not found');
        return detail;
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgAssignmentError(err);
      }
    },

    async bulkCreateAssignments(
      rawInput: BulkCreateShiftAssignmentInput,
      actor: PeopleActorContext,
    ): Promise<BulkShiftAssignmentResult> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_assignments.manage'],
        'Bulk assigning shifts requires people.shift_assignments.manage permission',
      );
      const input = parseServiceInput(bulkCreateShiftAssignmentBodySchema, rawInput);
      const effectiveTo = input.effectiveTo ?? null;

      try {
        const createdIds = await runTx(async (tx) => {
          const shift = await validateShiftEligible(input.shiftDefinitionId, input.effectiveFrom, tx);
          const cal = await resolveAndValidateTargetCalendar(
            input.calendarId,
            input.effectiveFrom,
            effectiveTo,
            shift.shiftDefinitionId,
            tx,
          );

          // Deterministic ascending UUID locking order prevents deadlocks under concurrent batches
          const sortedIds = [...input.employeeIds].sort((a, b) => a.localeCompare(b));
          const ids: string[] = [];

          for (const empId of sortedIds) {
            const emp = await repo.lockEmployeeByIdForUpdate(empId, tx);
            if (!emp) {
              throw ApiError.notFound(`Employee profile ${empId} not found`);
            }
            if (!emp.isActive || emp.employmentStatus !== 'ACTIVE') {
              throw ApiError.conflict(
                `Employee "${emp.employeeCode}" cannot be assigned a shift in status ${emp.employmentStatus}`,
              );
            }
            const overlaps = await repo.findOverlappingNonCancelledAssignments(
              emp.id,
              input.effectiveFrom,
              effectiveTo,
              undefined,
              tx,
            );
            if (overlaps.length > 0) {
              throw ApiError.conflict(
                `Employee "${emp.employeeCode}" already has an overlapping assignment (${overlaps[0]!.effectiveFrom} to ${overlaps[0]!.effectiveTo ?? 'open'})`,
              );
            }

            const created = await repo.createAssignment(
              {
                employeeId: emp.id,
                shiftDefinitionId: shift.shiftDefinitionId,
                calendarId: cal.id,
                effectiveFrom: input.effectiveFrom,
                effectiveTo,
                assignmentReason: input.assignmentReason,
                notes: input.notes ?? null,
                createdBy: actor.userId,
              },
              tx,
            );
            ids.push(created.id);

            await audit.record(
              {
                actorUserId: actor.userId,
                action: 'SHIFT_ASSIGNMENT_BULK_CREATED',
                module: 'people',
                entityType: 'employee_shift_assignment',
                entityId: created.id,
                updatedValues: {
                  employeeId: emp.id,
                  employeeCode: emp.employeeCode,
                  shiftDefinitionId: shift.shiftDefinitionId,
                  calendarId: cal.id,
                  effectiveFrom: created.effectiveFrom,
                  effectiveTo: created.effectiveTo,
                  reason: created.assignmentReason,
                },
                ipAddress: actor.ipAddress ?? null,
                userAgent: actor.userAgent ?? null,
              },
              tx,
            );
          }

          return ids;
        });

        const items = (
          await Promise.all(createdIds.map((id) => repo.findAssignmentById(id)))
        ).filter((x): x is EmployeeShiftAssignmentRecord => x !== null);

        return {
          createdCount: items.length,
          items,
          warnings: [],
        };
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgAssignmentError(err);
      }
    },

    async supersedeAssignment(
      assignmentId: string,
      rawInput: SupersedeShiftAssignmentInput,
      actor: PeopleActorContext,
    ): Promise<{ closedAssignment: EmployeeShiftAssignmentRecord; newAssignment: EmployeeShiftAssignmentRecord }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_assignments.manage'],
        'Superseding employee shift assignments requires people.shift_assignments.manage permission',
      );
      const input = parseServiceInput(supersedeShiftAssignmentBodySchema, rawInput);
      const effectiveTo = input.effectiveTo ?? null;
      const now = nowFn();

      try {
        const resultIds = await runTx(async (tx) => {
          const existing = await repo.lockAssignmentByIdForUpdate(assignmentId, tx);
          if (!existing) throw ApiError.notFound('Employee shift assignment not found');
          if (existing.status !== 'ACTIVE') {
            throw ApiError.conflict(`Only ACTIVE assignments can be superseded (current status: ${existing.status})`);
          }
          if (input.effectiveFrom <= existing.effectiveFrom) {
            throw ApiError.conflict(
              `Replacement effectiveFrom (${input.effectiveFrom}) must be strictly after existing assignment effectiveFrom (${existing.effectiveFrom})`,
            );
          }

          const emp = await repo.lockEmployeeByIdForUpdate(existing.employeeId, tx);
          if (!emp || !emp.isActive || emp.employmentStatus !== 'ACTIVE') {
            throw ApiError.conflict('Employee is inactive or ineligible for new shift assignment');
          }

          const shift = await validateShiftEligible(input.shiftDefinitionId, input.effectiveFrom, tx);
          const cal = await resolveAndValidateTargetCalendar(
            input.calendarId ?? existing.calendarId,
            input.effectiveFrom,
            effectiveTo,
            shift.shiftDefinitionId,
            tx,
          );

          const priorEffectiveTo =
            existing.effectiveTo && existing.effectiveTo < input.effectiveFrom
              ? existing.effectiveTo
              : addDaysIsoDate(input.effectiveFrom, -1);

          await repo.closeAssignment(
            existing.id,
            {
              effectiveTo: priorEffectiveTo,
              closedAt: now,
              closedBy: actor.userId,
              closeReason: `Superseded: ${input.reason}`,
            },
            tx,
          );

          const overlaps = await repo.findOverlappingNonCancelledAssignments(
            emp.id,
            input.effectiveFrom,
            effectiveTo,
            existing.id,
            tx,
          );
          if (overlaps.length > 0) {
            throw ApiError.conflict(
              `Employee "${emp.employeeCode}" already has an overlapping assignment (${overlaps[0]!.effectiveFrom} to ${overlaps[0]!.effectiveTo ?? 'open'})`,
            );
          }

          const created = await repo.createAssignment(
            {
              employeeId: emp.id,
              shiftDefinitionId: shift.shiftDefinitionId,
              calendarId: cal.id,
              effectiveFrom: input.effectiveFrom,
              effectiveTo,
              assignmentReason: input.reason,
              notes: input.notes ?? null,
              createdBy: actor.userId,
            },
            tx,
          );

          await repo.linkSupersededBy(existing.id, created.id, actor.userId, now, tx);

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SHIFT_ASSIGNMENT_SUPERSEDED',
              module: 'people',
              entityType: 'employee_shift_assignment',
              entityId: existing.id,
              previousValues: { status: 'ACTIVE', effectiveTo: existing.effectiveTo },
              updatedValues: {
                status: 'CLOSED',
                effectiveTo: priorEffectiveTo,
                supersededByAssignmentId: created.id,
                reason: input.reason,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SHIFT_ASSIGNMENT_CREATED',
              module: 'people',
              entityType: 'employee_shift_assignment',
              entityId: created.id,
              updatedValues: {
                employeeId: emp.id,
                shiftDefinitionId: shift.shiftDefinitionId,
                calendarId: cal.id,
                effectiveFrom: created.effectiveFrom,
                effectiveTo: created.effectiveTo,
                supersedesAssignmentId: existing.id,
                reason: input.reason,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return { closedId: existing.id, newId: created.id };
        });

        const [closedAssignment, newAssignment] = await Promise.all([
          repo.findAssignmentById(resultIds.closedId),
          repo.findAssignmentById(resultIds.newId),
        ]);
        return {
          closedAssignment: closedAssignment!,
          newAssignment: newAssignment!,
        };
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgAssignmentError(err);
      }
    },

    async closeAssignment(
      assignmentId: string,
      rawInput: CloseShiftAssignmentInput,
      actor: PeopleActorContext,
    ): Promise<EmployeeShiftAssignmentRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_assignments.manage'],
        'Closing employee shift assignments requires people.shift_assignments.manage permission',
      );
      const input = parseServiceInput(closeShiftAssignmentBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const locked = await repo.lockAssignmentByIdForUpdate(assignmentId, tx);
        if (!locked) throw ApiError.notFound('Employee shift assignment not found');
        if (locked.status !== 'ACTIVE') {
          throw ApiError.conflict(`Assignment is already ${locked.status}`);
        }
        if (input.effectiveTo < locked.effectiveFrom) {
          throw ApiError.badRequest('effectiveTo cannot be earlier than assignment effectiveFrom');
        }
        if (locked.effectiveTo !== null && input.effectiveTo > locked.effectiveTo) {
          throw ApiError.conflict(
            `Cannot extend bounded assignment effectiveTo past ${locked.effectiveTo}`,
          );
        }

        await repo.closeAssignment(
          assignmentId,
          {
            effectiveTo: input.effectiveTo,
            closedAt: now,
            closedBy: actor.userId,
            closeReason: input.reason,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'SHIFT_ASSIGNMENT_CLOSED',
            module: 'people',
            entityType: 'employee_shift_assignment',
            entityId: assignmentId,
            previousValues: { status: 'ACTIVE', effectiveTo: locked.effectiveTo },
            updatedValues: { status: 'CLOSED', effectiveTo: input.effectiveTo, reason: input.reason },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      const updated = await repo.findAssignmentById(assignmentId);
      return updated!;
    },

    async cancelAssignment(
      assignmentId: string,
      rawInput: CancelShiftAssignmentInput,
      actor: PeopleActorContext,
    ): Promise<EmployeeShiftAssignmentRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_assignments.manage'],
        'Cancelling employee shift assignments requires people.shift_assignments.manage permission',
      );
      const input = parseServiceInput(cancelShiftAssignmentBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const locked = await repo.lockAssignmentByIdForUpdate(assignmentId, tx);
        if (!locked) throw ApiError.notFound('Employee shift assignment not found');
        if (locked.status !== 'ACTIVE') {
          throw ApiError.conflict(`Only ACTIVE assignments can be cancelled (current status: ${locked.status})`);
        }

        await repo.cancelAssignment(
          assignmentId,
          {
            cancelledAt: now,
            cancelledBy: actor.userId,
            cancellationReason: input.reason,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'SHIFT_ASSIGNMENT_CANCELLED',
            module: 'people',
            entityType: 'employee_shift_assignment',
            entityId: assignmentId,
            previousValues: { status: 'ACTIVE' },
            updatedValues: { status: 'CANCELLED', reason: input.reason },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      const updated = await repo.findAssignmentById(assignmentId);
      return updated!;
    },
  };
}

export const shiftAssignmentService = createShiftAssignmentService();
export type ShiftAssignmentService = ReturnType<typeof createShiftAssignmentService>;
