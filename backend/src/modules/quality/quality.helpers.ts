import { sql } from 'drizzle-orm';
import { type DatabaseTransaction } from '../../database/index.js';
import {
  DEFAULT_DOCUMENT_SEQUENCES,
  documentSequenceService,
} from '../document-sequences/documentSequence.service.js';
import { notificationService } from '../notifications/notification.service.js';
import { qualityRepository } from './quality.repository.js';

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
