import { and, eq, inArray, sql } from 'drizzle-orm';
import { schema, type DatabaseTransaction } from '../../database/index.js';
import {
  DEFAULT_DOCUMENT_SEQUENCES,
  documentSequenceService,
} from '../document-sequences/documentSequence.service.js';
import { notificationService } from '../notifications/notification.service.js';
import { qualityRepository } from './quality.repository.js';

const { qcPhaseHandovers, qcProductionPhases, qcProductionWorkOrders } = schema;

/**
 * Ensures the document sequence exists and allocates the next sequence number under row lock.
 */
export async function allocateQualityDocumentNumber(
  documentType: string,
  tx: DatabaseTransaction,
): Promise<string> {
  const def = DEFAULT_DOCUMENT_SEQUENCES.find((d) => d.documentType === documentType);
  if (def) {
    await tx.execute(sql`
      INSERT INTO document_sequences (document_type, prefix, next_number, padding, reset_cycle, current_period, is_active)
      VALUES (${def.documentType}, ${def.prefix}, 1, ${def.padding}, ${def.resetCycle}, to_char(CURRENT_DATE, 'YYYY'), true)
      ON CONFLICT (document_type) DO NOTHING
    `);
  }
  const { documentNumber } = await documentSequenceService.allocateNextNumber(documentType, { tx });
  return documentNumber;
}

export async function notifyQualityApprovers(
  params: {
    excludeUserId: string;
    title: string;
    message: string;
    entityType: string;
    entityId: string;
  },
  tx: DatabaseTransaction,
): Promise<void> {
  const recipients = await qualityRepository.findQualityApproverUserIds(params.excludeUserId, tx);
  for (const userId of recipients) {
    await notificationService.createNotification(
      {
        recipientUserId: userId,
        category: 'SYSTEM',
        title: params.title,
        message: params.message,
        entityType: params.entityType,
        entityId: params.entityId,
      },
      tx,
    );
  }
}

/**
 * Transitions a Quality-governed Production Work Order to COMPLETED once every planned unit
 * is accounted for (releasedGoodQty + scrapQty >= plannedQty) and no rework, held balance,
 * open QC handovers, or in-progress/awaiting-QC phases remain.
 */
export async function syncWorkOrderCompletionIfAccounted(
  organizationId: string,
  workOrderId: string,
  tx: DatabaseTransaction,
): Promise<boolean> {
  const [wo] = await tx
    .select()
    .from(qcProductionWorkOrders)
    .where(
      and(
        eq(qcProductionWorkOrders.id, workOrderId),
        eq(qcProductionWorkOrders.organizationId, organizationId),
      ),
    )
    .for('update')
    .limit(1);

  if (!wo || wo.status === 'CANCELLED') return false;

  const phases = await tx
    .select()
    .from(qcProductionPhases)
    .where(eq(qcProductionPhases.workOrderId, wo.id));

  const openHandovers = await tx
    .select({ id: qcPhaseHandovers.id })
    .from(qcPhaseHandovers)
    .where(
      and(
        eq(qcPhaseHandovers.workOrderId, wo.id),
        inArray(qcPhaseHandovers.status, ['PENDING_QC', 'IN_INSPECTION']),
      ),
    )
    .limit(1);

  const plannedQty = Number(wo.plannedQty);
  const releasedGood = Number(wo.releasedGoodQty);
  const scrapQty = Number(wo.scrapQty);
  const reworkPending = Number(wo.reworkPendingQty);
  const totalHeld = phases.reduce((sum, p) => sum + Number(p.qcHeldQty ?? 0), 0);
  const hasActivePhase = phases.some((p) =>
    ['IN_PROGRESS', 'AWAITING_QC', 'REWORK_IN_PROGRESS'].includes(p.status),
  );

  const isFullyAccounted =
    reworkPending <= 0.0005 &&
    totalHeld <= 0.0005 &&
    openHandovers.length === 0 &&
    !hasActivePhase &&
    releasedGood + scrapQty >= plannedQty - 0.0005;

  if (isFullyAccounted && wo.status !== 'COMPLETED') {
    await tx
      .update(qcProductionWorkOrders)
      .set({ status: 'COMPLETED', updatedAt: new Date() })
      .where(eq(qcProductionWorkOrders.id, wo.id));
    return true;
  }

  return false;
}
