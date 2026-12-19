import { z } from 'zod';
import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { assertActorHasAnyPermission } from './people.authz.js';
import { addDaysIsoDate, assertValidIanaTimezone, getLocalIsoDateInTimezone } from './shifts.time.js';
import {
  shiftCalendarRepository,
  type ShiftCalendarRepositoryContract,
} from './shiftCalendars.repository.js';
import { resolveShiftCalendarDate } from './shiftCalendars.resolver.js';
import type {
  CalendarDateResolutionResult,
  ShiftCalendarActorContext,
  ShiftCalendarDetail,
  ShiftCalendarExceptionRecord,
  ShiftCalendarHolidayRecord,
  ShiftCalendarRecord,
  ShiftCalendarScheduleRecord,
  WeeklyOffRuleRecord,
} from './shiftCalendars.types.js';
import {
  activateCalendarBodySchema,
  closeCalendarBindingBodySchema,
  cancelHolidayBodySchema,
  createCalendarBodySchema,
  createExceptionBodySchema,
  createHolidayBodySchema,
  createShiftScheduleBodySchema,
  createWeeklyOffRuleBodySchema,
  deactivateCalendarBodySchema,
  listCalendarRulesQuerySchema,
  listCalendarsQuerySchema,
  resolveCalendarQuerySchema,
  revokeExceptionBodySchema,
  updateCalendarBodySchema,
  type ActivateCalendarInput,
  type CancelHolidayInput,
  type CloseCalendarBindingInput,
  type CreateCalendarInput,
  type CreateExceptionInput,
  type CreateHolidayInput,
  type CreateShiftScheduleInput,
  type CreateWeeklyOffRuleInput,
  type DeactivateCalendarInput,
  type ListCalendarRulesQuery,
  type ListCalendarsQuery,
  type ResolveCalendarQuery,
  type RevokeExceptionInput,
  type UpdateCalendarInput,
} from './shiftCalendars.validation.js';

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
      if (typeof val === 'string' && val.length > 0) {
        return val;
      }
    }
    current = 'cause' in current ? (current as { cause?: unknown }).cause : null;
  }
  return undefined;
}

function mapPgConflict(err: unknown, context: string): never {
  const code = findPgCauseField(err, 'code');
  const constraint = findPgCauseField(err, 'constraint');
  if (code === '23505' || code === '23P01') {
    if (constraint === 'shift_calendars_one_active_default_uq') {
      throw ApiError.conflict('An active default plant calendar already exists');
    }
    if (constraint === 'shift_calendars_code_lower_uq') {
      throw ApiError.conflict('Calendar code already exists');
    }
    if (constraint === 'shift_cal_holidays_active_uq') {
      throw ApiError.conflict('An active holiday already exists for this date and scope');
    }
    if (constraint === 'shift_cal_exc_active_scope_uq') {
      throw ApiError.conflict('A conflicting active exception already exists for this date and scope');
    }
    throw ApiError.conflict(`Conflict detected during ${context}`);
  }
  throw err;
}

export interface ShiftCalendarServiceDependencies {
  calendarRepo?: ShiftCalendarRepositoryContract;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  now?: () => Date;
}

export function createShiftCalendarService(deps: ShiftCalendarServiceDependencies = {}) {
  const repo = deps.calendarRepo ?? shiftCalendarRepository;
  const audit = deps.auditService ?? auditLogService;
  const runTx = deps.runInTransaction ?? withTransaction;
  const nowFn = deps.now ?? (() => new Date());

  async function resolveTimezoneStrict(
    requestedTimezone: string | undefined,
    tx: DatabaseTransaction,
  ): Promise<string> {
    if (requestedTimezone !== undefined) {
      return assertValidIanaTimezone(requestedTimezone);
    }
    const orgTz = await repo.getOrganizationTimezone(tx);
    if (!orgTz) {
      throw ApiError.conflict(
        'Organization operating timezone is not configured; specify calendar timezone explicitly',
      );
    }
    return assertValidIanaTimezone(orgTz);
  }

  async function assertActiveCalendarLocked(
    calendarId: string,
    tx: DatabaseTransaction,
  ): Promise<ShiftCalendarRecord> {
    const cal = await repo.lockCalendarByIdForUpdate(calendarId, tx);
    if (!cal) {
      throw ApiError.notFound('Shift calendar not found');
    }
    if (!cal.isActive) {
      throw ApiError.conflict(`Shift calendar "${cal.calendarCode}" is inactive`);
    }
    return cal;
  }

  async function assertActiveShiftExists(
    shiftId: string,
    tx: DatabaseTransaction,
  ): Promise<{ shiftCode: string }> {
    const shift = await repo.findShiftSummaryById(shiftId, tx);
    if (!shift) {
      throw ApiError.badRequest('Referenced shift definition does not exist');
    }
    if (!shift.isActive) {
      throw ApiError.conflict(`Referenced shift definition "${shift.shiftCode}" is inactive`);
    }
    return { shiftCode: shift.shiftCode };
  }

  function assertDateWithinCalendarEnvelope(
    cal: ShiftCalendarRecord,
    date: string,
    label: string,
  ): void {
    if (date < cal.effectiveFrom || (cal.effectiveTo !== null && date > cal.effectiveTo)) {
      throw ApiError.conflict(
        `${label} (${date}) falls outside calendar effective range [${cal.effectiveFrom}, ${cal.effectiveTo ?? 'open'}]`,
      );
    }
  }

  function assertRangeWithinCalendarEnvelope(
    cal: ShiftCalendarRecord,
    effectiveFrom: string,
    effectiveTo: string | null | undefined,
    label: string,
  ): void {
    assertDateWithinCalendarEnvelope(cal, effectiveFrom, `${label} effectiveFrom`);
    if (cal.effectiveTo !== null && effectiveTo && effectiveTo > cal.effectiveTo) {
      throw ApiError.conflict(
        `${label} effectiveTo (${effectiveTo}) exceeds calendar effectiveTo (${cal.effectiveTo})`,
      );
    }
  }

  return {
    async listCalendars(
      rawFilters: Partial<ListCalendarsQuery> = {},
      actor?: ShiftCalendarActorContext,
    ): Promise<{ items: ShiftCalendarRecord[]; meta: PaginationMeta }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.read'],
        'Viewing shift calendars requires people.shift_calendars.read permission',
      );
      const filters = parseServiceInput(listCalendarsQuerySchema, rawFilters);
      return repo.listCalendars(filters);
    },

    async getCalendarById(
      calendarId: string,
      actor?: ShiftCalendarActorContext,
    ): Promise<ShiftCalendarDetail> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.read'],
        'Viewing shift calendars requires people.shift_calendars.read permission',
      );
      const detail = await repo.findCalendarDetailById(calendarId);
      if (!detail) {
        throw ApiError.notFound('Shift calendar not found');
      }
      return detail;
    },

    async createCalendar(
      rawInput: CreateCalendarInput,
      actor: ShiftCalendarActorContext,
    ): Promise<ShiftCalendarDetail> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.manage'],
        'Creating shift calendars requires people.shift_calendars.manage permission',
      );
      const input = parseServiceInput(createCalendarBodySchema, rawInput);
      try {
        const calId = await runTx(async (tx) => {
          const dupCode = await repo.findCalendarByCode(input.calendarCode, tx);
          if (dupCode) {
            throw ApiError.conflict(`Calendar code "${input.calendarCode}" already exists`);
          }
          if (input.isDefault) {
            const existingDef = await repo.findActiveDefaultCalendar(tx);
            if (existingDef) {
              throw ApiError.conflict(
                `An active default calendar ("${existingDef.calendarCode}") already exists`,
              );
            }
          }
          const timezone = await resolveTimezoneStrict(input.timezone, tx);
          const created = await repo.createCalendar(
            {
              calendarCode: input.calendarCode,
              calendarName: input.calendarName,
              description: input.description ?? null,
              isDefault: input.isDefault,
              timezone,
              effectiveFrom: input.effectiveFrom,
              effectiveTo: input.effectiveTo ?? null,
              createdBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SHIFT_CALENDAR_CREATED',
              module: 'people',
              entityType: 'shift_calendar',
              entityId: created.id,
              updatedValues: {
                calendarCode: created.calendarCode,
                calendarName: created.calendarName,
                isDefault: created.isDefault,
                timezone: created.timezone,
                effectiveFrom: created.effectiveFrom,
                effectiveTo: created.effectiveTo,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
          return created.id;
        });

        return this.getCalendarById(calId, actor);
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgConflict(err, 'calendar creation');
      }
    },

    async updateCalendar(
      calendarId: string,
      rawInput: UpdateCalendarInput,
      actor: ShiftCalendarActorContext,
    ): Promise<ShiftCalendarDetail> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.manage'],
        'Updating shift calendars requires people.shift_calendars.manage permission',
      );
      const input = parseServiceInput(updateCalendarBodySchema, rawInput);
      const now = nowFn();
      try {
        await runTx(async (tx) => {
          const locked = await assertActiveCalendarLocked(calendarId, tx);

          if (input.effectiveTo !== undefined && input.effectiveTo !== null && input.effectiveTo < locked.effectiveFrom) {
            throw ApiError.badRequest('effectiveTo cannot be earlier than effectiveFrom');
          }
          if (input.effectiveTo !== undefined && input.effectiveTo !== null) {
            const conflicts = await repo.countActiveChildrenExceedingEffectiveTo(
              calendarId,
              input.effectiveTo,
              tx,
            );
            const parts: string[] = [];
            if (conflicts.holidays > 0) parts.push(`${conflicts.holidays} active holiday(s)`);
            if (conflicts.exceptions > 0) parts.push(`${conflicts.exceptions} active exception(s)`);
            if (conflicts.weeklyOffRules > 0) parts.push(`${conflicts.weeklyOffRules} active weekly-off rule(s)`);
            if (conflicts.shiftSchedules > 0) parts.push(`${conflicts.shiftSchedules} active shift schedule(s)`);
            if (conflicts.shiftAssignments > 0) parts.push(`${conflicts.shiftAssignments} active employee shift assignment(s)`);
            if (parts.length > 0) {
              throw ApiError.conflict(
                `Cannot set calendar effectiveTo to ${input.effectiveTo} while ${parts.join(', ')} extend past that date`,
              );
            }
          }
          if (input.isDefault === true && !locked.isDefault) {
            const existingDef = await repo.findActiveDefaultCalendar(tx);
            if (existingDef && existingDef.id !== locked.id) {
              throw ApiError.conflict(
                `An active default calendar ("${existingDef.calendarCode}") already exists`,
              );
            }
          }

          const updated = await repo.updateCalendar(
            calendarId,
            {
              ...(input.calendarName !== undefined ? { calendarName: input.calendarName } : {}),
              ...(input.description !== undefined ? { description: input.description } : {}),
              ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
              ...(input.effectiveTo !== undefined ? { effectiveTo: input.effectiveTo } : {}),
              updatedBy: actor.userId,
              updatedAt: now,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SHIFT_CALENDAR_UPDATED',
              module: 'people',
              entityType: 'shift_calendar',
              entityId: calendarId,
              previousValues: {
                calendarName: locked.calendarName,
                description: locked.description,
                isDefault: locked.isDefault,
                effectiveTo: locked.effectiveTo,
              },
              updatedValues: {
                calendarName: updated.calendarName,
                description: updated.description,
                isDefault: updated.isDefault,
                effectiveTo: updated.effectiveTo,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
        });
        return this.getCalendarById(calendarId, actor);
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgConflict(err, 'calendar update');
      }
    },

    async activateCalendar(
      calendarId: string,
      rawInput: ActivateCalendarInput,
      actor: ShiftCalendarActorContext,
    ): Promise<ShiftCalendarDetail> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.manage'],
        'Activating shift calendars requires people.shift_calendars.manage permission',
      );
      const input = parseServiceInput(activateCalendarBodySchema, rawInput ?? {});
      const now = nowFn();
      try {
        await runTx(async (tx) => {
          const locked = await repo.lockCalendarByIdForUpdate(calendarId, tx);
          if (!locked) throw ApiError.notFound('Shift calendar not found');
          if (locked.isActive) {
            throw ApiError.conflict(`Shift calendar "${locked.calendarCode}" is already active`);
          }
          if (locked.isDefault) {
            const existingDef = await repo.findActiveDefaultCalendar(tx);
            if (existingDef && existingDef.id !== locked.id) {
              throw ApiError.conflict(
                `Cannot reactivate default calendar "${locked.calendarCode}" while "${existingDef.calendarCode}" is active default`,
              );
            }
          }

          await repo.setCalendarActiveState(
            calendarId,
            {
              isActive: true,
              deactivatedEffectiveDate: null,
              deactivatedAt: null,
              deactivatedBy: null,
              deactivationReason: null,
              updatedBy: actor.userId,
              updatedAt: now,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SHIFT_CALENDAR_ACTIVATED',
              module: 'people',
              entityType: 'shift_calendar',
              entityId: calendarId,
              previousValues: { isActive: false, deactivationReason: locked.deactivationReason },
              updatedValues: { isActive: true, reason: input.reason ?? null },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
        });
        return this.getCalendarById(calendarId, actor);
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgConflict(err, 'calendar activation');
      }
    },

    async deactivateCalendar(
      calendarId: string,
      rawInput: DeactivateCalendarInput,
      actor: ShiftCalendarActorContext,
    ): Promise<ShiftCalendarDetail> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.manage'],
        'Deactivating shift calendars requires people.shift_calendars.manage permission',
      );
      const input = parseServiceInput(deactivateCalendarBodySchema, rawInput);
      const now = nowFn();
      await runTx(async (tx) => {
        const locked = await repo.lockCalendarByIdForUpdate(calendarId, tx);
        if (!locked) throw ApiError.notFound('Shift calendar not found');
        if (!locked.isActive) {
          throw ApiError.conflict(`Shift calendar "${locked.calendarCode}" is already inactive`);
        }

        const deactivatedEffectiveDate = getLocalIsoDateInTimezone(now, locked.timezone);

        await repo.setCalendarActiveState(
          calendarId,
          {
            isActive: false,
            deactivatedEffectiveDate,
            deactivatedAt: now,
            deactivatedBy: actor.userId,
            deactivationReason: input.reason,
            updatedBy: actor.userId,
            updatedAt: now,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'SHIFT_CALENDAR_DEACTIVATED',
            module: 'people',
            entityType: 'shift_calendar',
            entityId: calendarId,
            previousValues: { isActive: true },
            updatedValues: {
              isActive: false,
              deactivatedEffectiveDate,
              deactivationReason: input.reason,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });
      return this.getCalendarById(calendarId, actor);
    },

    async listWeeklyOffRules(
      calendarId: string,
      rawFilters: Partial<ListCalendarRulesQuery> = {},
      actor?: ShiftCalendarActorContext,
    ) {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.read'],
        'Viewing weekly-off rules requires people.shift_calendars.read permission',
      );
      const cal = await repo.findCalendarById(calendarId);
      if (!cal) throw ApiError.notFound('Shift calendar not found');
      const filters = parseServiceInput(listCalendarRulesQuerySchema, rawFilters);
      return repo.listWeeklyOffRules(calendarId, filters);
    },

    async createWeeklyOffRule(
      calendarId: string,
      rawInput: CreateWeeklyOffRuleInput,
      actor: ShiftCalendarActorContext,
    ): Promise<WeeklyOffRuleRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.manage'],
        'Managing weekly-off rules requires people.shift_calendars.manage permission',
      );
      const input = parseServiceInput(createWeeklyOffRuleBodySchema, rawInput);
      try {
        return await runTx(async (tx) => {
          const cal = await assertActiveCalendarLocked(calendarId, tx);
          assertRangeWithinCalendarEnvelope(cal, input.effectiveFrom, input.effectiveTo, 'Weekly-off');
          if (input.shiftDefinitionId) {
            await assertActiveShiftExists(input.shiftDefinitionId, tx);
          }

          const created = await repo.createWeeklyOffRule(
            {
              calendarId,
              shiftDefinitionId: input.shiftDefinitionId ?? null,
              isoWeekday: input.isoWeekday,
              recurrencePattern: input.recurrencePattern,
              effectiveFrom: input.effectiveFrom,
              effectiveTo: input.effectiveTo ?? null,
              reason: input.reason,
              createdBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SHIFT_CALENDAR_WEEKLY_OFF_CREATED',
              module: 'people',
              entityType: 'shift_calendar_weekly_off_rule',
              entityId: created.id,
              updatedValues: {
                calendarId,
                shiftDefinitionId: created.shiftDefinitionId,
                isoWeekday: created.isoWeekday,
                recurrencePattern: created.recurrencePattern,
                effectiveFrom: created.effectiveFrom,
                effectiveTo: created.effectiveTo,
                reason: created.reason,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
          return created;
        });
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgConflict(err, 'weekly-off rule creation');
      }
    },

    async closeWeeklyOffRule(
      calendarId: string,
      ruleId: string,
      rawInput: CloseCalendarBindingInput,
      actor: ShiftCalendarActorContext,
    ): Promise<WeeklyOffRuleRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.manage'],
        'Closing weekly-off rules requires people.shift_calendars.manage permission',
      );
      const input = parseServiceInput(closeCalendarBindingBodySchema, rawInput);
      const now = nowFn();
      return runTx(async (tx) => {
        await assertActiveCalendarLocked(calendarId, tx);
        const existing = await repo.findWeeklyOffRuleById(calendarId, ruleId, tx);
        if (!existing) throw ApiError.notFound('Weekly-off rule not found');
        if (!existing.isActive) {
          throw ApiError.conflict('Weekly-off rule is already closed');
        }
        if (input.effectiveTo < existing.effectiveFrom) {
          throw ApiError.badRequest('effectiveTo cannot be earlier than rule effectiveFrom');
        }
        if (existing.effectiveTo !== null && input.effectiveTo > existing.effectiveTo) {
          throw ApiError.conflict(
            `Cannot extend closed boundary beyond ${existing.effectiveTo}`,
          );
        }

        const closed = await repo.closeWeeklyOffRule(
          ruleId,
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
            action: 'SHIFT_CALENDAR_WEEKLY_OFF_CLOSED',
            module: 'people',
            entityType: 'shift_calendar_weekly_off_rule',
            entityId: ruleId,
            previousValues: { isActive: true, effectiveTo: existing.effectiveTo },
            updatedValues: {
              isActive: false,
              effectiveTo: closed.effectiveTo,
              closeReason: input.reason,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
        return closed;
      });
    },

    async listShiftSchedules(
      calendarId: string,
      rawFilters: Partial<ListCalendarRulesQuery> = {},
      actor?: ShiftCalendarActorContext,
    ) {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.read'],
        'Viewing shift schedules requires people.shift_calendars.read permission',
      );
      const cal = await repo.findCalendarById(calendarId);
      if (!cal) throw ApiError.notFound('Shift calendar not found');
      const filters = parseServiceInput(listCalendarRulesQuerySchema, rawFilters);
      return repo.listShiftSchedules(calendarId, filters);
    },

    async createShiftSchedule(
      calendarId: string,
      rawInput: CreateShiftScheduleInput,
      actor: ShiftCalendarActorContext,
    ): Promise<ShiftCalendarScheduleRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.manage'],
        'Managing shift schedules requires people.shift_calendars.manage permission',
      );
      const input = parseServiceInput(createShiftScheduleBodySchema, rawInput);
      try {
        return await runTx(async (tx) => {
          const cal = await assertActiveCalendarLocked(calendarId, tx);
          assertRangeWithinCalendarEnvelope(cal, input.effectiveFrom, input.effectiveTo, 'Shift schedule');
          await assertActiveShiftExists(input.shiftDefinitionId, tx);

          const created = await repo.createShiftSchedule(
            {
              calendarId,
              shiftDefinitionId: input.shiftDefinitionId,
              isoWeekday: input.isoWeekday ?? null,
              effectiveFrom: input.effectiveFrom,
              effectiveTo: input.effectiveTo ?? null,
              reason: input.reason,
              createdBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SHIFT_CALENDAR_SCHEDULE_CREATED',
              module: 'people',
              entityType: 'shift_calendar_shift_schedule',
              entityId: created.id,
              updatedValues: {
                calendarId,
                shiftDefinitionId: created.shiftDefinitionId,
                isoWeekday: created.isoWeekday,
                effectiveFrom: created.effectiveFrom,
                effectiveTo: created.effectiveTo,
                reason: created.reason,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
          return created;
        });
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgConflict(err, 'shift schedule binding');
      }
    },

    async closeShiftSchedule(
      calendarId: string,
      scheduleId: string,
      rawInput: CloseCalendarBindingInput,
      actor: ShiftCalendarActorContext,
    ): Promise<ShiftCalendarScheduleRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.manage'],
        'Closing shift schedules requires people.shift_calendars.manage permission',
      );
      const input = parseServiceInput(closeCalendarBindingBodySchema, rawInput);
      const now = nowFn();
      return runTx(async (tx) => {
        await assertActiveCalendarLocked(calendarId, tx);
        const existing = await repo.findShiftScheduleById(calendarId, scheduleId, tx);
        if (!existing) throw ApiError.notFound('Shift schedule binding not found');
        if (!existing.isActive) {
          throw ApiError.conflict('Shift schedule binding is already closed');
        }
        if (input.effectiveTo < existing.effectiveFrom) {
          throw ApiError.badRequest('effectiveTo cannot be earlier than schedule effectiveFrom');
        }
        if (existing.effectiveTo !== null && input.effectiveTo > existing.effectiveTo) {
          throw ApiError.conflict(
            `Cannot extend closed boundary beyond ${existing.effectiveTo}`,
          );
        }

        const closed = await repo.closeShiftSchedule(
          scheduleId,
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
            action: 'SHIFT_CALENDAR_SCHEDULE_CLOSED',
            module: 'people',
            entityType: 'shift_calendar_shift_schedule',
            entityId: scheduleId,
            previousValues: { isActive: true, effectiveTo: existing.effectiveTo },
            updatedValues: {
              isActive: false,
              effectiveTo: closed.effectiveTo,
              closeReason: input.reason,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
        return closed;
      });
    },

    async listHolidays(
      calendarId: string,
      rawFilters: Partial<ListCalendarRulesQuery> = {},
      actor?: ShiftCalendarActorContext,
    ) {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.read'],
        'Viewing holidays requires people.shift_calendars.read permission',
      );
      const cal = await repo.findCalendarById(calendarId);
      if (!cal) throw ApiError.notFound('Shift calendar not found');
      const filters = parseServiceInput(listCalendarRulesQuerySchema, rawFilters);
      return repo.listHolidays(calendarId, filters);
    },

    async createHoliday(
      calendarId: string,
      rawInput: CreateHolidayInput,
      actor: ShiftCalendarActorContext,
    ): Promise<ShiftCalendarHolidayRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.manage'],
        'Managing holidays requires people.shift_calendars.manage permission',
      );
      const input = parseServiceInput(createHolidayBodySchema, rawInput);
      try {
        return await runTx(async (tx) => {
          const cal = await assertActiveCalendarLocked(calendarId, tx);
          assertDateWithinCalendarEnvelope(cal, input.holidayDate, 'Holiday date');
          if (input.shiftDefinitionId) {
            await assertActiveShiftExists(input.shiftDefinitionId, tx);
          }

          const created = await repo.createHoliday(
            {
              calendarId,
              holidayDate: input.holidayDate,
              holidayName: input.holidayName,
              description: input.description ?? null,
              holidayType: input.holidayType,
              shiftDefinitionId: input.shiftDefinitionId ?? null,
              createdBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SHIFT_CALENDAR_HOLIDAY_CREATED',
              module: 'people',
              entityType: 'shift_calendar_holiday',
              entityId: created.id,
              updatedValues: {
                calendarId,
                holidayDate: created.holidayDate,
                holidayName: created.holidayName,
                holidayType: created.holidayType,
                shiftDefinitionId: created.shiftDefinitionId,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
          return created;
        });
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgConflict(err, 'holiday creation');
      }
    },

    async cancelHoliday(
      calendarId: string,
      holidayId: string,
      rawInput: CancelHolidayInput,
      actor: ShiftCalendarActorContext,
    ): Promise<ShiftCalendarHolidayRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.manage'],
        'Cancelling holidays requires people.shift_calendars.manage permission',
      );
      const input = parseServiceInput(cancelHolidayBodySchema, rawInput);
      const now = nowFn();
      return runTx(async (tx) => {
        await assertActiveCalendarLocked(calendarId, tx);
        const existing = await repo.findHolidayById(calendarId, holidayId, tx);
        if (!existing) throw ApiError.notFound('Holiday not found');
        if (!existing.isActive) {
          throw ApiError.conflict(`Holiday "${existing.holidayName}" is already cancelled`);
        }

        const cancelled = await repo.cancelHoliday(
          holidayId,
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
            action: 'SHIFT_CALENDAR_HOLIDAY_CANCELLED',
            module: 'people',
            entityType: 'shift_calendar_holiday',
            entityId: holidayId,
            previousValues: { isActive: true, holidayDate: existing.holidayDate },
            updatedValues: { isActive: false, cancellationReason: input.reason },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
        return cancelled;
      });
    },

    async listExceptions(
      calendarId: string,
      rawFilters: Partial<ListCalendarRulesQuery> = {},
      actor?: ShiftCalendarActorContext,
    ) {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.read'],
        'Viewing calendar exceptions requires people.shift_calendars.read permission',
      );
      const cal = await repo.findCalendarById(calendarId);
      if (!cal) throw ApiError.notFound('Shift calendar not found');
      const filters = parseServiceInput(listCalendarRulesQuerySchema, rawFilters);
      return repo.listExceptions(calendarId, filters);
    },

    async createException(
      calendarId: string,
      rawInput: CreateExceptionInput,
      actor: ShiftCalendarActorContext,
    ): Promise<ShiftCalendarExceptionRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.manage'],
        'Managing calendar exceptions requires people.shift_calendars.manage permission',
      );
      const input = parseServiceInput(createExceptionBodySchema, rawInput);
      try {
        return await runTx(async (tx) => {
          const cal = await assertActiveCalendarLocked(calendarId, tx);
          assertDateWithinCalendarEnvelope(cal, input.exceptionDate, 'Exception date');
          if (input.targetShiftDefinitionId) {
            await assertActiveShiftExists(input.targetShiftDefinitionId, tx);
          }
          if (input.substituteShiftDefinitionId) {
            await assertActiveShiftExists(input.substituteShiftDefinitionId, tx);
          }

          const created = await repo.createException(
            {
              calendarId,
              exceptionDate: input.exceptionDate,
              exceptionType: input.exceptionType,
              targetShiftDefinitionId: input.targetShiftDefinitionId ?? null,
              substituteShiftDefinitionId: input.substituteShiftDefinitionId ?? null,
              reason: input.reason,
              createdBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SHIFT_CALENDAR_EXCEPTION_CREATED',
              module: 'people',
              entityType: 'shift_calendar_exception',
              entityId: created.id,
              updatedValues: {
                calendarId,
                exceptionDate: created.exceptionDate,
                exceptionType: created.exceptionType,
                targetShiftDefinitionId: created.targetShiftDefinitionId,
                substituteShiftDefinitionId: created.substituteShiftDefinitionId,
                reason: created.reason,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
          return created;
        });
      } catch (err) {
        if (err instanceof ApiError) throw err;
        mapPgConflict(err, 'calendar exception creation');
      }
    },

    async revokeException(
      calendarId: string,
      exceptionId: string,
      rawInput: RevokeExceptionInput,
      actor: ShiftCalendarActorContext,
    ): Promise<ShiftCalendarExceptionRecord> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.manage'],
        'Revoking calendar exceptions requires people.shift_calendars.manage permission',
      );
      const input = parseServiceInput(revokeExceptionBodySchema, rawInput);
      const now = nowFn();
      return runTx(async (tx) => {
        await assertActiveCalendarLocked(calendarId, tx);
        const existing = await repo.findExceptionById(calendarId, exceptionId, tx);
        if (!existing) throw ApiError.notFound('Calendar exception not found');
        if (!existing.isActive) {
          throw ApiError.conflict('Calendar exception is already revoked');
        }

        const revoked = await repo.revokeException(
          exceptionId,
          {
            revokedAt: now,
            revokedBy: actor.userId,
            revocationReason: input.reason,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'SHIFT_CALENDAR_EXCEPTION_REVOKED',
            module: 'people',
            entityType: 'shift_calendar_exception',
            entityId: exceptionId,
            previousValues: { isActive: true, exceptionDate: existing.exceptionDate },
            updatedValues: { isActive: false, revocationReason: input.reason },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
        return revoked;
      });
    },

    async resolveDates(
      calendarId: string,
      rawQuery: ResolveCalendarQuery,
      actor?: ShiftCalendarActorContext,
    ): Promise<{
      calendarId: string;
      calendarCode: string;
      calendarName: string;
      timezone: string;
      from: string;
      to: string;
      days: CalendarDateResolutionResult[];
    }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shift_calendars.read'],
        'Resolving shift calendars requires people.shift_calendars.read permission',
      );
      const query = parseServiceInput(resolveCalendarQuerySchema, rawQuery);
      const calendar = await repo.findCalendarById(calendarId);
      if (!calendar) {
        throw ApiError.notFound('Shift calendar not found');
      }

      const fromDate = query.date ?? query.from!;
      const toDate = query.date ?? query.to!;

      const data = await repo.loadResolutionDataForRange(
        calendarId,
        fromDate,
        toDate,
        query.shiftId,
      );

      if (query.shiftId && !data.shiftsById.has(query.shiftId)) {
        throw ApiError.notFound('Requested shift definition not found');
      }

      const days: CalendarDateResolutionResult[] = [];
      let cur = fromDate;
      while (cur <= toDate) {
        days.push(
          resolveShiftCalendarDate({
            calendar,
            productionDate: cur,
            shiftId: query.shiftId,
            weeklyOffRules: data.weeklyOffRules,
            shiftSchedules: data.shiftSchedules,
            holidays: data.holidays,
            exceptions: data.exceptions,
            shiftsById: data.shiftsById,
          }),
        );
        cur = addDaysIsoDate(cur, 1);
      }

      return {
        calendarId: calendar.id,
        calendarCode: calendar.calendarCode,
        calendarName: calendar.calendarName,
        timezone: calendar.timezone,
        from: fromDate,
        to: toDate,
        days,
      };
    },
  };
}

export const shiftCalendarService = createShiftCalendarService();
export type ShiftCalendarService = ReturnType<typeof createShiftCalendarService>;
