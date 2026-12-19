import { z } from 'zod';
import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import {
  shiftRepository,
  type ShiftRepositoryContract,
} from './shifts.repository.js';
import { assertActorHasAnyPermission } from './people.authz.js';
import {
  addDaysIsoDate,
  assertValidIanaTimezone,
  computeShiftTimingAndBreaks,
  getLocalIsoDateInTimezone,
  resolveShiftWindowForProductionDate,
} from './shifts.time.js';
import type {
  ResolvedShiftWindow,
  ShiftActorContext,
  ShiftDefinitionDetail,
  ShiftDefinitionSummary,
  ShiftRevisionRecord,
} from './shifts.types.js';
import {
  activateShiftBodySchema,
  createShiftBodySchema,
  deactivateShiftBodySchema,
  listShiftsQuerySchema,
  updateShiftBodySchema,
  type ActivateShiftInput,
  type CreateShiftInput,
  type DeactivateShiftInput,
  type ListShiftsQuery,
  type UpdateShiftInput,
} from './shifts.validation.js';

function parseServiceInput<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw ApiError.badRequest('Validation failed', parsed.error.flatten());
  }
  return parsed.data;
}

function isPgUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === '23505'
  );
}

export interface ShiftServiceDependencies {
  shiftRepo?: ShiftRepositoryContract;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  now?: () => Date;
}

export function createShiftService(deps: ShiftServiceDependencies = {}) {
  const repo = deps.shiftRepo ?? shiftRepository;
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
        'Organization operating timezone is not configured; specify shift timezone explicitly',
      );
    }
    return assertValidIanaTimezone(orgTz);
  }

  return {
    resolveShiftWindow(
      revision: ShiftRevisionRecord,
      productionDate: string,
    ): ResolvedShiftWindow {
      return resolveShiftWindowForProductionDate(revision, productionDate);
    },

    async listShifts(
      rawFilters: Partial<ListShiftsQuery> = {},
      actor?: ShiftActorContext,
    ): Promise<{ items: ShiftDefinitionSummary[]; meta: PaginationMeta }> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shifts.read'],
        'Viewing shift definitions requires people.shifts.read permission',
      );
      const filters = parseServiceInput(listShiftsQuerySchema, rawFilters);
      return repo.listShifts(filters);
    },

    async getShiftById(shiftId: string, actor?: ShiftActorContext): Promise<ShiftDefinitionDetail> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shifts.read'],
        'Viewing shift definitions requires people.shifts.read permission',
      );
      const detail = await repo.findDetailById(shiftId);
      if (!detail) {
        throw ApiError.notFound('Shift definition not found');
      }
      return detail;
    },

    async listShiftRevisions(shiftId: string, actor?: ShiftActorContext): Promise<ShiftRevisionRecord[]> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shifts.read'],
        'Viewing shift revisions requires people.shifts.read permission',
      );
      const header = await repo.findHeaderById(shiftId);
      if (!header) {
        throw ApiError.notFound('Shift definition not found');
      }
      return repo.listRevisionsByShiftId(shiftId);
    },

    async createShift(
      rawInput: CreateShiftInput,
      actor: ShiftActorContext,
    ): Promise<ShiftDefinitionDetail> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shifts.manage'],
        'Creating shift definitions requires people.shifts.manage permission',
      );
      const input = parseServiceInput(createShiftBodySchema, rawInput);
      const timing = computeShiftTimingAndBreaks(input.startTime, input.endTime, input.breaks);

      let shiftId: string;
      try {
        shiftId = await runTx(async (tx) => {
          const existing = await repo.findByCode(input.shiftCode, tx);
          if (existing) {
            throw ApiError.conflict(`Shift code "${input.shiftCode}" already exists`);
          }

          const timezone = await resolveTimezoneStrict(input.timezone, tx);

          const createdId = await repo.createShiftWithInitialRevision(
            {
              shiftCode: input.shiftCode,
              shiftName: input.shiftName,
              category: input.category,
              description: input.description ?? null,
              createdBy: actor.userId,
            },
            {
              startTime: timing.startTime,
              endTime: timing.endTime,
              isOvernight: timing.isOvernight,
              timezone,
              productionDateAnchor: 'SHIFT_START_DATE',
              grossDurationMinutes: timing.grossDurationMinutes,
              paidBreakMinutes: timing.paidBreakMinutes,
              unpaidBreakMinutes: timing.unpaidBreakMinutes,
              netWorkingMinutes: timing.netWorkingMinutes,
              effectiveFrom: input.effectiveFrom,
              effectiveTo: input.effectiveTo ?? null,
              changeReason: input.changeReason ?? null,
              createdBy: actor.userId,
              breaks: timing.breaks,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SHIFT_DEFINITION_CREATED',
              module: 'people',
              entityType: 'shift_definition',
              entityId: createdId,
              updatedValues: {
                shiftCode: input.shiftCode,
                shiftName: input.shiftName,
                category: input.category,
                revisionNumber: 1,
                startTime: timing.startTime,
                endTime: timing.endTime,
                isOvernight: timing.isOvernight,
                timezone,
                productionDateAnchor: 'SHIFT_START_DATE',
                grossDurationMinutes: timing.grossDurationMinutes,
                paidBreakMinutes: timing.paidBreakMinutes,
                unpaidBreakMinutes: timing.unpaidBreakMinutes,
                netWorkingMinutes: timing.netWorkingMinutes,
                effectiveFrom: input.effectiveFrom,
                effectiveTo: input.effectiveTo ?? null,
                breakCount: timing.breaks.length,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return createdId;
        });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw ApiError.conflict(`Shift code "${input.shiftCode}" already exists`);
        }
        throw err;
      }

      const detail = await repo.findDetailById(shiftId);
      if (!detail) {
        throw ApiError.notFound('Shift definition not found');
      }
      return detail;
    },

    async updateShift(
      shiftId: string,
      rawInput: UpdateShiftInput,
      actor: ShiftActorContext,
    ): Promise<ShiftDefinitionDetail> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shifts.manage'],
        'Updating shift definitions requires people.shifts.manage permission',
      );
      const input = parseServiceInput(updateShiftBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const lockedHeader = await repo.lockHeaderByIdForUpdate(shiftId, tx);
        if (!lockedHeader) {
          throw ApiError.notFound('Shift definition not found');
        }
        if (!lockedHeader.isActive) {
          throw ApiError.conflict(
            'Cannot modify a deactivated shift definition; reactivate it first',
          );
        }

        const currentDetail = await repo.findDetailById(shiftId, tx);
        const currentRev = currentDetail?.currentRevision ?? null;
        if (!currentRev) {
          throw ApiError.conflict('Shift definition has no active revision');
        }

        if (
          input.expectedRevisionNumber !== undefined &&
          input.expectedRevisionNumber !== currentRev.revisionNumber
        ) {
          throw ApiError.conflict(
            `Concurrent update conflict: expected revision ${input.expectedRevisionNumber}, current revision is ${currentRev.revisionNumber}`,
          );
        }

        const headerUpdates = {
          ...(input.shiftName !== undefined ? { shiftName: input.shiftName } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          updatedBy: actor.userId,
          updatedAt: now,
        };

        const createsNewRevision =
          input.startTime !== undefined ||
          input.endTime !== undefined ||
          input.timezone !== undefined ||
          input.effectiveFrom !== undefined ||
          input.effectiveTo !== undefined ||
          input.breaks !== undefined;

        if (!createsNewRevision) {
          await repo.updateShiftHeaderMeta(shiftId, headerUpdates, tx);

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'SHIFT_DEFINITION_UPDATED',
              module: 'people',
              entityType: 'shift_definition',
              entityId: shiftId,
              previousValues: {
                shiftName: lockedHeader.shiftName,
                category: lockedHeader.category,
                description: lockedHeader.description,
              },
              updatedValues: {
                shiftName: input.shiftName ?? lockedHeader.shiftName,
                category: input.category ?? lockedHeader.category,
                description:
                  input.description !== undefined ? input.description : lockedHeader.description,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
          return;
        }

        const nextStartTime = input.startTime ?? currentRev.startTime;
        const nextEndTime = input.endTime ?? currentRev.endTime;
        const nextTimezone =
          input.timezone !== undefined
            ? assertValidIanaTimezone(input.timezone)
            : assertValidIanaTimezone(currentRev.timezone);

        // Effective-date policy (Phase 21B.1.2):
        // - Historical revisions remain immutable; same-date and backdated timing/break revisions are rejected (409).
        // - Every subsequent timing/break revision must declare effectiveFrom strictly after currentRev.effectiveFrom.
        // - If the prior revision overlapped into [nextEffectiveFrom, ...], close it at nextEffectiveFrom - 1 day;
        //   if the prior revision already ended earlier, preserve its effectiveTo and keep the intentional gap.
        if (input.effectiveFrom === undefined) {
          throw ApiError.conflict(
            `Timing or break changes require an effectiveFrom strictly greater than current revision effectiveFrom (${currentRev.effectiveFrom})`,
          );
        }

        const nextEffectiveFrom = input.effectiveFrom;
        if (nextEffectiveFrom <= currentRev.effectiveFrom) {
          throw ApiError.conflict(
            `Revision effectiveFrom (${nextEffectiveFrom}) must be strictly greater than current revision effectiveFrom (${currentRev.effectiveFrom}); backdated and same-date timing/break revisions are not permitted`,
          );
        }

        const nextEffectiveTo = input.effectiveTo ?? null;

        if (nextEffectiveTo && nextEffectiveTo < nextEffectiveFrom) {
          throw ApiError.badRequest('effectiveTo cannot be earlier than effectiveFrom');
        }

        const nextBreaksInput =
          input.breaks !== undefined
            ? input.breaks
            : currentRev.breaks.map((b) => ({
                breakName: b.breakName,
                startTime: b.startTime,
                endTime: b.endTime,
                isPaid: b.isPaid,
                displayOrder: b.displayOrder,
              }));

        const timing = computeShiftTimingAndBreaks(nextStartTime, nextEndTime, nextBreaksInput);

        let prevRevEffectiveToUpdate: string | null | undefined = undefined;
        if (currentRev.effectiveTo === null || currentRev.effectiveTo >= nextEffectiveFrom) {
          prevRevEffectiveToUpdate = addDaysIsoDate(nextEffectiveFrom, -1);
        }

        const nextRevisionNumber = currentRev.revisionNumber + 1;
        const createdRev = await repo.supersedeAndCreateRevision(
          shiftId,
          currentRev.id,
          prevRevEffectiveToUpdate,
          {
            revisionNumber: nextRevisionNumber,
            startTime: timing.startTime,
            endTime: timing.endTime,
            isOvernight: timing.isOvernight,
            timezone: nextTimezone,
            productionDateAnchor: 'SHIFT_START_DATE',
            grossDurationMinutes: timing.grossDurationMinutes,
            paidBreakMinutes: timing.paidBreakMinutes,
            unpaidBreakMinutes: timing.unpaidBreakMinutes,
            netWorkingMinutes: timing.netWorkingMinutes,
            effectiveFrom: nextEffectiveFrom,
            effectiveTo: nextEffectiveTo,
            changeReason: input.changeReason ?? null,
            createdBy: actor.userId,
            breaks: timing.breaks,
          },
          headerUpdates,
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'SHIFT_DEFINITION_REVISION_CREATED',
            module: 'people',
            entityType: 'shift_definition',
            entityId: shiftId,
            previousValues: {
              revisionNumber: currentRev.revisionNumber,
              startTime: currentRev.startTime,
              endTime: currentRev.endTime,
              isOvernight: currentRev.isOvernight,
              timezone: currentRev.timezone,
              effectiveFrom: currentRev.effectiveFrom,
              effectiveTo: currentRev.effectiveTo,
              netWorkingMinutes: currentRev.netWorkingMinutes,
              breakCount: currentRev.breaks.length,
            },
            updatedValues: {
              revisionId: createdRev.id,
              revisionNumber: createdRev.revisionNumber,
              startTime: createdRev.startTime,
              endTime: createdRev.endTime,
              isOvernight: createdRev.isOvernight,
              timezone: createdRev.timezone,
              effectiveFrom: createdRev.effectiveFrom,
              effectiveTo: createdRev.effectiveTo,
              netWorkingMinutes: createdRev.netWorkingMinutes,
              breakCount: createdRev.breaks.length,
              changeReason: createdRev.changeReason,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      return this.getShiftById(shiftId, actor);
    },

    async activateShift(
      shiftId: string,
      rawInput: ActivateShiftInput,
      actor: ShiftActorContext,
    ): Promise<ShiftDefinitionDetail> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shifts.manage'],
        'Activating shift definitions requires people.shifts.manage permission',
      );
      const input = parseServiceInput(activateShiftBodySchema, rawInput ?? {});
      const now = nowFn();

      await runTx(async (tx) => {
        const locked = await repo.lockHeaderByIdForUpdate(shiftId, tx);
        if (!locked) {
          throw ApiError.notFound('Shift definition not found');
        }
        if (locked.isActive) {
          throw ApiError.conflict(`Shift "${locked.shiftCode}" is already active`);
        }

        await repo.setShiftActiveState(
          shiftId,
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
            action: 'SHIFT_DEFINITION_ACTIVATED',
            module: 'people',
            entityType: 'shift_definition',
            entityId: shiftId,
            previousValues: {
              isActive: false,
              deactivationReason: locked.deactivationReason,
            },
            updatedValues: {
              isActive: true,
              reason: input.reason ?? null,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      return this.getShiftById(shiftId, actor);
    },

    async deactivateShift(
      shiftId: string,
      rawInput: DeactivateShiftInput,
      actor: ShiftActorContext,
    ): Promise<ShiftDefinitionDetail> {
      await assertActorHasAnyPermission(
        actor,
        ['people.shifts.manage'],
        'Deactivating shift definitions requires people.shifts.manage permission',
      );
      const input = parseServiceInput(deactivateShiftBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const locked = await repo.lockHeaderByIdForUpdate(shiftId, tx);
        if (!locked) {
          throw ApiError.notFound('Shift definition not found');
        }
        if (!locked.isActive) {
          throw ApiError.conflict(`Shift "${locked.shiftCode}" is already inactive`);
        }

        const detail = await repo.findDetailById(shiftId, tx);
        const tz =
          detail?.currentRevision?.timezone ?? (await repo.getOrganizationTimezone(tx));
        const deactivatedEffectiveDate = tz
          ? getLocalIsoDateInTimezone(now, tz)
          : null;

        await repo.setShiftActiveState(
          shiftId,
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
            action: 'SHIFT_DEFINITION_DEACTIVATED',
            module: 'people',
            entityType: 'shift_definition',
            entityId: shiftId,
            previousValues: { isActive: true },
            updatedValues: {
              isActive: false,
              deactivationReason: input.reason,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      return this.getShiftById(shiftId, actor);
    },
  };
}

export const shiftService = createShiftService();
export type ShiftService = ReturnType<typeof createShiftService>;
