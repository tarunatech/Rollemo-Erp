import { eq } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import { customers, enquiries, rfqItems, rfqs } from '../../database/schema/index.js';

export type CommercialOwnerType = 'CUSTOMER' | 'ENQUIRY' | 'RFQ' | 'RFQ_ITEM';

export type DocumentAccessPurpose =
  | 'READ'
  | 'UPLOAD'
  | 'DRAWING_REVISION_UPLOAD'
  | 'DELETE';

export interface DocumentOwnerContext {
  ownerType: CommercialOwnerType;
  ownerId: string;
  expectedCustomerId?: string;
  expectedRfqId?: string;
  purpose?: DocumentAccessPurpose;
}

export interface ResolvedDocumentOwner {
  ownerType: CommercialOwnerType;
  ownerId: string;
  customerId: string;
  enquiryId: string | null;
  rfqId: string | null;
  isUploadAllowed: boolean;
  uploadBlockedReason?: string | null;
}

const TERMINAL_ENQUIRY_STATUSES = new Set(['WON', 'LOST', 'CLOSED', 'CANCELLED']);
const TERMINAL_RFQ_STATUSES = new Set(['CLOSED', 'CANCELLED']);
const DOWNSTREAM_RESERVED_RFQ_STATUSES = new Set(['COSTING_READY', 'QUOTED']);
const PROTECTED_RFQ_ITEM_STATUSES = new Set(['DFM_APPROVED', 'COSTED', 'QUOTED']);

export interface OwnershipAdapter {
  readonly ownerType: CommercialOwnerType;
  resolveAndVerify(
    context: DocumentOwnerContext,
    tx?: DbExecutor,
  ): Promise<ResolvedDocumentOwner | null>;
}

export interface OwnershipRegistryContract {
  resolveAndVerifyOwner(
    context: DocumentOwnerContext,
    tx?: DbExecutor,
  ): Promise<ResolvedDocumentOwner | null>;
}

export function getRequiredEntityReadPermission(ownerType: CommercialOwnerType): string {
  switch (ownerType) {
    case 'CUSTOMER':
      return 'crm.customers.read';
    case 'ENQUIRY':
      return 'enquiries.records.read';
    case 'RFQ':
    case 'RFQ_ITEM':
      return 'rfqs.records.read';
  }
}

export function createCommercialOwnershipRegistry(
  getExecutor: () => DbExecutor = () => getDb(),
  customAdapters: Partial<Record<CommercialOwnerType, OwnershipAdapter>> = {},
): OwnershipRegistryContract {
  const defaultAdapters: Record<CommercialOwnerType, OwnershipAdapter> = {
    CUSTOMER: {
      ownerType: 'CUSTOMER',
      async resolveAndVerify(ctx, tx) {
        if (ctx.expectedCustomerId && ctx.expectedCustomerId !== ctx.ownerId) {
          return null;
        }
        const executor = tx ?? getExecutor();
        const [row] = await executor
          .select({ id: customers.id, isActive: customers.isActive })
          .from(customers)
          .where(eq(customers.id, ctx.ownerId))
          .limit(1);
        if (!row) return null;
        return {
          ownerType: 'CUSTOMER',
          ownerId: row.id,
          customerId: row.id,
          enquiryId: null,
          rfqId: null,
          isUploadAllowed: row.isActive,
          uploadBlockedReason: row.isActive
            ? null
            : 'Cannot upload documents to an inactive customer',
        };
      },
    },

    ENQUIRY: {
      ownerType: 'ENQUIRY',
      async resolveAndVerify(ctx, tx) {
        const executor = tx ?? getExecutor();
        const [row] = await executor
          .select({ id: enquiries.id, customerId: enquiries.customerId, status: enquiries.status })
          .from(enquiries)
          .where(eq(enquiries.id, ctx.ownerId))
          .limit(1);
        if (!row) return null;
        if (ctx.expectedCustomerId && row.customerId !== ctx.expectedCustomerId) {
          return null;
        }
        const uploadAllowed = !TERMINAL_ENQUIRY_STATUSES.has(row.status);
        return {
          ownerType: 'ENQUIRY',
          ownerId: row.id,
          customerId: row.customerId,
          enquiryId: row.id,
          rfqId: null,
          isUploadAllowed: uploadAllowed,
          uploadBlockedReason: uploadAllowed
            ? null
            : `Cannot upload documents to an enquiry in terminal status ${row.status}`,
        };
      },
    },

    RFQ: {
      ownerType: 'RFQ',
      async resolveAndVerify(ctx, tx) {
        const executor = tx ?? getExecutor();
        const [row] = await executor
          .select({
            id: rfqs.id,
            customerId: rfqs.customerId,
            enquiryId: rfqs.enquiryId,
            status: rfqs.status,
          })
          .from(rfqs)
          .where(eq(rfqs.id, ctx.ownerId))
          .limit(1);
        if (!row) return null;
        if (ctx.expectedCustomerId && row.customerId !== ctx.expectedCustomerId) {
          return null;
        }
        const isRfqTerminal = TERMINAL_RFQ_STATUSES.has(row.status);
        const isRfqDownstreamReserved = DOWNSTREAM_RESERVED_RFQ_STATUSES.has(row.status);
        const uploadAllowed = !isRfqTerminal && !isRfqDownstreamReserved;
        const uploadBlockedReason = isRfqTerminal
          ? `Cannot upload documents to an RFQ in terminal status ${row.status}`
          : isRfqDownstreamReserved
            ? `Cannot upload ordinary attachments to an RFQ in downstream-reserved status ${row.status}`
            : null;
        return {
          ownerType: 'RFQ',
          ownerId: row.id,
          customerId: row.customerId,
          enquiryId: row.enquiryId,
          rfqId: row.id,
          isUploadAllowed: uploadAllowed,
          uploadBlockedReason,
        };
      },
    },

    RFQ_ITEM: {
      ownerType: 'RFQ_ITEM',
      async resolveAndVerify(ctx, tx) {
        const executor = tx ?? getExecutor();
        const [row] = await executor
          .select({
            id: rfqItems.id,
            rfqId: rfqItems.rfqId,
            itemStatus: rfqItems.status,
            customerId: rfqs.customerId,
            enquiryId: rfqs.enquiryId,
            rfqStatus: rfqs.status,
          })
          .from(rfqItems)
          .innerJoin(rfqs, eq(rfqs.id, rfqItems.rfqId))
          .where(eq(rfqItems.id, ctx.ownerId))
          .limit(1);
        if (!row) return null;
        if (ctx.expectedRfqId && row.rfqId !== ctx.expectedRfqId) {
          return null;
        }
        if (ctx.expectedCustomerId && row.customerId !== ctx.expectedCustomerId) {
          return null;
        }
        const isRfqTerminal = TERMINAL_RFQ_STATUSES.has(row.rfqStatus);
        const isRfqDownstreamReserved = DOWNSTREAM_RESERVED_RFQ_STATUSES.has(row.rfqStatus);
        const isItemCancelled = row.itemStatus === 'CANCELLED';
        const isItemProtected = PROTECTED_RFQ_ITEM_STATUSES.has(row.itemStatus);
        const isRevisionFlow = ctx.purpose === 'DRAWING_REVISION_UPLOAD';

        let uploadAllowed = true;
        let uploadBlockedReason: string | null = null;

        if (isRfqTerminal) {
          uploadAllowed = false;
          uploadBlockedReason = `Cannot upload documents to an RFQ item whose parent RFQ is ${row.rfqStatus}`;
        } else if (isItemCancelled) {
          uploadAllowed = false;
          uploadBlockedReason = 'Cannot upload documents to a cancelled RFQ item';
        } else if (isRevisionFlow) {
          // Drawing revisions may be prepared up through COSTED/COSTING_READY until quoted
          if (row.rfqStatus === 'QUOTED') {
            uploadAllowed = false;
            uploadBlockedReason =
              'Cannot upload drawing revisions to an RFQ item whose parent RFQ is QUOTED';
          } else if (row.itemStatus === 'QUOTED') {
            uploadAllowed = false;
            uploadBlockedReason = `Cannot upload drawing revisions to an RFQ item in downstream status ${row.itemStatus}`;
          }
        } else if (isRfqDownstreamReserved) {
          uploadAllowed = false;
          uploadBlockedReason = `Cannot upload ordinary attachments to an RFQ item whose parent RFQ is ${row.rfqStatus}`;
        } else if (isItemProtected) {
          uploadAllowed = false;
          uploadBlockedReason = `Cannot upload ordinary attachments to an RFQ item in downstream status ${row.itemStatus}; use the controlled engineering drawing revision workflow`;
        }

        return {
          ownerType: 'RFQ_ITEM',
          ownerId: row.id,
          customerId: row.customerId,
          enquiryId: row.enquiryId,
          rfqId: row.rfqId,
          isUploadAllowed: uploadAllowed,
          uploadBlockedReason,
        };
      },
    },
  };

  return {
    async resolveAndVerifyOwner(context, tx) {
      const adapter = customAdapters[context.ownerType] ?? defaultAdapters[context.ownerType];
      if (!adapter) {
        return null;
      }
      return adapter.resolveAndVerify(context, tx);
    },
  };
}

export const commercialOwnershipRegistry = createCommercialOwnershipRegistry();
