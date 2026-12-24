import path from 'node:path';
import { and, eq, inArray } from 'drizzle-orm';
import { schema, withTransaction, type DatabaseTransaction } from '../../database/index.js';
import type { MaintenanceChecklistExecutionItem } from '../../database/schema/maintenance.schema.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { documentSequenceService } from '../document-sequences/documentSequence.service.js';
import {
  buildSafeContentDisposition,
  getDefaultLocalStorageProvider,
} from '../documents/index.js';
import type { StorageProvider, StorageProviderName } from '../documents/storage/storageProvider.js';
import type { StreamedUploadResult } from '../documents/uploadStream.service.js';
import { notificationService } from '../notifications/notification.service.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import {
  ensureMachineDowntimeSequence,
  resolveShiftAtInstantTx,
} from './machineOutcomes.service.js';
import {
  machineRepository,
  type MachineRepositoryContract,
} from './machines.repository.js';
import type { MachineActorContext, MachineOperationalStatus, MachineRowRecord } from './machines.types.js';
import {
  maintenanceRepository,
  type MaintenanceRepositoryContract,
} from './maintenance.repository.js';
import {
  CANCELLABLE_MAINTENANCE_ORDER_STATUSES,
  EDITABLE_MAINTENANCE_ORDER_STATUSES,
  type MaintenanceDocumentKind,
  type MaintenanceDocumentRecord,
  type MaintenanceOrderDetailRecord,
  type MaintenanceOrderRowRecord,
  type MaintenanceOrderStatus,
  type MaintenancePlanDetailRecord,
  type MaintenancePlanRecord,
  type PmRecurrenceUnit,
} from './maintenance.types.js';
import {
  assignMaintenanceOrderBodySchema,
  cancelMaintenanceOrderBodySchema,
  closeMaintenanceOrderBodySchema,
  completeMaintenanceOrderBodySchema,
  createMaintenanceOrderBodySchema,
  createMaintenancePlanBodySchema,
  deactivateMaintenancePlanBodySchema,
  generatePmSchedulesBodySchema,
  listMaintenanceOrdersQuerySchema,
  listMaintenancePlansQuerySchema,
  postponeMaintenancePlanBodySchema,
  releaseMaintenanceOrderBodySchema,
  startMaintenanceOrderBodySchema,
  updateMaintenanceOrderBodySchema,
  updateMaintenancePlanBodySchema,
  verifyMaintenanceOrderBodySchema,
  type AssignMaintenanceOrderInput,
  type CancelMaintenanceOrderInput,
  type CloseMaintenanceOrderInput,
  type CompleteMaintenanceOrderInput,
  type CreateMaintenanceOrderInput,
  type CreateMaintenancePlanInput,
  type DeactivateMaintenancePlanInput,
  type GeneratePmSchedulesInput,
  type ListMaintenanceOrdersQuery,
  type ListMaintenancePlansQuery,
  type PostponeMaintenancePlanInput,
  type ReleaseMaintenanceOrderInput,
  type StartMaintenanceOrderInput,
  type UpdateMaintenanceOrderInput,
  type UpdateMaintenancePlanInput,
  type VerifyMaintenanceOrderInput,
} from './maintenance.validation.js';
import { z } from 'zod';

function parseInput<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw ApiError.badRequest('Validation failed', parsed.error.flatten());
  }
  return parsed.data;
}

function parseUtcIsoDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

function formatUtcIsoDate(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToIsoDate(dateStr: string, days: number): string {
  const dt = parseUtcIsoDate(dateStr);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatUtcIsoDate(dt);
}

export function diffDaysBetweenIsoDates(fromDate: string, toDate: string): number {
  const msPerDay = 86_400_000;
  return Math.round(
    (parseUtcIsoDate(toDate).getTime() - parseUtcIsoDate(fromDate).getTime()) / msPerDay,
  );
}

function addMonthsClamped(anchorDateStr: string, monthsToAdd: number): string {
  const [y, m, d] = anchorDateStr.split('-').map(Number);
  const totalZeroMonths = y! * 12 + (m! - 1) + monthsToAdd;
  const targetYear = Math.floor(totalZeroMonths / 12);
  const targetMonthIndex = ((totalZeroMonths % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(
    Date.UTC(targetYear, targetMonthIndex + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(d!, lastDayOfTargetMonth);
  return formatUtcIsoDate(new Date(Date.UTC(targetYear, targetMonthIndex, clampedDay)));
}

/**
 * Deterministic fixed-calendar recurrence date anchored strictly to `anchorDate`.
 */
export function computeNominalDateForCycle(
  anchorDate: string,
  unit: PmRecurrenceUnit,
  intervalValue: number,
  cycleIndex: number,
): string {
  if (cycleIndex === 0) {
    return anchorDate;
  }
  const steps = cycleIndex * intervalValue;
  switch (unit) {
    case 'DAILY':
    case 'CUSTOM_DAYS':
      return addDaysToIsoDate(anchorDate, steps);
    case 'WEEKLY':
      return addDaysToIsoDate(anchorDate, steps * 7);
    case 'MONTHLY':
      return addMonthsClamped(anchorDate, steps);
    case 'QUARTERLY':
      return addMonthsClamped(anchorDate, steps * 3);
    case 'SEMI_ANNUAL':
      return addMonthsClamped(anchorDate, steps * 6);
    case 'ANNUAL':
      return addMonthsClamped(anchorDate, steps * 12);
  }
}

/**
 * Finds the next fixed-calendar nominal occurrence strictly after `afterNominalDate`
 * while preserving the original `anchorDate` cadence.
 */
export function computeNextNominalDatePreservingAnchor(
  anchorDate: string,
  afterNominalDate: string,
  unit: PmRecurrenceUnit,
  intervalValue: number,
): string {
  for (let cycle = 1; cycle <= 5000; cycle++) {
    const candidate = computeNominalDateForCycle(anchorDate, unit, intervalValue, cycle);
    if (candidate > afterNominalDate) {
      return candidate;
    }
  }
  throw new Error('Exceeded fixed-calendar recurrence horizon while advancing nominal date');
}

export function assertValidIanaTimezone(timeZone: string | null | undefined): string {
  const trimmed = typeof timeZone === 'string' ? timeZone.trim() : '';
  if (!trimmed) {
    throw ApiError.conflict(
      'Organization timezone is not configured; automated maintenance schedule evaluation is blocked',
    );
  }
  try {
    new Intl.DateTimeFormat('en-CA', {
      timeZone: trimmed,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return trimmed;
  } catch {
    throw ApiError.conflict(
      `Unsupported or invalid IANA timezone "${trimmed}"; automated maintenance schedule evaluation is blocked`,
    );
  }
}

export function getTodayIsoDateInTimezone(now: Date, timeZone: string): string {
  const validTz = assertValidIanaTimezone(timeZone);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: validTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function normalizeFilenameForHeader(fileName: string): string {
  return buildSafeContentDisposition(fileName || path.basename(fileName || 'document'));
}

export interface ScheduleGenerationPlanResult {
  planId: string;
  planCode: string;
  machineId: string;
  nominalScheduledDate: string;
  action:
    | 'CREATED'
    | 'UPDATED_STATUS'
    | 'ALREADY_EXISTS'
    | 'NOT_YET_IN_LEAD_WINDOW'
    | 'SKIPPED_CANCELLED_OCCURRENCE'
    | 'SKIPPED_MACHINE_UNAVAILABLE';
  orderId?: string;
  ticketNumber?: string;
  status?: MaintenanceOrderStatus;
}

export interface MaintenanceServiceDependencies {
  maintRepo?: MaintenanceRepositoryContract;
  machineRepo?: MachineRepositoryContract;
  auditService?: Pick<typeof auditLogService, 'record'>;
  docSequenceService?: Pick<typeof documentSequenceService, 'allocateNextNumber'>;
  notifyService?: Pick<typeof notificationService, 'createNotification'>;
  storageProviders?: Partial<Record<StorageProviderName, StorageProvider>>;
  defaultStorageProvider?: StorageProvider;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  now?: () => Date;
}

async function syncProductionHoldAndDowntimeOnMaintenanceTx(
  tx: DatabaseTransaction,
  params: {
    machine: MachineRowRecord;
    maintenanceOrderId: string;
    ticketNumber: string;
    reasonTitle: string;
    category: 'BREAKDOWN' | 'MAINTENANCE';
    actor: MachineActorContext;
    startedAt: Date;
    now: Date;
  },
): Promise<void> {
  if (!tx || typeof (tx as { select?: unknown }).select !== 'function') {
    return;
  }

  const {
    machineDowntimeLogs,
    organizations,
    productionWorkOrders,
    workOrderOperations,
    workOrderStatusHistory,
  } = schema;

  let orgId = params.machine.organizationId ?? params.actor.organizationId ?? null;
  let orgTimezone = 'Asia/Kolkata';
  if (orgId) {
    const [orgRow] = await tx
      .select({ id: organizations.id, timezone: organizations.timezone })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1);
    if (orgRow) {
      orgId = orgRow.id;
      orgTimezone = orgRow.timezone || 'Asia/Kolkata';
    }
  } else {
    const [orgRow] = await tx
      .select({ id: organizations.id, timezone: organizations.timezone })
      .from(organizations)
      .limit(1);
    if (orgRow) {
      orgId = orgRow.id;
      orgTimezone = orgRow.timezone || 'Asia/Kolkata';
    }
  }

  const activeOps = await tx
    .select({
      op: workOrderOperations,
      wo: productionWorkOrders,
    })
    .from(workOrderOperations)
    .innerJoin(productionWorkOrders, eq(productionWorkOrders.id, workOrderOperations.workOrderId))
    .where(
      and(
        eq(workOrderOperations.assignedMachineId, params.machine.id),
        eq(workOrderOperations.status, 'IN_PROGRESS'),
        inArray(productionWorkOrders.status, ['RELEASED', 'IN_PROGRESS']),
      ),
    );

  const holdReason = `Machine ${params.machine.machineCode} ${params.category.toLowerCase()} hold (${params.ticketNumber}): ${params.reasonTitle}`;

  for (const row of activeOps) {
    await tx
      .update(workOrderOperations)
      .set({ status: 'PAUSED', pausedAt: params.now, updatedAt: params.now })
      .where(eq(workOrderOperations.id, row.op.id));

    await tx.insert(workOrderStatusHistory).values({
      organizationId: row.wo.organizationId,
      workOrderId: row.wo.id,
      operationId: row.op.id,
      eventType: 'OPERATION_INTERRUPTED_BY_MACHINE_HOLD',
      fromStatus: 'IN_PROGRESS',
      toStatus: 'PAUSED',
      reason: holdReason,
      changedByUserId: params.actor.userId,
      changedAt: params.now,
    });

    await tx
      .update(productionWorkOrders)
      .set({
        status: 'ON_HOLD',
        holdReason,
        updatedBy: params.actor.userId,
        updatedAt: params.now,
      })
      .where(eq(productionWorkOrders.id, row.wo.id));

    await tx.insert(workOrderStatusHistory).values({
      organizationId: row.wo.organizationId,
      workOrderId: row.wo.id,
      operationId: null,
      eventType: 'WORK_ORDER_HOLD',
      fromStatus: row.wo.status,
      toStatus: 'ON_HOLD',
      reason: holdReason,
      changedByUserId: params.actor.userId,
      changedAt: params.now,
    });

    await auditLogService.record(
      {
        actorUserId: params.actor.userId,
        action: 'PRODUCTION_WORK_ORDER_HELD',
        module: 'production',
        entityType: 'production_work_order',
        entityId: row.wo.id,
        previousValues: { status: row.wo.status },
        updatedValues: { status: 'ON_HOLD', holdReason, maintenanceTicket: params.ticketNumber },
        ipAddress: params.actor.ipAddress ?? null,
        userAgent: params.actor.userAgent ?? null,
      },
      tx,
    );
  }

  const [existingDt] = await tx
    .select({ id: machineDowntimeLogs.id })
    .from(machineDowntimeLogs)
    .where(
      and(
        eq(machineDowntimeLogs.maintenanceOrderId, params.maintenanceOrderId),
        eq(machineDowntimeLogs.status, 'OPEN'),
      ),
    )
    .limit(1);

  if (!existingDt && orgId) {
    const shiftSnap = await resolveShiftAtInstantTx(
      params.actor.userId,
      params.startedAt,
      orgTimezone,
      tx,
    );
    await ensureMachineDowntimeSequence(tx);
    const { documentNumber: dtNumber } = await documentSequenceService.allocateNextNumber(
      'MACHINE_DOWNTIME',
      { tx },
    );

    const primaryInterrupted = activeOps[0] ?? null;
    await tx.insert(machineDowntimeLogs).values({
      organizationId: orgId,
      downtimeNumber: dtNumber,
      machineId: params.machine.id,
      workOrderId: primaryInterrupted?.wo.id ?? null,
      operationId: primaryInterrupted?.op.id ?? null,
      maintenanceOrderId: params.maintenanceOrderId,
      category: params.category,
      status: 'OPEN',
      startedAt: params.startedAt,
      shiftId: shiftSnap.shiftId,
      shiftCodeSnapshot: shiftSnap.shiftCode,
      shiftNameSnapshot: shiftSnap.shiftName,
      shiftProductionDate: shiftSnap.shiftProductionDate,
      reasonDetail: `${params.ticketNumber}: ${params.reasonTitle}`,
      reportedByUserId: params.actor.userId,
      createdAt: params.now,
      updatedAt: params.now,
    });
  }
}

async function resolveLinkedDowntimeLogsOnReleaseTx(
  tx: DatabaseTransaction,
  params: {
    maintenanceOrderId: string;
    endedAt: Date;
    releaseNotes: string;
    actor: MachineActorContext;
    now: Date;
  },
): Promise<void> {
  if (!tx || typeof (tx as { select?: unknown }).select !== 'function') {
    return;
  }
  const { machineDowntimeLogs } = schema;
  const openLogs = await tx
    .select()
    .from(machineDowntimeLogs)
    .where(
      and(
        eq(machineDowntimeLogs.maintenanceOrderId, params.maintenanceOrderId),
        eq(machineDowntimeLogs.status, 'OPEN'),
      ),
    )
    .for('update');

  for (const log of openLogs) {
    const effectiveEnd =
      params.endedAt.getTime() >= log.startedAt.getTime() ? params.endedAt : log.startedAt;
    const durationMinutes = Math.max(
      0,
      Math.round((effectiveEnd.getTime() - log.startedAt.getTime()) / 60_000),
    );
    await tx
      .update(machineDowntimeLogs)
      .set({
        status: 'RESOLVED',
        endedAt: effectiveEnd,
        durationMinutes,
        resolutionNotes: params.releaseNotes,
        resolvedByUserId: params.actor.userId,
        resolvedAt: params.now,
        updatedAt: params.now,
      })
      .where(eq(machineDowntimeLogs.id, log.id));
  }
}

export function createMaintenanceService(deps: MaintenanceServiceDependencies = {}) {
  const repo = deps.maintRepo ?? maintenanceRepository;
  const machineRepo = deps.machineRepo ?? machineRepository;
  const audit = deps.auditService ?? auditLogService;
  const sequences = deps.docSequenceService ?? documentSequenceService;
  const notify = deps.notifyService ?? notificationService;
  const defaultStorage = deps.defaultStorageProvider ?? null;
  const resolveDefaultStorage = () => defaultStorage ?? getDefaultLocalStorageProvider();
  const runTx = deps.runInTransaction ?? withTransaction;
  const nowFn = deps.now ?? (() => new Date());

  function resolveStorageProvider(name: string): StorageProvider {
    if (deps.storageProviders && deps.storageProviders[name as StorageProviderName]) {
      return deps.storageProviders[name as StorageProviderName]!;
    }
    if (name === 'local') {
      return resolveDefaultStorage();
    }
    throw new ApiError(500, `Document storage provider "${name}" is not configured`, 'INTERNAL_ERROR');
  }

  async function notifyBestEffort(
    recipientUserIds: readonly string[],
    payload: {
      title: string;
      message: string;
      entityType: string;
      entityId: string;
    },
  ): Promise<void> {
    const uniqueRecipients = [...new Set(recipientUserIds.filter(Boolean))];
    for (const userId of uniqueRecipients) {
      try {
        await notify.createNotification({
          recipientUserId: userId,
          category: 'SYSTEM',
          title: payload.title,
          message: payload.message,
          entityType: payload.entityType,
          entityId: payload.entityId,
        });
      } catch (err) {
        logger.warn(
          {
            recipientUserId: userId,
            entityType: payload.entityType,
            entityId: payload.entityId,
            errMessage: err instanceof Error ? err.message : 'Notification dispatch failed',
          },
          'Maintenance notification dispatch skipped',
        );
      }
    }
  }

  async function resolveActiveEmployeeForAssignment(
    employeeId: string,
    tx: DatabaseTransaction,
  ) {
    const employee = await repo.findEmployeeProfileById(employeeId, tx);
    if (!employee) {
      throw ApiError.badRequest('Selected technician employee profile does not exist');
    }
    if (!employee.isActive || employee.employmentStatus !== 'ACTIVE') {
      throw ApiError.conflict(
        `Employee "${employee.employeeCode}" is not active/eligible for maintenance assignment (status: ${employee.employmentStatus})`,
      );
    }
    return employee;
  }

  async function requireValidatedOrgTimezone(tx: DatabaseTransaction): Promise<string> {
    const orgTz = await repo.getOrganizationTimezone(tx);
    return assertValidIanaTimezone(orgTz);
  }

  async function resolveActorPermissionSet(
    actor: MachineActorContext,
    tx?: DatabaseTransaction,
  ): Promise<Set<string>> {
    if (actor.authenticatedUser) {
      return new Set(actor.authenticatedUser.permissions);
    }
    const keys = await repo.findUserPermissionsByUserId(actor.userId, tx);
    return new Set(keys);
  }

  function authorizeDocumentUploadForOrder(
    order: MaintenanceOrderRowRecord,
    documentKind: MaintenanceDocumentKind,
    actor: MachineActorContext,
    permSet: ReadonlySet<string>,
    assignedEmployeeUserId: string | null,
  ): void {
    if (order.status === 'RELEASED' || order.status === 'CLOSED' || order.status === 'CANCELLED') {
      throw ApiError.conflict(
        `Cannot upload documents to maintenance order in status ${order.status}`,
      );
    }

    const hasReport = permSet.has('machines.maintenance.report');
    const hasManage = permSet.has('machines.maintenance.manage');
    const hasVerify = permSet.has('machines.maintenance.verify');
    const hasAssign = permSet.has('machines.maintenance.assign');

    if (!hasReport && !hasManage && !hasVerify) {
      throw ApiError.forbidden('Insufficient permissions to upload maintenance documents');
    }

    if (documentKind === 'VERIFICATION_EVIDENCE') {
      if (!hasVerify) {
        throw ApiError.forbidden(
          'Uploading VERIFICATION_EVIDENCE requires machines.maintenance.verify permission',
        );
      }
      if (order.completedByUserId && order.completedByUserId === actor.userId) {
        throw ApiError.forbidden(
          'Segregation violation: the user who completed maintenance work cannot upload verification evidence for that repair',
        );
      }
      if (order.status !== 'WORK_COMPLETED' && order.status !== 'VERIFIED') {
        throw ApiError.conflict(
          `VERIFICATION_EVIDENCE can only be uploaded when maintenance work is WORK_COMPLETED (current status: ${order.status})`,
        );
      }
      return;
    }

    if (documentKind === 'REPAIR_REPORT' || documentKind === 'CHECKLIST_EVIDENCE') {
      if (!hasManage) {
        throw ApiError.forbidden(
          `Uploading ${documentKind} requires machines.maintenance.manage permission`,
        );
      }
      if (order.status === 'VERIFIED') {
        throw ApiError.conflict(
          `Cannot upload ${documentKind} after independent verification has completed`,
        );
      }
      if (!hasAssign && order.assignedEmployeeId && assignedEmployeeUserId !== actor.userId) {
        throw ApiError.forbidden(
          'Technicians may only upload repair or checklist evidence on orders assigned to them',
        );
      }
      return;
    }

    // BREAKDOWN_PHOTO
    if (!hasReport && !hasManage) {
      throw ApiError.forbidden(
        'Uploading BREAKDOWN_PHOTO requires machines.maintenance.report or machines.maintenance.manage permission',
      );
    }
    if (order.status === 'VERIFIED') {
      throw ApiError.conflict('Cannot upload BREAKDOWN_PHOTO after verification');
    }
    if (!hasManage && !hasAssign) {
      if (order.maintenanceType !== 'CORRECTIVE') {
        throw ApiError.forbidden(
          'Reporters may only attach BREAKDOWN_PHOTO to corrective breakdown orders',
        );
      }
      if (order.reportedByUserId !== actor.userId) {
        throw ApiError.forbidden(
          'Reporters may only upload BREAKDOWN_PHOTO to breakdown orders they reported',
        );
      }
      if (order.status === 'WORK_COMPLETED') {
        throw ApiError.conflict(
          'Reporters cannot attach BREAKDOWN_PHOTO after repair work is completed',
        );
      }
    }
  }

  function validateChecklistCompletion(checklist: MaintenanceChecklistExecutionItem[]): void {
    for (const item of checklist) {
      if (item.isRequired && !item.completed) {
        throw ApiError.badRequest(
          `Required checklist step "${item.label}" must be completed before marking work complete`,
        );
      }
    }
  }

  function computeDowntimeMinutes(
    startedAt: Date | null,
    endedAt: Date | null,
    explicitMinutes?: number,
  ): number | null {
    if (startedAt && endedAt && endedAt.getTime() < startedAt.getTime()) {
      throw ApiError.badRequest('downtimeEndedAt cannot be earlier than downtimeStartedAt');
    }
    if (explicitMinutes !== undefined) {
      return explicitMinutes;
    }
    if (startedAt && endedAt) {
      return Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 60_000));
    }
    return null;
  }

  async function advancePlanIfOnClosedCycle(
    order: MaintenanceOrderRowRecord,
    actorUserId: string,
    now: Date,
    tx: DatabaseTransaction,
  ): Promise<void> {
    if (order.maintenanceType !== 'PREVENTIVE' || !order.planId || !order.nominalScheduledDate) {
      return;
    }
    const lockedPlan = await repo.lockPlanByIdForUpdate(order.planId, tx);
    if (!lockedPlan || !lockedPlan.isActive) {
      return;
    }
    if (lockedPlan.nextNominalDate <= order.nominalScheduledDate) {
      const nextNominal = computeNextNominalDatePreservingAnchor(
        lockedPlan.anchorDate,
        order.nominalScheduledDate,
        lockedPlan.recurrenceUnit,
        lockedPlan.intervalValue,
      );
      await repo.updatePlanRow(
        lockedPlan.id,
        {
          nextNominalDate: nextNominal,
          nextDueDate: nextNominal,
          updatedBy: actorUserId,
          updatedAt: now,
        },
        tx,
      );
    }
  }

  return {
    async listPlans(rawFilters: Partial<ListMaintenancePlansQuery> = {}) {
      const filters = parseInput(listMaintenancePlansQuerySchema, rawFilters);
      return repo.listPlans(filters);
    },

    async getPlanById(planId: string): Promise<MaintenancePlanDetailRecord> {
      const plan = await repo.findPlanById(planId);
      if (!plan) {
        throw ApiError.notFound('Maintenance plan not found');
      }
      return plan;
    },

    async createPlan(
      rawInput: CreateMaintenancePlanInput,
      actor: MachineActorContext,
    ): Promise<MaintenancePlanDetailRecord> {
      const input = parseInput(createMaintenancePlanBodySchema, rawInput);
      const now = nowFn();

      const planId = await runTx(async (tx) => {
        const machine = await machineRepo.lockByIdForUpdate(input.machineId, tx);
        if (!machine) {
          throw ApiError.notFound('Machine not found');
        }
        if (!machine.isActive || machine.status === 'RETIRED') {
          throw ApiError.conflict(
            'Cannot create preventive maintenance plan for an inactive or RETIRED machine',
          );
        }

        const created = await repo.createPlan(
          {
            machineId: machine.id,
            planCode: input.planCode,
            planName: input.planName,
            maintenanceCategory: input.maintenanceCategory,
            description: input.description ?? null,
            recurrenceUnit: input.recurrenceUnit,
            intervalValue: input.intervalValue,
            recurrenceAnchorMode: 'FIXED_CALENDAR',
            anchorDate: input.anchorDate,
            nextNominalDate: input.anchorDate,
            nextDueDate: input.anchorDate,
            leadTimeDays: input.leadTimeDays,
            checklistTemplateJson: input.checklistTemplate.map((item) => ({
              stepKey: item.stepKey,
              label: item.label,
              instructions: item.instructions ?? null,
              isRequired: item.isRequired,
            })),
            requiresVerification: input.requiresVerification,
            maxPostponementsPerCycle: input.maxPostponementsPerCycle ?? null,
            maxPostponementExtensionDays: input.maxPostponementExtensionDays ?? null,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MAINTENANCE_PLAN_CREATED',
            module: 'machines',
            entityType: 'machine_maintenance_plan',
            entityId: created.id,
            updatedValues: {
              machineId: machine.id,
              planCode: created.planCode,
              recurrenceUnit: created.recurrenceUnit,
              intervalValue: created.intervalValue,
              anchorDate: created.anchorDate,
              requiresVerification: created.requiresVerification,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return created.id;
      });

      return this.getPlanById(planId);
    },

    async updatePlan(
      planId: string,
      rawInput: UpdateMaintenancePlanInput,
      actor: MachineActorContext,
    ): Promise<MaintenancePlanDetailRecord> {
      const input = parseInput(updateMaintenancePlanBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const existing = await repo.lockPlanByIdForUpdate(planId, tx);
        if (!existing) {
          throw ApiError.notFound('Maintenance plan not found');
        }
        if (!existing.isActive) {
          throw ApiError.conflict('Inactive maintenance plan cannot be updated');
        }

        const patch: Partial<MaintenancePlanRecord> & { updatedAt: Date } = {
          updatedBy: actor.userId,
          updatedAt: now,
        };
        if (input.planName !== undefined) patch.planName = input.planName;
        if (input.maintenanceCategory !== undefined) {
          patch.maintenanceCategory = input.maintenanceCategory;
        }
        if (input.description !== undefined) patch.description = input.description;
        if (input.leadTimeDays !== undefined) patch.leadTimeDays = input.leadTimeDays;
        if (input.checklistTemplate !== undefined) {
          patch.checklistTemplateJson = input.checklistTemplate.map((item) => ({
            stepKey: item.stepKey,
            label: item.label,
            instructions: item.instructions ?? null,
            isRequired: item.isRequired,
          }));
        }
        if (input.requiresVerification !== undefined) {
          patch.requiresVerification = input.requiresVerification;
        }
        if (input.maxPostponementsPerCycle !== undefined) {
          patch.maxPostponementsPerCycle = input.maxPostponementsPerCycle;
        }
        if (input.maxPostponementExtensionDays !== undefined) {
          patch.maxPostponementExtensionDays = input.maxPostponementExtensionDays;
        }

        const updated = await repo.updatePlanRow(planId, patch, tx);

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MAINTENANCE_PLAN_UPDATED',
            module: 'machines',
            entityType: 'machine_maintenance_plan',
            entityId: planId,
            previousValues: {
              planName: existing.planName,
              leadTimeDays: existing.leadTimeDays,
              requiresVerification: existing.requiresVerification,
            },
            updatedValues: {
              planName: updated.planName,
              leadTimeDays: updated.leadTimeDays,
              requiresVerification: updated.requiresVerification,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      return this.getPlanById(planId);
    },

    async deactivatePlan(
      planId: string,
      rawInput: DeactivateMaintenancePlanInput,
      actor: MachineActorContext,
    ): Promise<MaintenancePlanDetailRecord> {
      const input = parseInput(deactivateMaintenancePlanBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const existing = await repo.lockPlanByIdForUpdate(planId, tx);
        if (!existing) {
          throw ApiError.notFound('Maintenance plan not found');
        }
        if (!existing.isActive) {
          throw ApiError.conflict('Maintenance plan is already inactive');
        }

        // Deactivation stops future generation while leaving existing active maintenance orders intact.
        await repo.updatePlanRow(
          planId,
          {
            isActive: false,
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
            action: 'MAINTENANCE_PLAN_DEACTIVATED',
            module: 'machines',
            entityType: 'machine_maintenance_plan',
            entityId: planId,
            previousValues: { isActive: true },
            updatedValues: { isActive: false, deactivationReason: input.reason },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      return this.getPlanById(planId);
    },

    async postponePlan(
      planId: string,
      rawInput: PostponeMaintenancePlanInput,
      actor: MachineActorContext,
    ): Promise<MaintenancePlanDetailRecord> {
      const input = parseInput(postponeMaintenancePlanBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const existing = await repo.findPlanById(planId, tx);
        if (!existing) {
          throw ApiError.notFound('Maintenance plan not found');
        }

        // Lock machine first, then plan, then open PM order (if present) for deadlock freedom.
        const lockedMachine = await machineRepo.lockByIdForUpdate(existing.machineId, tx);
        if (!lockedMachine || !lockedMachine.isActive || lockedMachine.status === 'RETIRED') {
          throw ApiError.conflict('Cannot postpone PM on an inactive or RETIRED machine');
        }

        const lockedPlan = await repo.lockPlanByIdForUpdate(planId, tx);
        if (!lockedPlan || !lockedPlan.isActive) {
          throw ApiError.conflict('Inactive maintenance plan cannot be postponed');
        }

        if (input.revisedDueDate <= lockedPlan.nextDueDate) {
          throw ApiError.badRequest(
            `revisedDueDate (${input.revisedDueDate}) must be later than current nextDueDate (${lockedPlan.nextDueDate})`,
          );
        }

        const requesterId = input.requestedByUserId ?? actor.userId;

        if (lockedPlan.maxPostponementsPerCycle !== null) {
          const priorCount = await repo.countPostponementsForCycle(
            lockedPlan.id,
            lockedPlan.nextNominalDate,
            tx,
          );
          if (priorCount >= lockedPlan.maxPostponementsPerCycle) {
            throw ApiError.conflict(
              `Maximum postponements per cycle (${lockedPlan.maxPostponementsPerCycle}) has been reached`,
            );
          }
        }

        if (lockedPlan.maxPostponementExtensionDays !== null) {
          const extensionDays = diffDaysBetweenIsoDates(
            lockedPlan.nextNominalDate,
            input.revisedDueDate,
          );
          if (extensionDays > lockedPlan.maxPostponementExtensionDays) {
            throw ApiError.conflict(
              `Revised due date exceeds configured maximum extension (${lockedPlan.maxPostponementExtensionDays} days from nominal scheduled date)`,
            );
          }
        }

        const openOrder = await repo.findActiveOrderByPlanAndNominalDate(
          lockedPlan.id,
          lockedPlan.nextNominalDate,
          tx,
        );
        let lockedOrderId: string | null = null;
        if (openOrder) {
          const lockedOrder = await repo.lockOrderByIdForUpdate(openOrder.id, tx);
          if (lockedOrder) {
            if (
              !EDITABLE_MAINTENANCE_ORDER_STATUSES.has(lockedOrder.status)
            ) {
              throw ApiError.conflict(
                `Cannot postpone PM occurrence because maintenance order ${lockedOrder.ticketNumber} is already ${lockedOrder.status}`,
              );
            }
            lockedOrderId = lockedOrder.id;
            const orgTz = await requireValidatedOrgTimezone(tx);
            const today = getTodayIsoDateInTimezone(now, orgTz);
            const nextStatus: MaintenanceOrderStatus =
              (lockedOrder.status === 'OVERDUE' || lockedOrder.status === 'DUE') &&
              input.revisedDueDate > today
                ? 'SCHEDULED'
                : lockedOrder.status === 'OVERDUE' && input.revisedDueDate === today
                  ? 'DUE'
                  : lockedOrder.status;

            await repo.updateOrderRow(
              lockedOrder.id,
              {
                dueDate: input.revisedDueDate,
                status: nextStatus,
                updatedAt: now,
              },
              tx,
            );
            await repo.appendOrderEvent(
              {
                maintenanceOrderId: lockedOrder.id,
                eventType: 'PM_POSTPONED',
                fromStatus: lockedOrder.status,
                toStatus: nextStatus,
                summary: `Due date postponed from ${lockedPlan.nextDueDate} to ${input.revisedDueDate}: ${input.reason}`,
                actorUserId: actor.userId,
                occurredAt: now,
              },
              tx,
            );
          }
        }

        // Preserve anchorDate and nextNominalDate untouched; only update current occurrence nextDueDate.
        await repo.updatePlanRow(
          lockedPlan.id,
          {
            nextDueDate: input.revisedDueDate,
            updatedBy: actor.userId,
            updatedAt: now,
          },
          tx,
        );

        const postponement = await repo.insertPostponement(
          {
            planId: lockedPlan.id,
            maintenanceOrderId: lockedOrderId,
            nominalScheduledDate: lockedPlan.nextNominalDate,
            occurrenceKey: `${lockedPlan.id}:${lockedPlan.nextNominalDate}`,
            previousDueDate: lockedPlan.nextDueDate,
            revisedDueDate: input.revisedDueDate,
            reason: input.reason,
            requestedByUserId: requesterId,
            approvedByUserId: actor.userId,
            approvedAt: now,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MAINTENANCE_PM_POSTPONED',
            module: 'machines',
            entityType: 'machine_maintenance_plan',
            entityId: lockedPlan.id,
            previousValues: {
              nextDueDate: lockedPlan.nextDueDate,
              nextNominalDate: lockedPlan.nextNominalDate,
            },
            updatedValues: {
              nextDueDate: input.revisedDueDate,
              nextNominalDate: lockedPlan.nextNominalDate,
              postponementId: postponement.id,
              reason: input.reason,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      return this.getPlanById(planId);
    },

    async generatePmSchedules(
      rawInput: Partial<GeneratePmSchedulesInput>,
      actor: MachineActorContext,
    ): Promise<{ asOfDate: string; results: ScheduleGenerationPlanResult[] }> {
      const input = parseInput(generatePmSchedulesBodySchema, rawInput);
      const now = nowFn();

      const generationOutcome = await runTx(async (tx) => {
        const orgTz = await requireValidatedOrgTimezone(tx);
        const todayInOrgTz = getTodayIsoDateInTimezone(now, orgTz);
        const asOfDate = input.asOfDate ?? todayInOrgTz;
        const plans = await repo.listActivePlansForScheduleGeneration(input.planId, tx);

        if (input.planId && plans.length === 0) {
          throw ApiError.notFound('Active maintenance plan not found for schedule generation');
        }

        const results: ScheduleGenerationPlanResult[] = [];
        const createdAlerts: Array<{
          orderId: string;
          ticketNumber: string;
          machineCode: string;
          dueDate: string;
          status: MaintenanceOrderStatus;
        }> = [];

        for (const candidatePlan of plans) {
          // Canonical lock order: machine first, then plan.
          const lockedMachine = await machineRepo.lockByIdForUpdate(candidatePlan.machineId, tx);
          const lockedPlan = await repo.lockPlanByIdForUpdate(candidatePlan.id, tx);
          if (!lockedPlan || !lockedPlan.isActive) {
            continue;
          }
          if (!lockedMachine || !lockedMachine.isActive || lockedMachine.status === 'RETIRED') {
            results.push({
              planId: lockedPlan.id,
              planCode: lockedPlan.planCode,
              machineId: lockedPlan.machineId,
              nominalScheduledDate: lockedPlan.nextNominalDate,
              action: 'SKIPPED_MACHINE_UNAVAILABLE',
            });
            continue;
          }

          const existingActive = await repo.findActiveOrderByPlanAndNominalDate(
            lockedPlan.id,
            lockedPlan.nextNominalDate,
            tx,
          );

          const leadStartDate = addDaysToIsoDate(lockedPlan.nextDueDate, -lockedPlan.leadTimeDays);

          if (existingActive) {
            const lockedOrder = await repo.lockOrderByIdForUpdate(existingActive.id, tx);
            if (!lockedOrder) {
              continue;
            }
            const targetDue = lockedOrder.dueDate ?? lockedPlan.nextDueDate;
            let nextStatus = lockedOrder.status;

            if (lockedOrder.status === 'SCHEDULED') {
              if (asOfDate > targetDue) {
                nextStatus = 'OVERDUE';
              } else if (asOfDate >= targetDue) {
                nextStatus = 'DUE';
              }
            } else if (lockedOrder.status === 'DUE' && asOfDate > targetDue) {
              nextStatus = 'OVERDUE';
            }

            if (nextStatus !== lockedOrder.status) {
              await repo.updateOrderRow(
                lockedOrder.id,
                { status: nextStatus, updatedAt: now },
                tx,
              );
              await repo.appendOrderEvent(
                {
                  maintenanceOrderId: lockedOrder.id,
                  eventType: `PM_STATUS_${nextStatus}`,
                  fromStatus: lockedOrder.status,
                  toStatus: nextStatus,
                  summary: `Schedule status evaluated as of ${asOfDate}`,
                  actorUserId: actor.userId,
                  occurredAt: now,
                },
                tx,
              );
              results.push({
                planId: lockedPlan.id,
                planCode: lockedPlan.planCode,
                machineId: lockedMachine.id,
                nominalScheduledDate: lockedPlan.nextNominalDate,
                action: 'UPDATED_STATUS',
                orderId: lockedOrder.id,
                ticketNumber: lockedOrder.ticketNumber,
                status: nextStatus,
              });
            } else {
              results.push({
                planId: lockedPlan.id,
                planCode: lockedPlan.planCode,
                machineId: lockedMachine.id,
                nominalScheduledDate: lockedPlan.nextNominalDate,
                action: 'ALREADY_EXISTS',
                orderId: lockedOrder.id,
                ticketNumber: lockedOrder.ticketNumber,
                status: lockedOrder.status,
              });
            }
            continue;
          }

          if (asOfDate < leadStartDate) {
            results.push({
              planId: lockedPlan.id,
              planCode: lockedPlan.planCode,
              machineId: lockedMachine.id,
              nominalScheduledDate: lockedPlan.nextNominalDate,
              action: 'NOT_YET_IN_LEAD_WINDOW',
            });
            continue;
          }

          const cancelledPrior = await repo.findCancelledOrderByPlanAndNominalDate(
            lockedPlan.id,
            lockedPlan.nextNominalDate,
            tx,
          );
          if (cancelledPrior && !input.regenerateCancelled) {
            results.push({
              planId: lockedPlan.id,
              planCode: lockedPlan.planCode,
              machineId: lockedMachine.id,
              nominalScheduledDate: lockedPlan.nextNominalDate,
              action: 'SKIPPED_CANCELLED_OCCURRENCE',
              orderId: cancelledPrior.id,
              ticketNumber: cancelledPrior.ticketNumber,
              status: 'CANCELLED',
            });
            continue;
          }

          const allocation = await sequences.allocateNextNumber('MAINTENANCE_ORDER', { tx });
          const occurrenceKey = `${lockedPlan.id}:${lockedPlan.nextNominalDate}`;
          const initialStatus: MaintenanceOrderStatus =
            asOfDate > lockedPlan.nextDueDate
              ? 'OVERDUE'
              : asOfDate >= lockedPlan.nextDueDate
                ? 'DUE'
                : 'SCHEDULED';

          const checklistExec: MaintenanceChecklistExecutionItem[] =
            lockedPlan.checklistTemplateJson.map((step) => ({
              stepKey: step.stepKey,
              label: step.label,
              isRequired: step.isRequired,
              completed: false,
              notes: null,
            }));

          const created = await repo.createOrder(
            {
              ticketNumber: allocation.documentNumber,
              machineId: lockedMachine.id,
              planId: lockedPlan.id,
              maintenanceType: 'PREVENTIVE',
              severity: 'MEDIUM',
              status: initialStatus,
              occurrenceKey,
              nominalScheduledDate: lockedPlan.nextNominalDate,
              dueDate: lockedPlan.nextDueDate,
              title: `${lockedPlan.planCode} — ${lockedPlan.planName}`,
              problemDescription: lockedPlan.description,
              requiresVerification: lockedPlan.requiresVerification,
              blockingHoldActive: false,
              reportedByUserId: actor.userId,
              reportedAt: now,
              assignedEmployeeId: null,
              assignedByUserId: null,
              assignedAt: null,
              checklistExecutionJson: checklistExec,
            },
            tx,
          );

          await repo.appendOrderEvent(
            {
              maintenanceOrderId: created.id,
              eventType: cancelledPrior ? 'PM_OCCURRENCE_REGENERATED' : 'PM_ORDER_GENERATED',
              fromStatus: null,
              toStatus: initialStatus,
              summary: `Generated PM occurrence ${occurrenceKey} (due ${lockedPlan.nextDueDate})`,
              actorUserId: actor.userId,
              occurredAt: now,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'MAINTENANCE_ORDER_CREATED',
              module: 'machines',
              entityType: 'machine_maintenance_order',
              entityId: created.id,
              updatedValues: {
                ticketNumber: created.ticketNumber,
                machineId: lockedMachine.id,
                planId: lockedPlan.id,
                occurrenceKey,
                nominalScheduledDate: lockedPlan.nextNominalDate,
                dueDate: lockedPlan.nextDueDate,
                status: initialStatus,
                regeneratedFromCancelled: Boolean(cancelledPrior),
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          createdAlerts.push({
            orderId: created.id,
            ticketNumber: created.ticketNumber,
            machineCode: lockedMachine.machineCode,
            dueDate: lockedPlan.nextDueDate,
            status: initialStatus,
          });

          results.push({
            planId: lockedPlan.id,
            planCode: lockedPlan.planCode,
            machineId: lockedMachine.id,
            nominalScheduledDate: lockedPlan.nextNominalDate,
            action: 'CREATED',
            orderId: created.id,
            ticketNumber: created.ticketNumber,
            status: initialStatus,
          });
        }

        const managerIds =
          createdAlerts.length > 0
            ? await repo.findActiveUserIdsByPermission('machines.maintenance.assign')
            : [];

        return { asOfDate, results, createdAlerts, managerIds };
      });

      for (const alert of generationOutcome.createdAlerts) {
        await notifyBestEffort(generationOutcome.managerIds, {
          title: `PM ${alert.status}: ${alert.machineCode} (${alert.ticketNumber})`,
          message: `Preventive maintenance ticket ${alert.ticketNumber} for ${alert.machineCode} is ${alert.status} (due ${alert.dueDate}).`,
          entityType: 'machine_maintenance_order',
          entityId: alert.orderId,
        });
      }

      return {
        asOfDate: generationOutcome.asOfDate,
        results: generationOutcome.results,
      };
    },

    async listOrders(rawFilters: Partial<ListMaintenanceOrdersQuery> = {}) {
      const filters = parseInput(listMaintenanceOrdersQuerySchema, rawFilters);
      return repo.listOrders(filters);
    },

    async getOrderById(orderId: string): Promise<MaintenanceOrderDetailRecord> {
      const order = await repo.findOrderById(orderId);
      if (!order) {
        throw ApiError.notFound('Maintenance order not found');
      }
      return order;
    },

    /**
     * Corrective breakdown reporting: atomically creates order, activates blocking hold,
     * and transitions IDLE/RUNNING machine -> BREAKDOWN cleanly with audit & history.
     */
    async createCorrectiveOrder(
      rawInput: CreateMaintenanceOrderInput,
      actor: MachineActorContext,
    ): Promise<MaintenanceOrderDetailRecord> {
      const input = parseInput(createMaintenanceOrderBodySchema, rawInput);
      const now = nowFn();

      const txResult = await runTx(async (tx) => {
        const lockedMachine = await machineRepo.lockByIdForUpdate(
          input.machineId,
          tx,
          actor.organizationId ?? null,
        );
        if (!lockedMachine) {
          throw ApiError.notFound('Machine not found');
        }
        if (!lockedMachine.isActive || lockedMachine.status === 'RETIRED') {
          throw ApiError.conflict(
            'Cannot create corrective maintenance ticket for an inactive or RETIRED machine',
          );
        }

        let assignedEmployeeUserId: string | null = null;
        if (input.assignedEmployeeId) {
          const permSet = await resolveActorPermissionSet(actor, tx);
          if (!permSet.has('machines.maintenance.assign')) {
            throw ApiError.forbidden(
              'Assigning a maintenance technician requires machines.maintenance.assign permission',
            );
          }
          const emp = await resolveActiveEmployeeForAssignment(input.assignedEmployeeId, tx);
          assignedEmployeeUserId = emp.userId;
        }

        const allocation = await sequences.allocateNextNumber('MAINTENANCE_ORDER', { tx });
        const initialStatus: MaintenanceOrderStatus = input.assignedEmployeeId
          ? 'ASSIGNED'
          : 'REPORTED';

        const created = await repo.createOrder(
          {
            ticketNumber: allocation.documentNumber,
            machineId: lockedMachine.id,
            planId: null,
            maintenanceType: 'CORRECTIVE',
            severity: input.severity,
            status: initialStatus,
            occurrenceKey: null,
            nominalScheduledDate: null,
            dueDate: input.dueDate ?? null,
            title: input.title,
            problemDescription: input.problemDescription ?? null,
            requiresVerification: true,
            blockingHoldActive: true,
            reportedByUserId: actor.userId,
            reportedAt: now,
            assignedEmployeeId: input.assignedEmployeeId ?? null,
            assignedByUserId: input.assignedEmployeeId ? actor.userId : null,
            assignedAt: input.assignedEmployeeId ? now : null,
            checklistExecutionJson: [],
          },
          tx,
        );

        let machineStatusFrom: MachineOperationalStatus | null = null;
        let machineStatusTo: MachineOperationalStatus | null = null;

        if (lockedMachine.status !== 'BREAKDOWN' && lockedMachine.status !== 'MAINTENANCE') {
          machineStatusFrom = lockedMachine.status;
          machineStatusTo = 'BREAKDOWN';
          const statusReason = `Corrective breakdown ${created.ticketNumber}: ${input.title}`;
          await machineRepo.updateMachineRow(
            lockedMachine.id,
            {
              status: 'BREAKDOWN',
              statusReason,
              statusUpdatedAt: now,
              statusUpdatedBy: actor.userId,
              updatedBy: actor.userId,
              updatedAt: now,
            },
            tx,
          );
          await machineRepo.appendStatusHistory(
            {
              machineId: lockedMachine.id,
              fromStatus: lockedMachine.status,
              toStatus: 'BREAKDOWN',
              reason: statusReason,
              changedBy: actor.userId,
              changedAt: now,
            },
            tx,
          );
          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'MACHINE_STATUS_CHANGED',
              module: 'machines',
              entityType: 'machine',
              entityId: lockedMachine.id,
              previousValues: { status: lockedMachine.status },
              updatedValues: {
                status: 'BREAKDOWN',
                reason: statusReason,
                maintenanceOrderId: created.id,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
        }

        await repo.appendOrderEvent(
          {
            maintenanceOrderId: created.id,
            eventType: 'CORRECTIVE_BREAKDOWN_REPORTED',
            fromStatus: null,
            toStatus: initialStatus,
            machineStatusFrom,
            machineStatusTo,
            summary: `Breakdown reported (${input.severity}): ${input.title}`,
            actorUserId: actor.userId,
            occurredAt: now,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MAINTENANCE_ORDER_CREATED',
            module: 'machines',
            entityType: 'machine_maintenance_order',
            entityId: created.id,
            updatedValues: {
              ticketNumber: created.ticketNumber,
              machineId: lockedMachine.id,
              maintenanceType: 'CORRECTIVE',
              severity: created.severity,
              status: initialStatus,
              blockingHoldActive: true,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MAINTENANCE_HOLD_ACTIVATED',
            module: 'machines',
            entityType: 'machine_maintenance_order',
            entityId: created.id,
            updatedValues: {
              machineId: lockedMachine.id,
              ticketNumber: created.ticketNumber,
              reason: 'Corrective breakdown created',
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        await syncProductionHoldAndDowntimeOnMaintenanceTx(tx, {
          machine: lockedMachine,
          maintenanceOrderId: created.id,
          ticketNumber: created.ticketNumber,
          reasonTitle: input.title,
          category: 'BREAKDOWN',
          actor,
          startedAt: now,
          now,
        });

        const supervisorIds = await repo.findActiveUserIdsByPermission(
          'machines.maintenance.assign',
          tx,
        );

        return {
          orderId: created.id,
          ticketNumber: created.ticketNumber,
          machineCode: lockedMachine.machineCode,
          severity: created.severity,
          supervisorIds,
          assignedEmployeeUserId,
        };
      });

      await notifyBestEffort(
        [
          ...txResult.supervisorIds,
          ...(txResult.assignedEmployeeUserId ? [txResult.assignedEmployeeUserId] : []),
        ],
        {
          title: `Breakdown ${txResult.severity}: ${txResult.machineCode} (${txResult.ticketNumber})`,
          message: `Corrective maintenance ticket ${txResult.ticketNumber} created with blocking hold on ${txResult.machineCode}.`,
          entityType: 'machine_maintenance_order',
          entityId: txResult.orderId,
        },
      );

      return this.getOrderById(txResult.orderId);
    },

    async updateOrder(
      orderId: string,
      rawInput: UpdateMaintenanceOrderInput,
      actor: MachineActorContext,
    ): Promise<MaintenanceOrderDetailRecord> {
      const input = parseInput(updateMaintenanceOrderBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const lockedOrder = await repo.lockOrderByIdForUpdate(orderId, tx);
        if (!lockedOrder) {
          throw ApiError.notFound('Maintenance order not found');
        }
        if (!EDITABLE_MAINTENANCE_ORDER_STATUSES.has(lockedOrder.status)) {
          throw ApiError.conflict(
            `Maintenance order ${lockedOrder.ticketNumber} in status "${lockedOrder.status}" cannot be edited`,
          );
        }

        const nextStart =
          input.downtimeStartedAt !== undefined
            ? input.downtimeStartedAt
              ? new Date(input.downtimeStartedAt)
              : null
            : lockedOrder.downtimeStartedAt;
        const nextEnd =
          input.downtimeEndedAt !== undefined
            ? input.downtimeEndedAt
              ? new Date(input.downtimeEndedAt)
              : null
            : lockedOrder.downtimeEndedAt;

        const computedMinutes = computeDowntimeMinutes(nextStart, nextEnd);

        const patch: Partial<MaintenanceOrderRowRecord> & { updatedAt: Date } = {
          updatedAt: now,
        };
        if (input.severity !== undefined) patch.severity = input.severity;
        if (input.title !== undefined) patch.title = input.title;
        if (input.problemDescription !== undefined) {
          patch.problemDescription = input.problemDescription;
        }
        if (input.diagnosisSummary !== undefined) patch.diagnosisSummary = input.diagnosisSummary;
        if (input.workNotes !== undefined) patch.workNotes = input.workNotes;
        if (input.checklistExecution !== undefined) {
          patch.checklistExecutionJson = input.checklistExecution.map((item) => ({
            stepKey: item.stepKey,
            label: item.label,
            isRequired: item.isRequired,
            completed: item.completed,
            notes: item.notes ?? null,
          }));
        }
        if (input.downtimeStartedAt !== undefined) patch.downtimeStartedAt = nextStart;
        if (input.downtimeEndedAt !== undefined) patch.downtimeEndedAt = nextEnd;
        if (computedMinutes !== null) patch.downtimeMinutes = computedMinutes;

        await repo.updateOrderRow(lockedOrder.id, patch, tx);

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MAINTENANCE_ORDER_UPDATED',
            module: 'machines',
            entityType: 'machine_maintenance_order',
            entityId: lockedOrder.id,
            updatedValues: patch,
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      return this.getOrderById(orderId);
    },

    async assignOrder(
      orderId: string,
      rawInput: AssignMaintenanceOrderInput,
      actor: MachineActorContext,
    ): Promise<MaintenanceOrderDetailRecord> {
      const input = parseInput(assignMaintenanceOrderBodySchema, rawInput);
      const now = nowFn();

      const txRes = await runTx(async (tx) => {
        const existing = await repo.findOrderById(orderId, tx);
        if (!existing) {
          throw ApiError.notFound('Maintenance order not found');
        }
        const lockedMachine = await machineRepo.lockByIdForUpdate(existing.machineId, tx);
        if (!lockedMachine || !lockedMachine.isActive || lockedMachine.status === 'RETIRED') {
          throw ApiError.conflict('Cannot assign maintenance on an inactive or RETIRED machine');
        }

        const lockedOrder = await repo.lockOrderByIdForUpdate(orderId, tx);
        if (!lockedOrder || !EDITABLE_MAINTENANCE_ORDER_STATUSES.has(lockedOrder.status)) {
          throw ApiError.conflict(
            `Cannot assign maintenance order in status "${lockedOrder?.status ?? 'UNKNOWN'}"`,
          );
        }

        const employee = await resolveActiveEmployeeForAssignment(input.assignedEmployeeId, tx);
        const nextStatus: MaintenanceOrderStatus =
          lockedOrder.status === 'IN_PROGRESS' ? 'IN_PROGRESS' : 'ASSIGNED';

        await repo.updateOrderRow(
          lockedOrder.id,
          {
            assignedEmployeeId: employee.id,
            assignedByUserId: actor.userId,
            assignedAt: now,
            status: nextStatus,
            updatedAt: now,
          },
          tx,
        );

        await repo.appendOrderEvent(
          {
            maintenanceOrderId: lockedOrder.id,
            eventType: 'ORDER_ASSIGNED',
            fromStatus: lockedOrder.status,
            toStatus: nextStatus,
            summary: `Assigned technician ${employee.employeeCode} (${employee.firstName} ${employee.lastName})`,
            actorUserId: actor.userId,
            occurredAt: now,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MAINTENANCE_ORDER_ASSIGNED',
            module: 'machines',
            entityType: 'machine_maintenance_order',
            entityId: lockedOrder.id,
            previousValues: {
              assignedEmployeeId: lockedOrder.assignedEmployeeId,
              status: lockedOrder.status,
            },
            updatedValues: {
              assignedEmployeeId: employee.id,
              employeeCode: employee.employeeCode,
              status: nextStatus,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return {
          orderId: lockedOrder.id,
          ticketNumber: lockedOrder.ticketNumber,
          machineCode: lockedMachine.machineCode,
          assigneeUserId: employee.userId,
        };
      });

      if (txRes.assigneeUserId) {
        await notifyBestEffort([txRes.assigneeUserId], {
          title: `Maintenance Assigned: ${txRes.ticketNumber}`,
          message: `You were assigned maintenance order ${txRes.ticketNumber} on machine ${txRes.machineCode}.`,
          entityType: 'machine_maintenance_order',
          entityId: txRes.orderId,
        });
      }

      return this.getOrderById(orderId);
    },

    async startOrder(
      orderId: string,
      rawInput: StartMaintenanceOrderInput,
      actor: MachineActorContext,
    ): Promise<MaintenanceOrderDetailRecord> {
      const input = parseInput(startMaintenanceOrderBodySchema, rawInput ?? {});
      const now = nowFn();

      await runTx(async (tx) => {
        const existing = await repo.findOrderById(orderId, tx);
        if (!existing) {
          throw ApiError.notFound('Maintenance order not found');
        }

        // Canonical lock order: machine first, then maintenance order.
        const lockedMachine = await machineRepo.lockByIdForUpdate(existing.machineId, tx);
        if (!lockedMachine) {
          throw ApiError.notFound('Machine not found');
        }
        if (!lockedMachine.isActive || lockedMachine.status === 'RETIRED') {
          throw ApiError.conflict(
            'Cannot start maintenance on an inactive or RETIRED machine',
          );
        }

        const lockedOrder = await repo.lockOrderByIdForUpdate(orderId, tx);
        if (!lockedOrder) {
          throw ApiError.notFound('Maintenance order not found');
        }

        const allowedStartStatuses = new Set<MaintenanceOrderStatus>([
          'SCHEDULED',
          'DUE',
          'OVERDUE',
          'REPORTED',
          'ASSIGNED',
        ]);
        if (!allowedStartStatuses.has(lockedOrder.status)) {
          throw ApiError.conflict(
            `Cannot start maintenance order from status "${lockedOrder.status}"`,
          );
        }

        let machineStatusFrom: MachineOperationalStatus | null = null;
        let machineStatusTo: MachineOperationalStatus | null = null;

        if (lockedOrder.maintenanceType === 'PREVENTIVE') {
          if (lockedMachine.status === 'RUNNING') {
            throw ApiError.conflict(
              `Machine "${lockedMachine.machineCode}" is currently RUNNING; stop the machine through Machine Master before starting preventive maintenance`,
            );
          }

          if (lockedMachine.status === 'IDLE') {
            machineStatusFrom = 'IDLE';
            machineStatusTo = 'MAINTENANCE';
            const reason = `Preventive maintenance started (${lockedOrder.ticketNumber})`;
            await machineRepo.updateMachineRow(
              lockedMachine.id,
              {
                status: 'MAINTENANCE',
                statusReason: reason,
                statusUpdatedAt: now,
                statusUpdatedBy: actor.userId,
                updatedBy: actor.userId,
                updatedAt: now,
              },
              tx,
            );
            await machineRepo.appendStatusHistory(
              {
                machineId: lockedMachine.id,
                fromStatus: 'IDLE',
                toStatus: 'MAINTENANCE',
                reason,
                changedBy: actor.userId,
                changedAt: now,
              },
              tx,
            );
            await audit.record(
              {
                actorUserId: actor.userId,
                action: 'MACHINE_STATUS_CHANGED',
                module: 'machines',
                entityType: 'machine',
                entityId: lockedMachine.id,
                previousValues: { status: 'IDLE' },
                updatedValues: {
                  status: 'MAINTENANCE',
                  reason,
                  maintenanceOrderId: lockedOrder.id,
                },
                ipAddress: actor.ipAddress ?? null,
                userAgent: actor.userAgent ?? null,
              },
              tx,
            );
          }
        }

        const downtimeStart = input.downtimeStartedAt
          ? new Date(input.downtimeStartedAt)
          : lockedOrder.downtimeStartedAt ?? now;

        await repo.updateOrderRow(
          lockedOrder.id,
          {
            status: 'IN_PROGRESS',
            blockingHoldActive: true,
            startedByUserId: actor.userId,
            startedAt: now,
            downtimeStartedAt: downtimeStart,
            workNotes: input.notes ?? lockedOrder.workNotes,
            updatedAt: now,
          },
          tx,
        );

        await repo.appendOrderEvent(
          {
            maintenanceOrderId: lockedOrder.id,
            eventType: 'WORK_STARTED',
            fromStatus: lockedOrder.status,
            toStatus: 'IN_PROGRESS',
            machineStatusFrom,
            machineStatusTo,
            summary: input.notes ?? `Maintenance work started on ${lockedOrder.ticketNumber}`,
            actorUserId: actor.userId,
            occurredAt: now,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MAINTENANCE_WORK_STARTED',
            module: 'machines',
            entityType: 'machine_maintenance_order',
            entityId: lockedOrder.id,
            previousValues: { status: lockedOrder.status, blockingHoldActive: lockedOrder.blockingHoldActive },
            updatedValues: { status: 'IN_PROGRESS', blockingHoldActive: true },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        if (!lockedOrder.blockingHoldActive) {
          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'MAINTENANCE_HOLD_ACTIVATED',
              module: 'machines',
              entityType: 'machine_maintenance_order',
              entityId: lockedOrder.id,
              updatedValues: {
                machineId: lockedMachine.id,
                ticketNumber: lockedOrder.ticketNumber,
                reason: 'Preventive maintenance work started',
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
        }

        await syncProductionHoldAndDowntimeOnMaintenanceTx(tx, {
          machine: lockedMachine,
          maintenanceOrderId: lockedOrder.id,
          ticketNumber: lockedOrder.ticketNumber,
          reasonTitle: lockedOrder.title,
          category: lockedOrder.maintenanceType === 'CORRECTIVE' ? 'BREAKDOWN' : 'MAINTENANCE',
          actor,
          startedAt: downtimeStart,
          now,
        });
      });

      return this.getOrderById(orderId);
    },

    async completeOrder(
      orderId: string,
      rawInput: CompleteMaintenanceOrderInput,
      actor: MachineActorContext,
    ): Promise<MaintenanceOrderDetailRecord> {
      const input = parseInput(completeMaintenanceOrderBodySchema, rawInput ?? {});
      const now = nowFn();

      const txRes = await runTx(async (tx) => {
        const lockedOrder = await repo.lockOrderByIdForUpdate(orderId, tx);
        if (!lockedOrder) {
          throw ApiError.notFound('Maintenance order not found');
        }
        if (lockedOrder.status !== 'IN_PROGRESS') {
          throw ApiError.conflict(
            `Cannot complete maintenance work from status "${lockedOrder.status}"; order must be IN_PROGRESS`,
          );
        }

        const checklist: MaintenanceChecklistExecutionItem[] =
          input.checklistExecution !== undefined
            ? input.checklistExecution.map((item) => ({
                stepKey: item.stepKey,
                label: item.label,
                isRequired: item.isRequired,
                completed: item.completed,
                notes: item.notes ?? null,
              }))
            : lockedOrder.checklistExecutionJson;

        validateChecklistCompletion(checklist);

        const downtimeStartedAt = input.downtimeStartedAt
          ? new Date(input.downtimeStartedAt)
          : lockedOrder.downtimeStartedAt;
        const downtimeEndedAt = input.downtimeEndedAt
          ? new Date(input.downtimeEndedAt)
          : lockedOrder.downtimeEndedAt ?? now;
        const downtimeMinutes = computeDowntimeMinutes(
          downtimeStartedAt,
          downtimeEndedAt,
          input.downtimeMinutes,
        );

        // Technician work completion intentionally leaves blockingHoldActive=true and machine status locked!
        await repo.updateOrderRow(
          lockedOrder.id,
          {
            status: 'WORK_COMPLETED',
            diagnosisSummary: input.diagnosisSummary ?? lockedOrder.diagnosisSummary,
            workNotes: input.workNotes ?? lockedOrder.workNotes,
            checklistExecutionJson: checklist,
            downtimeStartedAt,
            downtimeEndedAt,
            downtimeMinutes,
            completedByUserId: actor.userId,
            completedAt: now,
            updatedAt: now,
          },
          tx,
        );

        await repo.appendOrderEvent(
          {
            maintenanceOrderId: lockedOrder.id,
            eventType: 'WORK_COMPLETED',
            fromStatus: 'IN_PROGRESS',
            toStatus: 'WORK_COMPLETED',
            summary: 'Technician marked work complete; awaiting verification/release',
            actorUserId: actor.userId,
            occurredAt: now,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MAINTENANCE_WORK_COMPLETED',
            module: 'machines',
            entityType: 'machine_maintenance_order',
            entityId: lockedOrder.id,
            previousValues: { status: 'IN_PROGRESS' },
            updatedValues: {
              status: 'WORK_COMPLETED',
              blockingHoldActive: lockedOrder.blockingHoldActive,
              downtimeMinutes,
              completedByUserId: actor.userId,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        const verifierIds = lockedOrder.requiresVerification
          ? await repo.findActiveUserIdsByPermission('machines.maintenance.verify', tx)
          : await repo.findActiveUserIdsByPermission('machines.maintenance.release', tx);

        return {
          orderId: lockedOrder.id,
          ticketNumber: lockedOrder.ticketNumber,
          requiresVerification: lockedOrder.requiresVerification,
          verifierIds: verifierIds.filter((id) => id !== actor.userId),
        };
      });

      await notifyBestEffort(txRes.verifierIds, {
        title: txRes.requiresVerification
          ? `Verification Requested: ${txRes.ticketNumber}`
          : `Release Requested: ${txRes.ticketNumber}`,
        message: `Maintenance order ${txRes.ticketNumber} work was completed and awaits ${
          txRes.requiresVerification ? 'independent verification' : 'return-to-service release'
        }.`,
        entityType: 'machine_maintenance_order',
        entityId: txRes.orderId,
      });

      return this.getOrderById(orderId);
    },

    async verifyOrder(
      orderId: string,
      rawInput: VerifyMaintenanceOrderInput,
      actor: MachineActorContext,
    ): Promise<MaintenanceOrderDetailRecord> {
      const input = parseInput(verifyMaintenanceOrderBodySchema, rawInput ?? {});
      const now = nowFn();

      const txRes = await runTx(async (tx) => {
        const lockedOrder = await repo.lockOrderByIdForUpdate(orderId, tx);
        if (!lockedOrder) {
          throw ApiError.notFound('Maintenance order not found');
        }
        if (lockedOrder.status !== 'WORK_COMPLETED') {
          throw ApiError.conflict(
            `Cannot verify maintenance order in status "${lockedOrder.status}"; work must be WORK_COMPLETED`,
          );
        }
        if (!lockedOrder.requiresVerification) {
          throw ApiError.conflict(
            'This preventive maintenance order does not require a verification step; proceed to release',
          );
        }
        // Strict segregation of duties: applies to all actors including SUPER_ADMIN.
        if (lockedOrder.completedByUserId === actor.userId) {
          throw ApiError.forbidden(
            'Segregation violation: the user who completed maintenance work cannot verify that same work',
          );
        }

        if (lockedOrder.maintenanceType === 'CORRECTIVE' && lockedOrder.severity === 'CRITICAL') {
          const docs = await repo.listDocumentsByOrderId(lockedOrder.id, tx);
          const independentVerificationDocs = docs.filter(
            (d) =>
              d.documentKind === 'VERIFICATION_EVIDENCE' &&
              d.uploadedByUserId !== null &&
              d.uploadedByUserId !== lockedOrder.completedByUserId,
          );
          if (
            !input.verificationNotes ||
            input.verificationNotes.trim().length < 5 ||
            independentVerificationDocs.length === 0
          ) {
            throw ApiError.badRequest(
              'CRITICAL corrective breakdowns require verificationNotes (>= 5 characters) and at least one VERIFICATION_EVIDENCE document in Document Vault not uploaded by the repair completer',
            );
          }
        }

        await repo.updateOrderRow(
          lockedOrder.id,
          {
            status: 'VERIFIED',
            verificationNotes: input.verificationNotes ?? null,
            verifiedByUserId: actor.userId,
            verifiedAt: now,
            updatedAt: now,
          },
          tx,
        );

        await repo.appendOrderEvent(
          {
            maintenanceOrderId: lockedOrder.id,
            eventType: 'ORDER_VERIFIED',
            fromStatus: 'WORK_COMPLETED',
            toStatus: 'VERIFIED',
            summary: input.verificationNotes ?? 'Independent verification completed',
            actorUserId: actor.userId,
            occurredAt: now,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MAINTENANCE_ORDER_VERIFIED',
            module: 'machines',
            entityType: 'machine_maintenance_order',
            entityId: lockedOrder.id,
            previousValues: { status: 'WORK_COMPLETED' },
            updatedValues: {
              status: 'VERIFIED',
              verifiedByUserId: actor.userId,
              verificationNotes: input.verificationNotes ?? null,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        const releaseUserIds = await repo.findActiveUserIdsByPermission(
          'machines.maintenance.release',
          tx,
        );

        return {
          orderId: lockedOrder.id,
          ticketNumber: lockedOrder.ticketNumber,
          releaseUserIds: releaseUserIds.filter((id) => id !== lockedOrder.completedByUserId),
        };
      });

      await notifyBestEffort(txRes.releaseUserIds, {
        title: `Ready for Release: ${txRes.ticketNumber}`,
        message: `Maintenance order ${txRes.ticketNumber} has been verified and is ready for return-to-service release.`,
        entityType: 'machine_maintenance_order',
        entityId: txRes.orderId,
      });

      return this.getOrderById(orderId);
    },

    /**
     * Authoritative return-to-service release endpoint.
     * Locks machine row FIRST, then locks all machine orders deterministically,
     * prevents self-release (including SUPER_ADMIN), clears ONLY this order's hold,
     * checks ALL remaining active blocking holds, and transitions to IDLE ONLY when 0 holds remain.
     */
    async releaseOrder(
      orderId: string,
      rawInput: ReleaseMaintenanceOrderInput,
      actor: MachineActorContext,
    ): Promise<MaintenanceOrderDetailRecord> {
      const input = parseInput(releaseMaintenanceOrderBodySchema, rawInput);
      const now = nowFn();

      const txOutcome = await runTx(async (tx) => {
        const orderHint = await repo.findOrderById(orderId, tx);
        if (!orderHint) {
          throw ApiError.notFound('Maintenance order not found');
        }

        // Canonical lock order: machine first, then all orders on machine in deterministic ID order.
        const lockedMachine = await machineRepo.lockByIdForUpdate(
          orderHint.machineId,
          tx,
          actor.organizationId ?? null,
        );
        if (!lockedMachine) {
          throw ApiError.notFound('Machine not found');
        }
        if (lockedMachine.status === 'RETIRED' || !lockedMachine.isActive) {
          throw ApiError.conflict(
            'RETIRED or inactive machines can never be released back into production',
          );
        }

        const lockedOrders = await repo.lockOrdersByMachineIdForUpdate(lockedMachine.id, tx);
        const targetOrder = lockedOrders.find((o) => o.id === orderId);
        if (!targetOrder) {
          throw ApiError.notFound('Maintenance order not found');
        }

        if (targetOrder.requiresVerification && targetOrder.status !== 'VERIFIED') {
          throw ApiError.conflict(
            `Maintenance order requires independent verification before release (current status: ${targetOrder.status})`,
          );
        }
        if (
          !targetOrder.requiresVerification &&
          targetOrder.status !== 'WORK_COMPLETED' &&
          targetOrder.status !== 'VERIFIED'
        ) {
          throw ApiError.conflict(
            `Maintenance work must be completed before release (current status: ${targetOrder.status})`,
          );
        }

        // Strict segregation of duties: applies to all actors including SUPER_ADMIN.
        if (targetOrder.completedByUserId === actor.userId) {
          throw ApiError.forbidden(
            'Segregation violation: the user who completed maintenance work cannot release that same machine',
          );
        }

        await repo.updateOrderRow(
          targetOrder.id,
          {
            blockingHoldActive: false,
            status: 'RELEASED',
            releasedByUserId: actor.userId,
            releasedAt: now,
            releaseNotes: input.releaseNotes,
            updatedAt: now,
          },
          tx,
        );

        const remainingBlockingHolds = lockedOrders.filter(
          (o) => o.id !== targetOrder.id && o.blockingHoldActive,
        ).length;

        let machineStatusFrom: MachineOperationalStatus | null = null;
        let machineStatusTo: MachineOperationalStatus | null = null;

        if (
          remainingBlockingHolds === 0 &&
          (lockedMachine.status === 'MAINTENANCE' || lockedMachine.status === 'BREAKDOWN')
        ) {
          machineStatusFrom = lockedMachine.status;
          machineStatusTo = 'IDLE';
          const reason = `Authorized return-to-service release (${targetOrder.ticketNumber}): ${input.releaseNotes}`;
          await machineRepo.updateMachineRow(
            lockedMachine.id,
            {
              status: 'IDLE',
              statusReason: reason,
              statusUpdatedAt: now,
              statusUpdatedBy: actor.userId,
              updatedBy: actor.userId,
              updatedAt: now,
            },
            tx,
          );
          await machineRepo.appendStatusHistory(
            {
              machineId: lockedMachine.id,
              fromStatus: lockedMachine.status,
              toStatus: 'IDLE',
              reason,
              changedBy: actor.userId,
              changedAt: now,
            },
            tx,
          );
          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'MACHINE_STATUS_CHANGED',
              module: 'machines',
              entityType: 'machine',
              entityId: lockedMachine.id,
              previousValues: { status: lockedMachine.status },
              updatedValues: {
                status: 'IDLE',
                reason,
                releasedOrderId: targetOrder.id,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );
        }

        await advancePlanIfOnClosedCycle(targetOrder, actor.userId, now, tx);

        await resolveLinkedDowntimeLogsOnReleaseTx(tx, {
          maintenanceOrderId: targetOrder.id,
          endedAt: targetOrder.downtimeEndedAt ?? now,
          releaseNotes: input.releaseNotes,
          actor,
          now,
        });

        await repo.appendOrderEvent(
          {
            maintenanceOrderId: targetOrder.id,
            eventType: 'HOLD_RELEASED',
            fromStatus: targetOrder.status,
            toStatus: 'RELEASED',
            machineStatusFrom,
            machineStatusTo,
            summary:
              remainingBlockingHolds > 0
                ? `Hold released for ${targetOrder.ticketNumber}; ${remainingBlockingHolds} blocking hold(s) still remain on machine`
                : input.releaseNotes,
            actorUserId: actor.userId,
            occurredAt: now,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MAINTENANCE_HOLD_RELEASED',
            module: 'machines',
            entityType: 'machine_maintenance_order',
            entityId: targetOrder.id,
            previousValues: { blockingHoldActive: true, status: targetOrder.status },
            updatedValues: {
              status: 'RELEASED',
              blockingHoldActive: false,
              remainingBlockingHolds,
              machineTransitionedToIdle: machineStatusTo === 'IDLE',
              releaseNotes: input.releaseNotes,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return {
          orderId: targetOrder.id,
          ticketNumber: targetOrder.ticketNumber,
          machineCode: lockedMachine.machineCode,
          remainingBlockingHolds,
          reporterUserId: targetOrder.reportedByUserId,
        };
      });

      if (txOutcome.reporterUserId) {
        await notifyBestEffort([txOutcome.reporterUserId], {
          title: `Maintenance Released: ${txOutcome.ticketNumber}`,
          message:
            txOutcome.remainingBlockingHolds > 0
              ? `Order ${txOutcome.ticketNumber} was released (${txOutcome.remainingBlockingHolds} blocking hold(s) still active on ${txOutcome.machineCode}).`
              : `Machine ${txOutcome.machineCode} passed return-to-service release (${txOutcome.ticketNumber}) and is now IDLE.`,
          entityType: 'machine_maintenance_order',
          entityId: txOutcome.orderId,
        });
      }

      return this.getOrderById(orderId);
    },

    /**
     * Explicit administrative ticket closure transitioning RELEASED -> CLOSED.
     * Enforces release completion first and zero active blocking hold on the order.
     */
    async closeOrder(
      orderId: string,
      rawInput: CloseMaintenanceOrderInput,
      actor: MachineActorContext,
    ): Promise<MaintenanceOrderDetailRecord> {
      const input = parseInput(closeMaintenanceOrderBodySchema, rawInput ?? {});
      const now = nowFn();

      await runTx(async (tx) => {
        const orderHint = await repo.findOrderById(orderId, tx);
        if (!orderHint) {
          throw ApiError.notFound('Maintenance order not found');
        }

        const lockedMachine = await machineRepo.lockByIdForUpdate(orderHint.machineId, tx);
        if (!lockedMachine) {
          throw ApiError.notFound('Machine not found');
        }

        const lockedOrder = await repo.lockOrderByIdForUpdate(orderId, tx);
        if (!lockedOrder) {
          throw ApiError.notFound('Maintenance order not found');
        }

        if (lockedOrder.status !== 'RELEASED') {
          throw ApiError.conflict(
            `Maintenance order must be in RELEASED status before closure (current status: ${lockedOrder.status})`,
          );
        }
        if (lockedOrder.blockingHoldActive) {
          throw ApiError.conflict('Cannot close maintenance order while blocking hold is active');
        }

        await repo.updateOrderRow(
          lockedOrder.id,
          {
            status: 'CLOSED',
            closedByUserId: actor.userId,
            closedAt: now,
            closureNotes: input.closureNotes ?? null,
            updatedAt: now,
          },
          tx,
        );

        await advancePlanIfOnClosedCycle(lockedOrder, actor.userId, now, tx);

        await repo.appendOrderEvent(
          {
            maintenanceOrderId: lockedOrder.id,
            eventType: 'ORDER_CLOSED',
            fromStatus: 'RELEASED',
            toStatus: 'CLOSED',
            summary: input.closureNotes ?? `Maintenance order ${lockedOrder.ticketNumber} formally closed`,
            actorUserId: actor.userId,
            occurredAt: now,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MAINTENANCE_ORDER_CLOSED',
            module: 'machines',
            entityType: 'machine_maintenance_order',
            entityId: lockedOrder.id,
            previousValues: { status: 'RELEASED' },
            updatedValues: {
              status: 'CLOSED',
              closedByUserId: actor.userId,
              closedAt: now.toISOString(),
              closureNotes: input.closureNotes ?? null,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      return this.getOrderById(orderId);
    },

    async cancelOrder(
      orderId: string,
      rawInput: CancelMaintenanceOrderInput,
      actor: MachineActorContext,
    ): Promise<MaintenanceOrderDetailRecord> {
      const input = parseInput(cancelMaintenanceOrderBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const hint = await repo.findOrderById(orderId, tx);
        if (!hint) {
          throw ApiError.notFound('Maintenance order not found');
        }

        // Canonical lock order: machine first, then all orders on machine.
        const lockedMachine = await machineRepo.lockByIdForUpdate(hint.machineId, tx);
        if (!lockedMachine) {
          throw ApiError.notFound('Machine not found');
        }

        const lockedOrders = await repo.lockOrdersByMachineIdForUpdate(lockedMachine.id, tx);
        const targetOrder = lockedOrders.find((o) => o.id === orderId);
        if (!targetOrder) {
          throw ApiError.notFound('Maintenance order not found');
        }

        if (!CANCELLABLE_MAINTENANCE_ORDER_STATUSES.has(targetOrder.status)) {
          throw ApiError.conflict(
            `Cannot cancel maintenance order in status "${targetOrder.status}"; completed or verified work must go through verification and release`,
          );
        }

        await repo.updateOrderRow(
          targetOrder.id,
          {
            status: 'CANCELLED',
            blockingHoldActive: false,
            cancelledByUserId: actor.userId,
            cancelledAt: now,
            cancellationReason: input.reason,
            updatedAt: now,
          },
          tx,
        );

        const remainingBlockingHolds = lockedOrders.filter(
          (o) => o.id !== targetOrder.id && o.blockingHoldActive,
        ).length;

        let machineStatusFrom: MachineOperationalStatus | null = null;
        let machineStatusTo: MachineOperationalStatus | null = null;

        if (
          targetOrder.blockingHoldActive &&
          remainingBlockingHolds === 0 &&
          (lockedMachine.status === 'BREAKDOWN' || lockedMachine.status === 'MAINTENANCE') &&
          lockedMachine.isActive
        ) {
          machineStatusFrom = lockedMachine.status;
          machineStatusTo = 'IDLE';
          const reason = `Cancelled maintenance order ${targetOrder.ticketNumber} (${input.reason})`;
          await machineRepo.updateMachineRow(
            lockedMachine.id,
            {
              status: 'IDLE',
              statusReason: reason,
              statusUpdatedAt: now,
              statusUpdatedBy: actor.userId,
              updatedBy: actor.userId,
              updatedAt: now,
            },
            tx,
          );
          await machineRepo.appendStatusHistory(
            {
              machineId: lockedMachine.id,
              fromStatus: lockedMachine.status,
              toStatus: 'IDLE',
              reason,
              changedBy: actor.userId,
              changedAt: now,
            },
            tx,
          );
        }

        await repo.appendOrderEvent(
          {
            maintenanceOrderId: targetOrder.id,
            eventType: 'ORDER_CANCELLED',
            fromStatus: targetOrder.status,
            toStatus: 'CANCELLED',
            machineStatusFrom,
            machineStatusTo,
            summary: input.reason,
            actorUserId: actor.userId,
            occurredAt: now,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MAINTENANCE_ORDER_CANCELLED',
            module: 'machines',
            entityType: 'machine_maintenance_order',
            entityId: targetOrder.id,
            previousValues: {
              status: targetOrder.status,
              blockingHoldActive: targetOrder.blockingHoldActive,
            },
            updatedValues: {
              status: 'CANCELLED',
              blockingHoldActive: false,
              cancellationReason: input.reason,
              remainingBlockingHolds,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      return this.getOrderById(orderId);
    },

    getUploadStorageProvider(): StorageProvider {
      return resolveDefaultStorage();
    },

    async verifyOrderCanAcceptDocumentUpload(
      orderId: string,
      documentKind: MaintenanceDocumentKind = 'REPAIR_REPORT',
      actor?: MachineActorContext,
    ): Promise<void> {
      const order = await repo.findOrderById(orderId);
      if (!order) {
        throw ApiError.notFound('Maintenance order not found');
      }
      if (actor) {
        const permSet = await resolveActorPermissionSet(actor);
        const assignedEmployeeUserId = order.assignedEmployeeId
          ? ((await repo.findEmployeeProfileById(order.assignedEmployeeId))?.userId ?? null)
          : null;
        authorizeDocumentUploadForOrder(order, documentKind, actor, permSet, assignedEmployeeUserId);
      } else if (
        order.status === 'RELEASED' ||
        order.status === 'CLOSED' ||
        order.status === 'CANCELLED'
      ) {
        throw ApiError.conflict(
          `Cannot upload documents to maintenance order in status ${order.status}`,
        );
      }
    },

    async registerUploadedDocument(
      orderId: string,
      options: { documentKind: MaintenanceDocumentKind; remarks?: string | null },
      uploaded: StreamedUploadResult,
      actor: MachineActorContext,
    ): Promise<MaintenanceDocumentRecord> {
      const storage = resolveStorageProvider(uploaded.storageProvider);

      try {
        const saved = await runTx(async (tx) => {
          const lockedOrder = await repo.lockOrderByIdForUpdate(orderId, tx);
          if (!lockedOrder) {
            throw ApiError.notFound('Maintenance order not found');
          }

          const permSet = await resolveActorPermissionSet(actor, tx);
          const assignedEmployeeUserId = lockedOrder.assignedEmployeeId
            ? ((await repo.findEmployeeProfileById(lockedOrder.assignedEmployeeId, tx))?.userId ??
              null)
            : null;
          authorizeDocumentUploadForOrder(
            lockedOrder,
            options.documentKind,
            actor,
            permSet,
            assignedEmployeeUserId,
          );

          const lockAcquired = await repo.tryAcquireObjectAdvisoryLock(uploaded.storageKey, tx);
          if (!lockAcquired) {
            throw ApiError.conflict('Document object lock could not be acquired; upload aborted');
          }

          const now = nowFn();
          const doc = await repo.createAndAttachDocument(
            {
              maintenanceOrderId: lockedOrder.id,
              documentKind: options.documentKind,
              remarks: options.remarks ?? null,
              uploadedByUserId: actor.userId,
              uploadedAt: now,
              originalFilename: uploaded.originalFilename,
              storageProvider: uploaded.storageProvider,
              storageKey: uploaded.storageKey,
              mimeType: uploaded.mimeType,
              fileSizeBytes: uploaded.fileSizeBytes,
              sha256Checksum: uploaded.sha256Checksum,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              action: 'MAINTENANCE_DOCUMENT_UPLOADED',
              module: 'machines',
              entityType: 'machine_maintenance_document',
              entityId: doc.documentId,
              updatedValues: {
                maintenanceOrderId: lockedOrder.id,
                documentKind: doc.documentKind,
                fileName: doc.fileName,
                sha256Checksum: doc.sha256Checksum,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return doc;
        });

        await storage.removePendingMarker(uploaded.storageKey).catch(() => {});
        return saved;
      } catch (err) {
        await storage.deleteObject(uploaded.storageKey).catch(() => {});
        await storage.removePendingMarker(uploaded.storageKey).catch(() => {});
        throw err;
      }
    },

    async listOrderDocuments(orderId: string): Promise<MaintenanceDocumentRecord[]> {
      const order = await repo.findOrderById(orderId);
      if (!order) {
        throw ApiError.notFound('Maintenance order not found');
      }
      return order.documents;
    },

    async prepareDocumentDownload(orderId: string, documentId: string) {
      const initialDoc = await repo.findDocumentWithStorage(orderId, documentId);
      if (!initialDoc || !initialDoc.isActive || initialDoc.deletedAt !== null) {
        throw ApiError.notFound('Maintenance document not found');
      }

      const storage = resolveStorageProvider(initialDoc.storageProvider);
      const outcome = await runTx(async (tx) => {
        const lockAcquired = await repo.tryAcquireObjectSharedAdvisoryLock(
          initialDoc.storageKey,
          tx,
        );
        if (!lockAcquired) {
          throw ApiError.conflict('Document object is temporarily locked; retry download');
        }
        const doc = await repo.findDocumentWithStorage(orderId, documentId, tx);
        if (!doc || !doc.isActive || doc.deletedAt !== null) {
          throw ApiError.notFound('Maintenance document not found');
        }
        const opened = await storage.openVerifiedObjectStream(
          doc.storageKey,
          doc.sha256Checksum,
          doc.fileSizeBytes,
        );
        return { doc, opened };
      });

      if (outcome.opened.status !== 'ok') {
        throw ApiError.notFound(
          'Maintenance document binary is unavailable or failed checksum verification',
        );
      }

      const { storageProvider: _sp, storageKey: _sk, deletedAt: _da, ...metadata } = outcome.doc;
      return {
        metadata,
        stream: outcome.opened.stream,
        contentDisposition: normalizeFilenameForHeader(metadata.fileName),
        closeHandle: outcome.opened.closeHandle,
      };
    },
  };
}

export const maintenanceService = createMaintenanceService();
export type MaintenanceService = ReturnType<typeof createMaintenanceService>;
