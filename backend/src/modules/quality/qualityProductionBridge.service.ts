import { and, asc, eq } from 'drizzle-orm';
import { schema, withTransaction, type DatabaseTransaction } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { syncModule11FromQualityTx } from '../production/productionSync.js';
import {
  allocateQualityDocumentNumber,
  notifyQualityApprovers,
  syncWorkOrderCompletionIfAccounted,
} from './quality.helpers.js';
import { qualityRepository } from './quality.repository.js';
import { formatQty3, roundQty3, toFiniteNumber } from './qualityToleranceEngine.js';
import type {
  Module8Module11IntegrationContract,
  PhasePlanSnapshot,
  QcCheckpointType,
  QcHeldResolutionType,
  QualityActorContext,
  QualityOwnershipMode,
  WorkOrderPhasePlanInput,
} from './quality.types.js';

const {
  productionWorkOrders,
  qcFinishedGoodsEligibility,
  qcHeldQtyResolutions,
  qcPhaseHandovers,
  qcProductionPhases,
  qcProductionStageLogs,
  qcProductionWorkOrders,
  qualityInspections,
  qualityRejections,
  qualityReworkOrders,
  workOrderOperations,
} = schema;

async function assertAuthoritativeWorkOrderAllowsExecution(
  tx: DatabaseTransaction,
  wo: typeof qcProductionWorkOrders.$inferSelect,
  phase: typeof qcProductionPhases.$inferSelect,
) {
  if (wo.ownershipMode !== 'MODULE_11_AUTHORITATIVE' || !wo.authoritativeWorkOrderId) {
    return;
  }
  const [authWo] = await tx
    .select({ status: productionWorkOrders.status, workOrderNumber: productionWorkOrders.workOrderNumber })
    .from(productionWorkOrders)
    .where(eq(productionWorkOrders.id, wo.authoritativeWorkOrderId))
    .limit(1);
  if (!authWo) {
    throw ApiError.conflict('Linked Module 11 authoritative Work Order was not found');
  }
  const allowedStatuses = wo.parentWorkOrderId
    ? ['RELEASED', 'IN_PROGRESS', 'COMPLETED']
    : ['RELEASED', 'IN_PROGRESS'];
  if (!allowedStatuses.includes(authWo.status)) {
    throw ApiError.conflict(
      `Authoritative Work Order ${authWo.workOrderNumber} is in status ${authWo.status} and blocks stage execution`,
    );
  }
  if (!wo.parentWorkOrderId && phase.authoritativeWoOperationId) {
    const [authOp] = await tx
      .select({ status: workOrderOperations.status, operationCode: workOrderOperations.operationCode })
      .from(workOrderOperations)
      .where(eq(workOrderOperations.id, phase.authoritativeWoOperationId))
      .limit(1);
    if (authOp && ['LOCKED', 'ON_HOLD', 'CANCELLED'].includes(authOp.status)) {
      throw ApiError.conflict(
        `Authoritative operation ${authOp.operationCode} is in status ${authOp.status} and blocks stage execution`,
      );
    }
  }
}

export function createQualityProductionBridgeService() {
  return {
    async listWorkOrders(
      actor: QualityActorContext,
      filters: { page: number; limit: number; search?: string; status?: string },
    ) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      return qualityRepository.listWorkOrders(org.id, filters);
    },

    async getWorkOrderDetail(actor: QualityActorContext, workOrderId: string) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      const detail = await qualityRepository.findWorkOrderDetail(org.id, workOrderId);
      if (!detail) throw ApiError.notFound('Production work order not found');
      return detail;
    },

    async listHandovers(
      actor: QualityActorContext,
      filters: { page: number; limit: number; status?: string; workOrderId?: string; search?: string },
    ) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      return qualityRepository.listHandovers(org.id, filters);
    },

    async listReworkOrders(
      actor: QualityActorContext,
      filters: { page: number; limit: number; status?: string; workOrderId?: string },
    ) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      return qualityRepository.listReworkOrders(org.id, filters);
    },

    async listFinishedGoodsEligibility(actor: QualityActorContext, workOrderId?: string) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      return qualityRepository.listFinishedGoodsEligibility(org.id, workOrderId);
    },

    async createWorkOrder(
      actor: QualityActorContext,
      input: {
        sourceType: 'MANUFACTURING' | 'SUBCONTRACT_RECEIPT' | 'INCOMING_MATERIAL';
        salesOrderId?: string | null;
        partId?: string | null;
        vendorId?: string | null;
        partNumberSnapshot: string;
        partDescriptionSnapshot: string;
        lotNumber?: string | null;
        uom: string;
        plannedQty: number;
        workOrderNumberOverride?: string | null;
        initialStatus?: 'PLANNED' | 'IN_PROGRESS';
        releaseFirstPhase?: boolean;
        authoritativeWorkOrderId?: string | null;
        authoritativeRoutingId?: string | null;
        notes?: string | null;
        phases: WorkOrderPhasePlanInput[];
      },
      outerTx?: DatabaseTransaction,
    ) {
      const run = async (tx: DatabaseTransaction) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);

        if (input.authoritativeWorkOrderId) {
          const [authWo] = await tx
            .select({
              id: productionWorkOrders.id,
              qcWorkOrderId: productionWorkOrders.qcWorkOrderId,
            })
            .from(productionWorkOrders)
            .where(
              and(
                eq(productionWorkOrders.id, input.authoritativeWorkOrderId),
                eq(productionWorkOrders.organizationId, org.id),
              ),
            )
            .limit(1);
          if (!authWo) {
            throw ApiError.notFound('Referenced Module 11 authoritative Work Order not found');
          }
          if (!outerTx && authWo.qcWorkOrderId) {
            throw ApiError.conflict(
              'Authoritative Module 11 Work Order already has a linked Quality Control plan; manage execution via /api/v1/production/work-orders',
            );
          }
        }

        const sortedPhases = [...input.phases].sort((a, b) => a.phaseNumber - b.phaseNumber);
        const phaseNumbers = new Set<number>();
        let finalPhaseCount = 0;

        for (let idx = 0; idx < sortedPhases.length; idx += 1) {
          const ph = sortedPhases[idx];
          if (phaseNumbers.has(ph.phaseNumber)) {
            throw ApiError.badRequest(`Duplicate phaseNumber ${ph.phaseNumber}`);
          }
          phaseNumbers.add(ph.phaseNumber);
          if (ph.isFinalPhase) finalPhaseCount += 1;

          const sortedStages = [...ph.stages].sort((a, b) => a.stageOrder - b.stageOrder);
          const stageOrders = new Set<number>();
          let finalStageCount = 0;
          for (let sIdx = 0; sIdx < sortedStages.length; sIdx += 1) {
            const st = sortedStages[sIdx];
            if (stageOrders.has(st.stageOrder)) {
              throw ApiError.badRequest(`Duplicate stageOrder ${st.stageOrder} in Phase ${ph.phaseNumber}`);
            }
            stageOrders.add(st.stageOrder);
            if (st.isFinalStage) finalStageCount += 1;
            if (st.isFinalStage && sIdx !== sortedStages.length - 1) {
              throw ApiError.badRequest(`Final stage in Phase ${ph.phaseNumber} must be the last stageOrder`);
            }
          }
          if (finalStageCount !== 1) {
            throw ApiError.badRequest(`Phase ${ph.phaseNumber} must specify exactly one final stage`);
          }
        }

        if (finalPhaseCount !== 1 || !sortedPhases[sortedPhases.length - 1].isFinalPhase) {
          throw ApiError.badRequest('Work order must mark the highest-numbered phase as isFinalPhase=true');
        }

        const workOrderNumber =
          input.workOrderNumberOverride ??
          (await allocateQualityDocumentNumber('WORK_ORDER', tx));
        const [wo] = await tx
          .insert(qcProductionWorkOrders)
          .values({
            organizationId: org.id,
            workOrderNumber,
            sourceType: input.sourceType,
            salesOrderId: input.salesOrderId ?? null,
            partId: input.partId ?? null,
            vendorId: input.vendorId ?? null,
            partNumberSnapshot: input.partNumberSnapshot,
            partDescriptionSnapshot: input.partDescriptionSnapshot,
            lotNumber: input.lotNumber ?? null,
            uom: input.uom,
            plannedQty: formatQty3(input.plannedQty),
            ownershipMode: input.authoritativeWorkOrderId ? 'MODULE_11_AUTHORITATIVE' : 'TRANSITIONAL_BRIDGE',
            authoritativeWorkOrderId: input.authoritativeWorkOrderId ?? null,
            authoritativeRoutingId: input.authoritativeRoutingId ?? null,
            status: input.initialStatus ?? 'PLANNED',
            notes: input.notes ?? null,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        const createdPhases = [];
        for (let idx = 0; idx < sortedPhases.length; idx += 1) {
          const ph = sortedPhases[idx];
          if (ph.isQcRequired === false) {
            throw ApiError.badRequest(
              `Phase ${ph.phaseNumber} (${ph.phaseCode}) cannot disable mandatory Quality Control verification`,
            );
          }
          if (ph.machineId) {
            const mach = await qualityRepository.findMachineAvailability(ph.machineId, tx);
            if (!mach.isActive || mach.status === 'RETIRED') {
              throw ApiError.conflict(`Machine ${mach.machineCode} is inactive or RETIRED`);
            }
            if (mach.blockingMaintenanceTicket) {
              throw ApiError.conflict(
                `Machine ${mach.machineCode} is locked under maintenance hold ${mach.blockingMaintenanceTicket}`,
              );
            }
          }

          const planSnap: PhasePlanSnapshot | null = await qualityRepository.buildPhasePlanSnapshotFromGate(
            org.id,
            ph.qualityGateId,
            tx,
          );

          const isFirst = idx === 0;
          const releaseFirst = isFirst && (input.releaseFirstPhase ?? true);
          const [createdPhase] = await tx
            .insert(qcProductionPhases)
            .values({
              organizationId: org.id,
              workOrderId: wo.id,
              phaseNumber: ph.phaseNumber,
              phaseCode: ph.phaseCode.trim().toUpperCase(),
              phaseName: ph.phaseName,
              machineId: ph.machineId ?? null,
              qualityGateId: ph.qualityGateId ?? null,
              checkpointType: ph.checkpointType,
              inspectionPlanSnapshotJson: planSnap,
              eligibleInputQty: releaseFirst ? formatQty3(input.plannedQty) : '0.000',
              status: releaseFirst ? 'RELEASED_TO_PRODUCTION' : 'LOCKED',
              isQcRequired: true,
              isFinalPhase: ph.isFinalPhase,
              authoritativeRoutingOperationId: ph.authoritativeRoutingOperationId ?? null,
              authoritativeWoOperationId: ph.authoritativeWoOperationId ?? null,
              releasedAt: releaseFirst ? new Date() : null,
            })
            .returning();

          const sortedStages = [...ph.stages].sort((a, b) => a.stageOrder - b.stageOrder);
          const insertedStages = [];
          for (const st of sortedStages) {
            const targetMachineId = st.machineId ?? ph.machineId ?? null;
            if (targetMachineId && st.machineId) {
              const mach = await qualityRepository.findMachineAvailability(st.machineId, tx);
              if (!mach.isActive || mach.status === 'RETIRED') {
                throw ApiError.conflict(`Stage machine ${mach.machineCode} is inactive or RETIRED`);
              }
            }
            const [createdStage] = await tx
              .insert(qcProductionStageLogs)
              .values({
                organizationId: org.id,
                workOrderId: wo.id,
                phaseId: createdPhase.id,
                stageOrder: st.stageOrder,
                stageCode: st.stageCode.trim().toUpperCase(),
                stageName: st.stageName,
                isFinalStage: st.isFinalStage,
                machineId: targetMachineId,
                status: 'PENDING',
              })
              .returning();
            insertedStages.push(createdStage);
          }

          createdPhases.push({ ...createdPhase, stages: insertedStages });
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_WORK_ORDER_CREATED',
            module: 'quality',
            entityType: 'qc_production_work_order',
            entityId: wo.id,
            updatedValues: {
              workOrderNumber: wo.workOrderNumber,
              plannedQty: wo.plannedQty,
              phaseCount: createdPhases.length,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return { workOrder: wo, phases: createdPhases };
      };
      return outerTx ? run(outerTx) : withTransaction(run);
    },

    async startPhaseStage(
      actor: QualityActorContext,
      workOrderId: string,
      phaseId: string,
      stageId: string,
      input: { machineId?: string | null; notes?: string | null },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const wo = await qualityRepository.findWorkOrderById(org.id, workOrderId, true, tx);
        if (!wo) throw ApiError.notFound('Production work order not found');
        if (wo.status === 'CANCELLED') {
          throw ApiError.conflict('Cannot execute production stages on a CANCELLED work order');
        }

        const allPhases = await qualityRepository.listPhasesForWorkOrder(wo.id, true, tx);
        const phaseIdx = allPhases.findIndex((p) => p.id === phaseId);
        if (phaseIdx === -1) throw ApiError.notFound('Production phase not found in work order');
        const phase = allPhases[phaseIdx];
        await assertAuthoritativeWorkOrderAllowsExecution(tx, wo, phase);

        if (!['RELEASED_TO_PRODUCTION', 'IN_PROGRESS'].includes(phase.status)) {
          throw ApiError.conflict(
            phase.status === 'LOCKED'
              ? `Phase ${phase.phaseNumber} (${phase.phaseName}) is LOCKED awaiting upstream Quality Control release`
              : `Phase ${phase.phaseNumber} (${phase.phaseName}) is locked in status ${phase.status} and cannot accept new production stage runs`,
          );
        }

        const eligibleQty = toFiniteNumber(phase.eligibleInputQty, 'eligibleInputQty');
        if (eligibleQty <= 0) {
          throw ApiError.conflict(
            `Phase ${phase.phaseNumber} has 0 eligible input quantity released from upstream QC`,
          );
        }

        if (phaseIdx > 0) {
          const prevPhase = allPhases[phaseIdx - 1];
          if (Number(prevPhase.qcReleasedQty) <= 0) {
            throw ApiError.conflict(
              `Phase ${phase.phaseNumber} is blocked until Phase ${prevPhase.phaseNumber} completes Quality Control release`,
            );
          }
        }

        const stages = await qualityRepository.listStagesForPhase(phase.id, true, tx);
        const stageIdx = stages.findIndex((s) => s.id === stageId);
        if (stageIdx === -1) throw ApiError.notFound('Production stage not found in phase');
        const stage = stages[stageIdx];

        if (stage.status !== 'PENDING') {
          throw ApiError.conflict(`Stage ${stage.stageCode} is already ${stage.status}`);
        }
        if (stageIdx > 0 && stages[stageIdx - 1].status !== 'COMPLETED') {
          throw ApiError.conflict(
            `Stage ${stage.stageCode} cannot start before prior stage ${stages[stageIdx - 1].stageCode} completes`,
          );
        }

        const effectiveMachineId = input.machineId ?? stage.machineId ?? phase.machineId;
        if (effectiveMachineId) {
          const mach = await qualityRepository.findMachineAvailability(effectiveMachineId, tx);
          if (!mach.isActive || mach.status === 'RETIRED') {
            throw ApiError.conflict(`Machine ${mach.machineCode} is inactive or RETIRED`);
          }
          if (mach.blockingMaintenanceTicket) {
            throw ApiError.conflict(
              `Machine ${mach.machineCode} has an active blocking maintenance hold (${mach.blockingMaintenanceTicket})`,
            );
          }
        }

        const shiftSnap = await qualityRepository.resolveUserShiftSnapshot(actor.userId, org.timezone, tx);
        const stageInputQty =
          stageIdx === 0 ? eligibleQty : toFiniteNumber(stages[stageIdx - 1].outputGoodQty, 'prior outputGoodQty');
        if (stageInputQty <= 0) {
          throw ApiError.conflict('No good input quantity available from prior stage');
        }

        const now = new Date();
        const [updatedStage] = await tx
          .update(qcProductionStageLogs)
          .set({
            status: 'IN_PROGRESS',
            machineId: effectiveMachineId ?? null,
            operatorUserId: actor.userId,
            employeeId: shiftSnap.employeeId,
            shiftId: shiftSnap.shiftId,
            shiftCodeSnapshot: shiftSnap.shiftCode,
            shiftProductionDate: shiftSnap.shiftProductionDate,
            inputQty: formatQty3(stageInputQty),
            startedAt: now,
            notes: input.notes ?? stage.notes,
            updatedAt: now,
          })
          .where(eq(qcProductionStageLogs.id, stage.id))
          .returning();

        await tx
          .update(qcProductionPhases)
          .set({ status: 'IN_PROGRESS', updatedAt: now })
          .where(eq(qcProductionPhases.id, phase.id));

        if (wo.status === 'PLANNED') {
          await tx
            .update(qcProductionWorkOrders)
            .set({ status: 'IN_PROGRESS', updatedAt: now })
            .where(eq(qcProductionWorkOrders.id, wo.id));
        }

        await syncModule11FromQualityTx(tx, wo.id, actor.userId);

        return updatedStage;
      });
    },

    async completePhaseStage(
      actor: QualityActorContext,
      workOrderId: string,
      phaseId: string,
      stageId: string,
      input: { outputGoodQty: number; operatorScrapQty: number; notes?: string | null },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const wo = await qualityRepository.findWorkOrderById(org.id, workOrderId, true, tx);
        if (!wo) throw ApiError.notFound('Production work order not found');

        const allPhases = await qualityRepository.listPhasesForWorkOrder(wo.id, true, tx);
        const phaseIdx = allPhases.findIndex((p) => p.id === phaseId);
        if (phaseIdx === -1) throw ApiError.notFound('Production phase not found');
        const phase = allPhases[phaseIdx];
        await assertAuthoritativeWorkOrderAllowsExecution(tx, wo, phase);

        if (!['RELEASED_TO_PRODUCTION', 'IN_PROGRESS'].includes(phase.status)) {
          throw ApiError.conflict(`Phase ${phase.phaseNumber} is locked (${phase.status})`);
        }

        const stages = await qualityRepository.listStagesForPhase(phase.id, true, tx);
        const stage = stages.find((s) => s.id === stageId);
        if (!stage) throw ApiError.notFound('Stage not found');
        if (stage.status !== 'IN_PROGRESS') {
          throw ApiError.conflict(`Stage ${stage.stageCode} must be IN_PROGRESS before completion`);
        }

        const stageInput = toFiniteNumber(stage.inputQty, 'stage inputQty');
        const outputGood = roundQty3(input.outputGoodQty);
        const operatorScrap = roundQty3(input.operatorScrapQty);
        if (roundQty3(outputGood + operatorScrap) > roundQty3(stageInput + 0.0005)) {
          throw ApiError.badRequest(
            `Output good (${outputGood}) + operator scrap (${operatorScrap}) cannot exceed stage input (${stageInput})`,
          );
        }

        const now = new Date();
        const [completedStage] = await tx
          .update(qcProductionStageLogs)
          .set({
            status: 'COMPLETED',
            outputGoodQty: formatQty3(outputGood),
            operatorScrapQty: formatQty3(operatorScrap),
            completedAt: now,
            notes: input.notes ?? stage.notes,
            updatedAt: now,
          })
          .where(eq(qcProductionStageLogs.id, stage.id))
          .returning();

        const totalOpScrap = roundQty3(Number(phase.operatorRejectedQty) + operatorScrap);
        const nextWoScrap = roundQty3(Number(wo.scrapQty) + operatorScrap);

        if (operatorScrap > 0) {
          await tx
            .update(qcProductionWorkOrders)
            .set({
              scrapQty: formatQty3(nextWoScrap),
              updatedAt: now,
            })
            .where(eq(qcProductionWorkOrders.id, wo.id));
        }

        if (!stage.isFinalStage) {
          await tx
            .update(qcProductionPhases)
            .set({ operatorRejectedQty: formatQty3(totalOpScrap), updatedAt: now })
            .where(eq(qcProductionPhases.id, phase.id));

          return { stage: completedStage, handover: null, inspection: null };
        }

        // Final stage of this phase completed -> LOCK phase & generate mandatory QC handover + inspection
        if (outputGood <= 0) {
          await tx
            .update(qcProductionPhases)
            .set({
              completedGoodQty: '0.000',
              operatorRejectedQty: formatQty3(totalOpScrap),
              status: 'QC_FAILED',
              lockedAt: now,
              updatedAt: now,
            })
            .where(eq(qcProductionPhases.id, phase.id));

          await syncWorkOrderCompletionIfAccounted(org.id, wo.id, tx);

          return { stage: completedStage, handover: null, inspection: null };
        }

        const nextPhase = allPhases[phaseIdx + 1] ?? null;

        await tx
          .update(qcProductionPhases)
          .set({
            completedGoodQty: formatQty3(outputGood),
            operatorRejectedQty: formatQty3(totalOpScrap),
            status: 'AWAITING_QC',
            lockedAt: now,
            updatedAt: now,
          })
          .where(eq(qcProductionPhases.id, phase.id));

        const handoverNumber = await allocateQualityDocumentNumber('QUALITY_HANDOVER', tx);
        const [handover] = await tx
          .insert(qcPhaseHandovers)
          .values({
            organizationId: org.id,
            handoverNumber,
            workOrderId: wo.id,
            phaseId: phase.id,
            nextPhaseId: nextPhase?.id ?? null,
            handoverQty: formatQty3(outputGood),
            status: 'PENDING_QC',
            handedOverByUserId: actor.userId,
            handedOverAt: now,
          })
          .returning();

        const inspectionNumber = await allocateQualityDocumentNumber('QUALITY_INSPECTION', tx);
        const planSnap = phase.inspectionPlanSnapshotJson;
        const characteristics = planSnap?.characteristics ?? [];
        const [inspection] = await tx
          .insert(qualityInspections)
          .values({
            organizationId: org.id,
            inspectionNumber,
            inspectionType: phase.checkpointType === 'FINAL_CMM' ? 'FINAL_CMM' : 'PHASE_GATE',
            checkpointType: phase.checkpointType as QcCheckpointType,
            status: 'PENDING',
            workOrderId: wo.id,
            phaseId: phase.id,
            handoverId: handover.id,
            vendorId: wo.vendorId,
            partId: wo.partId,
            machineId: completedStage.machineId ?? phase.machineId,
            qualityGateId: phase.qualityGateId,
            inspectionPlanId: planSnap?.planId ?? null,
            planRevisionSnapshot: planSnap?.revisionNumber ?? null,
            characteristicsSnapshotJson: characteristics,
            lotNumber: wo.lotNumber,
            inspectedQty: formatQty3(outputGood),
            autoEvaluationResult: characteristics.length === 0 ? 'PASS' : 'INCOMPLETE',
            inspectorUserId: actor.userId,
            inspectorEmployeeId: completedStage.employeeId,
            shiftId: completedStage.shiftId,
            shiftCodeSnapshot: completedStage.shiftCodeSnapshot,
            shiftProductionDate: completedStage.shiftProductionDate,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        await notifyQualityApprovers(
          {
            excludeUserId: actor.userId,
            title: `Phase ${phase.phaseNumber} (${wo.workOrderNumber}) Awaiting QC`,
            message: `Handover ${handoverNumber} created for ${outputGood} ${wo.uom}. Next phase remains locked until QC disposition.`,
            entityType: 'qc_phase_handover',
            entityId: handover.id,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_PHASE_HANDED_OVER_FOR_QC',
            module: 'quality',
            entityType: 'qc_phase_handover',
            entityId: handover.id,
            updatedValues: {
              handoverNumber: handover.handoverNumber,
              workOrderNumber: wo.workOrderNumber,
              phaseNumber: phase.phaseNumber,
              handoverQty: handover.handoverQty,
              inspectionNumber: inspection.inspectionNumber,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        await syncModule11FromQualityTx(tx, wo.id, actor.userId);

        return { stage: completedStage, handover, inspection };
      });
    },

    // ---- Rework & Mandatory Child Reinspection ----

    async startRework(
      actor: QualityActorContext,
      reworkOrderId: string,
      input: { assignedEmployeeId?: string | null },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [rw] = await tx
          .select()
          .from(qualityReworkOrders)
          .where(
            and(
              eq(qualityReworkOrders.id, reworkOrderId),
              eq(qualityReworkOrders.organizationId, org.id),
            ),
          )
          .for('update')
          .limit(1);
        if (!rw) throw ApiError.notFound('Rework order not found');
        if (rw.status !== 'OPEN') {
          throw ApiError.conflict(`Rework order ${rw.reworkNumber} is already ${rw.status}`);
        }

        const effectiveEmployeeId = input.assignedEmployeeId ?? rw.assignedEmployeeId ?? null;
        let assignedEmpSummary: { employeeCode: string; name: string } | null = null;
        if (effectiveEmployeeId) {
          const emp = await qualityRepository.findOperationalEmployeeForAssignment(effectiveEmployeeId, tx);
          if (!emp) throw ApiError.notFound('Assigned employee not found');
          if (!emp.isActive || emp.employmentStatus !== 'ACTIVE') {
            throw ApiError.conflict(
              `Employee ${emp.employeeCode} is not active or eligible for rework assignment`,
            );
          }
          assignedEmpSummary = {
            employeeCode: emp.employeeCode,
            name: `${emp.firstName} ${emp.lastName}`.trim(),
          };
        }

        const [updated] = await tx
          .update(qualityReworkOrders)
          .set({
            status: 'IN_PROGRESS',
            assignedEmployeeId: effectiveEmployeeId,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(qualityReworkOrders.id, rw.id))
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_REWORK_STARTED',
            module: 'quality',
            entityType: 'quality_rework_order',
            entityId: rw.id,
            previousValues: { status: rw.status, assignedEmployeeId: rw.assignedEmployeeId },
            updatedValues: {
              status: updated.status,
              assignedEmployeeId: updated.assignedEmployeeId,
              assignedEmployeeCode: assignedEmpSummary?.employeeCode ?? null,
              assignedEmployeeName: assignedEmpSummary?.name ?? null,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return updated;
      });
    },

    async completeReworkAndOpenReinspection(
      actor: QualityActorContext,
      reworkOrderId: string,
      input: { completedReworkQty: number; scrapDuringReworkQty: number; notes?: string | null },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [rw] = await tx
          .select()
          .from(qualityReworkOrders)
          .where(
            and(
              eq(qualityReworkOrders.id, reworkOrderId),
              eq(qualityReworkOrders.organizationId, org.id),
            ),
          )
          .for('update')
          .limit(1);
        if (!rw) throw ApiError.notFound('Rework order not found');
        if (!['OPEN', 'IN_PROGRESS'].includes(rw.status)) {
          throw ApiError.conflict(`Rework order ${rw.reworkNumber} cannot be completed from ${rw.status}`);
        }

        const totalRework = roundQty3(toFiniteNumber(rw.reworkQty, 'reworkQty'));
        const prevCompleted = roundQty3(toFiniteNumber(rw.completedReworkQty, 'completedReworkQty'));
        const prevScrap = roundQty3(toFiniteNumber(rw.scrapDuringReworkQty, 'scrapDuringReworkQty'));
        const outstanding = roundQty3(totalRework - prevCompleted - prevScrap);
        const completedBatch = roundQty3(input.completedReworkQty);
        const scrapBatch = roundQty3(input.scrapDuringReworkQty);
        const batchTotal = roundQty3(completedBatch + scrapBatch);

        if (batchTotal <= 0) {
          throw ApiError.badRequest('Rework batch must have completedReworkQty + scrapDuringReworkQty > 0');
        }
        if (outstanding <= 0) {
          throw ApiError.conflict(`Rework order ${rw.reworkNumber} has zero outstanding rework balance remaining`);
        }
        if (batchTotal > outstanding + 0.0005) {
          throw ApiError.conflict(
            `Rework batch quantity (${batchTotal}) exceeds outstanding rework balance (${outstanding})`,
          );
        }

        const sourceInsp = await qualityRepository.findInspectionById(org.id, rw.sourceInspectionId, true, tx);
        if (!sourceInsp) throw ApiError.notFound('Source failed inspection missing');

        const wo = await qualityRepository.findWorkOrderById(org.id, rw.workOrderId, true, tx);
        const phaseRow = rw.phaseId
          ? await qualityRepository.findPhaseById(org.id, rw.phaseId, true, tx)
          : null;
        const now = new Date();

        const newCompletedTotal = roundQty3(prevCompleted + completedBatch);
        const newScrapTotal = roundQty3(prevScrap + scrapBatch);
        const remainingAfter = roundQty3(totalRework - newCompletedTotal - newScrapTotal);
        const nextRwStatus =
          remainingAfter > 0.0005
            ? 'IN_PROGRESS'
            : newCompletedTotal > 0
              ? 'COMPLETED_AWAITING_REINSPECTION'
              : 'CLOSED';

        const [updatedRw] = await tx
          .update(qualityReworkOrders)
          .set({
            status: nextRwStatus,
            completedReworkQty: formatQty3(newCompletedTotal),
            scrapDuringReworkQty: formatQty3(newScrapTotal),
            completedByUserId: remainingAfter <= 0.0005 ? actor.userId : rw.completedByUserId,
            completedAt: remainingAfter <= 0.0005 ? now : rw.completedAt,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(qualityReworkOrders.id, rw.id))
          .returning();

        if (scrapBatch > 0) {
          await tx.insert(qualityRejections).values({
            organizationId: org.id,
            sourceType: 'IN_PROCESS',
            workOrderId: rw.workOrderId,
            phaseId: rw.phaseId,
            inspectionId: rw.sourceInspectionId,
            ncrId: rw.ncrId,
            vendorId: sourceInsp.vendorId,
            partId: sourceInsp.partId,
            rejectedQty: formatQty3(scrapBatch),
            uom: wo?.uom ?? 'NOS',
            reasonCode: 'REWORK_SCRAP',
            reasonDescription: input.notes ?? `Scrapped during rework ${rw.reworkNumber}`,
            disposition: 'REWORK_SCRAP',
            recordedByUserId: actor.userId,
          });

          if (phaseRow) {
            await tx
              .update(qcProductionPhases)
              .set({
                qcReworkQty: formatQty3(Math.max(0, roundQty3(Number(phaseRow.qcReworkQty) - scrapBatch))),
                qcScrapQty: formatQty3(roundQty3(Number(phaseRow.qcScrapQty) + scrapBatch)),
                updatedAt: now,
              })
              .where(eq(qcProductionPhases.id, phaseRow.id));
          }
          if (wo) {
            await tx
              .update(qcProductionWorkOrders)
              .set({
                reworkPendingQty: formatQty3(Math.max(0, roundQty3(Number(wo.reworkPendingQty) - scrapBatch))),
                scrapQty: formatQty3(roundQty3(Number(wo.scrapQty) + scrapBatch)),
                updatedAt: now,
              })
              .where(eq(qcProductionWorkOrders.id, wo.id));

            if (completedBatch <= 0) {
              await syncWorkOrderCompletionIfAccounted(org.id, wo.id, tx);
            }
          }
        }

        let reinspection = null;
        if (completedBatch > 0) {
          const reinspNo = await allocateQualityDocumentNumber('QUALITY_INSPECTION', tx);
          const shiftSnap = await qualityRepository.resolveUserShiftSnapshot(actor.userId, org.timezone, tx);
          const [createdReinsp] = await tx
            .insert(qualityInspections)
            .values({
              organizationId: org.id,
              inspectionNumber: reinspNo,
              inspectionType: 'REINSPECTION',
              checkpointType: sourceInsp.checkpointType,
              status: 'PENDING',
              workOrderId: sourceInsp.workOrderId,
              phaseId: sourceInsp.phaseId,
              handoverId: null, // Reinspection tracks directly against phase/WO without duplicating original handover
              parentInspectionId: sourceInsp.id,
              reworkOrderId: rw.id,
              vendorId: sourceInsp.vendorId,
              partId: sourceInsp.partId,
              machineId: sourceInsp.machineId,
              qualityGateId: sourceInsp.qualityGateId,
              inspectionPlanId: sourceInsp.inspectionPlanId,
              planRevisionSnapshot: sourceInsp.planRevisionSnapshot,
              characteristicsSnapshotJson: sourceInsp.characteristicsSnapshotJson,
              lotNumber: sourceInsp.lotNumber,
              inspectedQty: formatQty3(completedBatch),
              autoEvaluationResult:
                sourceInsp.characteristicsSnapshotJson.length === 0 ? 'PASS' : 'INCOMPLETE',
              inspectorUserId: actor.userId,
              inspectorEmployeeId: shiftSnap.employeeId,
              shiftId: shiftSnap.shiftId,
              shiftCodeSnapshot: shiftSnap.shiftCode,
              shiftProductionDate: shiftSnap.shiftProductionDate,
              remarks: `Reinspection after Rework ${rw.reworkNumber} (${completedBatch} ${wo?.uom ?? 'NOS'})`,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            })
            .returning();
          reinspection = createdReinsp;

          if (sourceInsp.status === 'REWORK_REQUIRED') {
            await tx
              .update(qualityInspections)
              .set({ status: 'REINSPECTION_PENDING', updatedBy: actor.userId, updatedAt: now })
              .where(eq(qualityInspections.id, sourceInsp.id));
          }
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_REWORK_COMPLETED',
            module: 'quality',
            entityType: 'quality_rework_order',
            entityId: rw.id,
            updatedValues: {
              reworkNumber: rw.reworkNumber,
              completedBatchQty: completedBatch,
              scrapBatchQty: scrapBatch,
              remainingReworkBalance: remainingAfter,
              reinspectionNumber: reinspection?.inspectionNumber ?? null,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        if (wo) {
          await syncModule11FromQualityTx(tx, wo.id, actor.userId);
        }

        return { reworkOrder: updatedRw, reinspection, remainingReworkBalance: remainingAfter };
      });
    },

    // ---- Held Quantity Resolution ----

    async resolveHeldQuantity(
      actor: QualityActorContext,
      workOrderId: string,
      phaseId: string,
      input: {
        resolutionType: QcHeldResolutionType;
        resolvedQty: number;
        targetPhaseId?: string | null;
        reason: string;
        rejectionReasonCode?: string;
      },
    ) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const wo = await qualityRepository.findWorkOrderById(org.id, workOrderId, true, tx);
        if (!wo) throw ApiError.notFound('Production work order not found');
        if (wo.status === 'CANCELLED') {
          throw ApiError.conflict('Cannot resolve held quantities on a CANCELLED work order');
        }

        const allPhases = await qualityRepository.listPhasesForWorkOrder(wo.id, true, tx);
        const phaseIdx = allPhases.findIndex((p) => p.id === phaseId);
        if (phaseIdx === -1) throw ApiError.notFound('Production phase not found in work order');
        const sourcePhase = allPhases[phaseIdx];

        const heldAvailable = roundQty3(toFiniteNumber(sourcePhase.qcHeldQty, 'qcHeldQty'));
        const qty = roundQty3(input.resolvedQty);
        if (heldAvailable <= 0) {
          throw ApiError.conflict(`Phase ${sourcePhase.phaseNumber} has no held quantity to resolve`);
        }
        if (qty <= 0 || qty > heldAvailable + 0.0005) {
          throw ApiError.conflict(
            `Requested release quantity (${qty}) exceeds available held quantity (${heldAvailable}) on Phase ${sourcePhase.phaseNumber}`,
          );
        }

        const now = new Date();
        let nextHeld = roundQty3(heldAvailable - qty);
        let nextReleased = roundQty3(Number(sourcePhase.qcReleasedQty));
        let nextScrap = roundQty3(Number(sourcePhase.qcScrapQty));
        const currentRework = roundQty3(Number(sourcePhase.qcReworkQty));

        let resolvedTargetPhaseId: string | null = null;
        let followUpWo: typeof qcProductionWorkOrders.$inferSelect | null = null;
        let rejectionId: string | null = null;

        if (input.resolutionType === 'RELEASE_TO_NEXT_PHASE') {
          if (sourcePhase.isFinalPhase) {
            throw ApiError.conflict('Final phase cannot release held quantities to a subsequent phase');
          }
          const nextPhase = allPhases[phaseIdx + 1];
          if (!nextPhase) {
            throw ApiError.conflict('No downstream phase exists after source phase');
          }
          if (input.targetPhaseId && input.targetPhaseId !== nextPhase.id) {
            throw ApiError.conflict(
              `Held quantities must follow sequential routing and cannot skip Phase ${nextPhase.phaseNumber}`,
            );
          }
          if (!['LOCKED', 'RELEASED_TO_PRODUCTION'].includes(nextPhase.status)) {
            throw ApiError.conflict(
              `Downstream Phase ${nextPhase.phaseNumber} is in status ${nextPhase.status}; assign held quantity to a follow-up work order instead of mutating an active phase`,
            );
          }
          const nextPhaseStages = await qualityRepository.listStagesForPhase(nextPhase.id, true, tx);
          if (nextPhaseStages.some((s) => s.status !== 'PENDING')) {
            throw ApiError.conflict(
              `Downstream Phase ${nextPhase.phaseNumber} already has non-PENDING stage logs; assign to a follow-up work order instead`,
            );
          }

          resolvedTargetPhaseId = nextPhase.id;
          nextReleased = roundQty3(nextReleased + qty);

          // Increment sourcePhase released qty BEFORE unlocking/increasing nextPhase eligibleInputQty
          await tx
            .update(qcProductionPhases)
            .set({
              qcHeldQty: formatQty3(nextHeld),
              qcReleasedQty: formatQty3(nextReleased),
              releasedAt: sourcePhase.releasedAt ?? now,
              updatedAt: now,
            })
            .where(eq(qcProductionPhases.id, sourcePhase.id));

          await tx
            .update(qcProductionPhases)
            .set({
              eligibleInputQty: formatQty3(roundQty3(Number(nextPhase.eligibleInputQty) + qty)),
              status: 'RELEASED_TO_PRODUCTION',
              releasedAt: nextPhase.releasedAt ?? now,
              updatedAt: now,
            })
            .where(eq(qcProductionPhases.id, nextPhase.id));
        } else if (input.resolutionType === 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER') {
          if (sourcePhase.isFinalPhase) {
            throw ApiError.conflict('Final phase has no downstream phases to route into a follow-up batch');
          }
          const downstreamPhases = allPhases.slice(phaseIdx + 1);
          if (downstreamPhases.length === 0) {
            throw ApiError.conflict('No downstream phases available for follow-up production allocation');
          }
          if (input.targetPhaseId && input.targetPhaseId !== downstreamPhases[0].id) {
            throw ApiError.conflict(
              `Follow-up batch must start at immediate next Phase ${downstreamPhases[0].phaseNumber}`,
            );
          }

          const followUpWoNumber = await allocateQualityDocumentNumber('WORK_ORDER', tx);
          const [createdWo] = await tx
            .insert(qcProductionWorkOrders)
            .values({
              organizationId: org.id,
              workOrderNumber: followUpWoNumber,
              sourceType: wo.sourceType,
              salesOrderId: wo.salesOrderId,
              partId: wo.partId,
              vendorId: wo.vendorId,
              partNumberSnapshot: wo.partNumberSnapshot,
              partDescriptionSnapshot: wo.partDescriptionSnapshot,
              lotNumber: wo.lotNumber,
              uom: wo.uom,
              plannedQty: formatQty3(qty),
              ownershipMode: wo.ownershipMode,
              parentWorkOrderId: wo.id,
              authoritativeWorkOrderId: wo.authoritativeWorkOrderId,
              authoritativeRoutingId: wo.authoritativeRoutingId,
              status: 'PLANNED',
              notes: `Follow-up held-quantity release from ${wo.workOrderNumber} Phase ${sourcePhase.phaseNumber}: ${input.reason}`,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            })
            .returning();
          followUpWo = createdWo;

          for (let dIdx = 0; dIdx < downstreamPhases.length; dIdx += 1) {
            const tmpl = downstreamPhases[dIdx];
            if (tmpl.machineId) {
              const mach = await qualityRepository.findMachineAvailability(tmpl.machineId, tx);
              if (!mach.isActive || mach.status === 'RETIRED') {
                throw ApiError.conflict(`Machine ${mach.machineCode} is inactive or RETIRED`);
              }
              if (mach.blockingMaintenanceTicket) {
                throw ApiError.conflict(
                  `Machine ${mach.machineCode} is locked under maintenance hold ${mach.blockingMaintenanceTicket}`,
                );
              }
            }

            const isFirstDownstream = dIdx === 0;
            const [clonedPhase] = await tx
              .insert(qcProductionPhases)
              .values({
                organizationId: org.id,
                workOrderId: createdWo.id,
                phaseNumber: tmpl.phaseNumber,
                phaseCode: tmpl.phaseCode,
                phaseName: tmpl.phaseName,
                machineId: tmpl.machineId,
                qualityGateId: tmpl.qualityGateId,
                checkpointType: tmpl.checkpointType,
                inspectionPlanSnapshotJson: tmpl.inspectionPlanSnapshotJson,
                eligibleInputQty: isFirstDownstream ? formatQty3(qty) : '0.000',
                status: isFirstDownstream ? 'RELEASED_TO_PRODUCTION' : 'LOCKED',
                isQcRequired: true,
                isFinalPhase: tmpl.isFinalPhase,
                authoritativeRoutingOperationId: tmpl.authoritativeRoutingOperationId,
                authoritativeWoOperationId: tmpl.authoritativeWoOperationId,
                releasedAt: isFirstDownstream ? now : null,
              })
              .returning();

            const tmplStages = await qualityRepository.listStagesForPhase(tmpl.id, false, tx);
            for (const st of tmplStages) {
              await tx.insert(qcProductionStageLogs).values({
                organizationId: org.id,
                workOrderId: createdWo.id,
                phaseId: clonedPhase.id,
                stageOrder: st.stageOrder,
                stageCode: st.stageCode,
                stageName: st.stageName,
                isFinalStage: st.isFinalStage,
                machineId: st.machineId,
                status: 'PENDING',
              });
            }
          }

          nextReleased = roundQty3(nextReleased + qty);
        } else {
          // SCRAP_HELD_QTY
          const [rej] = await tx
            .insert(qualityRejections)
            .values({
              organizationId: org.id,
              sourceType: sourcePhase.isFinalPhase ? 'FINAL' : 'IN_PROCESS',
              workOrderId: wo.id,
              phaseId: sourcePhase.id,
              vendorId: wo.vendorId,
              partId: wo.partId,
              rejectedQty: formatQty3(qty),
              uom: wo.uom,
              reasonCode: input.rejectionReasonCode?.trim().toUpperCase() || 'HELD_QTY_SCRAP',
              reasonDescription: input.reason,
              disposition: 'SCRAP',
              recordedByUserId: actor.userId,
            })
            .returning();
          rejectionId = rej.id;
          nextScrap = roundQty3(nextScrap + qty);

          await tx
            .update(qcProductionWorkOrders)
            .set({
              scrapQty: formatQty3(roundQty3(Number(wo.scrapQty) + qty)),
              updatedAt: now,
            })
            .where(eq(qcProductionWorkOrders.id, wo.id));
        }

        const nextPhaseStatus =
          currentRework <= 0 && nextHeld <= 0 && nextReleased > 0
            ? Math.abs(nextReleased + nextScrap - Number(sourcePhase.completedGoodQty)) < 0.001
              ? 'QC_PASSED'
              : 'PARTIALLY_RELEASED'
            : nextReleased > 0 || nextHeld > 0
              ? 'PARTIALLY_RELEASED'
              : currentRework > 0
                ? 'REWORK_IN_PROGRESS'
                : 'QC_FAILED';

        const [updatedPhase] = await tx
          .update(qcProductionPhases)
          .set({
            qcHeldQty: formatQty3(nextHeld),
            qcReleasedQty: formatQty3(nextReleased),
            qcScrapQty: formatQty3(nextScrap),
            status: nextPhaseStatus,
            releasedAt: sourcePhase.releasedAt ?? (nextReleased > 0 ? now : null),
            updatedAt: now,
          })
          .where(eq(qcProductionPhases.id, sourcePhase.id))
          .returning();

        if (input.resolutionType === 'SCRAP_HELD_QTY') {
          await syncWorkOrderCompletionIfAccounted(org.id, wo.id, tx);
        }

        const resolutionNumber = await allocateQualityDocumentNumber('QUALITY_HELD_RESOLUTION', tx);
        const [resolution] = await tx
          .insert(qcHeldQtyResolutions)
          .values({
            organizationId: org.id,
            resolutionNumber,
            workOrderId: wo.id,
            sourcePhaseId: sourcePhase.id,
            resolutionType: input.resolutionType,
            resolvedQty: formatQty3(qty),
            targetPhaseId: resolvedTargetPhaseId,
            followUpWorkOrderId: followUpWo?.id ?? null,
            rejectionId,
            reason: input.reason,
            resolvedByUserId: actor.userId,
            resolvedAt: now,
          })
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_HELD_QTY_RESOLVED',
            module: 'quality',
            entityType: 'qc_held_qty_resolution',
            entityId: resolution.id,
            updatedValues: {
              resolutionNumber: resolution.resolutionNumber,
              workOrderNumber: wo.workOrderNumber,
              sourcePhaseNumber: sourcePhase.phaseNumber,
              resolutionType: resolution.resolutionType,
              resolvedQty: resolution.resolvedQty,
              remainingHeldQty: formatQty3(nextHeld),
              followUpWorkOrderId: followUpWo?.id ?? null,
              followUpWorkOrderNumber: followUpWo?.workOrderNumber ?? null,
              targetPhaseId: resolvedTargetPhaseId,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        await syncModule11FromQualityTx(tx, wo.id, actor.userId);

        return { resolution, phase: updatedPhase, followUpWorkOrder: followUpWo };
      });
    },

    // ---- Finished Goods & Dispatch Quality Gate ----

    async assertDispatchEligible(actor: QualityActorContext, workOrderId: string, requestedDispatchQty: number) {
      const org = await qualityRepository.resolveOrganizationScope(actor.organizationId);
      const rows = await qualityRepository.listFinishedGoodsEligibility(org.id, workOrderId);
      if (rows.length === 0) {
        throw ApiError.conflict(
          'Dispatch blocked: Work order has not passed final Quality Control inspection',
        );
      }

      let available = 0;
      let heldQty = 0;
      for (const r of rows) {
        const rem = Math.max(0, Number(r.eligibility.eligibleQty) - Number(r.eligibility.dispatchedQty));
        if (r.eligibility.status === 'HOLD') {
          heldQty += rem;
        } else if (r.eligibility.status === 'ELIGIBLE') {
          available += rem;
        }
      }

      if (heldQty > 0 && available < requestedDispatchQty) {
        throw ApiError.conflict(
          'Dispatch blocked: Final Quality Control passed, but Certificate of Conformance (COC) must be issued before release',
        );
      }

      if (roundQty3(available) < roundQty3(requestedDispatchQty)) {
        throw ApiError.conflict(
          `Dispatch blocked: only ${available} quality-certified units are eligible for dispatch (requested ${requestedDispatchQty})`,
        );
      }

      return { workOrderId, availableEligibleQty: roundQty3(available) };
    },

    async authorizeDispatchRelease(actor: QualityActorContext, workOrderId: string, dispatchQty: number) {
      return withTransaction(async (tx) => {
        const org = await qualityRepository.resolveOrganizationScope(actor.organizationId, tx);
        const eligRows = await tx
          .select()
          .from(qcFinishedGoodsEligibility)
          .where(
            and(
              eq(qcFinishedGoodsEligibility.organizationId, org.id),
              eq(qcFinishedGoodsEligibility.workOrderId, workOrderId),
            ),
          )
          .orderBy(asc(qcFinishedGoodsEligibility.verifiedAt))
          .for('update');

        if (eligRows.length === 0) {
          throw ApiError.conflict(
            'Dispatch blocked: Work order has not passed final Quality Control inspection',
          );
        }

        const eligibleRows = eligRows.filter((r) => r.status === 'ELIGIBLE');
        const heldRows = eligRows.filter((r) => r.status === 'HOLD');
        const totalAvail = roundQty3(
          eligibleRows.reduce((sum, r) => sum + Math.max(0, Number(r.eligibleQty) - Number(r.dispatchedQty)), 0),
        );

        if (heldRows.length > 0 && totalAvail < roundQty3(dispatchQty)) {
          throw ApiError.conflict(
            'Dispatch blocked: Final Quality Control passed, but required Certificate of Conformance (COC) has not been issued yet',
          );
        }

        if (totalAvail < roundQty3(dispatchQty)) {
          throw ApiError.conflict(
            `Dispatch blocked: requested ${dispatchQty}, only ${totalAvail} QC-approved units remaining`,
          );
        }

        let remainingToAllocate = roundQty3(dispatchQty);
        const updatedIds: string[] = [];
        const now = new Date();
        for (const r of eligibleRows) {
          if (remainingToAllocate <= 0) break;
          const room = roundQty3(Number(r.eligibleQty) - Number(r.dispatchedQty));
          if (room <= 0) continue;
          const take = Math.min(room, remainingToAllocate);
          const nextDisp = roundQty3(Number(r.dispatchedQty) + take);
          const nextStatus = nextDisp >= roundQty3(Number(r.eligibleQty)) ? 'DISPATCHED' : 'ELIGIBLE';

          await tx
            .update(qcFinishedGoodsEligibility)
            .set({
              dispatchedQty: formatQty3(nextDisp),
              status: nextStatus,
              updatedAt: now,
            })
            .where(eq(qcFinishedGoodsEligibility.id, r.id));

          remainingToAllocate = roundQty3(remainingToAllocate - take);
          updatedIds.push(r.id);
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'QUALITY_DISPATCH_ELIGIBILITY_CONSUMED',
            module: 'quality',
            entityType: 'qc_production_work_order',
            entityId: workOrderId,
            updatedValues: { dispatchQty, eligibilityRecordIds: updatedIds },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return { workOrderId, authorizedDispatchQty: dispatchQty, updatedRecordCount: updatedIds.length };
      });
    },

    // ---- Module 8 / Module 11 Authoritative Integration Adapter ----

    async mapOperationRefToQualityPhase(params: {
      organizationId: string;
      workOrderId?: string | null;
      authoritativeWoOperationId?: string | null;
      authoritativeRoutingOperationId?: string | null;
    }) {
      const org = await qualityRepository.resolveOrganizationScope(params.organizationId);
      return qualityRepository.findPhaseByAuthoritativeOperationRef(org.id, {
        workOrderId: params.workOrderId,
        authoritativeWoOperationId: params.authoritativeWoOperationId,
        authoritativeRoutingOperationId: params.authoritativeRoutingOperationId,
      });
    },

    createIntegrationContractAdapter(params: {
      ownershipMode?: QualityOwnershipMode;
      authoritativeWorkOrderId?: string | null;
      authoritativeRoutingId?: string | null;
    } = {}): Module8Module11IntegrationContract {
      return {
        ownershipMode: params.ownershipMode ?? 'TRANSITIONAL_BRIDGE',
        authoritativeWorkOrderId: params.authoritativeWorkOrderId ?? null,
        authoritativeRoutingId: params.authoritativeRoutingId ?? null,
        mapOperationRefToQualityPhase: (lookupParams) =>
          this.mapOperationRefToQualityPhase(lookupParams),
      };
    },
  };
}

export const qualityProductionBridgeService = createQualityProductionBridgeService();
