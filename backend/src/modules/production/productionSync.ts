import { and, asc, eq, sql } from 'drizzle-orm';
import { schema, type DatabaseTransaction } from '../../database/index.js';
import type { WorkOrderOperationStatus } from './production.types.js';

const {
  productionWorkOrders,
  qcProductionPhases,
  qcProductionWorkOrders,
  workOrderOperations,
  workOrderStatusHistory,
} = schema;

function mapQcPhaseStatusToWoOpStatus(
  qcStatus: string,
  currentWoOpStatus: WorkOrderOperationStatus,
  woStatus: string,
): WorkOrderOperationStatus {
  if (woStatus === 'CANCELLED') return 'CANCELLED';

  switch (qcStatus) {
    case 'LOCKED':
      return 'LOCKED';
    case 'RELEASED_TO_PRODUCTION':
      if (currentWoOpStatus === 'IN_PROGRESS' || currentWoOpStatus === 'PAUSED') {
        return currentWoOpStatus;
      }
      return 'READY';
    case 'IN_PROGRESS':
      return currentWoOpStatus === 'PAUSED' ? 'PAUSED' : 'IN_PROGRESS';
    case 'AWAITING_QC':
      return 'AWAITING_QC';
    case 'PARTIALLY_RELEASED':
      return 'QC_PARTIALLY_RELEASED';
    case 'QC_PASSED':
      return 'QC_RELEASED';
    case 'REWORK_IN_PROGRESS':
    case 'QC_FAILED':
      return 'ON_HOLD';
    default:
      return currentWoOpStatus;
  }
}

/**
 * Synchronizes Module 11 authoritative Work Order and Operation quantities/statuses
 * from Module 18 QC ledger tables inside the caller's PostgreSQL transaction.
 */
export async function syncModule11FromQualityTx(
  tx: DatabaseTransaction,
  qcWorkOrderId: string,
  changedByUserId?: string | null,
): Promise<void> {
  const [qcWo] = await tx
    .select()
    .from(qcProductionWorkOrders)
    .where(eq(qcProductionWorkOrders.id, qcWorkOrderId))
    .limit(1);

  if (!qcWo || qcWo.ownershipMode !== 'MODULE_11_AUTHORITATIVE' || !qcWo.authoritativeWorkOrderId) {
    return;
  }

  const [prodWo] = await tx
    .select()
    .from(productionWorkOrders)
    .where(
      and(
        eq(productionWorkOrders.id, qcWo.authoritativeWorkOrderId),
        eq(productionWorkOrders.organizationId, qcWo.organizationId),
      ),
    )
    .for('update')
    .limit(1);

  if (!prodWo) return;
  if (
    qcWo.parentWorkOrderId !== null ||
    (prodWo.qcWorkOrderId && prodWo.qcWorkOrderId !== qcWo.id)
  ) {
    return;
  }

  const qcPhases = await tx
    .select()
    .from(qcProductionPhases)
    .where(eq(qcProductionPhases.workOrderId, qcWo.id))
    .orderBy(asc(qcProductionPhases.phaseNumber));

  const qcPhaseById = new Map(qcPhases.map((p) => [p.id, p]));
  const qcPhaseByAuthOpId = new Map(
    qcPhases
      .filter((p) => Boolean(p.authoritativeWoOperationId))
      .map((p) => [p.authoritativeWoOperationId!, p]),
  );

  const woOps = await tx
    .select()
    .from(workOrderOperations)
    .where(eq(workOrderOperations.workOrderId, prodWo.id))
    .orderBy(asc(workOrderOperations.operationSequence))
    .for('update');

  const now = new Date();
  let hasActiveExecution = false;

  // Update sequentially by operationSequence so upstream qcAcceptedQty is committed before downstream eligibleInputQty
  for (const op of woOps) {
    const qcPhase =
      (op.qcPhaseId ? qcPhaseById.get(op.qcPhaseId) : undefined) ??
      qcPhaseByAuthOpId.get(op.id);
    if (!qcPhase) continue;

    let nextOpStatus = mapQcPhaseStatusToWoOpStatus(
      qcPhase.status,
      op.status as WorkOrderOperationStatus,
      prodWo.status,
    );

    const accepted = Number(qcPhase.qcReleasedQty);
    const held = Number(qcPhase.qcHeldQty);
    const rework = Number(qcPhase.qcReworkQty);
    const syncedGoodNum = Math.max(Number(op.actualGoodQty), Number(qcPhase.completedGoodQty));
    const syncedScrapNum = Math.max(Number(op.actualScrapQty), Number(qcPhase.operatorRejectedQty));
    const eligible = Number(qcPhase.eligibleInputQty);

    if (qcPhase.status === 'REWORK_IN_PROGRESS' && accepted > 0) {
      nextOpStatus = 'QC_PARTIALLY_RELEASED';
    } else if (
      nextOpStatus === 'QC_RELEASED' &&
      (rework > 0.0005 ||
        held > 0.0005 ||
        accepted + Number(qcPhase.qcScrapQty) + syncedScrapNum < eligible - 0.0005)
    ) {
      nextOpStatus = 'QC_PARTIALLY_RELEASED';
    } else if (
      nextOpStatus === 'QC_PARTIALLY_RELEASED' &&
      accepted + Number(qcPhase.qcScrapQty) + syncedScrapNum < eligible - 0.0005 &&
      rework === 0 &&
      held === 0 &&
      (op.status === 'IN_PROGRESS' || op.status === 'READY')
    ) {
      nextOpStatus = op.status as WorkOrderOperationStatus;
    }

    if (['IN_PROGRESS', 'AWAITING_QC', 'QC_PARTIALLY_RELEASED'].includes(nextOpStatus)) {
      hasActiveExecution = true;
    }

    const nextEligibleStr =
      op.operationSequence === woOps[0]?.operationSequence
        ? op.eligibleInputQty
        : qcPhase.eligibleInputQty;

    const syncedGoodStr = Math.min(Number(nextEligibleStr), syncedGoodNum).toFixed(3);
    const syncedScrapStr = syncedScrapNum.toFixed(3);

    await tx
      .update(workOrderOperations)
      .set({
        qcPhaseId: op.qcPhaseId ?? qcPhase.id,
        eligibleInputQty: nextEligibleStr,
        startedQty:
          Number(op.startedQty) > 0 || Number(syncedGoodStr) > 0 || Number(syncedScrapStr) > 0
            ? nextEligibleStr
            : op.startedQty,
        actualGoodQty: syncedGoodStr,
        actualScrapQty: syncedScrapStr,
        qcAcceptedQty: qcPhase.qcReleasedQty,
        qcReworkQty: qcPhase.qcReworkQty,
        qcRejectedQty: qcPhase.qcScrapQty,
        qcHeldQty: qcPhase.qcHeldQty,
        status: nextOpStatus,
        completedAt:
          nextOpStatus === 'QC_RELEASED' && !op.completedAt ? now : op.completedAt,
        updatedAt: now,
      })
      .where(eq(workOrderOperations.id, op.id));

    if (nextOpStatus !== op.status) {
      await tx.insert(workOrderStatusHistory).values({
        organizationId: prodWo.organizationId,
        workOrderId: prodWo.id,
        operationId: op.id,
        eventType: 'OPERATION_QC_SYNC',
        fromStatus: op.status,
        toStatus: nextOpStatus,
        reason: `Synchronized from Quality phase #${qcPhase.phaseNumber} (${qcPhase.status})`,
        metadataJson: {
          qcPhaseId: qcPhase.id,
          qcPhaseStatus: qcPhase.status,
          acceptedQty: qcPhase.qcReleasedQty,
          reworkQty: qcPhase.qcReworkQty,
          rejectedQty: qcPhase.qcScrapQty,
          heldQty: qcPhase.qcHeldQty,
          eligibleInputQty: nextEligibleStr,
          actualGoodQty: Number(syncedGoodStr),
        },
        changedByUserId: changedByUserId ?? null,
        changedAt: now,
      });
    }
  }

  let nextWoStatus = prodWo.status;
  let nextCompletedAt = prodWo.completedAt;
  if (prodWo.status !== 'CANCELLED') {
    if (qcWo.status === 'COMPLETED') {
      nextWoStatus = 'COMPLETED';
      nextCompletedAt = prodWo.completedAt ?? now;
    } else if (prodWo.status === 'RELEASED' && hasActiveExecution) {
      nextWoStatus = 'IN_PROGRESS';
    }
  }

  await tx
    .update(productionWorkOrders)
    .set({
      completedGoodQty: qcWo.releasedGoodQty,
      reworkQty: qcWo.reworkPendingQty,
      scrapQty: qcWo.scrapQty,
      status: nextWoStatus,
      completedAt: nextCompletedAt,
      updatedBy: changedByUserId ?? prodWo.updatedBy,
      updatedAt: now,
    })
    .where(eq(productionWorkOrders.id, prodWo.id));

  if (nextWoStatus !== prodWo.status) {
    await tx.insert(workOrderStatusHistory).values({
      organizationId: prodWo.organizationId,
      workOrderId: prodWo.id,
      operationId: null,
      eventType: nextWoStatus === 'COMPLETED' ? 'WORK_ORDER_COMPLETED' : 'WORK_ORDER_QC_SYNC',
      fromStatus: prodWo.status,
      toStatus: nextWoStatus,
      reason:
        nextWoStatus === 'COMPLETED'
          ? 'All planned quantities accounted for and cleared through final Quality Control gate'
          : `Synchronized from Quality Work Order (${qcWo.status})`,
      metadataJson: {
        qcWorkOrderId: qcWo.id,
        releasedGoodQty: qcWo.releasedGoodQty,
        scrapQty: qcWo.scrapQty,
        reworkPendingQty: qcWo.reworkPendingQty,
      },
      changedByUserId: changedByUserId ?? null,
      changedAt: now,
    });
  }
}

export async function ensureProductionDocumentSequences(tx: DatabaseTransaction): Promise<void> {
  await tx.execute(sql`
    INSERT INTO document_sequences (document_type, prefix, next_number, padding, reset_cycle, current_period, is_active)
    VALUES
      ('WORK_ORDER', 'WO', 1, 6, 'CALENDAR_YEAR', to_char(CURRENT_DATE, 'YYYY'), true),
      ('PRODUCTION_ENTRY', 'PE', 1, 6, 'CALENDAR_YEAR', to_char(CURRENT_DATE, 'YYYY'), true)
    ON CONFLICT (document_type) DO NOTHING
  `);
}
