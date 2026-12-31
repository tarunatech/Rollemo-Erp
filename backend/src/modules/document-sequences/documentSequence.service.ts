import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import type { ActorContext } from '../organization/organization.service.js';
import {
  documentSequenceRepository,
  type DocumentResetCycle,
  type DocumentSequenceRecord,
  type DocumentSequenceRepositoryContract,
  type UpsertDocumentSequenceInput,
} from './documentSequence.repository.js';

export const DEFAULT_DOCUMENT_SEQUENCES: ReadonlyArray<{
  documentType: string;
  prefix: string;
  padding: number;
  resetCycle: DocumentResetCycle;
}> = [
  { documentType: 'ENQUIRY', prefix: 'ENQ', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'RFQ', prefix: 'RFQ', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'DFM_REVIEW', prefix: 'DFM', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'COSTING_SHEET', prefix: 'COST', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'QUOTATION', prefix: 'QT', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'SALES_ORDER', prefix: 'SO', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'MATERIAL_REQUEST', prefix: 'MR', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'MRP_PLAN', prefix: 'MRP', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'PURCHASE_ORDER', prefix: 'PO', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'GOODS_RECEIPT_NOTE', prefix: 'GRN', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'WORK_ORDER', prefix: 'WO', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'QUALITY_REPORT', prefix: 'QC', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'QUALITY_INSPECTION', prefix: 'QIN', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'QUALITY_HANDOVER', prefix: 'QCH', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'QUALITY_REWORK', prefix: 'RWK', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'QUALITY_NCR', prefix: 'NCR', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'QUALITY_CAPA', prefix: 'CAPA', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'QUALITY_COC', prefix: 'COC', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'QUALITY_HELD_RESOLUTION', prefix: 'QHR', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'DELIVERY_CHALLAN', prefix: 'DC', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'INVOICE', prefix: 'INV', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'PURCHASE_INVOICE', prefix: 'PINV', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'CUSTOMER_PAYMENT', prefix: 'RCPT', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'VENDOR_PAYMENT', prefix: 'VPAY', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'VENDOR', prefix: 'VND', padding: 5, resetCycle: 'NONE' },
  { documentType: 'BOM', prefix: 'BOM', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'ROUTING', prefix: 'RTG', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'MAINTENANCE_ORDER', prefix: 'MNT', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'MACHINE_DOWNTIME', prefix: 'DT', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'INVENTORY_LOT', prefix: 'LOT', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'INVENTORY_RECEIPT', prefix: 'IRN', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'INVENTORY_RECEIPT_REVERSAL', prefix: 'IRR', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'INVENTORY_RESERVATION', prefix: 'IRV', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'INVENTORY_ISSUE', prefix: 'ISS', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'INVENTORY_ISSUE_REVERSAL', prefix: 'IIR', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'INVENTORY_RETURN', prefix: 'IRT', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'INVENTORY_RETURN_REVERSAL', prefix: 'ITR', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'INVENTORY_SUPPLIER_RETURN', prefix: 'ISR', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'INVENTORY_ADJUSTMENT', prefix: 'IAD', padding: 6, resetCycle: 'CALENDAR_YEAR' },
  { documentType: 'INVENTORY_LEDGER', prefix: 'ITX', padding: 6, resetCycle: 'CALENDAR_YEAR' },
];

export function computePeriodLabel(
  resetCycle: DocumentResetCycle,
  now: Date = new Date(),
  financialYearStartMonth = 4,
): string {
  if (resetCycle === 'NONE') {
    return 'GLOBAL';
  }

  const year = now.getUTCFullYear();
  if (resetCycle === 'CALENDAR_YEAR') {
    return String(year);
  }

  // FINANCIAL_YEAR (e.g. April 2026 -> 2026-27)
  const month = now.getUTCMonth() + 1;
  const startYear = month >= financialYearStartMonth ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endYearShort}`;
}

export function formatDocumentNumber(
  prefix: string,
  period: string,
  sequenceNumber: number,
  padding: number,
): string {
  const padded = String(sequenceNumber).padStart(padding, '0');
  if (period === 'GLOBAL' || !period) {
    return `${prefix}-${padded}`;
  }
  return `${prefix}-${period}-${padded}`;
}

export interface DocumentSequenceServiceDependencies {
  sequenceRepo?: DocumentSequenceRepositoryContract;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  now?: () => Date;
}

export function createDocumentSequenceService(deps: DocumentSequenceServiceDependencies = {}) {
  const repo = deps.sequenceRepo ?? documentSequenceRepository;
  const audit = deps.auditService ?? auditLogService;
  const runTx = deps.runInTransaction ?? withTransaction;
  const nowFn = deps.now ?? (() => new Date());

  async function ensureDefaultsSeeded(): Promise<DocumentSequenceRecord[]> {
    const existing = await repo.list();
    const existingTypes = new Set(existing.map((s) => s.documentType));
    const missing = DEFAULT_DOCUMENT_SEQUENCES.filter((d) => !existingTypes.has(d.documentType));

    if (missing.length === 0) {
      return existing;
    }

    const now = nowFn();
    await runTx(async (tx) => {
      for (const def of missing) {
        if (repo.insertIfNotExists) {
          await repo.insertIfNotExists(
            {
              documentType: def.documentType,
              prefix: def.prefix,
              padding: def.padding,
              resetCycle: def.resetCycle,
              currentPeriod: computePeriodLabel(def.resetCycle, now),
              nextNumber: 1,
              isActive: true,
            },
            tx,
          );
        } else {
          const found = await repo.findByType(def.documentType, tx);
          if (!found) {
            await repo.upsert(
              {
                documentType: def.documentType,
                prefix: def.prefix,
                padding: def.padding,
                resetCycle: def.resetCycle,
                currentPeriod: computePeriodLabel(def.resetCycle, now),
                nextNumber: 1,
                isActive: true,
              },
              tx,
            );
          }
        }
      }
    });

    return repo.list();
  }

  return {
    async listSequences(): Promise<DocumentSequenceRecord[]> {
      return repo.list();
    },

    ensureDefaultsSeeded,

    async upsertSequence(
      input: UpsertDocumentSequenceInput,
      actor: ActorContext,
    ): Promise<DocumentSequenceRecord> {
      return runTx(async (tx) => {
        const normalizedType = input.documentType.trim().toUpperCase();
        const previous = await repo.findByType(normalizedType, tx);
        const saved = await repo.upsert(
          {
            ...input,
            documentType: normalizedType,
            prefix: input.prefix.trim().toUpperCase(),
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: previous ? 'DOCUMENT_SEQUENCE_UPDATED' : 'DOCUMENT_SEQUENCE_CREATED',
            module: 'document_sequences',
            entityType: 'document_sequence',
            entityId: saved.id,
            previousValues: previous ? (previous as unknown as Record<string, unknown>) : null,
            updatedValues: saved as unknown as Record<string, unknown>,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return saved;
      });
    },

    /**
     * Allocates the next formatted document number in a transaction-safe manner
     * using `SELECT ... FOR UPDATE` row locking.
     */
    async allocateNextNumber(
      documentType: string,
      options: { tx?: DatabaseTransaction; financialYearStartMonth?: number } = {},
    ): Promise<{ documentNumber: string; sequenceNumber: number; period: string }> {
      const normalizedType = documentType.trim().toUpperCase();

      const executeAllocation = async (tx: DatabaseTransaction) => {
        const locked = await repo.findByTypeForUpdate(normalizedType, tx);
        if (!locked) {
          throw ApiError.notFound(`Document sequence "${normalizedType}" is not configured`);
        }
        if (!locked.isActive) {
          throw ApiError.badRequest(`Document sequence "${normalizedType}" is inactive`);
        }

        const targetPeriod = computePeriodLabel(
          locked.resetCycle,
          nowFn(),
          options.financialYearStartMonth ?? 4,
        );

        const allocatedNumber = locked.currentPeriod === targetPeriod ? locked.nextNumber : 1;
        const formatted = formatDocumentNumber(
          locked.prefix,
          targetPeriod,
          allocatedNumber,
          locked.padding,
        );

        await repo.advanceSequence(locked.id, targetPeriod, allocatedNumber + 1, tx);

        return {
          documentNumber: formatted,
          sequenceNumber: allocatedNumber,
          period: targetPeriod,
        };
      };

      if (options.tx) {
        return executeAllocation(options.tx);
      }
      return runTx(executeAllocation);
    },
  };
}

export const documentSequenceService = createDocumentSequenceService();
