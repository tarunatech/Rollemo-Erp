import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import {
  getDb,
  schema,
  withTransaction,
  type DatabaseTransaction,
} from '../../database/index.js';
import type { FrozenWoSkillSnapshotItem } from '../../database/schema/production.schema.js';
import type { FrozenRoutingOperationSnapshotItem } from '../../database/schema/routing.schema.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { documentSequenceService } from '../document-sequences/documentSequence.service.js';
import {
  buildSafeContentDisposition,
  documentRepository,
  getDefaultLocalStorageProvider,
} from '../documents/index.js';
import type { StreamedUploadResult } from '../documents/uploadStream.service.js';
import {
  allocateQualityDocumentNumber,
  notifyQualityApprovers,
  syncWorkOrderCompletionIfAccounted,
} from '../quality/quality.helpers.js';
import { qualityRepository } from '../quality/quality.repository.js';
import { qualityProductionBridgeService } from '../quality/qualityProductionBridge.service.js';
import type { QcCheckpointType, WorkOrderPhasePlanInput } from '../quality/quality.types.js';
import {
  formatQty3,
  getOrganizationTodayIsoDate,
  roundQty3,
} from '../quality/qualityToleranceEngine.js';
import { routingRepository } from '../routing/routing.repository.js';
import { productionRepository } from './production.repository.js';
import {
  ensureProductionDocumentSequences,
  syncModule11FromQualityTx,
} from './productionSync.js';
import type {
  AssignOperationResourcesInput,
  CreateWorkOrderInput,
  LogProductionEntryInput,
  ProductionActorContext,
  SubmitOperationQcInput,
  UpdateWorkOrderInput,
  WorkOrderListFilters,
} from './production.types.js';

const {
  bomHeaders,
  bomRevisions,
  documents,
  employeeProfiles,
  machines,
  machineStatusHistory,
  parts,
  productionWorkOrders,
  qcPhaseHandovers,
  qcProductionPhases,
  qcProductionStageLogs,
  qcProductionWorkOrders,
  qualityInspections,
  routingHeaders,
  routingProductionSnapshots,
  routingRevisions,
  salesOrderHeaders,
  salesOrderItems,
  skillProficiencyLevels,
  workOrderDocuments,
  workOrderOperations,
  workOrderProductionEntries,
  workOrderStatusHistory,
} = schema;

function toFixedOrNull(val: string | number | null | undefined, scale: number): string | null {
  if (val === null || val === undefined) return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  return num.toFixed(scale);
}

async function resolveAndValidateMachineForOperation(
  tx: DatabaseTransaction,
  params: {
    organizationId: string;
    machineId: string;
    operationId?: string | null;
    operationCode: string;
    machineCategoryId: string | null;
    eligibleMachineIds: string[];
    requireAvailableToRun?: boolean;
  },
) {
  const [mRow] = await tx
    .select()
    .from(machines)
    .where(eq(machines.id, params.machineId))
    .for('update')
    .limit(1);
  if (!mRow) {
    throw ApiError.notFound('Allocated machine not found');
  }
  if (mRow.organizationId && mRow.organizationId !== params.organizationId) {
    throw ApiError.notFound('Allocated machine not found');
  }

  if (
    params.eligibleMachineIds.length > 0 &&
    !params.eligibleMachineIds.includes(params.machineId)
  ) {
    throw ApiError.conflict(
      `Machine ${mRow.machineCode} is not in frozen eligible machines for operation ${params.operationCode}`,
    );
  }

  if (params.machineCategoryId && mRow.categoryId !== params.machineCategoryId) {
    throw ApiError.conflict(
      `Machine ${mRow.machineCode} does not match required machine category for operation ${params.operationCode}`,
    );
  }

  if (!mRow.isActive || mRow.status === 'RETIRED') {
    throw ApiError.conflict(`Machine ${mRow.machineCode} is inactive or RETIRED`);
  }

  if (mRow.status === 'BREAKDOWN' || mRow.status === 'MAINTENANCE') {
    throw ApiError.conflict(
      `Machine ${mRow.machineCode} is currently unavailable in ${mRow.status} status`,
    );
  }

  const machAvail = await qualityRepository.findMachineAvailability(params.machineId, tx);
  if (machAvail.blockingMaintenanceTicket) {
    throw ApiError.conflict(
      `Machine ${machAvail.machineCode} is locked under blocking maintenance hold (${machAvail.blockingMaintenanceTicket})`,
    );
  }

  if (params.requireAvailableToRun) {
    const competingOps = await tx
      .select({
        id: workOrderOperations.id,
        operationCode: workOrderOperations.operationCode,
        workOrderNumber: productionWorkOrders.workOrderNumber,
      })
      .from(workOrderOperations)
      .innerJoin(
        productionWorkOrders,
        eq(productionWorkOrders.id, workOrderOperations.workOrderId),
      )
      .where(
        and(
          eq(workOrderOperations.assignedMachineId, params.machineId),
          eq(workOrderOperations.status, 'IN_PROGRESS'),
          ...(params.operationId ? [ne(workOrderOperations.id, params.operationId)] : []),
        ),
      )
      .limit(1);

    if (competingOps.length > 0) {
      throw ApiError.conflict(
        `Machine ${mRow.machineCode} is currently running competing operation ${competingOps[0].workOrderNumber} (${competingOps[0].operationCode})`,
      );
    }
    if (mRow.status === 'RUNNING') {
      const sameOpAlreadyRunning = params.operationId
        ? await tx
            .select({ id: workOrderOperations.id })
            .from(workOrderOperations)
            .where(
              and(
                eq(workOrderOperations.id, params.operationId),
                eq(workOrderOperations.assignedMachineId, params.machineId),
                eq(workOrderOperations.status, 'IN_PROGRESS'),
              ),
            )
            .limit(1)
        : [];
      if (sameOpAlreadyRunning.length === 0) {
        throw ApiError.conflict(
          `Machine ${mRow.machineCode} is already RUNNING another job and is unavailable`,
        );
      }
    }
  }

  return machAvail;
}

async function syncMachineRunningOnOperationStartTx(
  tx: DatabaseTransaction,
  params: {
    machineId: string | null | undefined;
    reason: string;
    actor: ProductionActorContext;
    now: Date;
  },
): Promise<void> {
  if (!params.machineId) return;
  const [mRow] = await tx
    .select()
    .from(machines)
    .where(eq(machines.id, params.machineId))
    .for('update')
    .limit(1);
  if (!mRow || mRow.status !== 'IDLE') return;

  await tx
    .update(machines)
    .set({
      status: 'RUNNING',
      statusReason: params.reason,
      statusUpdatedAt: params.now,
      statusUpdatedBy: params.actor.userId,
      updatedBy: params.actor.userId,
      updatedAt: params.now,
    })
    .where(eq(machines.id, mRow.id));

  await tx.insert(machineStatusHistory).values({
    machineId: mRow.id,
    fromStatus: 'IDLE',
    toStatus: 'RUNNING',
    reason: params.reason,
    changedBy: params.actor.userId,
    changedAt: params.now,
  });

  await auditLogService.record(
    {
      actorUserId: params.actor.userId,
      action: 'MACHINE_STATUS_CHANGED',
      module: 'machines',
      entityType: 'machine',
      entityId: mRow.id,
      previousValues: { status: 'IDLE' },
      updatedValues: { status: 'RUNNING', reason: params.reason },
      metadata: { source: 'MODULE_11_OPERATION_EXECUTION' },
      ipAddress: params.actor.ipAddress ?? null,
      userAgent: params.actor.userAgent ?? null,
    },
    tx,
  );
}

async function releaseMachineIdleIfNoActiveOpsTx(
  tx: DatabaseTransaction,
  params: {
    machineId: string | null | undefined;
    reason: string;
    actor: ProductionActorContext;
    now: Date;
  },
): Promise<void> {
  if (!params.machineId) return;
  const [mRow] = await tx
    .select()
    .from(machines)
    .where(eq(machines.id, params.machineId))
    .for('update')
    .limit(1);
  if (!mRow || mRow.status !== 'RUNNING') return;

  const remainingRunning = await tx
    .select({ id: workOrderOperations.id })
    .from(workOrderOperations)
    .where(
      and(
        eq(workOrderOperations.assignedMachineId, mRow.id),
        eq(workOrderOperations.status, 'IN_PROGRESS'),
      ),
    )
    .limit(1);
  if (remainingRunning.length > 0) return;

  await tx
    .update(machines)
    .set({
      status: 'IDLE',
      statusReason: params.reason,
      statusUpdatedAt: params.now,
      statusUpdatedBy: params.actor.userId,
      updatedBy: params.actor.userId,
      updatedAt: params.now,
    })
    .where(eq(machines.id, mRow.id));

  await tx.insert(machineStatusHistory).values({
    machineId: mRow.id,
    fromStatus: 'RUNNING',
    toStatus: 'IDLE',
    reason: params.reason,
    changedBy: params.actor.userId,
    changedAt: params.now,
  });

  await auditLogService.record(
    {
      actorUserId: params.actor.userId,
      action: 'MACHINE_STATUS_CHANGED',
      module: 'machines',
      entityType: 'machine',
      entityId: mRow.id,
      previousValues: { status: 'RUNNING' },
      updatedValues: { status: 'IDLE', reason: params.reason },
      metadata: { source: 'MODULE_11_OPERATION_EXECUTION' },
      ipAddress: params.actor.ipAddress ?? null,
      userAgent: params.actor.userAgent ?? null,
    },
    tx,
  );
}

async function resolveActiveSkillRanksMap(
  skillList: Array<{ minimumLevelId: string | null }>,
  tx: DatabaseTransaction,
): Promise<Map<string, number>> {
  const levelIds = [...new Set(skillList.map((s) => s.minimumLevelId).filter((x): x is string => Boolean(x)))];
  if (levelIds.length === 0) return new Map();
  const rows = await tx
    .select({ id: skillProficiencyLevels.id, levelRank: skillProficiencyLevels.levelRank })
    .from(skillProficiencyLevels)
    .where(inArray(skillProficiencyLevels.id, levelIds));
  return new Map(rows.map((r) => [r.id, r.levelRank]));
}

export async function createAuthoritativeWorkOrderTx(
  tx: DatabaseTransaction,
  org: { id: string; name: string; timezone: string },
  actor: ProductionActorContext,
  input: CreateWorkOrderInput,
) {
  const todayIso = getOrganizationTodayIsoDate(org.timezone);
  const now = new Date();

  let salesOrderHeader: typeof salesOrderHeaders.$inferSelect | null = null;
  let salesOrderItem: typeof salesOrderItems.$inferSelect | null = null;

  if (input.salesOrderId) {
    const [so] = await tx
      .select()
      .from(salesOrderHeaders)
      .where(
        and(
          eq(salesOrderHeaders.id, input.salesOrderId),
          eq(salesOrderHeaders.organizationId, org.id),
        ),
      )
      .limit(1);
    if (!so) throw ApiError.notFound('Sales Order not found');
    if (!['CONFIRMED', 'PARTIALLY_COMPLETED'].includes(so.status)) {
      throw ApiError.conflict(
        `Sales Order ${so.salesOrderNumber} must be CONFIRMED or PARTIALLY_COMPLETED to instantiate a Work Order (current: ${so.status})`,
      );
    }
    salesOrderHeader = so;

    if (input.salesOrderItemId) {
      const [soItem] = await tx
        .select()
        .from(salesOrderItems)
        .where(
          and(
            eq(salesOrderItems.id, input.salesOrderItemId),
            eq(salesOrderItems.salesOrderId, so.id),
          ),
        )
        .limit(1);
      if (!soItem) {
        throw ApiError.badRequest(
          `Sales Order item ${input.salesOrderItemId} does not belong to Sales Order ${so.salesOrderNumber}`,
        );
      }
      salesOrderItem = soItem;
    }
  }

  const [part] = await tx
    .select()
    .from(parts)
    .where(eq(parts.id, input.partId))
    .limit(1);
  if (!part) throw ApiError.notFound('Part master record not found');
  if (!part.isActive) {
    throw ApiError.conflict(`Part ${part.partNumber} is inactive`);
  }

  // Resolve Routing Header & Approved/Active Revision
  let targetRoutingId = input.routingId ?? null;
  if (!targetRoutingId && input.routingRevisionId) {
    const [revLookup] = await tx
      .select({ routingId: routingRevisions.routingId })
      .from(routingRevisions)
      .where(
        and(
          eq(routingRevisions.id, input.routingRevisionId),
          eq(routingRevisions.organizationId, org.id),
        ),
      )
      .limit(1);
    if (!revLookup) throw ApiError.notFound('Target routing revision not found');
    targetRoutingId = revLookup.routingId;
  }

  if (!targetRoutingId) {
    const [defaultRouting] = await tx
      .select()
      .from(routingHeaders)
      .where(
        and(
          eq(routingHeaders.organizationId, org.id),
          eq(routingHeaders.partId, part.id),
          eq(routingHeaders.isActive, true),
        ),
      )
      .orderBy(desc(routingHeaders.updatedAt))
      .limit(1);
    if (!defaultRouting) {
      throw ApiError.conflict(
        `No active Manufacturing Routing found for Part ${part.partNumber}. Approve and activate a routing first.`,
      );
    }
    targetRoutingId = defaultRouting.id;
  }

  const header = await routingRepository.findRoutingHeaderById(org.id, targetRoutingId, false, tx);
  if (!header) throw ApiError.notFound('Manufacturing routing not found');
  if (!header.isActive) {
    throw ApiError.conflict(`Routing ${header.routingCode} is inactive`);
  }
  if (header.partId !== part.id) {
    throw ApiError.badRequest(
      `Routing ${header.routingCode} belongs to a different part than ${part.partNumber}`,
    );
  }

  let targetRevisionId = input.routingRevisionId ?? header.activeRevisionId ?? null;
  if (!targetRevisionId) {
    const [approvedRev] = await tx
      .select({ id: routingRevisions.id })
      .from(routingRevisions)
      .where(
        and(
          eq(routingRevisions.organizationId, org.id),
          eq(routingRevisions.routingId, header.id),
          inArray(routingRevisions.status, ['ACTIVE', 'APPROVED']),
        ),
      )
      .orderBy(desc(routingRevisions.revisionNumber))
      .limit(1);
    targetRevisionId = approvedRev?.id ?? null;
  }

  if (!targetRevisionId) {
    throw ApiError.conflict(
      `Routing ${header.routingCode} has no APPROVED or ACTIVE revision`,
    );
  }

  const rev = await routingRepository.findRoutingRevisionById(
    org.id,
    header.id,
    targetRevisionId,
    false,
    tx,
  );
  if (!rev) throw ApiError.notFound('Target routing revision not found');
  if (!['APPROVED', 'ACTIVE'].includes(rev.status)) {
    throw ApiError.conflict(
      `Production can only use APPROVED or ACTIVE routing revisions (current: ${rev.status})`,
    );
  }
  if (rev.effectiveFrom && todayIso < rev.effectiveFrom) {
    throw ApiError.conflict(
      `Routing revision ${rev.revisionNumber} is not effective until ${rev.effectiveFrom}`,
    );
  }
  if (rev.effectiveTo && todayIso > rev.effectiveTo) {
    throw ApiError.conflict(
      `Routing revision ${rev.revisionNumber} expired on ${rev.effectiveTo}`,
    );
  }

  // Validate BOM revision if present or default
  let resolvedBomRevId = input.bomRevisionId ?? rev.bomRevisionId ?? null;
  if (!resolvedBomRevId) {
    const [activeBom] = await tx
      .select({ activeRevisionId: bomHeaders.activeRevisionId })
      .from(bomHeaders)
      .where(
        and(
          eq(bomHeaders.parentPartId, part.id),
          eq(bomHeaders.isActive, true),
        ),
      )
      .limit(1);
    resolvedBomRevId = activeBom?.activeRevisionId ?? null;
  }

  if (resolvedBomRevId) {
    const [bomRevRow] = await tx
      .select({
        id: bomRevisions.id,
        status: bomRevisions.status,
        parentPartId: bomHeaders.parentPartId,
      })
      .from(bomRevisions)
      .innerJoin(bomHeaders, eq(bomRevisions.bomId, bomHeaders.id))
      .where(eq(bomRevisions.id, resolvedBomRevId))
      .limit(1);
    if (!bomRevRow) throw ApiError.notFound('Referenced BOM revision not found');
    if (bomRevRow.parentPartId !== part.id) {
      throw ApiError.badRequest('BOM revision belongs to a different part');
    }
    if (bomRevRow.status !== 'ACTIVE') {
      throw ApiError.conflict(
        `Production can only use an ACTIVE BOM revision (current: ${bomRevRow.status})`,
      );
    }
  }

  const routingDetail = await routingRepository.findRoutingDetail(org.id, header.id, rev.id, tx);
  if (!routingDetail) throw ApiError.notFound('Routing detail not found');

  const activeOps = routingDetail.operations.filter((o) => o.isActive);
  if (activeOps.length === 0) {
    throw ApiError.conflict(
      `Cannot create production work order from routing ${header.routingCode} Rev ${rev.revisionNumber} with zero active operations`,
    );
  }

  const activeOpIdSet = new Set(activeOps.map((o) => o.id));
  if (input.machineAssignments) {
    for (const k of Object.keys(input.machineAssignments)) {
      if (!activeOpIdSet.has(k)) {
        throw ApiError.badRequest(
          `machineAssignments key ${k} does not match an active operation in revision ${rev.revisionNumber}`,
        );
      }
    }
  }
  if (input.employeeAssignments) {
    for (const k of Object.keys(input.employeeAssignments)) {
      if (!activeOpIdSet.has(k)) {
        throw ApiError.badRequest(
          `employeeAssignments key ${k} does not match an active operation in revision ${rev.revisionNumber}`,
        );
      }
    }
  }

  const releaseImmediately = Boolean(input.releaseImmediately);
  await ensureProductionDocumentSequences(tx);
  const { documentNumber: workOrderNumber } = await documentSequenceService.allocateNextNumber(
    'WORK_ORDER',
    { tx },
  );

  const initialStatus = releaseImmediately ? 'RELEASED' : 'DRAFT';
  const [prodWo] = await tx
    .insert(productionWorkOrders)
    .values({
      organizationId: org.id,
      workOrderNumber,
      sourceType: input.sourceType,
      salesOrderId: salesOrderHeader?.id ?? null,
      salesOrderItemId: salesOrderItem?.id ?? null,
      partId: part.id,
      bomRevisionId: resolvedBomRevId,
      routingId: header.id,
      routingRevisionId: rev.id,
      routingCodeSnapshot: header.routingCode,
      routingRevisionNumberSnapshot: rev.revisionNumber,
      partNumberSnapshot: part.partNumber,
      partNameSnapshot: part.partDescription,
      salesOrderNumberSnapshot: salesOrderHeader?.salesOrderNumber ?? null,
      customerNameSnapshot: salesOrderHeader?.customerNameSnapshot ?? null,
      uom: part.uom,
      plannedQty: formatQty3(input.plannedQty),
      releasedQty: releaseImmediately ? formatQty3(input.plannedQty) : '0.000',
      priority: input.priority ?? 'NORMAL',
      status: initialStatus,
      lotNumber: input.lotNumber ?? null,
      plannedStartDate: input.plannedStartDate ?? null,
      plannedDueDate: input.plannedDueDate ?? null,
      releasedAt: releaseImmediately ? now : null,
      notes:
        input.notes ??
        `Authoritative Work Order from Routing ${header.routingCode} Rev ${rev.revisionNumber}`,
      createdBy: actor.userId,
      updatedBy: actor.userId,
    })
    .returning();

  const hasSubTenSeq = activeOps.some((o) => o.operationSequence < 10);
  const snapshotOps: FrozenRoutingOperationSnapshotItem[] = [];
  const phasesInput: WorkOrderPhasePlanInput[] = [];
  const createdWoOps: Array<typeof workOrderOperations.$inferSelect> = [];

  for (let i = 0; i < activeOps.length; i += 1) {
    const op = activeOps[i];
    const phaseNumber = hasSubTenSeq ? (i + 1) * 10 : op.operationSequence;
    const eligibleIds = op.eligibleMachines.map((m) => m.machineId);

    const explicitMachineId = input.machineAssignments?.[op.id];
    let chosenMachineId: string | null = null;
    if (explicitMachineId) {
      await resolveAndValidateMachineForOperation(tx, {
        organizationId: org.id,
        machineId: explicitMachineId,
        operationCode: op.operationCode,
        machineCategoryId: op.machineCategoryId,
        eligibleMachineIds: eligibleIds,
      });
      chosenMachineId = explicitMachineId;
    } else {
      const preferred = op.eligibleMachines.find((m) => m.isPreferred);
      const defaultMachineId = preferred?.machineId ?? op.eligibleMachines[0]?.machineId ?? null;
      if (defaultMachineId) {
        await resolveAndValidateMachineForOperation(tx, {
          organizationId: org.id,
          machineId: defaultMachineId,
          operationCode: op.operationCode,
          machineCategoryId: op.machineCategoryId,
          eligibleMachineIds: eligibleIds,
        });
        chosenMachineId = defaultMachineId;
      }
    }

    const levelRankMap = await resolveActiveSkillRanksMap(op.requiredSkills, tx);
    const frozenSkills: FrozenWoSkillSnapshotItem[] = op.requiredSkills.map((s) => ({
      skillId: s.skillId,
      skillCode: s.skillCode,
      skillName: s.skillName,
      minimumLevelId: s.minimumLevelId,
      minimumLevelRank: s.minimumLevelId ? (levelRankMap.get(s.minimumLevelId) ?? null) : null,
      isMandatory: s.isMandatory,
    }));

    const assignedEmployeeId = input.employeeAssignments?.[op.id] ?? null;
    if (assignedEmployeeId) {
      const emp = await qualityRepository.findOperationalEmployeeForAssignment(assignedEmployeeId, tx);
      if (!emp) throw ApiError.notFound('Assigned employee not found');
      if (!emp.isActive || emp.employmentStatus !== 'ACTIVE') {
        throw ApiError.conflict(`Employee ${emp.employeeCode} is inactive or ineligible`);
      }
      await productionRepository.verifyEmployeeOperationSkills(
        org.id,
        emp.id,
        frozenSkills,
        todayIso,
        tx,
      );
    }

    const isFirstReady = releaseImmediately && i === 0;
    const [createdOp] = await tx
      .insert(workOrderOperations)
      .values({
        organizationId: org.id,
        workOrderId: prodWo.id,
        routingOperationId: op.id,
        operationSequence: op.operationSequence,
        phaseNumber,
        operationCode: op.operationCode,
        operationName: op.operationName,
        workInstructions: op.workInstructions,
        machineCategoryId: op.machineCategoryId,
        assignedMachineId: chosenMachineId,
        assignedEmployeeId,
        setupTimeSnapshot: toFixedOrNull(op.setupTime, 2),
        cycleTimeSnapshot: toFixedOrNull(op.cycleTime, 4),
        timeUnitSnapshot: op.timeUnit,
        expectedOutputBasisSnapshot: op.expectedOutputBasis,
        expectedOutputQtySnapshot: toFixedOrNull(op.expectedOutputQty, 3),
        inputOutputRatioSnapshot: toFixedOrNull(op.inputOutputRatio, 4),
        eligibleMachineIdsSnapshotJson: eligibleIds,
        requiredSkillsSnapshotJson: frozenSkills,
        checkpointType: op.checkpointType,
        qualityGateId: op.qualityGateId,
        inspectionPlanId: op.inspectionPlanId,
        isQcRequired: true,
        isFinalOperation: i === activeOps.length - 1,
        status: isFirstReady ? 'READY' : 'LOCKED',
        eligibleInputQty: isFirstReady ? formatQty3(input.plannedQty) : '0.000',
      })
      .returning();

    createdWoOps.push(createdOp);

    phasesInput.push({
      phaseNumber,
      phaseCode: op.operationCode,
      phaseName: op.operationName,
      machineId: chosenMachineId,
      qualityGateId: op.qualityGateId,
      checkpointType: op.checkpointType as QcCheckpointType,
      isQcRequired: true,
      isFinalPhase: i === activeOps.length - 1,
      authoritativeRoutingOperationId: op.id,
      authoritativeWoOperationId: createdOp.id,
      stages: [
        {
          stageOrder: 1,
          stageCode: `${op.operationCode}-STG1`,
          stageName: op.operationName,
          isFinalStage: true,
          machineId: chosenMachineId,
        },
      ],
    });

    snapshotOps.push({
      routingOperationId: op.id,
      operationSequence: op.operationSequence,
      operationCode: op.operationCode,
      operationName: op.operationName,
      workInstructions: op.workInstructions,
      machineCategoryId: op.machineCategoryId,
      machineCategoryCode: op.machineCategoryCode,
      machineCategoryName: op.machineCategoryName,
      eligibleMachineIds: eligibleIds,
      eligibleMachineCodes: op.eligibleMachines.map((m) => m.machineCode),
      setupTime: op.setupTime,
      cycleTime: op.cycleTime,
      timeUnit: op.timeUnit,
      expectedOutputBasis: op.expectedOutputBasis,
      expectedOutputQty: op.expectedOutputQty,
      inputOutputRatio: op.inputOutputRatio,
      dependsOnOperationSequence: op.dependsOnOperationSequence,
      isQcRequired: true,
      checkpointType: op.checkpointType,
      qualityGateId: op.qualityGateId,
      inspectionPlanId: op.inspectionPlanId,
      requiredSkills: op.requiredSkills.map((s) => ({
        skillId: s.skillId,
        skillCode: s.skillCode,
        skillName: s.skillName,
        minimumLevelId: s.minimumLevelId,
        isMandatory: s.isMandatory,
      })),
      documentIds: op.documents.map((d) => d.documentId),
      operationNotes: op.operationNotes,
    });
  }

  const createdBridge = await qualityProductionBridgeService.createWorkOrder(
    {
      userId: actor.userId,
      organizationId: org.id,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
      authenticatedUser: actor.authenticatedUser,
    },
    {
      sourceType: 'MANUFACTURING',
      salesOrderId: salesOrderHeader?.id ?? null,
      partId: part.id,
      partNumberSnapshot: part.partNumber,
      partDescriptionSnapshot: part.partDescription,
      lotNumber: input.lotNumber ?? null,
      uom: part.uom,
      plannedQty: input.plannedQty,
      workOrderNumberOverride: prodWo.workOrderNumber,
      initialStatus: releaseImmediately ? 'IN_PROGRESS' : 'PLANNED',
      releaseFirstPhase: releaseImmediately,
      authoritativeWorkOrderId: prodWo.id,
      authoritativeRoutingId: header.id,
      notes: prodWo.notes,
      phases: phasesInput,
    },
    tx,
  );

  for (let i = 0; i < createdWoOps.length; i += 1) {
    const qcPhase = createdBridge.phases[i];
    if (qcPhase) {
      await tx
        .update(workOrderOperations)
        .set({ qcPhaseId: qcPhase.id, updatedAt: now })
        .where(eq(workOrderOperations.id, createdWoOps[i].id));
    }
  }

  const [snapRow] = await tx
    .insert(routingProductionSnapshots)
    .values({
      organizationId: org.id,
      workOrderId: createdBridge.workOrder.id,
      routingId: header.id,
      routingRevisionId: rev.id,
      partId: part.id,
      bomRevisionId: resolvedBomRevId,
      routingCodeSnapshot: header.routingCode,
      routingNameSnapshot: header.routingName,
      revisionNumberSnapshot: rev.revisionNumber,
      frozenOperationsJson: snapshotOps,
      capturedByUserId: actor.userId,
    })
    .returning();

  const [linkedProdWo] = await tx
    .update(productionWorkOrders)
    .set({
      qcWorkOrderId: createdBridge.workOrder.id,
      routingSnapshotId: snapRow.id,
      updatedAt: now,
    })
    .where(eq(productionWorkOrders.id, prodWo.id))
    .returning();

  await tx.insert(workOrderStatusHistory).values({
    organizationId: org.id,
    workOrderId: prodWo.id,
    operationId: null,
    eventType: releaseImmediately ? 'WORK_ORDER_CREATED_AND_RELEASED' : 'WORK_ORDER_CREATED',
    fromStatus: null,
    toStatus: initialStatus,
    reason: `Created from Routing ${header.routingCode} Rev ${rev.revisionNumber}`,
    metadataJson: {
      routingId: header.id,
      routingRevisionId: rev.id,
      salesOrderId: salesOrderHeader?.id ?? null,
      plannedQty: input.plannedQty,
      operationCount: createdWoOps.length,
    },
    changedByUserId: actor.userId,
    changedAt: now,
  });

  await auditLogService.record(
    {
      actorUserId: actor.userId,
      action: 'PRODUCTION_WORK_ORDER_CREATED',
      module: 'production',
      entityType: 'production_work_order',
      entityId: prodWo.id,
      updatedValues: {
        workOrderNumber: prodWo.workOrderNumber,
        sourceType: prodWo.sourceType,
        partNumber: prodWo.partNumberSnapshot,
        routingCode: prodWo.routingCodeSnapshot,
        routingRevisionNumber: prodWo.routingRevisionNumberSnapshot,
        plannedQty: prodWo.plannedQty,
        status: prodWo.status,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    },
    tx,
  );

  return {
    authoritativeWorkOrder: linkedProdWo,
    qcWorkOrder: createdBridge.workOrder,
    qcPhases: createdBridge.phases,
    routingSnapshot: snapRow,
  };
}

export function createProductionService() {
  return {
    async getLookups(actor: ProductionActorContext) {
      const org = await productionRepository.resolveOrganizationScope(actor.organizationId);
      return productionRepository.getLookups(org.id);
    },

    async listWorkOrders(actor: ProductionActorContext, filters: WorkOrderListFilters) {
      const org = await productionRepository.resolveOrganizationScope(actor.organizationId);
      return productionRepository.listWorkOrders(org.id, filters);
    },

    async getWorkOrderDetail(actor: ProductionActorContext, workOrderId: string) {
      const org = await productionRepository.resolveOrganizationScope(actor.organizationId);
      const detail = await productionRepository.getWorkOrderDetail(org.id, workOrderId);
      if (!detail) throw ApiError.notFound('Production Work Order not found');
      return detail;
    },

    async createWorkOrder(actor: ProductionActorContext, input: CreateWorkOrderInput) {
      return withTransaction(async (tx) => {
        const org = await productionRepository.resolveOrganizationScope(actor.organizationId, tx);
        const created = await createAuthoritativeWorkOrderTx(tx, org, actor, input);
        return productionRepository.getWorkOrderDetail(org.id, created.authoritativeWorkOrder.id, tx);
      });
    },

    async updateWorkOrder(
      actor: ProductionActorContext,
      workOrderId: string,
      input: UpdateWorkOrderInput,
    ) {
      return withTransaction(async (tx) => {
        const org = await productionRepository.resolveOrganizationScope(actor.organizationId, tx);
        const wo = await productionRepository.findWorkOrderById(org.id, workOrderId, true, tx);
        if (!wo) throw ApiError.notFound('Production Work Order not found');
        if (['COMPLETED', 'CANCELLED'].includes(wo.status)) {
          throw ApiError.conflict(`Cannot edit work order in terminal status ${wo.status}`);
        }
        if (input.plannedQty !== undefined && wo.status !== 'DRAFT') {
          throw ApiError.conflict('plannedQty can only be edited while Work Order is in DRAFT');
        }

        const now = new Date();
        const [updated] = await tx
          .update(productionWorkOrders)
          .set({
            priority: input.priority ?? wo.priority,
            lotNumber: input.lotNumber === undefined ? wo.lotNumber : input.lotNumber,
            plannedStartDate:
              input.plannedStartDate === undefined ? wo.plannedStartDate : input.plannedStartDate,
            plannedDueDate:
              input.plannedDueDate === undefined ? wo.plannedDueDate : input.plannedDueDate,
            notes: input.notes === undefined ? wo.notes : input.notes,
            plannedQty:
              input.plannedQty !== undefined ? formatQty3(input.plannedQty) : wo.plannedQty,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(productionWorkOrders.id, wo.id))
          .returning();

        if (input.plannedQty !== undefined && wo.qcWorkOrderId) {
          await tx
            .update(qcProductionWorkOrders)
            .set({
              plannedQty: formatQty3(input.plannedQty),
              lotNumber: updated.lotNumber,
              updatedBy: actor.userId,
              updatedAt: now,
            })
            .where(eq(qcProductionWorkOrders.id, wo.qcWorkOrderId));
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PRODUCTION_WORK_ORDER_UPDATED',
            module: 'production',
            entityType: 'production_work_order',
            entityId: wo.id,
            previousValues: {
              priority: wo.priority,
              plannedQty: wo.plannedQty,
              plannedDueDate: wo.plannedDueDate,
            },
            updatedValues: {
              priority: updated.priority,
              plannedQty: updated.plannedQty,
              plannedDueDate: updated.plannedDueDate,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return productionRepository.getWorkOrderDetail(org.id, wo.id, tx);
      });
    },

    async releaseWorkOrder(actor: ProductionActorContext, workOrderId: string) {
      return withTransaction(async (tx) => {
        const org = await productionRepository.resolveOrganizationScope(actor.organizationId, tx);
        const todayIso = getOrganizationTodayIsoDate(org.timezone);
        const wo = await productionRepository.findWorkOrderById(org.id, workOrderId, true, tx);
        if (!wo) throw ApiError.notFound('Production Work Order not found');
        if (wo.status !== 'DRAFT') {
          throw ApiError.conflict(`Only DRAFT work orders can be released (current: ${wo.status})`);
        }

        const ops = await productionRepository.listOperationsForWorkOrder(wo.id, true, tx);
        if (ops.length === 0) {
          throw ApiError.conflict('Cannot release a work order with zero operations');
        }

        // Validate assigned resources across operations before releasing
        for (const op of ops) {
          if (op.assignedMachineId) {
            await resolveAndValidateMachineForOperation(tx, {
              organizationId: org.id,
              machineId: op.assignedMachineId,
              operationId: op.id,
              operationCode: op.operationCode,
              machineCategoryId: op.machineCategoryId,
              eligibleMachineIds: op.eligibleMachineIdsSnapshotJson,
            });
          }
          if (op.assignedEmployeeId) {
            const emp = await qualityRepository.findOperationalEmployeeForAssignment(
              op.assignedEmployeeId,
              tx,
            );
            if (!emp || !emp.isActive || emp.employmentStatus !== 'ACTIVE') {
              throw ApiError.conflict(
                `Assigned employee on operation ${op.operationCode} is inactive or ineligible`,
              );
            }
            await productionRepository.verifyEmployeeOperationSkills(
              org.id,
              emp.id,
              op.requiredSkillsSnapshotJson,
              todayIso,
              tx,
            );
          }
        }

        const now = new Date();
        const firstOp = ops[0];

        if (wo.qcWorkOrderId) {
          await tx
            .update(qcProductionWorkOrders)
            .set({ status: 'IN_PROGRESS', updatedBy: actor.userId, updatedAt: now })
            .where(eq(qcProductionWorkOrders.id, wo.qcWorkOrderId));
        }

        if (firstOp.qcPhaseId) {
          await tx
            .update(qcProductionPhases)
            .set({
              status: 'RELEASED_TO_PRODUCTION',
              eligibleInputQty: wo.plannedQty,
              releasedAt: now,
              updatedAt: now,
            })
            .where(eq(qcProductionPhases.id, firstOp.qcPhaseId));
        }

        await tx
          .update(workOrderOperations)
          .set({
            status: 'READY',
            eligibleInputQty: wo.plannedQty,
            updatedAt: now,
          })
          .where(eq(workOrderOperations.id, firstOp.id));

        await tx
          .update(productionWorkOrders)
          .set({
            status: 'RELEASED',
            releasedQty: wo.plannedQty,
            releasedAt: now,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(productionWorkOrders.id, wo.id));

        await tx.insert(workOrderStatusHistory).values({
          organizationId: org.id,
          workOrderId: wo.id,
          operationId: firstOp.id,
          eventType: 'WORK_ORDER_RELEASED',
          fromStatus: 'DRAFT',
          toStatus: 'RELEASED',
          reason: `Released ${wo.plannedQty} ${wo.uom} to Operation #${firstOp.operationSequence} (${firstOp.operationCode})`,
          changedByUserId: actor.userId,
          changedAt: now,
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PRODUCTION_WORK_ORDER_RELEASED',
            module: 'production',
            entityType: 'production_work_order',
            entityId: wo.id,
            previousValues: { status: 'DRAFT', releasedQty: '0.000' },
            updatedValues: { status: 'RELEASED', releasedQty: wo.plannedQty },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return productionRepository.getWorkOrderDetail(org.id, wo.id, tx);
      });
    },

    async holdWorkOrder(actor: ProductionActorContext, workOrderId: string, reason: string) {
      return withTransaction(async (tx) => {
        const org = await productionRepository.resolveOrganizationScope(actor.organizationId, tx);
        const wo = await productionRepository.findWorkOrderById(org.id, workOrderId, true, tx);
        if (!wo) throw ApiError.notFound('Production Work Order not found');
        if (!['RELEASED', 'IN_PROGRESS'].includes(wo.status)) {
          throw ApiError.conflict(`Cannot place work order in ${wo.status} status on hold`);
        }

        const now = new Date();
        await tx
          .update(productionWorkOrders)
          .set({
            status: 'ON_HOLD',
            holdReason: reason.trim(),
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(productionWorkOrders.id, wo.id));

        await tx.insert(workOrderStatusHistory).values({
          organizationId: org.id,
          workOrderId: wo.id,
          operationId: null,
          eventType: 'WORK_ORDER_HOLD',
          fromStatus: wo.status,
          toStatus: 'ON_HOLD',
          reason: reason.trim(),
          changedByUserId: actor.userId,
          changedAt: now,
        });

        const runningOpsOnHold = await tx
          .select()
          .from(workOrderOperations)
          .where(
            and(
              eq(workOrderOperations.workOrderId, wo.id),
              eq(workOrderOperations.status, 'IN_PROGRESS'),
            ),
          );
        for (const rop of runningOpsOnHold) {
          await tx
            .update(workOrderOperations)
            .set({ status: 'PAUSED', pausedAt: now, updatedAt: now })
            .where(eq(workOrderOperations.id, rop.id));
          await tx.insert(workOrderStatusHistory).values({
            organizationId: org.id,
            workOrderId: wo.id,
            operationId: rop.id,
            eventType: 'OPERATION_PAUSED',
            fromStatus: 'IN_PROGRESS',
            toStatus: 'PAUSED',
            reason: `Work Order placed ON_HOLD: ${reason.trim()}`,
            changedByUserId: actor.userId,
            changedAt: now,
          });
          await releaseMachineIdleIfNoActiveOpsTx(tx, {
            machineId: rop.assignedMachineId,
            reason: `WO ${wo.workOrderNumber} Op #${rop.operationSequence} paused on WO hold`,
            actor,
            now,
          });
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PRODUCTION_WORK_ORDER_HELD',
            module: 'production',
            entityType: 'production_work_order',
            entityId: wo.id,
            previousValues: { status: wo.status },
            updatedValues: { status: 'ON_HOLD', holdReason: reason.trim() },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return productionRepository.getWorkOrderDetail(org.id, wo.id, tx);
      });
    },

    async resumeWorkOrder(actor: ProductionActorContext, workOrderId: string, reason: string) {
      return withTransaction(async (tx) => {
        const org = await productionRepository.resolveOrganizationScope(actor.organizationId, tx);
        const wo = await productionRepository.findWorkOrderById(org.id, workOrderId, true, tx);
        if (!wo) throw ApiError.notFound('Production Work Order not found');
        if (wo.status !== 'ON_HOLD') {
          throw ApiError.conflict(`Only ON_HOLD work orders can be resumed (current: ${wo.status})`);
        }

        const resumedStatus = wo.startedAt ? 'IN_PROGRESS' : 'RELEASED';
        const now = new Date();
        await tx
          .update(productionWorkOrders)
          .set({
            status: resumedStatus,
            holdReason: null,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(productionWorkOrders.id, wo.id));

        await tx.insert(workOrderStatusHistory).values({
          organizationId: org.id,
          workOrderId: wo.id,
          operationId: null,
          eventType: 'WORK_ORDER_RESUMED',
          fromStatus: 'ON_HOLD',
          toStatus: resumedStatus,
          reason: reason.trim(),
          changedByUserId: actor.userId,
          changedAt: now,
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PRODUCTION_WORK_ORDER_RESUMED',
            module: 'production',
            entityType: 'production_work_order',
            entityId: wo.id,
            previousValues: { status: 'ON_HOLD' },
            updatedValues: { status: resumedStatus, reason: reason.trim() },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return productionRepository.getWorkOrderDetail(org.id, wo.id, tx);
      });
    },

    async cancelWorkOrder(actor: ProductionActorContext, workOrderId: string, reason: string) {
      return withTransaction(async (tx) => {
        const org = await productionRepository.resolveOrganizationScope(actor.organizationId, tx);
        const wo = await productionRepository.findWorkOrderById(org.id, workOrderId, true, tx);
        if (!wo) throw ApiError.notFound('Production Work Order not found');
        if (['COMPLETED', 'CANCELLED'].includes(wo.status)) {
          throw ApiError.conflict(`Cannot cancel work order in ${wo.status} status`);
        }
        if (Number(wo.completedGoodQty) > 0) {
          throw ApiError.conflict(
            'Cannot cancel work order after finished-goods units have already passed final QC release',
          );
        }

        const ops = await productionRepository.listOperationsForWorkOrder(wo.id, true, tx);
        if (ops.some((op) => Number(op.qcAcceptedQty) > 0)) {
          throw ApiError.conflict(
            'Cannot cancel work order once Quality Control has already accepted and released operation quantities',
          );
        }

        const now = new Date();
        await tx
          .update(productionWorkOrders)
          .set({
            status: 'CANCELLED',
            cancelReason: reason.trim(),
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(productionWorkOrders.id, wo.id));

        for (const op of ops) {
          await tx
            .update(workOrderOperations)
            .set({ status: 'CANCELLED', updatedAt: now })
            .where(eq(workOrderOperations.id, op.id));
          if (op.status === 'IN_PROGRESS' && op.assignedMachineId) {
            await releaseMachineIdleIfNoActiveOpsTx(tx, {
              machineId: op.assignedMachineId,
              reason: `WO ${wo.workOrderNumber} Op #${op.operationSequence} cancelled`,
              actor,
              now,
            });
          }
        }

        if (wo.qcWorkOrderId) {
          await tx
            .update(qcProductionWorkOrders)
            .set({ status: 'CANCELLED', updatedBy: actor.userId, updatedAt: now })
            .where(eq(qcProductionWorkOrders.id, wo.qcWorkOrderId));
        }

        await tx.insert(workOrderStatusHistory).values({
          organizationId: org.id,
          workOrderId: wo.id,
          operationId: null,
          eventType: 'WORK_ORDER_CANCELLED',
          fromStatus: wo.status,
          toStatus: 'CANCELLED',
          reason: reason.trim(),
          changedByUserId: actor.userId,
          changedAt: now,
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PRODUCTION_WORK_ORDER_CANCELLED',
            module: 'production',
            entityType: 'production_work_order',
            entityId: wo.id,
            previousValues: { status: wo.status },
            updatedValues: { status: 'CANCELLED', cancelReason: reason.trim() },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return productionRepository.getWorkOrderDetail(org.id, wo.id, tx);
      });
    },

    async completeWorkOrder(actor: ProductionActorContext, workOrderId: string) {
      return withTransaction(async (tx) => {
        const org = await productionRepository.resolveOrganizationScope(actor.organizationId, tx);
        const wo = await productionRepository.findWorkOrderById(org.id, workOrderId, true, tx);
        if (!wo) throw ApiError.notFound('Production Work Order not found');
        if (wo.status === 'COMPLETED') {
          return productionRepository.getWorkOrderDetail(org.id, wo.id, tx);
        }
        if (['DRAFT', 'CANCELLED', 'ON_HOLD'].includes(wo.status)) {
          throw ApiError.conflict(`Cannot complete work order from ${wo.status} status`);
        }

        if (!wo.qcWorkOrderId) {
          throw ApiError.conflict('Work order lacks linked mandatory Quality Control plan');
        }

        await syncWorkOrderCompletionIfAccounted(org.id, wo.qcWorkOrderId, tx);
        await syncModule11FromQualityTx(tx, wo.qcWorkOrderId, actor.userId);

        const refreshed = await productionRepository.findWorkOrderById(org.id, wo.id, false, tx);
        if (refreshed?.status !== 'COMPLETED') {
          const ops = await productionRepository.listOperationsForWorkOrder(wo.id, false, tx);
          const blockingOp = ops.find((op) => {
            if (Number(op.qcHeldQty) > 0 || Number(op.qcReworkQty) > 0) return true;
            if (op.status === 'AWAITING_QC' || op.status === 'IN_PROGRESS' || op.status === 'READY' || op.status === 'LOCKED') {
              return true;
            }
            return false;
          });
          throw ApiError.conflict(
            blockingOp
              ? `Cannot complete work order: Operation #${blockingOp.operationSequence} (${blockingOp.operationCode}) is ${blockingOp.status} (held: ${blockingOp.qcHeldQty}, rework: ${blockingOp.qcReworkQty})`
              : 'Cannot complete work order: planned quantities have not cleared all mandatory Quality Control gates',
          );
        }

        return productionRepository.getWorkOrderDetail(org.id, wo.id, tx);
      });
    },

    // ---- Operation Execution & Mandatory Skill/Machine/QC Gate Controls ----

    async assignOperationResources(
      actor: ProductionActorContext,
      workOrderId: string,
      operationId: string,
      input: AssignOperationResourcesInput,
    ) {
      return withTransaction(async (tx) => {
        const org = await productionRepository.resolveOrganizationScope(actor.organizationId, tx);
        const todayIso = getOrganizationTodayIsoDate(org.timezone);
        const wo = await productionRepository.findWorkOrderById(org.id, workOrderId, true, tx);
        if (!wo) throw ApiError.notFound('Production Work Order not found');
        if (['COMPLETED', 'CANCELLED'].includes(wo.status)) {
          throw ApiError.conflict(`Cannot assign resources on ${wo.status} work order`);
        }

        const [op] = await tx
          .select()
          .from(workOrderOperations)
          .where(
            and(
              eq(workOrderOperations.id, operationId),
              eq(workOrderOperations.workOrderId, wo.id),
            ),
          )
          .for('update')
          .limit(1);
        if (!op) throw ApiError.notFound('Work order operation not found');

        let nextMachineId = op.assignedMachineId;
        const machineChanging =
          input.machineId !== undefined && input.machineId !== op.assignedMachineId;
        if (op.status === 'IN_PROGRESS' && machineChanging) {
          if (!input.reason || input.reason.trim().length < 5) {
            throw ApiError.badRequest(
              'Changing or releasing the machine on an IN_PROGRESS operation requires an explicit reason (min 5 characters)',
            );
          }
        }
        if (input.machineId !== undefined) {
          if (input.machineId === null) {
            nextMachineId = null;
          } else {
            await resolveAndValidateMachineForOperation(tx, {
              organizationId: org.id,
              machineId: input.machineId,
              operationId: op.id,
              operationCode: op.operationCode,
              machineCategoryId: op.machineCategoryId,
              eligibleMachineIds: op.eligibleMachineIdsSnapshotJson,
              requireAvailableToRun: op.status === 'IN_PROGRESS',
            });
            nextMachineId = input.machineId;
          }
        }

        let nextEmployeeId = op.assignedEmployeeId;
        if (input.employeeId !== undefined) {
          if (input.employeeId === null) {
            nextEmployeeId = null;
          } else {
            const emp = await qualityRepository.findOperationalEmployeeForAssignment(
              input.employeeId,
              tx,
            );
            if (!emp) throw ApiError.notFound('Assigned employee not found');
            if (!emp.isActive || emp.employmentStatus !== 'ACTIVE') {
              throw ApiError.conflict(
                `Employee ${emp.employeeCode} is not active or eligible for shop-floor assignment`,
              );
            }
            await productionRepository.verifyEmployeeOperationSkills(
              org.id,
              emp.id,
              op.requiredSkillsSnapshotJson,
              todayIso,
              tx,
            );
            nextEmployeeId = emp.id;
          }
        }

        const now = new Date();
        await tx
          .update(workOrderOperations)
          .set({
            assignedMachineId: nextMachineId,
            assignedEmployeeId: nextEmployeeId,
            updatedAt: now,
          })
          .where(eq(workOrderOperations.id, op.id));

        if (op.status === 'IN_PROGRESS' && machineChanging) {
          await releaseMachineIdleIfNoActiveOpsTx(tx, {
            machineId: op.assignedMachineId,
            reason: `Reassigned from Op #${op.operationSequence} (${op.operationCode}): ${input.reason?.trim() ?? ''}`,
            actor,
            now,
          });
          await syncMachineRunningOnOperationStartTx(tx, {
            machineId: nextMachineId,
            reason: `Reassigned to active WO ${wo.workOrderNumber} Op #${op.operationSequence}: ${input.reason?.trim() ?? ''}`,
            actor,
            now,
          });
          await tx.insert(workOrderStatusHistory).values({
            organizationId: org.id,
            workOrderId: wo.id,
            operationId: op.id,
            eventType: 'OPERATION_MACHINE_REASSIGNED',
            fromStatus: op.status,
            toStatus: op.status,
            reason: input.reason?.trim() ?? null,
            metadataJson: {
              previousMachineId: op.assignedMachineId,
              newMachineId: nextMachineId,
            },
            changedByUserId: actor.userId,
            changedAt: now,
          });
        }

        if (op.qcPhaseId && input.machineId !== undefined) {
          await tx
            .update(qcProductionPhases)
            .set({ machineId: nextMachineId, updatedAt: now })
            .where(eq(qcProductionPhases.id, op.qcPhaseId));
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PRODUCTION_OPERATION_RESOURCES_ASSIGNED',
            module: 'production',
            entityType: 'work_order_operation',
            entityId: op.id,
            previousValues: {
              assignedMachineId: op.assignedMachineId,
              assignedEmployeeId: op.assignedEmployeeId,
            },
            updatedValues: {
              assignedMachineId: nextMachineId,
              assignedEmployeeId: nextEmployeeId,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return productionRepository.getWorkOrderDetail(org.id, wo.id, tx);
      });
    },

    async startOperation(
      actor: ProductionActorContext,
      workOrderId: string,
      operationId: string,
      notes?: string | null,
    ) {
      return withTransaction(async (tx) => {
        const org = await productionRepository.resolveOrganizationScope(actor.organizationId, tx);
        const todayIso = getOrganizationTodayIsoDate(org.timezone);
        const wo = await productionRepository.findWorkOrderById(org.id, workOrderId, true, tx);
        if (!wo) throw ApiError.notFound('Production Work Order not found');
        if (!['RELEASED', 'IN_PROGRESS'].includes(wo.status)) {
          throw ApiError.conflict(
            `Work Order must be RELEASED or IN_PROGRESS before starting operations (current: ${wo.status})`,
          );
        }

        const ops = await productionRepository.listOperationsForWorkOrder(wo.id, true, tx);
        const opIdx = ops.findIndex((o) => o.id === operationId);
        if (opIdx === -1) throw ApiError.notFound('Work order operation not found');
        const op = ops[opIdx];

        if (op.status === 'LOCKED') {
          throw ApiError.conflict(
            `Operation #${op.operationSequence} (${op.operationCode}) is LOCKED until the preceding operation passes mandatory Quality Control`,
          );
        }
        if (!['READY', 'PAUSED', 'QC_PARTIALLY_RELEASED'].includes(op.status)) {
          throw ApiError.conflict(
            `Operation #${op.operationSequence} cannot be started from status ${op.status}`,
          );
        }

        const eligible = Number(op.eligibleInputQty);
        const consumed = Number(op.actualGoodQty) + Number(op.actualScrapQty);
        if (eligible <= 0 || consumed >= eligible - 0.0001) {
          throw ApiError.conflict(
            `Operation #${op.operationSequence} has no remaining eligible quantity to execute`,
          );
        }

        if (opIdx > 0) {
          const prevOp = ops[opIdx - 1];
          if (Number(prevOp.qcAcceptedQty) + 0.0005 < eligible) {
            throw ApiError.conflict(
              `Operation #${op.operationSequence} cannot start without matching QC-accepted quantity from Operation #${prevOp.operationSequence}`,
            );
          }
        }

        if (op.assignedMachineId) {
          await resolveAndValidateMachineForOperation(tx, {
            organizationId: org.id,
            machineId: op.assignedMachineId,
            operationId: op.id,
            operationCode: op.operationCode,
            machineCategoryId: op.machineCategoryId,
            eligibleMachineIds: op.eligibleMachineIdsSnapshotJson,
            requireAvailableToRun: true,
          });
        }

        const shiftSnap = await qualityRepository.resolveUserShiftSnapshot(
          actor.userId,
          org.timezone,
          tx,
        );
        const executingEmployeeId = op.assignedEmployeeId ?? shiftSnap.employeeId ?? null;
        if (op.requiredSkillsSnapshotJson.some((s) => s.isMandatory)) {
          if (!executingEmployeeId) {
            throw ApiError.conflict(
              `Operation ${op.operationCode} requires verified mandatory skills; assign a qualified employee before starting`,
            );
          }
          await productionRepository.verifyEmployeeOperationSkills(
            org.id,
            executingEmployeeId,
            op.requiredSkillsSnapshotJson,
            todayIso,
            tx,
          );
        }

        const now = new Date();

        if (op.qcPhaseId && wo.qcWorkOrderId) {
          const stages = await tx
            .select()
            .from(qcProductionStageLogs)
            .where(eq(qcProductionStageLogs.phaseId, op.qcPhaseId))
            .orderBy(asc(qcProductionStageLogs.stageOrder));

          const activeStage = stages.find((s) => s.status === 'IN_PROGRESS');
          const pendingStage = stages.find((s) => s.status === 'PENDING');

          if (!activeStage && pendingStage) {
            await tx
              .update(qcProductionStageLogs)
              .set({
                status: 'IN_PROGRESS',
                machineId: op.assignedMachineId ?? pendingStage.machineId,
                operatorUserId: actor.userId,
                employeeId: executingEmployeeId,
                shiftId: shiftSnap.shiftId,
                shiftCodeSnapshot: shiftSnap.shiftCode,
                shiftProductionDate: shiftSnap.shiftProductionDate,
                inputQty: formatQty3(eligible - consumed),
                startedAt: now,
                notes: notes ?? pendingStage.notes,
                updatedAt: now,
              })
              .where(eq(qcProductionStageLogs.id, pendingStage.id));
          } else if (!activeStage && !pendingStage) {
            const nextOrder = (stages[stages.length - 1]?.stageOrder ?? 0) + 1;
            await tx.insert(qcProductionStageLogs).values({
              organizationId: org.id,
              workOrderId: wo.qcWorkOrderId,
              phaseId: op.qcPhaseId,
              stageOrder: nextOrder,
              stageCode: `${op.operationCode}-STG${nextOrder}`,
              stageName: `${op.operationName} Batch #${nextOrder}`,
              isFinalStage: true,
              machineId: op.assignedMachineId,
              operatorUserId: actor.userId,
              employeeId: executingEmployeeId,
              shiftId: shiftSnap.shiftId,
              shiftCodeSnapshot: shiftSnap.shiftCode,
              shiftProductionDate: shiftSnap.shiftProductionDate,
              status: 'IN_PROGRESS',
              inputQty: formatQty3(eligible - consumed),
              startedAt: now,
              notes: notes ?? null,
            });
          }

          await tx
            .update(qcProductionPhases)
            .set({ status: 'IN_PROGRESS', updatedAt: now })
            .where(eq(qcProductionPhases.id, op.qcPhaseId));

          await tx
            .update(qcProductionWorkOrders)
            .set({ status: 'IN_PROGRESS', updatedAt: now })
            .where(eq(qcProductionWorkOrders.id, wo.qcWorkOrderId));
        }

        await tx
          .update(workOrderOperations)
          .set({
            status: 'IN_PROGRESS',
            startedQty: op.eligibleInputQty,
            startedAt: op.startedAt ?? now,
            pausedAt: null,
            updatedAt: now,
          })
          .where(eq(workOrderOperations.id, op.id));

        await syncMachineRunningOnOperationStartTx(tx, {
          machineId: op.assignedMachineId,
          reason: `Executing WO ${wo.workOrderNumber} Op #${op.operationSequence} (${op.operationCode})`,
          actor,
          now,
        });

        if (wo.status === 'RELEASED') {
          await tx
            .update(productionWorkOrders)
            .set({
              status: 'IN_PROGRESS',
              startedAt: wo.startedAt ?? now,
              updatedBy: actor.userId,
              updatedAt: now,
            })
            .where(eq(productionWorkOrders.id, wo.id));
        }

        await tx.insert(workOrderStatusHistory).values({
          organizationId: org.id,
          workOrderId: wo.id,
          operationId: op.id,
          eventType: 'OPERATION_STARTED',
          fromStatus: op.status,
          toStatus: 'IN_PROGRESS',
          reason: notes ?? `Started Operation #${op.operationSequence} (${op.operationCode})`,
          changedByUserId: actor.userId,
          changedAt: now,
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PRODUCTION_OPERATION_STARTED',
            module: 'production',
            entityType: 'work_order_operation',
            entityId: op.id,
            previousValues: { status: op.status },
            updatedValues: { status: 'IN_PROGRESS', startedQty: op.eligibleInputQty },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return productionRepository.getWorkOrderDetail(org.id, wo.id, tx);
      });
    },

    async pauseOperation(
      actor: ProductionActorContext,
      workOrderId: string,
      operationId: string,
      notes?: string | null,
    ) {
      return withTransaction(async (tx) => {
        const org = await productionRepository.resolveOrganizationScope(actor.organizationId, tx);
        const wo = await productionRepository.findWorkOrderById(org.id, workOrderId, true, tx);
        if (!wo) throw ApiError.notFound('Production Work Order not found');
        if (!['RELEASED', 'IN_PROGRESS'].includes(wo.status)) {
          throw ApiError.conflict(`Cannot pause operation when Work Order status is ${wo.status}`);
        }

        const [op] = await tx
          .select()
          .from(workOrderOperations)
          .where(
            and(
              eq(workOrderOperations.id, operationId),
              eq(workOrderOperations.workOrderId, wo.id),
            ),
          )
          .for('update')
          .limit(1);
        if (!op) throw ApiError.notFound('Work order operation not found');
        if (op.status !== 'IN_PROGRESS') {
          throw ApiError.conflict(`Only IN_PROGRESS operations can be paused (current: ${op.status})`);
        }

        const now = new Date();
        await tx
          .update(workOrderOperations)
          .set({ status: 'PAUSED', pausedAt: now, updatedAt: now })
          .where(eq(workOrderOperations.id, op.id));

        await releaseMachineIdleIfNoActiveOpsTx(tx, {
          machineId: op.assignedMachineId,
          reason: `Paused WO ${wo.workOrderNumber} Op #${op.operationSequence} (${op.operationCode})`,
          actor,
          now,
        });

        await tx.insert(workOrderStatusHistory).values({
          organizationId: org.id,
          workOrderId: wo.id,
          operationId: op.id,
          eventType: 'OPERATION_PAUSED',
          fromStatus: 'IN_PROGRESS',
          toStatus: 'PAUSED',
          reason: notes ?? `Paused Operation #${op.operationSequence}`,
          changedByUserId: actor.userId,
          changedAt: now,
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PRODUCTION_OPERATION_PAUSED',
            module: 'production',
            entityType: 'work_order_operation',
            entityId: op.id,
            previousValues: { status: 'IN_PROGRESS' },
            updatedValues: { status: 'PAUSED' },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return productionRepository.getWorkOrderDetail(org.id, wo.id, tx);
      });
    },

    async logProductionEntry(
      actor: ProductionActorContext,
      workOrderId: string,
      operationId: string,
      input: LogProductionEntryInput,
    ) {
      return withTransaction(async (tx) => {
        const org = await productionRepository.resolveOrganizationScope(actor.organizationId, tx);
        const todayIso = getOrganizationTodayIsoDate(org.timezone);

        if (input.idempotencyKey) {
          const [existing] = await tx
            .select()
            .from(workOrderProductionEntries)
            .where(
              and(
                eq(workOrderProductionEntries.organizationId, org.id),
                eq(workOrderProductionEntries.idempotencyKey, input.idempotencyKey),
              ),
            )
            .limit(1);
          if (existing) {
            return {
              idempotentReplay: true,
              entry: existing,
              detail: await productionRepository.getWorkOrderDetail(org.id, workOrderId, tx),
            };
          }
        }

        const wo = await productionRepository.findWorkOrderById(org.id, workOrderId, true, tx);
        if (!wo) throw ApiError.notFound('Production Work Order not found');
        if (!['RELEASED', 'IN_PROGRESS'].includes(wo.status)) {
          throw ApiError.conflict(
            `Work Order ${wo.workOrderNumber} must be RELEASED or IN_PROGRESS to log production (current: ${wo.status})`,
          );
        }

        const [op] = await tx
          .select()
          .from(workOrderOperations)
          .where(
            and(
              eq(workOrderOperations.id, operationId),
              eq(workOrderOperations.workOrderId, wo.id),
            ),
          )
          .for('update')
          .limit(1);
        if (!op) throw ApiError.notFound('Work order operation not found');

        if (!['IN_PROGRESS', 'QC_PARTIALLY_RELEASED', 'READY'].includes(op.status)) {
          throw ApiError.conflict(
            `Operation #${op.operationSequence} (${op.operationCode}) cannot accept production entries in status ${op.status}`,
          );
        }

        const goodQty = roundQty3(input.goodQty);
        const scrapQty = roundQty3(input.scrapQty ?? 0);
        const reworkQty = roundQty3(input.reworkQty ?? 0);
        const eligible = Number(op.eligibleInputQty);
        const currentGood = Number(op.actualGoodQty);
        const currentScrap = Number(op.actualScrapQty);

        if (roundQty3(currentGood + currentScrap + goodQty + scrapQty) > roundQty3(eligible + 0.0005)) {
          throw ApiError.badRequest(
            `Cumulative good (${roundQty3(currentGood + goodQty)}) + scrap (${roundQty3(currentScrap + scrapQty)}) exceeds operation eligible input (${eligible})`,
          );
        }

        const effectiveMachineId = input.machineId ?? op.assignedMachineId ?? null;
        if (effectiveMachineId) {
          await resolveAndValidateMachineForOperation(tx, {
            organizationId: org.id,
            machineId: effectiveMachineId,
            operationId: op.id,
            operationCode: op.operationCode,
            machineCategoryId: op.machineCategoryId,
            eligibleMachineIds: op.eligibleMachineIdsSnapshotJson,
            requireAvailableToRun: true,
          });
        }

        const shiftSnap = await qualityRepository.resolveUserShiftSnapshot(
          actor.userId,
          org.timezone,
          tx,
        );
        const effectiveEmployeeId = input.employeeId ?? op.assignedEmployeeId ?? shiftSnap.employeeId ?? null;

        if (effectiveEmployeeId) {
          const [empRow] = await tx
            .select()
            .from(employeeProfiles)
            .where(eq(employeeProfiles.id, effectiveEmployeeId))
            .limit(1);
          if (!empRow || !empRow.isActive || empRow.employmentStatus !== 'ACTIVE') {
            throw ApiError.conflict('Selected employee is inactive or ineligible for production entry');
          }
          await productionRepository.verifyEmployeeOperationSkills(
            org.id,
            empRow.id,
            op.requiredSkillsSnapshotJson,
            todayIso,
            tx,
          );
        } else if (op.requiredSkillsSnapshotJson.some((s) => s.isMandatory)) {
          throw ApiError.conflict(
            `Operation ${op.operationCode} requires verified mandatory skills; specify a qualified employee`,
          );
        }

        await ensureProductionDocumentSequences(tx);
        const { documentNumber: entryNumber } = await documentSequenceService.allocateNextNumber(
          'PRODUCTION_ENTRY',
          { tx },
        );

        let activeStageId: string | null = null;
        if (op.qcPhaseId) {
          const stages = await tx
            .select()
            .from(qcProductionStageLogs)
            .where(eq(qcProductionStageLogs.phaseId, op.qcPhaseId))
            .orderBy(asc(qcProductionStageLogs.stageOrder));
          const st =
            stages.find((s) => s.status === 'IN_PROGRESS') ??
            stages.find((s) => s.status === 'PENDING') ??
            null;
          activeStageId = st?.id ?? null;
        }

        const now = new Date();
        const productionDate = input.productionDate ?? shiftSnap.shiftProductionDate ?? todayIso;

        const [entry] = await tx
          .insert(workOrderProductionEntries)
          .values({
            organizationId: org.id,
            workOrderId: wo.id,
            operationId: op.id,
            entryNumber,
            idempotencyKey: input.idempotencyKey ?? null,
            operatorUserId: actor.userId,
            employeeId: effectiveEmployeeId,
            machineId: effectiveMachineId,
            shiftId: shiftSnap.shiftId,
            shiftCodeSnapshot: shiftSnap.shiftCode,
            shiftNameSnapshot: shiftSnap.shiftName,
            productionDate,
            goodQty: formatQty3(goodQty),
            scrapQty: formatQty3(scrapQty),
            reworkQty: formatQty3(reworkQty),
            setupMinutes: input.setupMinutes ?? 0,
            runMinutes: input.runMinutes ?? 0,
            downtimeMinutes: input.downtimeMinutes ?? 0,
            downtimeReason: input.downtimeReason ?? null,
            scrapReason: input.scrapReason ?? null,
            notes: input.notes ?? null,
            qcStageLogId: activeStageId,
            recordedAt: now,
          })
          .returning();

        const nextGood = roundQty3(currentGood + goodQty);
        const nextScrap = roundQty3(currentScrap + scrapQty);

        await tx
          .update(workOrderOperations)
          .set({
            status:
              op.status === 'READY' || op.status === 'QC_PARTIALLY_RELEASED'
                ? 'IN_PROGRESS'
                : op.status,
            startedQty: op.eligibleInputQty,
            startedAt: op.startedAt ?? now,
            actualGoodQty: formatQty3(nextGood),
            actualScrapQty: formatQty3(nextScrap),
            actualSetupMinutes: op.actualSetupMinutes + (input.setupMinutes ?? 0),
            actualRunMinutes: op.actualRunMinutes + (input.runMinutes ?? 0),
            actualDowntimeMinutes: op.actualDowntimeMinutes + (input.downtimeMinutes ?? 0),
            updatedAt: now,
          })
          .where(eq(workOrderOperations.id, op.id));

        if (op.qcPhaseId) {
          await tx
            .update(qcProductionPhases)
            .set({ status: 'IN_PROGRESS', updatedAt: now })
            .where(
              and(
                eq(qcProductionPhases.id, op.qcPhaseId),
                inArray(qcProductionPhases.status, [
                  'RELEASED_TO_PRODUCTION',
                  'PARTIALLY_RELEASED',
                ]),
              ),
            );
        }

        if (wo.status === 'RELEASED') {
          await tx
            .update(productionWorkOrders)
            .set({
              status: 'IN_PROGRESS',
              startedAt: wo.startedAt ?? now,
              updatedBy: actor.userId,
              updatedAt: now,
            })
            .where(eq(productionWorkOrders.id, wo.id));
        }

        if (scrapQty > 0) {
          const nextWoScrap = roundQty3(Number(wo.scrapQty) + scrapQty);
          await tx
            .update(productionWorkOrders)
            .set({
              scrapQty: formatQty3(nextWoScrap),
              updatedBy: actor.userId,
              updatedAt: now,
            })
            .where(eq(productionWorkOrders.id, wo.id));

          if (op.qcPhaseId && wo.qcWorkOrderId) {
            const [qcPh] = await tx
              .select()
              .from(qcProductionPhases)
              .where(eq(qcProductionPhases.id, op.qcPhaseId))
              .limit(1);
            if (qcPh) {
              await tx
                .update(qcProductionPhases)
                .set({
                  operatorRejectedQty: formatQty3(roundQty3(Number(qcPh.operatorRejectedQty) + scrapQty)),
                  updatedAt: now,
                })
                .where(eq(qcProductionPhases.id, qcPh.id));
            }
            const [qcWo] = await tx
              .select()
              .from(qcProductionWorkOrders)
              .where(eq(qcProductionWorkOrders.id, wo.qcWorkOrderId))
              .limit(1);
            if (qcWo) {
              await tx
                .update(qcProductionWorkOrders)
                .set({
                  scrapQty: formatQty3(roundQty3(Number(qcWo.scrapQty) + scrapQty)),
                  updatedBy: actor.userId,
                  updatedAt: now,
                })
                .where(eq(qcProductionWorkOrders.id, qcWo.id));
            }
          }
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PRODUCTION_ENTRY_RECORDED',
            module: 'production',
            entityType: 'work_order_production_entry',
            entityId: entry.id,
            updatedValues: {
              entryNumber: entry.entryNumber,
              workOrderNumber: wo.workOrderNumber,
              operationCode: op.operationCode,
              goodQty: entry.goodQty,
              scrapQty: entry.scrapQty,
              shiftCode: entry.shiftCodeSnapshot,
              productionDate: entry.productionDate,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return {
          idempotentReplay: false,
          entry,
          detail: await productionRepository.getWorkOrderDetail(org.id, wo.id, tx),
        };
      });
    },

    async submitOperationToQc(
      actor: ProductionActorContext,
      workOrderId: string,
      operationId: string,
      input: SubmitOperationQcInput,
    ) {
      return withTransaction(async (tx) => {
        const org = await productionRepository.resolveOrganizationScope(actor.organizationId, tx);
        const wo = await productionRepository.findWorkOrderById(org.id, workOrderId, true, tx);
        if (!wo) throw ApiError.notFound('Production Work Order not found');
        if (!['RELEASED', 'IN_PROGRESS'].includes(wo.status)) {
          throw ApiError.conflict(
            `Work Order must be RELEASED or IN_PROGRESS to submit output to QC (current: ${wo.status})`,
          );
        }
        if (!wo.qcWorkOrderId) {
          throw ApiError.conflict('Work order lacks linked Quality Control work order');
        }

        const ops = await productionRepository.listOperationsForWorkOrder(wo.id, true, tx);
        const opIdx = ops.findIndex((o) => o.id === operationId);
        if (opIdx === -1) throw ApiError.notFound('Work order operation not found');
        const op = ops[opIdx];
        if (!op.qcPhaseId) {
          throw ApiError.conflict('Work order operation lacks linked Quality Control phase');
        }

        if (!['READY', 'IN_PROGRESS', 'PAUSED', 'QC_PARTIALLY_RELEASED'].includes(op.status)) {
          throw ApiError.conflict(
            `Operation #${op.operationSequence} cannot be submitted to QC from status ${op.status}`,
          );
        }

        const [qcPhase] = await tx
          .select()
          .from(qcProductionPhases)
          .where(eq(qcProductionPhases.id, op.qcPhaseId))
          .for('update')
          .limit(1);
        if (!qcPhase) throw ApiError.notFound('Linked Quality Control phase not found');

        const existingPhaseInsps = await tx
          .select({
            id: qualityInspections.id,
            inspectedQty: qualityInspections.inspectedQty,
            inspectionType: qualityInspections.inspectionType,
          })
          .from(qualityInspections)
          .where(
            and(
              eq(qualityInspections.phaseId, qcPhase.id),
              ne(qualityInspections.inspectionType, 'REINSPECTION'),
            ),
          );

        const alreadySubmittedGood = roundQty3(
          existingPhaseInsps.reduce((sum, i) => sum + Number(i.inspectedQty), 0),
        );
        const unsubmittedGood = roundQty3(Number(op.actualGoodQty) - alreadySubmittedGood);

        const now = new Date();

        // Remaining produced balance is 100% operator scrap (either full phase or final remaining batch):
        // close phase without a redundant inspection if no open QC inspections/rework/held remain.
        if (
          unsubmittedGood <= 0 &&
          Number(op.actualScrapQty) > 0 &&
          (Number(op.actualGoodQty) === 0 ||
            Number(op.actualGoodQty) + Number(op.actualScrapQty) >=
              Number(op.eligibleInputQty) - 0.0005)
        ) {
          const openInsps = await tx
            .select({ id: qualityInspections.id })
            .from(qualityInspections)
            .where(
              and(
                eq(qualityInspections.phaseId, qcPhase.id),
                inArray(qualityInspections.status, ['PENDING', 'IN_PROGRESS', 'SUBMITTED']),
              ),
            )
            .limit(1);
          if (
            openInsps.length === 0 &&
            Number(qcPhase.qcReworkQty) <= 0.0005 &&
            Number(qcPhase.qcHeldQty) <= 0.0005
          ) {
            await tx
              .update(qcProductionPhases)
              .set({
                status: Number(qcPhase.qcReleasedQty) > 0 ? 'QC_PASSED' : 'QC_FAILED',
                lockedAt: now,
                updatedAt: now,
              })
              .where(eq(qcProductionPhases.id, qcPhase.id));
            await syncWorkOrderCompletionIfAccounted(org.id, wo.qcWorkOrderId, tx);
            await syncModule11FromQualityTx(tx, wo.qcWorkOrderId, actor.userId);
            return {
              handover: null,
              inspection: null,
              detail: await productionRepository.getWorkOrderDetail(org.id, wo.id, tx),
            };
          }
        }

        if (unsubmittedGood <= 0) {
          throw ApiError.conflict(
            'No unsubmitted produced good quantity available. Log a production entry before submitting to Quality Control.',
          );
        }

        const batchQty =
          input.batchQty !== undefined && input.batchQty !== null
            ? roundQty3(input.batchQty)
            : unsubmittedGood;

        if (batchQty <= 0 || batchQty > roundQty3(unsubmittedGood + 0.0005)) {
          throw ApiError.badRequest(
            `Submitted QC batch quantity (${batchQty}) must be between 0 and unsubmitted produced good qty (${unsubmittedGood})`,
          );
        }

        // Ensure QC phase is IN_PROGRESS before inserting/completing stage log under 0023 sequence gate
        if (['RELEASED_TO_PRODUCTION', 'PARTIALLY_RELEASED'].includes(qcPhase.status)) {
          await tx
            .update(qcProductionPhases)
            .set({ status: 'IN_PROGRESS', updatedAt: now })
            .where(eq(qcProductionPhases.id, qcPhase.id));
        }

        // Ensure stage completion record in Module 18
        const stages = await tx
          .select()
          .from(qcProductionStageLogs)
          .where(eq(qcProductionStageLogs.phaseId, qcPhase.id))
          .orderBy(asc(qcProductionStageLogs.stageOrder));

        const shiftSnap = await qualityRepository.resolveUserShiftSnapshot(
          actor.userId,
          org.timezone,
          tx,
        );

        const openStage =
          stages.find((s) => s.status === 'IN_PROGRESS') ??
          stages.find((s) => s.status === 'PENDING') ??
          null;

        if (openStage) {
          await tx
            .update(qcProductionStageLogs)
            .set({
              status: 'COMPLETED',
              machineId: op.assignedMachineId ?? openStage.machineId,
              operatorUserId: actor.userId,
              employeeId: op.assignedEmployeeId ?? shiftSnap.employeeId,
              shiftId: shiftSnap.shiftId,
              shiftCodeSnapshot: shiftSnap.shiftCode,
              shiftProductionDate: shiftSnap.shiftProductionDate,
              inputQty: formatQty3(batchQty),
              outputGoodQty: formatQty3(batchQty),
              completedAt: now,
              notes: input.notes ?? openStage.notes,
              updatedAt: now,
            })
            .where(eq(qcProductionStageLogs.id, openStage.id));
        } else {
          const nextOrder = (stages[stages.length - 1]?.stageOrder ?? 0) + 1;
          await tx.insert(qcProductionStageLogs).values({
            organizationId: org.id,
            workOrderId: wo.qcWorkOrderId,
            phaseId: qcPhase.id,
            stageOrder: nextOrder,
            stageCode: `${op.operationCode}-STG${nextOrder}`,
            stageName: `${op.operationName} Batch #${nextOrder}`,
            isFinalStage: true,
            machineId: op.assignedMachineId,
            operatorUserId: actor.userId,
            employeeId: op.assignedEmployeeId ?? shiftSnap.employeeId,
            shiftId: shiftSnap.shiftId,
            shiftCodeSnapshot: shiftSnap.shiftCode,
            shiftProductionDate: shiftSnap.shiftProductionDate,
            status: 'COMPLETED',
            inputQty: formatQty3(batchQty),
            outputGoodQty: formatQty3(batchQty),
            startedAt: now,
            completedAt: now,
            notes: input.notes ?? null,
          });
        }

        const totalSubmittedSoFar = roundQty3(alreadySubmittedGood + batchQty);
        await tx
          .update(qcProductionPhases)
          .set({
            completedGoodQty: formatQty3(totalSubmittedSoFar),
            status: 'AWAITING_QC',
            lockedAt: now,
            updatedAt: now,
          })
          .where(eq(qcProductionPhases.id, qcPhase.id));

        const [existingHandover] = await tx
          .select()
          .from(qcPhaseHandovers)
          .where(eq(qcPhaseHandovers.phaseId, qcPhase.id))
          .for('update')
          .limit(1);

        const nextOp = ops[opIdx + 1] ?? null;
        let handover = existingHandover ?? null;
        if (!handover) {
          const handoverNumber = await allocateQualityDocumentNumber('QUALITY_HANDOVER', tx);
          const [createdHandover] = await tx
            .insert(qcPhaseHandovers)
            .values({
              organizationId: org.id,
              handoverNumber,
              workOrderId: wo.qcWorkOrderId,
              phaseId: qcPhase.id,
              nextPhaseId: nextOp?.qcPhaseId ?? null,
              handoverQty: formatQty3(batchQty),
              status: 'PENDING_QC',
              handedOverByUserId: actor.userId,
              handedOverAt: now,
            })
            .returning();
          handover = createdHandover;
        }

        const inspectionNumber = await allocateQualityDocumentNumber('QUALITY_INSPECTION', tx);
        const planSnap = qcPhase.inspectionPlanSnapshotJson;
        const characteristics = planSnap?.characteristics ?? [];
        const [inspection] = await tx
          .insert(qualityInspections)
          .values({
            organizationId: org.id,
            inspectionNumber,
            inspectionType: qcPhase.checkpointType === 'FINAL_CMM' ? 'FINAL_CMM' : 'PHASE_GATE',
            checkpointType: qcPhase.checkpointType as QcCheckpointType,
            status: 'PENDING',
            workOrderId: wo.qcWorkOrderId,
            phaseId: qcPhase.id,
            handoverId: existingHandover ? null : handover.id,
            partId: wo.partId,
            machineId: op.assignedMachineId ?? qcPhase.machineId,
            qualityGateId: qcPhase.qualityGateId,
            inspectionPlanId: planSnap?.planId ?? op.inspectionPlanId,
            planRevisionSnapshot: planSnap?.revisionNumber ?? null,
            characteristicsSnapshotJson: characteristics,
            lotNumber: wo.lotNumber,
            inspectedQty: formatQty3(batchQty),
            autoEvaluationResult: characteristics.length === 0 ? 'PASS' : 'INCOMPLETE',
            inspectorUserId: actor.userId,
            inspectorEmployeeId: op.assignedEmployeeId ?? shiftSnap.employeeId,
            shiftId: shiftSnap.shiftId,
            shiftCodeSnapshot: shiftSnap.shiftCode,
            shiftProductionDate: shiftSnap.shiftProductionDate,
            remarks:
              input.notes ??
              `Production submission from WO ${wo.workOrderNumber} Op #${op.operationSequence} (${op.operationCode})`,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        await tx
          .update(workOrderOperations)
          .set({ status: 'AWAITING_QC', updatedAt: now })
          .where(eq(workOrderOperations.id, op.id));

        await releaseMachineIdleIfNoActiveOpsTx(tx, {
          machineId: op.assignedMachineId,
          reason: `Submitted WO ${wo.workOrderNumber} Op #${op.operationSequence} (${op.operationCode}) to Quality Control`,
          actor,
          now,
        });

        await tx.insert(workOrderStatusHistory).values({
          organizationId: org.id,
          workOrderId: wo.id,
          operationId: op.id,
          eventType: 'OPERATION_SUBMITTED_TO_QC',
          fromStatus: op.status,
          toStatus: 'AWAITING_QC',
          reason: `Submitted ${batchQty} ${wo.uom} to Quality Control (${inspection.inspectionNumber})`,
          metadataJson: {
            batchQty,
            handoverNumber: handover.handoverNumber,
            inspectionNumber: inspection.inspectionNumber,
            inspectionId: inspection.id,
          },
          changedByUserId: actor.userId,
          changedAt: now,
        });

        await notifyQualityApprovers(
          {
            excludeUserId: actor.userId,
            title: `WO ${wo.workOrderNumber} Op #${op.operationSequence} Awaiting QC`,
            message: `${batchQty} ${wo.uom} submitted for ${op.operationName} (${inspection.inspectionNumber}). Next operation remains locked pending QC disposition.`,
            entityType: 'quality_inspection',
            entityId: inspection.id,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PRODUCTION_OPERATION_SUBMITTED_TO_QC',
            module: 'production',
            entityType: 'work_order_operation',
            entityId: op.id,
            updatedValues: {
              workOrderNumber: wo.workOrderNumber,
              operationCode: op.operationCode,
              batchQty,
              inspectionNumber: inspection.inspectionNumber,
              handoverNumber: handover.handoverNumber,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return {
          handover,
          inspection,
          detail: await productionRepository.getWorkOrderDetail(org.id, wo.id, tx),
        };
      });
    },

    // ---- Module 22 Controlled Documents on Work Orders ----

    getUploadStorageProvider() {
      return getDefaultLocalStorageProvider();
    },

    async verifyWorkOrderExistsForUpload(actor: ProductionActorContext, workOrderId: string) {
      const org = await productionRepository.resolveOrganizationScope(actor.organizationId);
      const wo = await productionRepository.findWorkOrderById(org.id, workOrderId);
      if (!wo) throw ApiError.notFound('Production Work Order not found');
      return { org, wo };
    },

    async persistUploadedDocument(
      actor: ProductionActorContext,
      workOrderId: string,
      uploaded: StreamedUploadResult,
      meta: {
        operationId?: string | null;
        documentCategory?: string;
        notes?: string | null;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await productionRepository.resolveOrganizationScope(actor.organizationId, tx);
        const wo = await productionRepository.findWorkOrderById(org.id, workOrderId, false, tx);
        if (!wo) throw ApiError.notFound('Production Work Order not found');

        if (meta.operationId) {
          const [op] = await tx
            .select({ id: workOrderOperations.id })
            .from(workOrderOperations)
            .where(
              and(
                eq(workOrderOperations.id, meta.operationId),
                eq(workOrderOperations.workOrderId, wo.id),
              ),
            )
            .limit(1);
          if (!op) {
            throw ApiError.badRequest('Target operation does not belong to this Work Order');
          }
        }

        const [docRow] = await tx
          .insert(documents)
          .values({
            originalFilename: uploaded.originalFilename,
            storageProvider: uploaded.storageProvider,
            storageKey: uploaded.storageKey,
            mimeType: uploaded.mimeType,
            fileSizeBytes: uploaded.fileSizeBytes,
            sha256Checksum: uploaded.sha256Checksum,
            uploadedBy: actor.userId,
          })
          .returning();

        const [link] = await tx
          .insert(workOrderDocuments)
          .values({
            organizationId: org.id,
            workOrderId: wo.id,
            operationId: meta.operationId ?? null,
            documentId: docRow.id,
            documentCategory: meta.documentCategory ?? 'WORK_INSTRUCTION',
            notes: meta.notes ?? null,
            attachedByUserId: actor.userId,
          })
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PRODUCTION_WORK_ORDER_DOCUMENT_UPLOADED',
            module: 'production',
            entityType: 'work_order_document',
            entityId: link.id,
            updatedValues: {
              workOrderNumber: wo.workOrderNumber,
              documentId: docRow.id,
              originalFilename: docRow.originalFilename,
              documentCategory: link.documentCategory,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return {
          ...link,
          originalFilename: docRow.originalFilename,
          mimeType: docRow.mimeType,
          fileSizeBytes: docRow.fileSizeBytes,
        };
      });
    },

    async downloadDocument(
      actor: ProductionActorContext,
      workOrderId: string,
      documentLinkId: string,
    ) {
      const org = await productionRepository.resolveOrganizationScope(actor.organizationId);
      const wo = await productionRepository.findWorkOrderById(org.id, workOrderId);
      if (!wo) throw ApiError.notFound('Production Work Order not found');

      const db = getDb();
      const [initialRow] = await db
        .select({
          link: workOrderDocuments,
          doc: documents,
        })
        .from(workOrderDocuments)
        .innerJoin(documents, eq(documents.id, workOrderDocuments.documentId))
        .where(
          and(
            eq(workOrderDocuments.id, documentLinkId),
            eq(workOrderDocuments.workOrderId, wo.id),
            eq(workOrderDocuments.organizationId, org.id),
            eq(documents.isActive, true),
          ),
        )
        .limit(1);

      if (!initialRow) throw ApiError.notFound('Work order document not found');

      const storage = getDefaultLocalStorageProvider();
      const outcome = await withTransaction(async (tx) => {
        const lockAcquired = await documentRepository.tryAcquireObjectSharedAdvisoryLock(
          initialRow.doc.storageKey,
          tx,
        );
        if (!lockAcquired) {
          throw ApiError.conflict('Document object is temporarily locked; retry download');
        }
        const [doc] = await tx
          .select()
          .from(documents)
          .where(eq(documents.id, initialRow.doc.id))
          .limit(1);
        if (!doc || !doc.isActive || doc.deletedAt !== null) {
          throw ApiError.notFound('Referenced document not found');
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
          'Controlled document binary is unavailable or failed checksum verification',
        );
      }

      return {
        metadata: outcome.doc,
        stream: outcome.opened.stream,
        closeHandle: outcome.opened.closeHandle,
        contentDisposition: buildSafeContentDisposition(outcome.doc.originalFilename),
      };
    },
  };
}

export const productionService = createProductionService();
