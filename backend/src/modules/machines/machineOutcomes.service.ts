import { and, desc, eq, gte, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import { getDb, schema, type DatabaseTransaction, type DbExecutor, withTransaction } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { documentSequenceService } from '../document-sequences/documentSequence.service.js';
import { roundQty3 } from '../quality/qualityToleranceEngine.js';
import { machineRepository } from './machines.repository.js';
import type { MachineActorContext, MachineDowntimeCategory } from './machines.types.js';
import {
  createDowntimeBodySchema,
  listDowntimeQuerySchema,
  machineOutcomesQuerySchema,
  resolveDowntimeBodySchema,
  type CreateDowntimeInput,
  type ListDowntimeQuery,
  type MachineOutcomesQuery,
  type ResolveDowntimeInput,
} from './machines.validation.js';
import { z } from 'zod';

const {
  documentSequences,
  employeeProfiles,
  employeeShiftAssignments,
  machineDowntimeLogs,
  machineMaintenanceOrders,
  machines,
  productionWorkOrders,
  shiftDefinitionRevisions,
  shiftDefinitions,
  users,
  workOrderOperations,
  workOrderProductionEntries,
} = schema;

function parseInput<T>(schemaObj: z.ZodType<T>, raw: unknown): T {
  const parsed = schemaObj.safeParse(raw);
  if (!parsed.success) {
    throw ApiError.badRequest('Validation failed', parsed.error.flatten());
  }
  return parsed.data;
}

function formatIsoDateInTimezone(date: Date, timezone: string): { dateStr: string; timeStr: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const byType = new Map(parts.map((p) => [p.type, p.value]));
  const year = byType.get('year') ?? '1970';
  const month = byType.get('month') ?? '01';
  const day = byType.get('day') ?? '01';
  const hour = byType.get('hour') === '24' ? '00' : (byType.get('hour') ?? '00');
  const minute = byType.get('minute') ?? '00';
  const second = byType.get('second') ?? '00';
  return {
    dateStr: `${year}-${month}-${day}`,
    timeStr: `${hour}:${minute}:${second}`,
  };
}

function subtractDaysIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  dt.setUTCDate(dt.getUTCDate() - days);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Resolves shift attribution and SHIFT_START_DATE at a specific instant in Asia/Kolkata timezone,
 * handling overnight shifts accurately (early morning hours prior to shift endTime belong to yesterday's start date).
 */
export async function resolveShiftAtInstantTx(
  userId: string,
  instant: Date,
  timezone: string,
  tx: DbExecutor,
): Promise<{
  shiftId: string | null;
  shiftCode: string | null;
  shiftName: string | null;
  shiftProductionDate: string;
}> {
  const { dateStr: localDate, timeStr: localTime } = formatIsoDateInTimezone(instant, timezone);

  const [emp] = await tx
    .select({ id: employeeProfiles.id })
    .from(employeeProfiles)
    .where(eq(employeeProfiles.userId, userId))
    .limit(1);

  if (emp) {
    const yesterdayIso = subtractDaysIsoDate(localDate, 1);
    const assignments = await tx
      .select({
        shiftId: shiftDefinitions.id,
        shiftCode: shiftDefinitions.shiftCode,
        shiftName: shiftDefinitions.shiftName,
        isOvernight: shiftDefinitionRevisions.isOvernight,
        startTime: shiftDefinitionRevisions.startTime,
        endTime: shiftDefinitionRevisions.endTime,
      })
      .from(employeeShiftAssignments)
      .innerJoin(
        shiftDefinitions,
        eq(employeeShiftAssignments.shiftDefinitionId, shiftDefinitions.id),
      )
      .leftJoin(
        shiftDefinitionRevisions,
        eq(shiftDefinitionRevisions.id, shiftDefinitions.currentRevisionId),
      )
      .where(
        and(
          eq(employeeShiftAssignments.employeeId, emp.id),
          eq(employeeShiftAssignments.status, 'ACTIVE'),
          lte(employeeShiftAssignments.effectiveFrom, localDate),
          or(
            sql`${employeeShiftAssignments.effectiveTo} IS NULL`,
            gte(employeeShiftAssignments.effectiveTo, yesterdayIso),
          ),
        ),
      )
      .orderBy(desc(employeeShiftAssignments.effectiveFrom))
      .limit(1);

    const assigned = assignments[0];
    if (assigned) {
      let shiftProductionDate = localDate;
      if (
        assigned.isOvernight &&
        assigned.endTime &&
        localTime < String(assigned.endTime)
      ) {
        shiftProductionDate = yesterdayIso;
      }
      return {
        shiftId: assigned.shiftId,
        shiftCode: assigned.shiftCode,
        shiftName: assigned.shiftName,
        shiftProductionDate,
      };
    }
  }

  // Fallback: match active overnight/day shift definition by local time if employee has no explicit assignment
  const activeShifts = await tx
    .select({
      shiftId: shiftDefinitions.id,
      shiftCode: shiftDefinitions.shiftCode,
      shiftName: shiftDefinitions.shiftName,
      isOvernight: shiftDefinitionRevisions.isOvernight,
      startTime: shiftDefinitionRevisions.startTime,
      endTime: shiftDefinitionRevisions.endTime,
    })
    .from(shiftDefinitions)
    .innerJoin(
      shiftDefinitionRevisions,
      eq(shiftDefinitionRevisions.id, shiftDefinitions.currentRevisionId),
    )
    .where(eq(shiftDefinitions.isActive, true));

  for (const s of activeShifts) {
    const start = String(s.startTime);
    const end = String(s.endTime);
    if (s.isOvernight) {
      if (localTime >= start) {
        return {
          shiftId: s.shiftId,
          shiftCode: s.shiftCode,
          shiftName: s.shiftName,
          shiftProductionDate: localDate,
        };
      }
      if (localTime < end) {
        return {
          shiftId: s.shiftId,
          shiftCode: s.shiftCode,
          shiftName: s.shiftName,
          shiftProductionDate: subtractDaysIsoDate(localDate, 1),
        };
      }
    } else if (localTime >= start && localTime <= end) {
      return {
        shiftId: s.shiftId,
        shiftCode: s.shiftCode,
        shiftName: s.shiftName,
        shiftProductionDate: localDate,
      };
    }
  }

  return {
    shiftId: null,
    shiftCode: null,
    shiftName: null,
    shiftProductionDate: localDate,
  };
}

export async function ensureMachineDowntimeSequence(tx: DatabaseTransaction): Promise<void> {
  const currentYear = String(new Date().getUTCFullYear());
  await tx
    .insert(documentSequences)
    .values({
      documentType: 'MACHINE_DOWNTIME',
      prefix: 'DT',
      padding: 6,
      resetCycle: 'CALENDAR_YEAR',
      currentPeriod: currentYear,
      nextNumber: 1,
      isActive: true,
    })
    .onConflictDoNothing();
}

function cycleMinutesPerPiece(
  cycleTimeRaw: string | number | null | undefined,
  timeUnit: string | null | undefined,
  expectedOutputQtyRaw?: string | number | null | undefined,
  expectedOutputBasis?: string | null | undefined,
): number | null {
  if (cycleTimeRaw === null || cycleTimeRaw === undefined) return null;
  const ct = Number(cycleTimeRaw);
  if (!Number.isFinite(ct) || ct <= 0) return null;

  let cycleMinutes = ct;
  if (timeUnit === 'SECONDS') cycleMinutes = ct / 60;
  else if (timeUnit === 'HOURS') cycleMinutes = ct * 60;

  if (expectedOutputBasis === 'PER_CYCLE' && expectedOutputQtyRaw !== null && expectedOutputQtyRaw !== undefined) {
    const piecesPerCycle = Number(expectedOutputQtyRaw);
    if (Number.isFinite(piecesPerCycle) && piecesPerCycle > 0) {
      return cycleMinutes / piecesPerCycle;
    }
  }

  return cycleMinutes;
}

export function computeExpectedOutputForRun(params: {
  runMinutes: number;
  cycleTimeSnapshot: string | number | null | undefined;
  timeUnitSnapshot: string | null | undefined;
  expectedOutputQtySnapshot?: string | number | null | undefined;
  expectedOutputBasisSnapshot?: string | null | undefined;
}): number | null {
  if (params.runMinutes <= 0) return null;
  const minsPerPiece = cycleMinutesPerPiece(
    params.cycleTimeSnapshot,
    params.timeUnitSnapshot,
    params.expectedOutputQtySnapshot,
    params.expectedOutputBasisSnapshot,
  );
  if (minsPerPiece === null || minsPerPiece <= 0) return null;
  return roundQty3(params.runMinutes / minsPerPiece);
}

export function createMachineOutcomesService() {
  return {
    async listDowntimeLogs(
      actor: MachineActorContext,
      machineId: string,
      rawQuery: Partial<ListDowntimeQuery> = {},
    ) {
      const filters = parseInput(listDowntimeQuerySchema, rawQuery);
      const db = getDb();
      const org = await machineRepository.resolveOptionalOrganizationScope!(
        actor.organizationId,
        db,
      );
      const machine = await machineRepository.findById(machineId, db, org?.id ?? null);
      if (!machine) throw ApiError.notFound('Machine not found');

      const conds: SQL[] = [eq(machineDowntimeLogs.machineId, machine.id)];
      if (org) conds.push(eq(machineDowntimeLogs.organizationId, org.id));
      if (filters.category) conds.push(eq(machineDowntimeLogs.category, filters.category));
      if (filters.status) conds.push(eq(machineDowntimeLogs.status, filters.status));
      if (filters.dateFrom) conds.push(gte(machineDowntimeLogs.shiftProductionDate, filters.dateFrom));
      if (filters.dateTo) conds.push(lte(machineDowntimeLogs.shiftProductionDate, filters.dateTo));

      const whereClause = and(...conds);
      const offset = (filters.page - 1) * filters.limit;

      const [cntRows, rows] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(machineDowntimeLogs)
          .where(whereClause),
        db
          .select({
            log: machineDowntimeLogs,
            workOrderNumber: productionWorkOrders.workOrderNumber,
            operationCode: workOrderOperations.operationCode,
            operationName: workOrderOperations.operationName,
            maintenanceTicketNumber: machineMaintenanceOrders.ticketNumber,
            reportedByEmail: users.email,
          })
          .from(machineDowntimeLogs)
          .leftJoin(productionWorkOrders, eq(productionWorkOrders.id, machineDowntimeLogs.workOrderId))
          .leftJoin(workOrderOperations, eq(workOrderOperations.id, machineDowntimeLogs.operationId))
          .leftJoin(
            machineMaintenanceOrders,
            eq(machineMaintenanceOrders.id, machineDowntimeLogs.maintenanceOrderId),
          )
          .leftJoin(users, eq(users.id, machineDowntimeLogs.reportedByUserId))
          .where(whereClause)
          .orderBy(desc(machineDowntimeLogs.startedAt), desc(machineDowntimeLogs.createdAt))
          .limit(filters.limit)
          .offset(offset),
      ]);

      const resolverIds = [
        ...new Set(rows.map((r) => r.log.resolvedByUserId).filter((x): x is string => Boolean(x))),
      ];
      const resolverRows =
        resolverIds.length > 0
          ? await db
              .select({ id: users.id, email: users.email })
              .from(users)
              .where(inArray(users.id, resolverIds))
          : [];
      const resolverMap = new Map(resolverRows.map((u) => [u.id, u.email]));

      const total = cntRows[0]?.count ?? 0;
      return {
        items: rows.map((r) => ({
          ...r.log,
          workOrderNumber: r.workOrderNumber,
          operationCode: r.operationCode,
          operationName: r.operationName,
          maintenanceTicketNumber: r.maintenanceTicketNumber,
          reportedByEmail: r.reportedByEmail ?? 'User',
          resolvedByEmail: r.log.resolvedByUserId
            ? (resolverMap.get(r.log.resolvedByUserId) ?? 'User')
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

    async logDowntime(
      actor: MachineActorContext,
      machineId: string,
      rawInput: CreateDowntimeInput,
    ) {
      const input = parseInput(createDowntimeBodySchema, rawInput);
      const now = new Date();
      const startedAt = input.startedAt ? new Date(input.startedAt) : now;
      const endedAt = input.endedAt ? new Date(input.endedAt) : null;

      if (endedAt && endedAt.getTime() < startedAt.getTime()) {
        throw ApiError.badRequest('Downtime endedAt cannot be earlier than startedAt');
      }

      return withTransaction(async (tx) => {
        const org = await machineRepository.resolveOptionalOrganizationScope!(
          actor.organizationId,
          tx,
        );
        if (!org) throw ApiError.badRequest('Organization context not configured');

        const machine = await machineRepository.lockByIdForUpdate(machineId, tx, org.id);
        if (!machine) throw ApiError.notFound('Machine not found');
        if (!machine.isActive || machine.status === 'RETIRED') {
          throw ApiError.conflict('Cannot log downtime on an inactive or RETIRED machine');
        }

        let resolvedWorkOrderId = input.workOrderId ?? null;
        if (input.operationId) {
          const [op] = await tx
            .select()
            .from(workOrderOperations)
            .where(
              and(
                eq(workOrderOperations.id, input.operationId),
                eq(workOrderOperations.organizationId, org.id),
              ),
            )
            .limit(1);
          if (!op) throw ApiError.notFound('Referenced work order operation not found');
          if (op.assignedMachineId && op.assignedMachineId !== machine.id) {
            throw ApiError.badRequest(
              `Operation ${op.operationCode} is not assigned to machine ${machine.machineCode}`,
            );
          }
          if (resolvedWorkOrderId && op.workOrderId !== resolvedWorkOrderId) {
            throw ApiError.badRequest('operationId does not belong to specified workOrderId');
          }
          resolvedWorkOrderId = op.workOrderId;
        } else if (resolvedWorkOrderId) {
          const [wo] = await tx
            .select({ id: productionWorkOrders.id })
            .from(productionWorkOrders)
            .where(
              and(
                eq(productionWorkOrders.id, resolvedWorkOrderId),
                eq(productionWorkOrders.organizationId, org.id),
              ),
            )
            .limit(1);
          if (!wo) throw ApiError.notFound('Referenced work order not found');
        }

        const shiftSnap = await resolveShiftAtInstantTx(
          actor.userId,
          startedAt,
          org.timezone,
          tx,
        );
        await ensureMachineDowntimeSequence(tx);
        const { documentNumber: downtimeNumber } =
          await documentSequenceService.allocateNextNumber('MACHINE_DOWNTIME', { tx });

        const durationMinutes = endedAt
          ? Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 60_000))
          : null;

        const [created] = await tx
          .insert(machineDowntimeLogs)
          .values({
            organizationId: org.id,
            downtimeNumber,
            machineId: machine.id,
            workOrderId: resolvedWorkOrderId,
            operationId: input.operationId ?? null,
            maintenanceOrderId: null,
            category: input.category as MachineDowntimeCategory,
            status: endedAt ? 'RESOLVED' : 'OPEN',
            startedAt,
            endedAt,
            durationMinutes,
            shiftId: shiftSnap.shiftId,
            shiftCodeSnapshot: shiftSnap.shiftCode,
            shiftNameSnapshot: shiftSnap.shiftName,
            shiftProductionDate: shiftSnap.shiftProductionDate,
            reasonDetail: input.reasonDetail,
            resolutionNotes: endedAt ? (input.resolutionNotes ?? 'Logged as completed event') : null,
            reportedByUserId: actor.userId,
            resolvedByUserId: endedAt ? actor.userId : null,
            resolvedAt: endedAt ? now : null,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'MACHINE_DOWNTIME_LOGGED',
            module: 'machines',
            entityType: 'machine_downtime_log',
            entityId: created.id,
            updatedValues: {
              downtimeNumber: created.downtimeNumber,
              machineId: machine.id,
              machineCode: machine.machineCode,
              category: created.category,
              status: created.status,
              durationMinutes: created.durationMinutes,
              shiftProductionDate: created.shiftProductionDate,
              shiftCode: created.shiftCodeSnapshot,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return created;
      });
    },

    async resolveDowntimeLog(
      actor: MachineActorContext,
      machineId: string,
      downtimeId: string,
      rawInput: ResolveDowntimeInput,
    ) {
      const input = parseInput(resolveDowntimeBodySchema, rawInput);
      const now = new Date();
      const endedAt = input.endedAt ? new Date(input.endedAt) : now;

      return withTransaction(async (tx) => {
        const org = await machineRepository.resolveOptionalOrganizationScope!(
          actor.organizationId,
          tx,
        );
        if (!org) throw ApiError.badRequest('Organization context not configured');

        const machine = await machineRepository.lockByIdForUpdate(machineId, tx, org.id);
        if (!machine) throw ApiError.notFound('Machine not found');

        const [existing] = await tx
          .select()
          .from(machineDowntimeLogs)
          .where(
            and(
              eq(machineDowntimeLogs.id, downtimeId),
              eq(machineDowntimeLogs.machineId, machine.id),
              eq(machineDowntimeLogs.organizationId, org.id),
            ),
          )
          .for('update')
          .limit(1);

        if (!existing) throw ApiError.notFound('Machine downtime log not found');
        if (existing.status === 'RESOLVED') {
          throw ApiError.conflict(`Downtime log ${existing.downtimeNumber} is already resolved`);
        }
        if (endedAt.getTime() < existing.startedAt.getTime()) {
          throw ApiError.badRequest('Downtime endedAt cannot precede startedAt');
        }

        const durationMinutes = Math.max(
          0,
          Math.round((endedAt.getTime() - existing.startedAt.getTime()) / 60_000),
        );

        const [updated] = await tx
          .update(machineDowntimeLogs)
          .set({
            status: 'RESOLVED',
            endedAt,
            durationMinutes,
            resolutionNotes: input.resolutionNotes,
            resolvedByUserId: actor.userId,
            resolvedAt: now,
            updatedAt: now,
          })
          .where(eq(machineDowntimeLogs.id, existing.id))
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'MACHINE_DOWNTIME_RESOLVED',
            module: 'machines',
            entityType: 'machine_downtime_log',
            entityId: updated.id,
            previousValues: { status: 'OPEN' },
            updatedValues: {
              status: 'RESOLVED',
              durationMinutes,
              resolutionNotes: input.resolutionNotes,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return updated;
      });
    },

    async getMachineOutcomes(
      actor: MachineActorContext,
      machineId: string,
      rawQuery: Partial<MachineOutcomesQuery> = {},
    ) {
      const filters = parseInput(machineOutcomesQuerySchema, rawQuery);
      const db = getDb();
      const org = await machineRepository.resolveOptionalOrganizationScope!(
        actor.organizationId,
        db,
      );
      const machine = await machineRepository.findById(machineId, db, org?.id ?? null);
      if (!machine) throw ApiError.notFound('Machine not found');

      const entryConds: SQL[] = [eq(workOrderProductionEntries.machineId, machine.id)];
      if (org) entryConds.push(eq(workOrderProductionEntries.organizationId, org.id));
      if (filters.dateFrom) entryConds.push(gte(workOrderProductionEntries.productionDate, filters.dateFrom));
      if (filters.dateTo) entryConds.push(lte(workOrderProductionEntries.productionDate, filters.dateTo));

      const dtConds: SQL[] = [eq(machineDowntimeLogs.machineId, machine.id)];
      if (org) dtConds.push(eq(machineDowntimeLogs.organizationId, org.id));
      if (filters.dateFrom) dtConds.push(gte(machineDowntimeLogs.shiftProductionDate, filters.dateFrom));
      if (filters.dateTo) dtConds.push(lte(machineDowntimeLogs.shiftProductionDate, filters.dateTo));

      const opConds: SQL[] = [eq(workOrderOperations.assignedMachineId, machine.id)];
      if (org) opConds.push(eq(workOrderOperations.organizationId, org.id));

      const [entriesRows, opsRows, downtimeAggRows, openDtCountRows] = await Promise.all([
        db
          .select({
            entry: workOrderProductionEntries,
            workOrderNumber: productionWorkOrders.workOrderNumber,
            partNumberSnapshot: productionWorkOrders.partNumberSnapshot,
            operationSequence: workOrderOperations.operationSequence,
            operationCode: workOrderOperations.operationCode,
            operationName: workOrderOperations.operationName,
            cycleTimeSnapshot: workOrderOperations.cycleTimeSnapshot,
            timeUnitSnapshot: workOrderOperations.timeUnitSnapshot,
            expectedOutputQtySnapshot: workOrderOperations.expectedOutputQtySnapshot,
            expectedOutputBasisSnapshot: workOrderOperations.expectedOutputBasisSnapshot,
            operatorEmail: users.email,
          })
          .from(workOrderProductionEntries)
          .innerJoin(
            productionWorkOrders,
            eq(productionWorkOrders.id, workOrderProductionEntries.workOrderId),
          )
          .innerJoin(
            workOrderOperations,
            eq(workOrderOperations.id, workOrderProductionEntries.operationId),
          )
          .leftJoin(users, eq(users.id, workOrderProductionEntries.operatorUserId))
          .where(and(...entryConds))
          .orderBy(desc(workOrderProductionEntries.recordedAt))
          .limit(100),
        db
          .select({
            operation: workOrderOperations,
            workOrderNumber: productionWorkOrders.workOrderNumber,
            workOrderStatus: productionWorkOrders.status,
            partNumberSnapshot: productionWorkOrders.partNumberSnapshot,
            partNameSnapshot: productionWorkOrders.partNameSnapshot,
            uom: productionWorkOrders.uom,
          })
          .from(workOrderOperations)
          .innerJoin(
            productionWorkOrders,
            eq(productionWorkOrders.id, workOrderOperations.workOrderId),
          )
          .where(and(...opConds))
          .orderBy(desc(workOrderOperations.updatedAt))
          .limit(50),
        db
          .select({
            category: machineDowntimeLogs.category,
            totalMins: sql<string>`COALESCE(SUM(${machineDowntimeLogs.durationMinutes}), 0)::text`,
            eventCount: sql<string>`count(*)::text`,
          })
          .from(machineDowntimeLogs)
          .where(and(...dtConds))
          .groupBy(machineDowntimeLogs.category),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(machineDowntimeLogs)
          .where(and(eq(machineDowntimeLogs.machineId, machine.id), eq(machineDowntimeLogs.status, 'OPEN'))),
      ]);

      let producedGoodQty = 0;
      let operatorScrapQty = 0;
      let totalRunMinutes = 0;
      let totalSetupMinutes = 0;
      let totalEntryDowntimeMinutes = 0;
      let expectedSum = 0;
      let expectedReliableCount = 0;

      const entriesByOp = new Map<
        string,
        { good: number; scrap: number; run: number; expected: number | null }
      >();

      const enrichedEntries = entriesRows.map((r) => {
        const good = Number(r.entry.goodQty);
        const scrap = Number(r.entry.scrapQty);
        const run = r.entry.runMinutes;
        const setup = r.entry.setupMinutes;
        const dt = r.entry.downtimeMinutes;
        producedGoodQty = roundQty3(producedGoodQty + good);
        operatorScrapQty = roundQty3(operatorScrapQty + scrap);
        totalRunMinutes += run;
        totalSetupMinutes += setup;
        totalEntryDowntimeMinutes += dt;

        const expectedForEntry = computeExpectedOutputForRun({
          runMinutes: run,
          cycleTimeSnapshot: r.cycleTimeSnapshot,
          timeUnitSnapshot: r.timeUnitSnapshot,
          expectedOutputQtySnapshot: r.expectedOutputQtySnapshot,
          expectedOutputBasisSnapshot: r.expectedOutputBasisSnapshot,
        });

        if (expectedForEntry !== null) {
          expectedSum = roundQty3(expectedSum + expectedForEntry);
          expectedReliableCount += 1;
        }

        const prevOpAgg = entriesByOp.get(r.entry.operationId) ?? {
          good: 0,
          scrap: 0,
          run: 0,
          expected: 0,
        };
        prevOpAgg.good = roundQty3(prevOpAgg.good + good);
        prevOpAgg.scrap = roundQty3(prevOpAgg.scrap + scrap);
        prevOpAgg.run += run;
        prevOpAgg.expected =
          expectedForEntry !== null && prevOpAgg.expected !== null
            ? roundQty3(prevOpAgg.expected + expectedForEntry)
            : expectedForEntry === null && prevOpAgg.run > 0
              ? prevOpAgg.expected
              : null;
        entriesByOp.set(r.entry.operationId, prevOpAgg);

        return {
          ...r.entry,
          workOrderNumber: r.workOrderNumber,
          partNumberSnapshot: r.partNumberSnapshot,
          operationSequence: r.operationSequence,
          operationCode: r.operationCode,
          operationName: r.operationName,
          operatorEmail: r.operatorEmail ?? 'Operator',
          expectedOutputQty: expectedForEntry,
          varianceQty: expectedForEntry !== null ? roundQty3(good - expectedForEntry) : null,
        };
      });

      // Authoritative QC outcomes come directly from Module 11/18 synced operation ledgers
      // (filtered to operations that have entries in the date window when date filtering is active)
      const activeDateOpIds =
        filters.dateFrom || filters.dateTo ? new Set(entriesRows.map((r) => r.entry.operationId)) : null;

      let qcAcceptedQty = 0;
      let qcRejectedQty = 0;
      let qcReworkQty = 0;
      let qcHeldQty = 0;

      const operationsHistory = opsRows.map((r) => {
        const op = r.operation;
        const includedInPeriod = !activeDateOpIds || activeDateOpIds.has(op.id);
        if (includedInPeriod) {
          qcAcceptedQty = roundQty3(qcAcceptedQty + Number(op.qcAcceptedQty));
          qcRejectedQty = roundQty3(qcRejectedQty + Number(op.qcRejectedQty));
          qcReworkQty = roundQty3(qcReworkQty + Number(op.qcReworkQty));
          qcHeldQty = roundQty3(qcHeldQty + Number(op.qcHeldQty));
        }

        const expectedOp = computeExpectedOutputForRun({
          runMinutes: op.actualRunMinutes,
          cycleTimeSnapshot: op.cycleTimeSnapshot,
          timeUnitSnapshot: op.timeUnitSnapshot,
          expectedOutputQtySnapshot: op.expectedOutputQtySnapshot,
          expectedOutputBasisSnapshot: op.expectedOutputBasisSnapshot,
        });
        const actualGoodOp = Number(op.actualGoodQty);
        return {
          operationId: op.id,
          workOrderId: op.workOrderId,
          workOrderNumber: r.workOrderNumber,
          workOrderStatus: r.workOrderStatus,
          partNumberSnapshot: r.partNumberSnapshot,
          partNameSnapshot: r.partNameSnapshot,
          uom: r.uom,
          operationSequence: op.operationSequence,
          operationCode: op.operationCode,
          operationName: op.operationName,
          operationStatus: op.status,
          eligibleInputQty: Number(op.eligibleInputQty),
          producedGoodQty: actualGoodOp,
          operatorScrapQty: Number(op.actualScrapQty),
          qcAcceptedQty: Number(op.qcAcceptedQty),
          qcRejectedQty: Number(op.qcRejectedQty),
          qcReworkQty: Number(op.qcReworkQty),
          qcHeldQty: Number(op.qcHeldQty),
          actualSetupMinutes: op.actualSetupMinutes,
          actualRunMinutes: op.actualRunMinutes,
          actualDowntimeMinutes: op.actualDowntimeMinutes,
          cycleTimeSnapshot: op.cycleTimeSnapshot ? Number(op.cycleTimeSnapshot) : null,
          timeUnitSnapshot: op.timeUnitSnapshot,
          expectedOutputQty: expectedOp,
          varianceQty: expectedOp !== null ? roundQty3(actualGoodOp - expectedOp) : null,
        };
      });

      const controlledDowntimeMinutes = downtimeAggRows.reduce(
        (sum, d) => sum + Number(d.totalMins),
        0,
      );
      const effectiveDowntimeMinutes = Math.max(controlledDowntimeMinutes, totalEntryDowntimeMinutes);
      const totalLoggedTime = totalRunMinutes + totalSetupMinutes + effectiveDowntimeMinutes;
      const utilizationPct =
        totalLoggedTime > 0
          ? Number(((totalRunMinutes / totalLoggedTime) * 100).toFixed(1))
          : null;

      const expectedOutputQty = expectedReliableCount > 0 ? expectedSum : null;
      const varianceQty =
        expectedOutputQty !== null ? roundQty3(producedGoodQty - expectedOutputQty) : null;
      const qcAcceptedVarianceQty =
        expectedOutputQty !== null ? roundQty3(qcAcceptedQty - expectedOutputQty) : null;

      return {
        machineId: machine.id,
        machineCode: machine.machineCode,
        availability: machine.availability,
        formulaDocumentation: {
          expectedOutputFormula:
            'SUM(entry.runMinutes / cycleMinutesPerPiece), derived from frozen Module 8/11 routing operation cycleTimeSnapshot and timeUnitSnapshot. Returns unavailable when runMinutes = 0 or cycle time is unconfigured.',
          actualOutputRule:
            'Shop-floor produced good and operator scrap are summed from immutable Module 11 production entries; QC Accepted, Rejected, Rework, and Held quantities come strictly from authoritative Module 18 QC ledger.',
          varianceFormula: 'Actual Output - Expected Output',
        },
        kpis: {
          producedGoodQty,
          operatorScrapQty,
          totalLoggedOutputQty: roundQty3(producedGoodQty + operatorScrapQty),
          qcAcceptedQty,
          qcRejectedQty,
          qcReworkQty,
          qcHeldQty,
          expectedOutputQty,
          expectedOutputAvailable: expectedOutputQty !== null,
          varianceQty,
          qcAcceptedVarianceQty,
          totalRunMinutes,
          totalSetupMinutes,
          totalEntryDowntimeMinutes,
          controlledDowntimeMinutes,
          openDowntimeCount: openDtCountRows[0]?.count ?? 0,
          utilizationPct,
          utilizationStatus: utilizationPct !== null ? 'CALCULATED' : 'UNAVAILABLE',
        },
        downtimeByCategory: downtimeAggRows.map((d) => ({
          category: d.category,
          totalMinutes: Number(d.totalMins),
          eventCount: Number(d.eventCount),
        })),
        operationsHistory,
        recentEntries: enrichedEntries,
      };
    },
  };
}

export const machineOutcomesService = createMachineOutcomesService();
