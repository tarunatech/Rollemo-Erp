import { and, eq, sql } from 'drizzle-orm';
import type { Readable } from 'node:stream';
import { Readable as NodeReadable } from 'node:stream';
import { withTransaction, type DatabaseTransaction, type DbExecutor } from '../../database/index.js';
import {
  salesOrderDeliverySchedules,
  salesOrderHeaders,
  salesOrderItems,
  salesOrderStatusHistory,
  type SalesOrderAmendmentProposedChanges,
} from '../../database/schema/salesOrders.schema.js';
import type { AuthenticatedUser, PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { parseDecimalScaled, formatScaled } from '../costing/costing.calculator.js';
import { documentSequenceService } from '../document-sequences/documentSequence.service.js';
import {
  buildSafeContentDisposition,
  getDefaultLocalStorageProvider,
} from '../documents/document.service.js';
import type { StorageProvider, StorageProviderName } from '../documents/storage/storageProvider.js';
import type { StreamedUploadResult } from '../documents/uploadStream.service.js';
import type { ActorContext } from '../organization/organization.service.js';
import type { QuotationTermCategory } from '../quotations/quotation.repository.js';
import type { QuotationTaxTreatment } from '../quotations/quotation.types.js';
import { calculateSalesOrderTotals } from './salesOrder.calculator.js';
import {
  salesOrderRepository,
  type SalesOrderAmendmentRecord,
  type SalesOrderDeliveryScheduleRecord,
  type SalesOrderDetailRecord,
  type SalesOrderDocumentRecord,
  type SalesOrderHeaderRecord,
  type SalesOrderItemRecord,
  type SalesOrderListFilters,
  type SalesOrderListItemRecord,
  type SalesOrderRepositoryContract,
  type SalesOrderRevisionRecord,
  type SalesOrderStatusHistoryRecord,
} from './salesOrder.repository.js';
import {
  salesOrderPdfService,
  type RenderedSalesOrderPdfResult,
  type SalesOrderPdfService,
} from './salesOrderPdf.service.js';
import {
  AMENDABLE_SALES_ORDER_STATUSES,
  SALES_ORDER_LIFECYCLE_TRANSITIONS,
  TERMINAL_SALES_ORDER_STATUSES,
  type SalesOrderDocumentKind,
  type SalesOrderFulfillmentProgressContract,
  type SalesOrderPreHoldStatus,
  type SalesOrderStatus,
} from './salesOrder.types.js';
import {
  approveAmendmentInputSchema,
  approveSalesOrderInputSchema,
  cancelSalesOrderInputSchema,
  confirmSalesOrderInputSchema,
  createSalesOrderInputSchema,
  holdSalesOrderInputSchema,
  listSalesOrdersQuerySchema,
  parseSalesOrderCommand,
  rejectAmendmentInputSchema,
  rejectSalesOrderInputSchema,
  requestAmendmentInputSchema,
  resumeSalesOrderInputSchema,
  submitSalesOrderInputSchema,
  updateDraftSalesOrderInputSchema,
  upsertItemDeliverySchedulesInputSchema,
  type ApproveAmendmentServiceInput,
  type ApproveSalesOrderServiceInput,
  type CancelSalesOrderServiceInput,
  type ConfirmSalesOrderServiceInput,
  type CreateSalesOrderServiceInput,
  type HoldSalesOrderServiceInput,
  type ListSalesOrdersQuery,
  type RejectAmendmentServiceInput,
  type RejectSalesOrderServiceInput,
  type RequestAmendmentServiceInput,
  type ResumeSalesOrderServiceInput,
  type SubmitSalesOrderServiceInput,
  type UpdateDraftSalesOrderServiceInput,
  type UpsertItemDeliverySchedulesServiceInput,
} from './salesOrder.validation.js';

export const SALES_ORDER_DOCUMENT_TYPE = 'SALES_ORDER';
const QTY_SCALE = 3;
const MONEY_SCALE = 4;

export interface SalesOrderActorContext extends ActorContext {
  authenticatedUser?: AuthenticatedUser;
}

export interface SalesOrderPdfPreviewResult extends RenderedSalesOrderPdfResult {
  contentDisposition: string;
}

export interface SalesOrderDocumentDownloadResult {
  metadata: SalesOrderDocumentRecord;
  stream: Readable;
  contentDisposition: string;
  closeHandle: () => Promise<void>;
}

export interface SalesOrderServiceDeps {
  salesOrderRepo?: SalesOrderRepositoryContract;
  sequenceService?: Pick<typeof documentSequenceService, 'allocateNextNumber'>;
  auditService?: Pick<typeof auditLogService, 'record'>;
  pdfService?: Pick<SalesOrderPdfService, 'renderSalesOrderConfirmationPdf'>;
  storageProvider?: StorageProvider;
  storageProviders?: Partial<Record<StorageProviderName, StorageProvider>>;
  runTx?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  now?: () => Date;
  allowSelfApproval?: boolean;
}

export function formatSalesOrderDisplayNumber(
  salesOrderNumber: string,
  revisionNumber: number,
): string {
  return `${salesOrderNumber} R${String(revisionNumber).padStart(2, '0')}`;
}

export class SalesOrderService {
  private readonly repo: SalesOrderRepositoryContract;
  private readonly sequenceService: Pick<typeof documentSequenceService, 'allocateNextNumber'>;
  private readonly auditService: Pick<typeof auditLogService, 'record'>;
  private readonly pdfService: Pick<SalesOrderPdfService, 'renderSalesOrderConfirmationPdf'>;
  private readonly defaultStorageProvider?: StorageProvider;
  private readonly storageProviders?: Partial<Record<StorageProviderName, StorageProvider>>;
  private readonly runTx: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  private readonly nowFn: () => Date;
  private readonly allowSelfApproval: boolean;

  constructor(deps: SalesOrderServiceDeps = {}) {
    this.repo = deps.salesOrderRepo ?? salesOrderRepository;
    this.sequenceService = deps.sequenceService ?? documentSequenceService;
    this.auditService = deps.auditService ?? auditLogService;
    this.pdfService = deps.pdfService ?? salesOrderPdfService;
    this.defaultStorageProvider = deps.storageProvider;
    this.storageProviders = deps.storageProviders;
    this.runTx = deps.runTx ?? withTransaction;
    this.nowFn = deps.now ?? (() => new Date());
    this.allowSelfApproval = deps.allowSelfApproval ?? false;
  }

  getUploadStorageProvider(): StorageProvider {
    return this.resolveWriteStorageProvider();
  }

  private resolveWriteStorageProvider(): StorageProvider {
    if (this.defaultStorageProvider) {
      return this.defaultStorageProvider;
    }
    return getDefaultLocalStorageProvider();
  }

  private resolveStorageProviderByName(providerName: StorageProviderName): StorageProvider {
    const mapped = this.storageProviders?.[providerName];
    if (mapped) return mapped;
    if (this.defaultStorageProvider && this.defaultStorageProvider.providerName === providerName) {
      return this.defaultStorageProvider;
    }
    if (providerName === 'local') {
      return getDefaultLocalStorageProvider();
    }
    throw new ApiError(
      501,
      `Storage provider "${providerName}" is not available`,
      'UNSUPPORTED_STORAGE_PROVIDER',
    );
  }

  private async authorizeActor(
    actor: SalesOrderActorContext,
    requiredPermissions: string | ReadonlyArray<string>,
    tx?: DbExecutor,
  ): Promise<AuthenticatedUser> {
    if (!actor || typeof actor.userId !== 'string' || actor.userId.trim().length === 0) {
      throw ApiError.unauthorized('Authenticated actor context is required');
    }
    if (actor.authenticatedUser && actor.authenticatedUser.id !== actor.userId) {
      throw ApiError.forbidden('Actor userId does not match authenticated user identity');
    }

    const authoritative = await this.repo.findAuthorizedUserById(actor.userId, tx);
    if (!authoritative) {
      throw ApiError.unauthorized('Authenticated user account not found or inactive');
    }
    if (authoritative.status !== 'ACTIVE') {
      throw ApiError.forbidden(`User account is ${authoritative.status} and cannot act`);
    }

    const requiredList = Array.isArray(requiredPermissions)
      ? requiredPermissions
      : [requiredPermissions];
    const granted = new Set(authoritative.permissions);
    if (!requiredList.some((perm) => granted.has(perm))) {
      throw ApiError.forbidden(
        `Insufficient permissions: requires ${requiredList.join(' or ')}`,
      );
    }

    return authoritative;
  }

  private async resolveActiveOrganizationId(tx?: DbExecutor): Promise<string | null> {
    const org = await this.repo.findOrganizationForRead(tx);
    return org ? org.id : null;
  }

  private async assertOrderOrganizationMatchesActive(
    orderOrgId: string,
    tx?: DbExecutor,
  ): Promise<void> {
    const activeOrgId = await this.resolveActiveOrganizationId(tx);
    if (activeOrgId && orderOrgId !== activeOrgId) {
      throw ApiError.notFound('Sales order not found');
    }
  }

  private assertTransitionAllowed(fromStatus: SalesOrderStatus, toStatus: SalesOrderStatus): void {
    const allowed = SALES_ORDER_LIFECYCLE_TRANSITIONS[fromStatus];
    if (!allowed.includes(toStatus)) {
      throw ApiError.conflict(
        `Sales order transition from ${fromStatus} to ${toStatus} is not allowed`,
      );
    }
  }

  private async compensateFailedStorageArtifact(
    storage: StorageProvider,
    storageKey: string,
  ): Promise<void> {
    try {
      await this.runTx(async (compTx) => {
        const lockAcquired = await this.repo.tryAcquireObjectAdvisoryLock(storageKey, compTx);
        if (!lockAcquired) {
          return;
        }
        const existsInDb = await this.repo.existsDocumentByStorageKey(storageKey, compTx);
        if (existsInDb) {
          return;
        }
        const removed = await storage.deleteObject(storageKey);
        const stillExists = removed ? false : await storage.exists(storageKey);
        if (!stillExists) {
          await storage.removePendingMarker(storageKey).catch(() => {});
        }
      });
    } catch (cleanupErr) {
      logger.error(
        {
          storageProvider: storage.providerName,
          storageKey,
          errMessage: cleanupErr instanceof Error ? cleanupErr.message : 'Cleanup error',
        },
        'ORPHANED_STORAGE_OBJECT_PENDING_CLEANUP: failed sales order artifact cleanup',
      );
    }
  }

  async compensateAbortedUpload(uploaded: StreamedUploadResult): Promise<void> {
    const storage = this.resolveStorageProviderByName(uploaded.storageProvider);
    await this.compensateFailedStorageArtifact(storage, uploaded.storageKey);
  }

  private async stageAndPersistConfirmationPdfInTx(params: {
    tx: DbExecutor;
    rendered: RenderedSalesOrderPdfResult;
    salesOrderId: string;
    revisionNumber: number;
    generatedAt: Date;
    actorUserId: string;
    onStaged: (staged: { storage: StorageProvider; storageKey: string }) => void;
  }): Promise<SalesOrderDocumentRecord> {
    const {
      tx,
      rendered,
      salesOrderId,
      revisionNumber,
      generatedAt,
      actorUserId,
      onStaged,
    } = params;

    const storage = this.resolveWriteStorageProvider();
    const storageKey = storage.generateStorageKey();

    const lockAcquired = await this.repo.tryAcquireObjectAdvisoryLock(storageKey, tx);
    if (!lockAcquired) {
      throw ApiError.conflict(
        'Document object lock could not be acquired; sales order PDF persistence aborted',
      );
    }

    if (await this.repo.existsDocumentByStorageKey(storageKey, tx)) {
      throw ApiError.conflict('Document storage key conflict occurred');
    }

    await storage.createPendingMarker(storageKey);
    onStaged({ storage, storageKey });

    const written = await storage.putStream(storageKey, NodeReadable.from(rendered.buffer));
    if (written.fileSizeBytes !== rendered.buffer.length) {
      throw new ApiError(
        500,
        'Stored PDF byte count mismatch during sales order document persistence',
        'DOCUMENT_STORAGE_ERROR',
      );
    }

    return this.repo.createAndAttachDocument(
      {
        salesOrderId,
        documentKind: 'SO_CONFIRMATION_PDF',
        revisionNumber,
        uploadedAt: generatedAt,
        uploadedBy: actorUserId,
        isOfficialConfirmation: true,
        remarks: `Official Sales Order Confirmation Revision ${revisionNumber}`,
        originalFilename: rendered.fileName,
        storageProvider: written.storageProvider,
        storageKey: written.storageKey,
        mimeType: rendered.mimeType,
        fileSizeBytes: written.fileSizeBytes,
        sha256Checksum: written.sha256Checksum,
      },
      tx,
    );
  }

  private validateCumulativeScheduleQuantities(
    orderedQtyStr: string,
    schedules: ReadonlyArray<{ scheduledQuantity: string; status?: string }>,
    itemLabel: string,
  ): void {
    const ordered3 = parseDecimalScaled(orderedQtyStr, QTY_SCALE, 'orderedQuantity');
    let sum3 = 0n;
    for (const sch of schedules) {
      if (sch.status === 'CANCELLED') continue;
      sum3 += parseDecimalScaled(sch.scheduledQuantity, QTY_SCALE, 'scheduledQuantity');
    }
    if (sum3 > ordered3) {
      throw ApiError.badRequest(
        `Cumulative scheduled quantity (${formatScaled(sum3, QTY_SCALE, QTY_SCALE)}) exceeds ordered quantity (${orderedQtyStr}) for ${itemLabel}`,
      );
    }
  }

  private computeRemainingHeaderDiscountForPartialConversion(params: {
    headerDiscountType: 'NONE' | 'PERCENTAGE' | 'FIXED_AMOUNT';
    headerDiscountValue: string;
    consumedFixedHeaderDiscount: string;
    isFullUnconvertedQuotation: boolean;
    totalEligibleBaseStr: string;
  }): string {
    if (params.headerDiscountType !== 'FIXED_AMOUNT' || params.isFullUnconvertedQuotation) {
      return params.headerDiscountValue;
    }

    const totalQuotationDiscount4 = parseDecimalScaled(
      params.headerDiscountValue,
      MONEY_SCALE,
      'headerDiscountValue',
    );
    const consumed4 = parseDecimalScaled(
      params.consumedFixedHeaderDiscount,
      MONEY_SCALE,
      'consumedFixedHeaderDiscount',
    );
    const remaining4 = totalQuotationDiscount4 > consumed4 ? totalQuotationDiscount4 - consumed4 : 0n;
    const eligibleBase4 = parseDecimalScaled(
      params.totalEligibleBaseStr,
      MONEY_SCALE,
      'eligibleBase',
    );
    const capped4 = remaining4 <= eligibleBase4 ? remaining4 : eligibleBase4;
    return formatScaled(capped4, MONEY_SCALE, MONEY_SCALE);
  }

  async listSalesOrders(
    rawQuery: ListSalesOrdersQuery,
    actor: SalesOrderActorContext,
  ): Promise<{ items: SalesOrderListItemRecord[]; meta: PaginationMeta }> {
    await this.authorizeActor(actor, 'sales_orders.records.read');
    const query = parseSalesOrderCommand(listSalesOrdersQuerySchema, rawQuery);
    const activeOrgId = await this.resolveActiveOrganizationId();
    return this.repo.list(query, activeOrgId);
  }

  async getSalesOrderById(
    salesOrderId: string,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDetailRecord> {
    await this.authorizeActor(actor, 'sales_orders.records.read');
    const detail = await this.repo.findById(salesOrderId);
    if (!detail) {
      throw ApiError.notFound('Sales order not found');
    }
    await this.assertOrderOrganizationMatchesActive(detail.header.organizationId);
    return detail;
  }

  async listSalesOrderItems(
    salesOrderId: string,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderItemRecord[]> {
    const detail = await this.getSalesOrderById(salesOrderId, actor);
    return detail.items;
  }

  async listRevisions(
    salesOrderId: string,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderRevisionRecord[]> {
    const detail = await this.getSalesOrderById(salesOrderId, actor);
    return detail.revisions;
  }

  async listStatusHistory(
    salesOrderId: string,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderStatusHistoryRecord[]> {
    const detail = await this.getSalesOrderById(salesOrderId, actor);
    return detail.statusHistory;
  }

  async listAmendments(
    salesOrderId: string,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderAmendmentRecord[]> {
    const detail = await this.getSalesOrderById(salesOrderId, actor);
    return detail.amendments;
  }

  async listItemDeliverySchedules(
    salesOrderId: string,
    salesOrderItemId: string,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDeliveryScheduleRecord[]> {
    await this.authorizeActor(actor, [
      'sales_orders.delivery_schedules.read',
      'sales_orders.records.read',
    ]);
    const detail = await this.repo.findById(salesOrderId);
    if (!detail) {
      throw ApiError.notFound('Sales order not found');
    }
    await this.assertOrderOrganizationMatchesActive(detail.header.organizationId);
    const item = detail.items.find((i) => i.id === salesOrderItemId);
    if (!item) {
      throw ApiError.notFound('Sales order item not found');
    }
    return item.deliverySchedules;
  }

  async listDocuments(
    salesOrderId: string,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDocumentRecord[]> {
    await this.authorizeActor(actor, ['sales_orders.documents.read', 'sales_orders.records.read']);
    const hint = await this.repo.findScopeHint(salesOrderId);
    if (!hint) {
      throw ApiError.notFound('Sales order not found');
    }
    await this.assertOrderOrganizationMatchesActive(hint.organizationId);
    return this.repo.listDocuments(salesOrderId);
  }

  async getDocumentMetadata(
    salesOrderId: string,
    documentId: string,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDocumentRecord> {
    await this.authorizeActor(actor, ['sales_orders.documents.read', 'sales_orders.records.read']);
    const hint = await this.repo.findScopeHint(salesOrderId);
    if (!hint) {
      throw ApiError.notFound('Sales order not found');
    }
    await this.assertOrderOrganizationMatchesActive(hint.organizationId);
    const doc = await this.repo.findSalesOrderDocumentWithStorage(salesOrderId, documentId);
    if (!doc || !doc.isActive || doc.deletedAt !== null) {
      throw ApiError.notFound('Sales order document not found');
    }
    const { storageProvider: _sp, storageKey: _sk, deletedAt: _da, ...publicDoc } = doc;
    return publicDoc;
  }

  /**
   * Atomically converts an ACCEPTED Quotation revision into a new Sales Order, preserving
   * all frozen commercial snapshots, item pricing, taxes, terms, and one-time charges.
   */
  async createSalesOrderFromQuotation(
    rawInput: CreateSalesOrderServiceInput,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDetailRecord> {
    const input = parseSalesOrderCommand(createSalesOrderInputSchema, rawInput);
    let createdId = '';

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'sales_orders.records.create', tx);
      const org = await this.repo.findOrganizationForShare(tx);
      if (!org) {
        throw ApiError.notFound('Active organization profile not found');
      }

      // Lock quotation header FOR UPDATE to serialize concurrent conversion attempts
      const lockedQuote = await this.repo.lockQuotationHeaderByIdForUpdate(input.quotationId, tx);
      if (!lockedQuote || lockedQuote.organizationId !== org.id) {
        throw ApiError.notFound('Quotation not found');
      }
      if (lockedQuote.customerId !== input.customerId) {
        throw ApiError.conflict('Selected quotation does not belong to the specified customer');
      }
      if (lockedQuote.status !== 'ACCEPTED') {
        throw ApiError.conflict(
          `Only ACCEPTED quotations can be converted to a sales order (current status: ${lockedQuote.status})`,
        );
      }
      if (!lockedQuote.calculationHash) {
        throw ApiError.conflict('Accepted quotation has no valid frozen calculation hash');
      }
      if (
        input.expectedQuotationRevision !== undefined &&
        lockedQuote.revisionNumber !== input.expectedQuotationRevision
      ) {
        throw ApiError.conflict(
          `Quotation revision mismatch: expected ${input.expectedQuotationRevision}, found ${lockedQuote.revisionNumber}`,
        );
      }
      if (
        input.expectedQuotationCalculationHash !== undefined &&
        lockedQuote.calculationHash !== input.expectedQuotationCalculationHash
      ) {
        throw ApiError.conflict('Quotation calculation hash mismatch');
      }

      const customer = await this.repo.findCustomerForShare(input.customerId, tx);
      if (!customer) {
        throw ApiError.notFound('Customer not found');
      }
      if (!customer.isActive) {
        throw ApiError.conflict('Cannot create a sales order for an inactive customer');
      }

      const effectiveContactId =
        input.contactId !== undefined ? input.contactId : lockedQuote.contactId;
      let contactSnapshot = {
        name: lockedQuote.contactNameSnapshot,
        email: lockedQuote.contactEmailSnapshot,
        phone: lockedQuote.contactPhoneSnapshot,
      };
      if (effectiveContactId) {
        const contact = await this.repo.findContactForShare(customer.id, effectiveContactId, tx);
        if (!contact || !contact.isActive) {
          throw ApiError.conflict('Selected customer contact is invalid or inactive');
        }
        contactSnapshot = {
          name: contact.name,
          email: contact.email,
          phone: contact.phone,
        };
      }

      const quoteSource = await this.repo.loadAcceptedQuotationSourceForShare(lockedQuote.id, tx);
      if (!quoteSource || quoteSource.items.length === 0) {
        throw ApiError.conflict('Accepted quotation has no line items');
      }
      if (!quoteSource.hasActiveOfficialIssuedPdf) {
        throw ApiError.conflict(
          'Accepted quotation must have an active official issued commercial PDF document before sales order conversion',
        );
      }

      const usage = await this.repo.findActiveConversionUsageByQuotation(lockedQuote.id, null, tx);
      const quoteItemsById = new Map(quoteSource.items.map((item) => [item.id, item]));
      const chargesByQuoteItemId = new Map<string, typeof quoteSource.charges>();
      for (const ch of quoteSource.charges) {
        const list = chargesByQuoteItemId.get(ch.quotationItemId) ?? [];
        list.push(ch);
        chargesByQuoteItemId.set(ch.quotationItemId, list);
      }

      const selectedInputs = input.items
        ? input.items
        : quoteSource.items
            .filter((qi) => {
              const q3 = parseDecimalScaled(qi.quotedQuantity, QTY_SCALE, 'quotedQuantity');
              const conv3 = parseDecimalScaled(
                usage.convertedQtyByQuotationItemId.get(qi.id) ?? '0.000',
                QTY_SCALE,
                'convertedQty',
              );
              return q3 > conv3;
            })
            .map((qi) => ({
              quotationItemId: qi.id,
              orderedQuantity: undefined,
              includeOneTimeCharges: true,
              deliveryCommitmentDate: undefined,
              deliveryCommitmentRef: undefined,
              commercialNotes: undefined,
              deliverySchedules: undefined,
            }));

      if (selectedInputs.length === 0) {
        throw ApiError.conflict(
          'Accepted quotation is already fully converted to active sales orders',
        );
      }

      const seenQuoteItemIds = new Set<string>();
      const resolvedLines: Array<{
        lineNumber: number;
        quoteItem: (typeof quoteSource.items)[number];
        orderedQuantity: string;
        selectedCharges: typeof quoteSource.charges;
        deliveryCommitmentDate: string | null;
        deliveryCommitmentRef: string | null;
        commercialNotes: string | null;
        deliverySchedules: Array<{
          scheduleNumber: number;
          scheduledQuantity: string;
          requestedDeliveryDate: string;
          committedDeliveryDate: string | null;
          deliveryLocationName: string | null;
          deliveryLocationSnapshot: typeof lockedQuote.shippingAddressSnapshot;
          remarks: string | null;
        }>;
      }> = [];

      let lineIdx = 1;
      for (const sel of selectedInputs) {
        if (seenQuoteItemIds.has(sel.quotationItemId)) {
          throw ApiError.badRequest(`Duplicate quotationItemId "${sel.quotationItemId}" in request`);
        }
        seenQuoteItemIds.add(sel.quotationItemId);

        const qItem = quoteItemsById.get(sel.quotationItemId);
        if (!qItem) {
          throw ApiError.conflict(
            `Quotation item "${sel.quotationItemId}" does not belong to accepted quotation "${lockedQuote.displayNumber}"`,
          );
        }

        const quoted3 = parseDecimalScaled(qItem.quotedQuantity, QTY_SCALE, 'quotedQuantity');
        const alreadyConverted3 = parseDecimalScaled(
          usage.convertedQtyByQuotationItemId.get(qItem.id) ?? '0.000',
          QTY_SCALE,
          'convertedQty',
        );
        const remaining3 = quoted3 > alreadyConverted3 ? quoted3 - alreadyConverted3 : 0n;
        if (remaining3 <= 0n) {
          throw ApiError.conflict(
            `Quotation item #${qItem.lineNumber} (${qItem.customerPartNumber}) has no remaining unconverted quantity`,
          );
        }

        const orderedQtyStr =
          sel.orderedQuantity ?? formatScaled(remaining3, QTY_SCALE, QTY_SCALE);
        const ordered3 = parseDecimalScaled(orderedQtyStr, QTY_SCALE, 'orderedQuantity');
        if (ordered3 <= 0n || ordered3 > remaining3) {
          throw ApiError.conflict(
            `Ordered quantity (${orderedQtyStr}) exceeds remaining unconverted quotation quantity (${formatScaled(remaining3, QTY_SCALE, QTY_SCALE)}) for item #${qItem.lineNumber}`,
          );
        }

        const itemCharges = chargesByQuoteItemId.get(qItem.id) ?? [];
        const unbilledCharges = itemCharges.filter((c) => !usage.billedChargeIds.has(c.id));
        if (sel.includeOneTimeCharges === true && itemCharges.length > 0 && unbilledCharges.length === 0 && input.items) {
          // Only reject if caller explicitly passed includeOneTimeCharges: true when all charges already billed
          throw ApiError.conflict(
            `One-time charges for quotation item #${qItem.lineNumber} have already been converted on an existing active sales order`,
          );
        }
        const selectedCharges = sel.includeOneTimeCharges === false ? [] : unbilledCharges;

        const rawSchedules = sel.deliverySchedules ?? [];
        const usedSchedNums = new Set<number>();
        const normalizedSchedules = rawSchedules.map((sch, idx) => {
          const scheduleNumber = sch.scheduleNumber ?? idx + 1;
          if (usedSchedNums.has(scheduleNumber)) {
            throw ApiError.badRequest(
              `Duplicate scheduleNumber ${scheduleNumber} for quotation item #${qItem.lineNumber}`,
            );
          }
          usedSchedNums.add(scheduleNumber);
          return {
            scheduleNumber,
            scheduledQuantity: sch.scheduledQuantity,
            requestedDeliveryDate: sch.requestedDeliveryDate,
            committedDeliveryDate: sch.committedDeliveryDate ?? null,
            deliveryLocationName: sch.deliveryLocationName ?? null,
            deliveryLocationSnapshot:
              sch.deliveryLocationSnapshot ??
              input.shippingAddressSnapshot ??
              lockedQuote.shippingAddressSnapshot ??
              null,
            remarks: sch.remarks ?? null,
          };
        });

        if (normalizedSchedules.length > 0) {
          this.validateCumulativeScheduleQuantities(
            orderedQtyStr,
            normalizedSchedules,
            `item #${qItem.lineNumber}`,
          );
        }

        resolvedLines.push({
          lineNumber: lineIdx++,
          quoteItem: qItem,
          orderedQuantity: orderedQtyStr,
          selectedCharges,
          deliveryCommitmentDate: sel.deliveryCommitmentDate ?? null,
          deliveryCommitmentRef: sel.deliveryCommitmentRef ?? null,
          commercialNotes: sel.commercialNotes ?? qItem.commercialNotes ?? null,
          deliverySchedules: normalizedSchedules,
        });
      }

      const isFullUnconvertedQuotation =
        usage.convertedQtyByQuotationItemId.size === 0 &&
        usage.billedChargeIds.size === 0 &&
        resolvedLines.length === quoteSource.items.length &&
        resolvedLines.every(
          (l) =>
            l.orderedQuantity === l.quoteItem.quotedQuantity &&
            l.selectedCharges.length === (chargesByQuoteItemId.get(l.quoteItem.id)?.length ?? 0),
        );

      // Sum eligible base for safe FIXED_AMOUNT header discount capping on partial conversion
      const defaultQuoteItemTaxTreatment: QuotationTaxTreatment =
        lockedQuote.taxRegime === 'NONE'
          ? 'EXEMPT'
          : lockedQuote.gstSupplyType === 'EXPORT_ZERO_RATED'
            ? 'EXPORT_ZERO_RATED'
            : lockedQuote.gstSupplyType === 'EXEMPT'
              ? 'EXEMPT'
              : 'TAXABLE';

      const preCalcEligibleProbe = calculateSalesOrderTotals({
        organizationId: org.id,
        customerId: customer.id,
        quotationId: lockedQuote.id,
        currencyCode: lockedQuote.currencyCode,
        exchangeRateToInr: lockedQuote.exchangeRateToInr,
        taxRegime: lockedQuote.taxRegime,
        gstSupplyType: lockedQuote.gstSupplyType,
        placeOfSupplyState: lockedQuote.placeOfSupplyState,
        headerDiscountType: 'NONE',
        headerDiscountValue: '0.0000',
        roundingStep: lockedQuote.roundingStep,
        lines: resolvedLines.map((l) => ({
          lineNumber: l.lineNumber,
          quotationItemId: l.quoteItem.id,
          rfqId: l.quoteItem.rfqId,
          rfqItemId: l.quoteItem.rfqItemId,
          orderedQuantity: l.orderedQuantity,
          unitSellingPrice: l.quoteItem.unitSellingPrice,
          lineDiscountPct: l.quoteItem.lineDiscountPct,
          hsnSacCode: l.quoteItem.hsnSacCode,
          taxTreatment: defaultQuoteItemTaxTreatment,
          gstRatePct: l.quoteItem.gstRatePct,
          charges: l.selectedCharges.map((c) => ({
            quotationItemChargeId: c.id,
            chargeOrder: c.chargeOrder,
            chargeCategory: c.chargeCategory,
            description: c.description,
            amount: c.amount,
            hsnSacCode: c.hsnSacCode,
            taxTreatment: c.taxTreatment,
            gstRatePct: c.gstRatePct,
            discountEligible: c.discountEligible,
          })),
        })),
      });

      const effectiveHeaderDiscountValue = this.computeRemainingHeaderDiscountForPartialConversion({
        headerDiscountType: lockedQuote.headerDiscountType,
        headerDiscountValue: lockedQuote.headerDiscountValue,
        consumedFixedHeaderDiscount: usage.consumedFixedHeaderDiscount,
        isFullUnconvertedQuotation,
        totalEligibleBaseStr: preCalcEligibleProbe.header.taxableSubtotal,
      });

      const calculated = calculateSalesOrderTotals({
        organizationId: org.id,
        customerId: customer.id,
        quotationId: lockedQuote.id,
        currencyCode: lockedQuote.currencyCode,
        exchangeRateToInr: lockedQuote.exchangeRateToInr,
        taxRegime: lockedQuote.taxRegime,
        gstSupplyType: lockedQuote.gstSupplyType,
        placeOfSupplyState: lockedQuote.placeOfSupplyState,
        headerDiscountType: lockedQuote.headerDiscountType,
        headerDiscountValue: effectiveHeaderDiscountValue,
        roundingStep: lockedQuote.roundingStep,
        lines: resolvedLines.map((l) => ({
          lineNumber: l.lineNumber,
          quotationItemId: l.quoteItem.id,
          rfqId: l.quoteItem.rfqId,
          rfqItemId: l.quoteItem.rfqItemId,
          orderedQuantity: l.orderedQuantity,
          unitSellingPrice: l.quoteItem.unitSellingPrice,
          lineDiscountPct: l.quoteItem.lineDiscountPct,
          hsnSacCode: l.quoteItem.hsnSacCode,
          taxTreatment: defaultQuoteItemTaxTreatment,
          gstRatePct: l.quoteItem.gstRatePct,
          charges: l.selectedCharges.map((c) => ({
            quotationItemChargeId: c.id,
            chargeOrder: c.chargeOrder,
            chargeCategory: c.chargeCategory,
            description: c.description,
            amount: c.amount,
            hsnSacCode: c.hsnSacCode,
            taxTreatment: c.taxTreatment,
            gstRatePct: c.gstRatePct,
            discountEligible: c.discountEligible,
          })),
        })),
      });

      const now = this.nowFn();
      const orderDate = input.orderDate ?? now.toISOString().slice(0, 10);
      const alloc = await this.sequenceService.allocateNextNumber(
        SALES_ORDER_DOCUMENT_TYPE,
        { tx },
      );

      const salesOrderNumber = alloc.documentNumber;
      const displayNumber = formatSalesOrderDisplayNumber(salesOrderNumber, 1);

      const paymentTermsSnapshot =
        quoteSource.terms
          .filter((t) => t.category === 'PAYMENT')
          .map((t) => `${t.title}: ${t.body}`)
          .join(' | ') ||
        customer.paymentTerms ||
        null;
      const deliveryTermsSnapshot =
        quoteSource.terms
          .filter((t) => t.category === 'DELIVERY')
          .map((t) => `${t.title}: ${t.body}`)
          .join(' | ') || null;

      const customerPoNumber =
        input.customerPoNumber?.trim() ??
        (lockedQuote.customerPoReference?.trim() || null);
      const customerPoDate =
        input.customerPoDate !== undefined
          ? input.customerPoDate
          : (lockedQuote.customerAcceptanceDate ?? null);

      const header = await this.repo.createHeader(
        {
          organizationId: org.id,
          customerId: customer.id,
          contactId: effectiveContactId ?? null,
          quotationId: lockedQuote.id,
          primaryRfqId: lockedQuote.primaryRfqId,
          salesOrderNumber,
          currentRevisionNumber: 1,
          displayNumber,
          status: 'DRAFT',
          preHoldStatus: null,
          customerPoNumber,
          customerPoDate,
          customerReference: input.customerReference ?? null,
          customerInstructions: input.customerInstructions ?? null,
          commercialReference: input.commercialReference ?? null,
          orderDate,
          requestedDeliveryDate: input.requestedDeliveryDate ?? null,
          committedDeliveryDate: input.committedDeliveryDate ?? null,
          quotationNumberSnapshot: lockedQuote.quotationNumber,
          quotationRevisionSnapshot: lockedQuote.revisionNumber,
          quotationDisplayNumberSnapshot: lockedQuote.displayNumber,
          quotationCalculationHashSnapshot: lockedQuote.calculationHash,
          customerNameSnapshot: lockedQuote.customerNameSnapshot,
          customerGstinSnapshot: lockedQuote.customerGstinSnapshot,
          customerStateSnapshot: lockedQuote.customerStateSnapshot,
          customerCountrySnapshot: lockedQuote.customerCountrySnapshot,
          billingAddressSnapshot: lockedQuote.billingAddressSnapshot,
          shippingAddressSnapshot:
            input.shippingAddressSnapshot !== undefined
              ? input.shippingAddressSnapshot
              : lockedQuote.shippingAddressSnapshot,
          contactNameSnapshot: contactSnapshot.name,
          contactEmailSnapshot: contactSnapshot.email,
          contactPhoneSnapshot: contactSnapshot.phone,
          issuerLegalNameSnapshot: lockedQuote.issuerLegalNameSnapshot,
          issuerGstinSnapshot: lockedQuote.issuerGstinSnapshot,
          issuerStateSnapshot: lockedQuote.issuerStateSnapshot,
          issuerCountrySnapshot: lockedQuote.issuerCountrySnapshot,
          issuerAddressSnapshot: lockedQuote.issuerAddressSnapshot,
          currencyCode: lockedQuote.currencyCode,
          exchangeRateToInr: lockedQuote.exchangeRateToInr,
          taxRegime: lockedQuote.taxRegime,
          gstSupplyType: lockedQuote.gstSupplyType,
          placeOfSupplyState: lockedQuote.placeOfSupplyState,
          headerDiscountType: lockedQuote.headerDiscountType,
          headerDiscountValue: effectiveHeaderDiscountValue,
          roundingStep: lockedQuote.roundingStep,
          paymentTermsSnapshot,
          deliveryTermsSnapshot,
          linesSubtotal: calculated.header.linesSubtotal,
          oneTimeToolingSubtotal: calculated.header.oneTimeToolingSubtotal,
          oneTimeChargesSubtotal: calculated.header.oneTimeChargesSubtotal,
          discountTotal: calculated.header.discountTotal,
          taxableSubtotal: calculated.header.taxableSubtotal,
          cgstTotal: calculated.header.cgstTotal,
          sgstTotal: calculated.header.sgstTotal,
          igstTotal: calculated.header.igstTotal,
          taxTotal: calculated.header.taxTotal,
          roundingAdjustment: calculated.header.roundingAdjustment,
          grandTotal: calculated.header.grandTotal,
          calculationHash: calculated.calculationHash,
          internalNotes: input.internalNotes ?? null,
          createdBy: authUser.id,
          updatedBy: authUser.id,
        },
        tx,
      );

      createdId = header.id;

      const calcLineByLineNumber = new Map(calculated.lines.map((l) => [l.lineNumber, l]));

      const insertedItems = await this.repo.createItems(
        resolvedLines.map((l) => {
          const calcLine = calcLineByLineNumber.get(l.lineNumber)!;
          return {
            salesOrderId: header.id,
            quotationId: lockedQuote.id,
            quotationItemId: l.quoteItem.id,
            rfqId: l.quoteItem.rfqId,
            rfqItemId: l.quoteItem.rfqItemId,
            costingSheetId: l.quoteItem.costingSheetId,
            costingQuantityBreakId: l.quoteItem.costingQuantityBreakId,
            dfmReviewId: l.quoteItem.dfmReviewId,
            drawingRevisionId: l.quoteItem.drawingRevisionId,
            lineNumber: l.lineNumber,
            customerPartNumber: l.quoteItem.customerPartNumber,
            partName: l.quoteItem.partName,
            frozenDescription: l.quoteItem.frozenDescription,
            drawingReference: l.quoteItem.drawingReference,
            drawingRevisionCode: l.quoteItem.drawingRevisionCode,
            uom: l.quoteItem.uom,
            dfmNumber: l.quoteItem.dfmNumber,
            sourceCostingNumber: l.quoteItem.sourceCostingNumber,
            sourceCostingVersion: l.quoteItem.sourceCostingVersion,
            sourceQuotationQty: l.quoteItem.quotedQuantity,
            orderedQuantity: l.orderedQuantity,
            fulfilledQuantity: '0.000',
            unitSellingPrice: l.quoteItem.unitSellingPrice,
            lineDiscountPct: l.quoteItem.lineDiscountPct,
            oneTimeToolingAmount: calcLine.oneTimeToolingAmount,
            oneTimeChargesAmount: calcLine.oneTimeChargesAmount,
            allocatedHeaderDiscount: calcLine.allocatedHeaderDiscount,
            hsnSacCode: l.quoteItem.hsnSacCode,
            taxTreatment: defaultQuoteItemTaxTreatment,
            gstRatePct: l.quoteItem.gstRatePct,
            taxableAmount: calcLine.taxableAmount,
            cgstAmount: calcLine.cgstAmount,
            sgstAmount: calcLine.sgstAmount,
            igstAmount: calcLine.igstAmount,
            taxAmount: calcLine.taxAmount,
            lineTotal: calcLine.lineTotal,
            deliveryCommitmentDate: l.deliveryCommitmentDate,
            deliveryCommitmentRef: l.deliveryCommitmentRef,
            commercialNotes: l.commercialNotes,
          };
        }),
        tx,
      );

      const insertedItemByLine = new Map(insertedItems.map((it) => [it.lineNumber, it]));

      const chargeRows: Array<typeof import('../../database/schema/salesOrders.schema.js').salesOrderItemCharges.$inferInsert> = [];
      const scheduleRows: Array<typeof import('../../database/schema/salesOrders.schema.js').salesOrderDeliverySchedules.$inferInsert> = [];

      for (const l of resolvedLines) {
        const soItem = insertedItemByLine.get(l.lineNumber)!;
        const calcLine = calcLineByLineNumber.get(l.lineNumber)!;

        for (const ch of calcLine.charges) {
          chargeRows.push({
            salesOrderId: header.id,
            salesOrderItemId: soItem.id,
            quotationItemChargeId: ch.quotationItemChargeId,
            chargeOrder: ch.chargeOrder,
            chargeCategory: ch.chargeCategory,
            description: ch.description,
            amount: ch.amount,
            hsnSacCode: ch.hsnSacCode,
            taxTreatment: ch.taxTreatment,
            gstRatePct: ch.gstRatePct,
            discountEligible: ch.discountEligible,
            allocatedHeaderDiscount: ch.allocatedHeaderDiscount,
            taxableAmount: ch.taxableAmount,
            cgstAmount: ch.cgstAmount,
            sgstAmount: ch.sgstAmount,
            igstAmount: ch.igstAmount,
            taxAmount: ch.taxAmount,
            chargeTotal: ch.chargeTotal,
          });
        }

        for (const sch of l.deliverySchedules) {
          scheduleRows.push({
            salesOrderId: header.id,
            salesOrderItemId: soItem.id,
            scheduleNumber: sch.scheduleNumber,
            scheduledQuantity: sch.scheduledQuantity,
            dispatchedQuantity: '0.000',
            requestedDeliveryDate: sch.requestedDeliveryDate,
            committedDeliveryDate: sch.committedDeliveryDate,
            deliveryLocationName: sch.deliveryLocationName,
            deliveryLocationSnapshot: sch.deliveryLocationSnapshot,
            status: 'PENDING',
            remarks: sch.remarks,
            createdBy: authUser.id,
            updatedBy: authUser.id,
          });
        }
      }

      if (chargeRows.length > 0) {
        await this.repo.createItemCharges(chargeRows, tx);
      }
      if (scheduleRows.length > 0) {
        await this.repo.createSchedules(scheduleRows, tx);
      }
      if (quoteSource.terms.length > 0) {
        await this.repo.createTerms(
          quoteSource.terms.map((t) => ({
            salesOrderId: header.id,
            clauseOrder: t.clauseOrder,
            category: t.category as QuotationTermCategory,
            title: t.title,
            body: t.body,
          })),
          tx,
        );
      }

      await this.repo.appendStatusHistory(
        {
          salesOrderId: header.id,
          fromStatus: null,
          toStatus: 'DRAFT',
          actorUserId: authUser.id,
          reason: `Converted from accepted quotation ${lockedQuote.displayNumber}`,
          calculationHash: header.calculationHash,
          metadataJson: {
            quotationId: lockedQuote.id,
            quotationDisplayNumber: lockedQuote.displayNumber,
            customerPoNumber: header.customerPoNumber,
            isFullConversion: isFullUnconvertedQuotation,
            itemCount: insertedItems.length,
          },
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'SALES_ORDER_CREATED_FROM_QUOTATION',
          module: 'sales_orders',
          entityType: 'sales_order',
          entityId: header.id,
          previousValues: null,
          updatedValues: {
            salesOrderNumber: header.salesOrderNumber,
            displayNumber: header.displayNumber,
            quotationId: lockedQuote.id,
            quotationDisplayNumberSnapshot: lockedQuote.displayNumber,
            customerId: customer.id,
            customerPoNumber: header.customerPoNumber,
            grandTotal: header.grandTotal,
            calculationHash: header.calculationHash,
          },
          metadata: {
            isFullConversion: isFullUnconvertedQuotation,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.repo.findById(createdId))!;
  }

  async updateDraftSalesOrder(
    salesOrderId: string,
    rawInput: UpdateDraftSalesOrderServiceInput,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDetailRecord> {
    const input = parseSalesOrderCommand(updateDraftSalesOrderInputSchema, rawInput);

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'sales_orders.records.update', tx);
      const locked = await this.repo.lockHeaderByIdForUpdate(salesOrderId, tx);
      if (!locked) {
        throw ApiError.notFound('Sales order not found');
      }
      await this.assertOrderOrganizationMatchesActive(locked.organizationId, tx);
      if (locked.status !== 'DRAFT') {
        throw ApiError.conflict(
          `Only DRAFT sales orders can be updated directly (current status: ${locked.status}). Use controlled amendment workflow instead.`,
        );
      }

      // Lock upstream quotation row if item quantities may change
      await this.repo.lockQuotationHeaderByIdForUpdate(locked.quotationId, tx);
      const detail = (await this.repo.findById(salesOrderId, tx))!;
      const usage = await this.repo.findActiveConversionUsageByQuotation(
        locked.quotationId,
        locked.id,
        tx,
      );

      let nextContactSnapshot = {
        contactId: locked.contactId,
        contactNameSnapshot: locked.contactNameSnapshot,
        contactEmailSnapshot: locked.contactEmailSnapshot,
        contactPhoneSnapshot: locked.contactPhoneSnapshot,
      };
      if (input.contactId !== undefined) {
        if (input.contactId === null) {
          nextContactSnapshot = {
            contactId: null,
            contactNameSnapshot: null,
            contactEmailSnapshot: null,
            contactPhoneSnapshot: null,
          };
        } else {
          const contact = await this.repo.findContactForShare(locked.customerId, input.contactId, tx);
          if (!contact || !contact.isActive) {
            throw ApiError.conflict('Selected customer contact is invalid or inactive');
          }
          nextContactSnapshot = {
            contactId: contact.id,
            contactNameSnapshot: contact.name,
            contactEmailSnapshot: contact.email,
            contactPhoneSnapshot: contact.phone,
          };
        }
      }

      const itemUpdatesById = new Map((input.items ?? []).map((i) => [i.salesOrderItemId, i]));
      for (const reqItemId of itemUpdatesById.keys()) {
        if (!detail.items.some((i) => i.id === reqItemId)) {
          throw ApiError.notFound(`Sales order item "${reqItemId}" not found on this order`);
        }
      }

      const updatedCalcLines = detail.items.map((item) => {
        const patch = itemUpdatesById.get(item.id);
        const nextQty = patch?.orderedQuantity ?? item.orderedQuantity;
        if (patch?.orderedQuantity !== undefined) {
          const quoted3 = parseDecimalScaled(item.sourceQuotationQty, QTY_SCALE, 'sourceQuotationQty');
          const other3 = parseDecimalScaled(
            usage.convertedQtyByQuotationItemId.get(item.quotationItemId) ?? '0.000',
            QTY_SCALE,
            'otherConverted',
          );
          const remaining3 = quoted3 > other3 ? quoted3 - other3 : 0n;
          const req3 = parseDecimalScaled(nextQty, QTY_SCALE, 'orderedQuantity');
          if (req3 <= 0n || req3 > remaining3) {
            throw ApiError.conflict(
              `Ordered quantity (${nextQty}) exceeds remaining unconverted quotation quantity (${formatScaled(remaining3, QTY_SCALE, QTY_SCALE)}) for line #${item.lineNumber}`,
            );
          }
          this.validateCumulativeScheduleQuantities(
            nextQty,
            item.deliverySchedules,
            `line #${item.lineNumber}`,
          );
        }

        return {
          existingItem: item,
          patch,
          orderedQuantity: nextQty,
        };
      });

      const calculated = calculateSalesOrderTotals({
        organizationId: locked.organizationId,
        customerId: locked.customerId,
        quotationId: locked.quotationId,
        currencyCode: locked.currencyCode,
        exchangeRateToInr: locked.exchangeRateToInr,
        taxRegime: locked.taxRegime,
        gstSupplyType: locked.gstSupplyType,
        placeOfSupplyState: locked.placeOfSupplyState,
        headerDiscountType: locked.headerDiscountType,
        headerDiscountValue: locked.headerDiscountValue,
        roundingStep: locked.roundingStep,
        lines: updatedCalcLines.map((u) => ({
          lineNumber: u.existingItem.lineNumber,
          quotationItemId: u.existingItem.quotationItemId,
          rfqId: u.existingItem.rfqId,
          rfqItemId: u.existingItem.rfqItemId,
          orderedQuantity: u.orderedQuantity,
          unitSellingPrice: u.existingItem.unitSellingPrice,
          lineDiscountPct: u.existingItem.lineDiscountPct,
          hsnSacCode: u.existingItem.hsnSacCode,
          taxTreatment: u.existingItem.taxTreatment,
          gstRatePct: u.existingItem.gstRatePct,
          charges: u.existingItem.charges.map((c) => ({
            quotationItemChargeId: c.quotationItemChargeId,
            chargeOrder: c.chargeOrder,
            chargeCategory: c.chargeCategory,
            description: c.description,
            amount: c.amount,
            hsnSacCode: c.hsnSacCode,
            taxTreatment: c.taxTreatment,
            gstRatePct: c.gstRatePct,
            discountEligible: c.discountEligible,
          })),
        })),
      });

      const calcLineByNumber = new Map(calculated.lines.map((l) => [l.lineNumber, l]));
      const now = this.nowFn();

      for (const u of updatedCalcLines) {
        const calcLine = calcLineByNumber.get(u.existingItem.lineNumber)!;
        await this.repo.updateItemRow(
          u.existingItem.id,
          {
            orderedQuantity: u.orderedQuantity,
            allocatedHeaderDiscount: calcLine.allocatedHeaderDiscount,
            taxableAmount: calcLine.taxableAmount,
            cgstAmount: calcLine.cgstAmount,
            sgstAmount: calcLine.sgstAmount,
            igstAmount: calcLine.igstAmount,
            taxAmount: calcLine.taxAmount,
            lineTotal: calcLine.lineTotal,
            deliveryCommitmentDate:
              u.patch?.deliveryCommitmentDate !== undefined
                ? u.patch.deliveryCommitmentDate
                : u.existingItem.deliveryCommitmentDate,
            deliveryCommitmentRef:
              u.patch?.deliveryCommitmentRef !== undefined
                ? u.patch.deliveryCommitmentRef
                : u.existingItem.deliveryCommitmentRef,
            commercialNotes:
              u.patch?.commercialNotes !== undefined
                ? u.patch.commercialNotes
                : u.existingItem.commercialNotes,
            updatedAt: now,
          },
          tx,
        );

        for (const ch of calcLine.charges) {
          const existingCh = u.existingItem.charges.find(
            (ec) => ec.quotationItemChargeId === ch.quotationItemChargeId,
          );
          if (existingCh) {
            await this.repo.updateItemChargeRow(
              existingCh.id,
              {
                allocatedHeaderDiscount: ch.allocatedHeaderDiscount,
                taxableAmount: ch.taxableAmount,
                cgstAmount: ch.cgstAmount,
                sgstAmount: ch.sgstAmount,
                igstAmount: ch.igstAmount,
                taxAmount: ch.taxAmount,
                chargeTotal: ch.chargeTotal,
              },
              tx,
            );
          }
        }
      }

      const nextHeader = await this.repo.updateDraftHeader(
        locked.id,
        {
          ...nextContactSnapshot,
          orderDate: input.orderDate ?? locked.orderDate,
          requestedDeliveryDate:
            input.requestedDeliveryDate !== undefined
              ? input.requestedDeliveryDate
              : locked.requestedDeliveryDate,
          committedDeliveryDate:
            input.committedDeliveryDate !== undefined
              ? input.committedDeliveryDate
              : locked.committedDeliveryDate,
          customerPoNumber:
            input.customerPoNumber !== undefined
              ? input.customerPoNumber
              : locked.customerPoNumber,
          customerPoDate:
            input.customerPoDate !== undefined ? input.customerPoDate : locked.customerPoDate,
          customerReference:
            input.customerReference !== undefined
              ? input.customerReference
              : locked.customerReference,
          customerInstructions:
            input.customerInstructions !== undefined
              ? input.customerInstructions
              : locked.customerInstructions,
          commercialReference:
            input.commercialReference !== undefined
              ? input.commercialReference
              : locked.commercialReference,
          internalNotes:
            input.internalNotes !== undefined ? input.internalNotes : locked.internalNotes,
          shippingAddressSnapshot:
            input.shippingAddressSnapshot !== undefined
              ? input.shippingAddressSnapshot
              : locked.shippingAddressSnapshot,
          linesSubtotal: calculated.header.linesSubtotal,
          oneTimeToolingSubtotal: calculated.header.oneTimeToolingSubtotal,
          oneTimeChargesSubtotal: calculated.header.oneTimeChargesSubtotal,
          discountTotal: calculated.header.discountTotal,
          taxableSubtotal: calculated.header.taxableSubtotal,
          cgstTotal: calculated.header.cgstTotal,
          sgstTotal: calculated.header.sgstTotal,
          igstTotal: calculated.header.igstTotal,
          taxTotal: calculated.header.taxTotal,
          roundingAdjustment: calculated.header.roundingAdjustment,
          grandTotal: calculated.header.grandTotal,
          calculationHash: calculated.calculationHash,
          updatedBy: authUser.id,
          updatedAt: now,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'SALES_ORDER_DRAFT_UPDATED',
          module: 'sales_orders',
          entityType: 'sales_order',
          entityId: locked.id,
          previousValues: {
            customerPoNumber: locked.customerPoNumber,
            customerPoDate: locked.customerPoDate,
            grandTotal: locked.grandTotal,
          },
          updatedValues: {
            customerPoNumber: nextHeader.customerPoNumber,
            customerPoDate: nextHeader.customerPoDate,
            grandTotal: nextHeader.grandTotal,
            calculationHash: nextHeader.calculationHash,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.repo.findById(salesOrderId))!;
  }

  async manageItemDeliverySchedules(
    salesOrderId: string,
    salesOrderItemId: string,
    rawInput: UpsertItemDeliverySchedulesServiceInput,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDeliveryScheduleRecord[]> {
    const input = parseSalesOrderCommand(upsertItemDeliverySchedulesInputSchema, rawInput);

    return this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'sales_orders.delivery_schedules.manage', tx);
      const lockedHeader = await this.repo.lockHeaderByIdForUpdate(salesOrderId, tx);
      if (!lockedHeader) {
        throw ApiError.notFound('Sales order not found');
      }
      await this.assertOrderOrganizationMatchesActive(lockedHeader.organizationId, tx);
      if (TERMINAL_SALES_ORDER_STATUSES.has(lockedHeader.status)) {
        throw ApiError.conflict(
          `Delivery schedules cannot be modified on ${lockedHeader.status} sales orders`,
        );
      }
      if (lockedHeader.status === 'PENDING_APPROVAL') {
        throw ApiError.conflict('Cannot modify delivery schedules while sales order is PENDING_APPROVAL');
      }

      const items = await this.repo.lockItemsByOrderIdForUpdate(salesOrderId, tx);
      const targetItem = items.find((i) => i.id === salesOrderItemId);
      if (!targetItem) {
        throw ApiError.notFound('Sales order item not found');
      }

      const existingSchedules = await this.repo.lockSchedulesByItemIdForUpdate(
        salesOrderId,
        salesOrderItemId,
        tx,
      );
      const existingById = new Map(existingSchedules.map((s) => [s.id, s]));

      const seenSchedNums = new Set<number>();
      for (const sch of input.schedules) {
        if (seenSchedNums.has(sch.scheduleNumber)) {
          throw ApiError.badRequest(`Duplicate scheduleNumber ${sch.scheduleNumber}`);
        }
        seenSchedNums.add(sch.scheduleNumber);
        if (sch.scheduleId && !existingById.has(sch.scheduleId)) {
          throw ApiError.notFound(`Delivery schedule "${sch.scheduleId}" not found for item`);
        }
      }

      if (lockedHeader.status !== 'DRAFT') {
        const retainedIds = new Set(
          input.schedules.map((s) => s.scheduleId).filter((id): id is string => Boolean(id)),
        );
        for (const existing of existingSchedules) {
          if (!retainedIds.has(existing.id)) {
            throw ApiError.conflict(
              'Confirmed sales order schedules cannot be deleted; mark status as CANCELLED instead',
            );
          }
        }
      }

      this.validateCumulativeScheduleQuantities(
        targetItem.orderedQuantity,
        input.schedules,
        `line #${targetItem.lineNumber}`,
      );

      if (lockedHeader.status === 'DRAFT') {
        const retainedDraftIds = input.schedules
          .map((s) => s.scheduleId)
          .filter((id): id is string => Boolean(id));
        await this.repo.deleteSchedulesNotIn(salesOrderItemId, retainedDraftIds, tx);
      }

      const now = this.nowFn();

      // Pass 1: cancellations and quantity decreases; Pass 2: unchanged, increases, and inserts
      const sortedInputs = [...input.schedules].sort((a, b) => {
        const aRank = !a.scheduleId
          ? 2
          : a.status === 'CANCELLED'
            ? 0
            : parseDecimalScaled(a.scheduledQuantity, QTY_SCALE, 'scheduledQuantity') <
                parseDecimalScaled(
                  existingById.get(a.scheduleId)!.scheduledQuantity,
                  QTY_SCALE,
                  'scheduledQuantity',
                )
              ? 0
              : 1;
        const bRank = !b.scheduleId
          ? 2
          : b.status === 'CANCELLED'
            ? 0
            : parseDecimalScaled(b.scheduledQuantity, QTY_SCALE, 'scheduledQuantity') <
                parseDecimalScaled(
                  existingById.get(b.scheduleId)!.scheduledQuantity,
                  QTY_SCALE,
                  'scheduledQuantity',
                )
              ? 0
              : 1;
        return aRank - bRank;
      });

      for (const sch of sortedInputs) {
        if (sch.scheduleId) {
          const existing = existingById.get(sch.scheduleId)!;
          const nextQty3 = parseDecimalScaled(sch.scheduledQuantity, QTY_SCALE, 'scheduledQuantity');
          const disp3 = parseDecimalScaled(existing.dispatchedQuantity, QTY_SCALE, 'dispatchedQuantity');
          if (nextQty3 < disp3) {
            throw ApiError.conflict(
              `Schedule #${sch.scheduleNumber} scheduledQuantity (${sch.scheduledQuantity}) cannot be less than dispatchedQuantity (${existing.dispatchedQuantity})`,
            );
          }
          if (sch.status === 'CANCELLED' && disp3 > 0n) {
            throw ApiError.conflict(
              `Schedule #${sch.scheduleNumber} cannot be cancelled after partial dispatch`,
            );
          }
          await this.repo.updateScheduleRow(
            existing.id,
            {
              scheduleNumber: sch.scheduleNumber,
              scheduledQuantity: sch.scheduledQuantity,
              requestedDeliveryDate: sch.requestedDeliveryDate,
              committedDeliveryDate:
                sch.committedDeliveryDate !== undefined
                  ? sch.committedDeliveryDate
                  : existing.committedDeliveryDate,
              deliveryLocationName:
                sch.deliveryLocationName !== undefined
                  ? sch.deliveryLocationName
                  : existing.deliveryLocationName,
              deliveryLocationSnapshot:
                sch.deliveryLocationSnapshot !== undefined
                  ? sch.deliveryLocationSnapshot
                  : existing.deliveryLocationSnapshot,
              status: sch.status ?? existing.status,
              remarks: sch.remarks !== undefined ? sch.remarks : existing.remarks,
              updatedBy: authUser.id,
              updatedAt: now,
            },
            tx,
          );
        } else {
          await this.repo.createSchedules(
            [
              {
                salesOrderId,
                salesOrderItemId,
                scheduleNumber: sch.scheduleNumber,
                scheduledQuantity: sch.scheduledQuantity,
                dispatchedQuantity: '0.000',
                requestedDeliveryDate: sch.requestedDeliveryDate,
                committedDeliveryDate: sch.committedDeliveryDate ?? null,
                deliveryLocationName: sch.deliveryLocationName ?? null,
                deliveryLocationSnapshot:
                  sch.deliveryLocationSnapshot ?? lockedHeader.shippingAddressSnapshot ?? null,
                status: sch.status ?? 'PENDING',
                remarks: sch.remarks ?? null,
                createdBy: authUser.id,
                updatedBy: authUser.id,
              },
            ],
            tx,
          );
        }
      }

      const finalSchedules = await this.repo.lockSchedulesByItemIdForUpdate(
        salesOrderId,
        salesOrderItemId,
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'SALES_ORDER_SCHEDULES_UPDATED',
          module: 'sales_orders',
          entityType: 'sales_order_item',
          entityId: salesOrderItemId,
          updatedValues: {
            salesOrderId,
            scheduleCount: finalSchedules.length,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return finalSchedules;
    });
  }

  async submitSalesOrder(
    salesOrderId: string,
    rawInput: SubmitSalesOrderServiceInput,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDetailRecord> {
    const input = parseSalesOrderCommand(submitSalesOrderInputSchema, rawInput ?? {});

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'sales_orders.records.submit', tx);
      const locked = await this.repo.lockHeaderByIdForUpdate(salesOrderId, tx);
      if (!locked) {
        throw ApiError.notFound('Sales order not found');
      }
      await this.assertOrderOrganizationMatchesActive(locked.organizationId, tx);
      this.assertTransitionAllowed(locked.status, 'PENDING_APPROVAL');

      if (!locked.customerPoNumber || locked.customerPoNumber.trim().length === 0 || !locked.customerPoDate) {
        throw ApiError.conflict(
          'Customer PO number and Customer PO date are required before submitting a sales order for approval',
        );
      }

      const detail = (await this.repo.findById(salesOrderId, tx))!;
      for (const item of detail.items) {
        this.validateCumulativeScheduleQuantities(
          item.orderedQuantity,
          item.deliverySchedules,
          `line #${item.lineNumber}`,
        );
      }

      const now = this.nowFn();
      const updated = await this.repo.transitionHeaderStatus(
        locked.id,
        ['DRAFT'],
        {
          status: 'PENDING_APPROVAL',
          submittedBy: authUser.id,
          submittedAt: now,
          approvedBy: null,
          approvedAt: null,
          approvalNotes: null,
          rejectedBy: null,
          rejectedAt: null,
          rejectionReason: null,
          updatedBy: authUser.id,
          updatedAt: now,
        },
        tx,
      );

      await this.repo.appendStatusHistory(
        {
          salesOrderId: updated.id,
          fromStatus: locked.status,
          toStatus: 'PENDING_APPROVAL',
          actorUserId: authUser.id,
          reason: 'Submitted for commercial/management approval',
          remarks: input.remarks ?? null,
          calculationHash: updated.calculationHash,
          metadataJson: { customerPoNumber: updated.customerPoNumber },
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'SALES_ORDER_SUBMITTED',
          module: 'sales_orders',
          entityType: 'sales_order',
          entityId: updated.id,
          previousValues: { status: locked.status },
          updatedValues: { status: 'PENDING_APPROVAL', submittedAt: updated.submittedAt },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.repo.findById(salesOrderId))!;
  }

  async approveSalesOrder(
    salesOrderId: string,
    rawInput: ApproveSalesOrderServiceInput,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDetailRecord> {
    const input = parseSalesOrderCommand(approveSalesOrderInputSchema, rawInput ?? {});

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'sales_orders.records.approve', tx);
      const locked = await this.repo.lockHeaderByIdForUpdate(salesOrderId, tx);
      if (!locked) {
        throw ApiError.notFound('Sales order not found');
      }
      await this.assertOrderOrganizationMatchesActive(locked.organizationId, tx);
      if (locked.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict(
          `Only PENDING_APPROVAL sales orders can be approved (current status: ${locked.status})`,
        );
      }
      if (locked.approvedAt !== null) {
        throw ApiError.conflict('Sales order has already been approved and awaits confirmation');
      }
      const isSuperAdmin = authUser.roles.some((role) => role.code === 'SUPER_ADMIN');
      if (
        !this.allowSelfApproval &&
        !isSuperAdmin &&
        (authUser.id === locked.createdBy || authUser.id === locked.submittedBy)
      ) {
        throw ApiError.forbidden(
          'Separation of duties: users cannot approve a sales order they created or submitted',
        );
      }

      const now = this.nowFn();
      const updated = await this.repo.transitionHeaderStatus(
        locked.id,
        ['PENDING_APPROVAL'],
        {
          approvedBy: authUser.id,
          approvedAt: now,
          approvalNotes: input.approvalNotes ?? null,
          updatedBy: authUser.id,
          updatedAt: now,
        },
        tx,
      );

      await this.repo.appendStatusHistory(
        {
          salesOrderId: updated.id,
          fromStatus: 'PENDING_APPROVAL',
          toStatus: 'PENDING_APPROVAL',
          actorUserId: authUser.id,
          reason: 'Internal approval recorded; awaiting order confirmation',
          remarks: input.approvalNotes ?? null,
          calculationHash: updated.calculationHash,
          metadataJson: { approvedAt: updated.approvedAt },
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'SALES_ORDER_APPROVED',
          module: 'sales_orders',
          entityType: 'sales_order',
          entityId: updated.id,
          previousValues: { approvedAt: null },
          updatedValues: { approvedBy: authUser.id, approvedAt: updated.approvedAt },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.repo.findById(salesOrderId))!;
  }

  async rejectSalesOrder(
    salesOrderId: string,
    rawInput: RejectSalesOrderServiceInput,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDetailRecord> {
    const input = parseSalesOrderCommand(rejectSalesOrderInputSchema, rawInput);

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'sales_orders.records.approve', tx);
      const locked = await this.repo.lockHeaderByIdForUpdate(salesOrderId, tx);
      if (!locked) {
        throw ApiError.notFound('Sales order not found');
      }
      await this.assertOrderOrganizationMatchesActive(locked.organizationId, tx);
      this.assertTransitionAllowed(locked.status, 'DRAFT');

      const now = this.nowFn();
      const updated = await this.repo.transitionHeaderStatus(
        locked.id,
        ['PENDING_APPROVAL'],
        {
          status: 'DRAFT',
          approvedBy: null,
          approvedAt: null,
          approvalNotes: null,
          rejectedBy: authUser.id,
          rejectedAt: now,
          rejectionReason: input.reason,
          updatedBy: authUser.id,
          updatedAt: now,
        },
        tx,
      );

      await this.repo.appendStatusHistory(
        {
          salesOrderId: updated.id,
          fromStatus: 'PENDING_APPROVAL',
          toStatus: 'DRAFT',
          actorUserId: authUser.id,
          reason: `Approval rejected: ${input.reason}`,
          calculationHash: updated.calculationHash,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'SALES_ORDER_REJECTED',
          module: 'sales_orders',
          entityType: 'sales_order',
          entityId: updated.id,
          previousValues: { status: 'PENDING_APPROVAL' },
          updatedValues: { status: 'DRAFT', rejectionReason: input.reason },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.repo.findById(salesOrderId))!;
  }

  async confirmSalesOrder(
    salesOrderId: string,
    rawInput: ConfirmSalesOrderServiceInput,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDetailRecord> {
    const input = parseSalesOrderCommand(confirmSalesOrderInputSchema, rawInput ?? {});
    let stagedArtifact: { storage: StorageProvider; storageKey: string } | null = null;

    try {
      await this.runTx(async (tx) => {
        const authUser = await this.authorizeActor(actor, 'sales_orders.records.confirm', tx);
        const locked = await this.repo.lockHeaderByIdForUpdate(salesOrderId, tx);
        if (!locked) {
          throw ApiError.notFound('Sales order not found');
        }
        await this.assertOrderOrganizationMatchesActive(locked.organizationId, tx);
        this.assertTransitionAllowed(locked.status, 'CONFIRMED');

        if (!locked.approvedAt || !locked.approvedBy) {
          throw ApiError.conflict(
            'Sales order must receive internal approval before confirmation',
          );
        }
        if (!locked.customerPoNumber || locked.customerPoNumber.trim().length === 0 || !locked.customerPoDate) {
          throw ApiError.conflict(
            'Customer PO number and date must be present before confirming sales order',
          );
        }
        const hasPoDoc = await this.repo.hasActiveCustomerPoDocument(locked.id, tx);
        if (!hasPoDoc) {
          throw ApiError.conflict(
            'An active CUSTOMER_PO document must be uploaded and attached before confirming a sales order',
          );
        }

        const detail = (await this.repo.findById(locked.id, tx))!;
        for (const item of detail.items) {
          this.validateCumulativeScheduleQuantities(
            item.orderedQuantity,
            item.deliverySchedules,
            `line #${item.lineNumber}`,
          );
        }

        const now = this.nowFn();
        const updated = await this.repo.transitionHeaderStatus(
          locked.id,
          ['PENDING_APPROVAL'],
          {
            status: 'CONFIRMED',
            confirmedBy: authUser.id,
            confirmedAt: now,
            committedDeliveryDate:
              input.committedDeliveryDate !== undefined
                ? input.committedDeliveryDate
                : locked.committedDeliveryDate,
            updatedBy: authUser.id,
            updatedAt: now,
          },
          tx,
        );

        const rendered = await this.pdfService.renderSalesOrderConfirmationPdf(
          { ...detail, header: updated },
          { isPreview: false, generatedAt: now },
        );

        const officialDoc = await this.stageAndPersistConfirmationPdfInTx({
          tx,
          rendered,
          salesOrderId: updated.id,
          revisionNumber: updated.currentRevisionNumber,
          generatedAt: now,
          actorUserId: authUser.id,
          onStaged: (staged) => {
            stagedArtifact = staged;
          },
        });

        await this.repo.insertRevisionSnapshot(
          {
            salesOrderId: updated.id,
            revisionNumber: updated.currentRevisionNumber,
            amendmentId: null,
            reason: 'Initial confirmed Sales Order baseline',
            requestedBy: updated.submittedBy ?? updated.createdBy,
            approvedBy: updated.approvedBy,
            calculationHash: updated.calculationHash,
            grandTotal: updated.grandTotal,
            headerSnapshotJson: updated as unknown as Record<string, unknown>,
            itemsSnapshotJson: detail.items as unknown as Array<Record<string, unknown>>,
            schedulesSnapshotJson: detail.deliverySchedules as unknown as Array<
              Record<string, unknown>
            >,
            termsSnapshotJson: detail.terms as unknown as Array<Record<string, unknown>>,
          },
          tx,
        );

        await this.repo.appendStatusHistory(
          {
            salesOrderId: updated.id,
            fromStatus: 'PENDING_APPROVAL',
            toStatus: 'CONFIRMED',
            actorUserId: authUser.id,
            reason: 'Sales order officially confirmed',
            remarks: input.remarks ?? null,
            calculationHash: updated.calculationHash,
            metadataJson: {
              officialConfirmationDocumentId: officialDoc.documentId,
              sha256Checksum: officialDoc.sha256Checksum,
            },
          },
          tx,
        );

        await this.auditService.record(
          {
            actorUserId: authUser.id,
            action: 'SALES_ORDER_CONFIRMED',
            module: 'sales_orders',
            entityType: 'sales_order',
            entityId: updated.id,
            previousValues: { status: 'PENDING_APPROVAL' },
            updatedValues: {
              status: 'CONFIRMED',
              confirmedAt: updated.confirmedAt,
              grandTotal: updated.grandTotal,
              officialConfirmationDocumentId: officialDoc.documentId,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
      });
    } catch (err) {
      if (stagedArtifact !== null) {
        const artifact = stagedArtifact as { storage: StorageProvider; storageKey: string };
        await this.compensateFailedStorageArtifact(artifact.storage, artifact.storageKey);
      }
      throw err;
    }

    if (stagedArtifact !== null) {
      const artifact = stagedArtifact as { storage: StorageProvider; storageKey: string };
      await artifact.storage.removePendingMarker(artifact.storageKey).catch(() => {});
    }

    return (await this.repo.findById(salesOrderId))!;
  }

  async holdSalesOrder(
    salesOrderId: string,
    rawInput: HoldSalesOrderServiceInput,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDetailRecord> {
    const input = parseSalesOrderCommand(holdSalesOrderInputSchema, rawInput);

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'sales_orders.records.hold', tx);
      const locked = await this.repo.lockHeaderByIdForUpdate(salesOrderId, tx);
      if (!locked) {
        throw ApiError.notFound('Sales order not found');
      }
      await this.assertOrderOrganizationMatchesActive(locked.organizationId, tx);
      this.assertTransitionAllowed(locked.status, 'ON_HOLD');

      const preHoldStatus = locked.status as SalesOrderPreHoldStatus;
      const now = this.nowFn();
      const updated = await this.repo.transitionHeaderStatus(
        locked.id,
        ['CONFIRMED', 'PARTIALLY_COMPLETED'],
        {
          status: 'ON_HOLD',
          preHoldStatus,
          holdBy: authUser.id,
          holdAt: now,
          holdReason: input.reason,
          updatedBy: authUser.id,
          updatedAt: now,
        },
        tx,
      );

      await this.repo.appendStatusHistory(
        {
          salesOrderId: updated.id,
          fromStatus: locked.status,
          toStatus: 'ON_HOLD',
          actorUserId: authUser.id,
          reason: input.reason,
          calculationHash: updated.calculationHash,
          metadataJson: { preHoldStatus },
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'SALES_ORDER_HELD',
          module: 'sales_orders',
          entityType: 'sales_order',
          entityId: updated.id,
          previousValues: { status: locked.status },
          updatedValues: { status: 'ON_HOLD', preHoldStatus, holdReason: input.reason },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.repo.findById(salesOrderId))!;
  }

  async resumeSalesOrder(
    salesOrderId: string,
    rawInput: ResumeSalesOrderServiceInput,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDetailRecord> {
    const input = parseSalesOrderCommand(resumeSalesOrderInputSchema, rawInput ?? {});

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'sales_orders.records.hold', tx);
      const locked = await this.repo.lockHeaderByIdForUpdate(salesOrderId, tx);
      if (!locked) {
        throw ApiError.notFound('Sales order not found');
      }
      await this.assertOrderOrganizationMatchesActive(locked.organizationId, tx);
      if (locked.status !== 'ON_HOLD' || !locked.preHoldStatus) {
        throw ApiError.conflict(
          `Only ON_HOLD sales orders with valid preHoldStatus can be resumed (current status: ${locked.status})`,
        );
      }

      const targetStatus = locked.preHoldStatus;
      this.assertTransitionAllowed(locked.status, targetStatus);

      const now = this.nowFn();
      const updated = await this.repo.transitionHeaderStatus(
        locked.id,
        ['ON_HOLD'],
        {
          status: targetStatus,
          preHoldStatus: null,
          updatedBy: authUser.id,
          updatedAt: now,
        },
        tx,
      );

      await this.repo.appendStatusHistory(
        {
          salesOrderId: updated.id,
          fromStatus: 'ON_HOLD',
          toStatus: targetStatus,
          actorUserId: authUser.id,
          reason: `Resumed from hold back to ${targetStatus}`,
          remarks: input.remarks ?? null,
          calculationHash: updated.calculationHash,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'SALES_ORDER_RESUMED',
          module: 'sales_orders',
          entityType: 'sales_order',
          entityId: updated.id,
          previousValues: { status: 'ON_HOLD', preHoldStatus: targetStatus },
          updatedValues: { status: targetStatus },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.repo.findById(salesOrderId))!;
  }

  async cancelSalesOrder(
    salesOrderId: string,
    rawInput: CancelSalesOrderServiceInput,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDetailRecord> {
    const input = parseSalesOrderCommand(cancelSalesOrderInputSchema, rawInput);

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'sales_orders.records.cancel', tx);
      const locked = await this.repo.lockHeaderByIdForUpdate(salesOrderId, tx);
      if (!locked) {
        throw ApiError.notFound('Sales order not found');
      }
      await this.assertOrderOrganizationMatchesActive(locked.organizationId, tx);
      this.assertTransitionAllowed(locked.status, 'CANCELLED');

      const items = await this.repo.lockItemsByOrderIdForUpdate(salesOrderId, tx);
      if (
        locked.status === 'PARTIALLY_COMPLETED' ||
        items.some(
          (i) =>
            parseDecimalScaled(i.dispatchedQuantity ?? '0.000', QTY_SCALE, 'dispatchedQuantity') >
              0n ||
            parseDecimalScaled(i.fulfilledQuantity ?? '0.000', QTY_SCALE, 'fulfilledQuantity') > 0n,
        )
      ) {
        throw ApiError.conflict(
          'Sales order with recorded fulfillment/dispatch quantities cannot be cancelled',
        );
      }

      const now = this.nowFn();
      const updated = await this.repo.transitionHeaderStatus(
        locked.id,
        ['DRAFT', 'PENDING_APPROVAL', 'CONFIRMED', 'ON_HOLD'],
        {
          status: 'CANCELLED',
          preHoldStatus: null,
          cancelledBy: authUser.id,
          cancelledAt: now,
          cancellationReason: input.reason,
          updatedBy: authUser.id,
          updatedAt: now,
        },
        tx,
      );

      await this.repo.appendStatusHistory(
        {
          salesOrderId: updated.id,
          fromStatus: locked.status,
          toStatus: 'CANCELLED',
          actorUserId: authUser.id,
          reason: input.reason,
          calculationHash: updated.calculationHash,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'SALES_ORDER_CANCELLED',
          module: 'sales_orders',
          entityType: 'sales_order',
          entityId: updated.id,
          previousValues: { status: locked.status },
          updatedValues: { status: 'CANCELLED', cancellationReason: input.reason },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.repo.findById(salesOrderId))!;
  }

  async requestAmendment(
    salesOrderId: string,
    rawInput: RequestAmendmentServiceInput,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderAmendmentRecord> {
    const input = parseSalesOrderCommand(requestAmendmentInputSchema, rawInput);

    return this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'sales_orders.records.amend', tx);
      const locked = await this.repo.lockHeaderByIdForUpdate(salesOrderId, tx);
      if (!locked) {
        throw ApiError.notFound('Sales order not found');
      }
      await this.assertOrderOrganizationMatchesActive(locked.organizationId, tx);
      if (!AMENDABLE_SALES_ORDER_STATUSES.has(locked.status)) {
        throw ApiError.conflict(
          `Amendments can only be requested for CONFIRMED, ON_HOLD, or PARTIALLY_COMPLETED orders (current status: ${locked.status})`,
        );
      }

      await this.repo.lockQuotationHeaderByIdForUpdate(locked.quotationId, tx);
      const detail = (await this.repo.findById(salesOrderId, tx))!;
      const usage = await this.repo.findActiveConversionUsageByQuotation(
        locked.quotationId,
        locked.id,
        tx,
      );

      const itemPatches = new Map((input.items ?? []).map((i) => [i.salesOrderItemId, i]));
      for (const reqItemId of itemPatches.keys()) {
        if (!detail.items.some((i) => i.id === reqItemId)) {
          throw ApiError.notFound(`Sales order item "${reqItemId}" not found on order`);
        }
      }

      const schedulePatchesByItem = new Map<
        string,
        NonNullable<SalesOrderAmendmentProposedChanges['deliverySchedules']>
      >();
      for (const sch of input.deliverySchedules ?? []) {
        if (!detail.items.some((i) => i.id === sch.salesOrderItemId)) {
          throw ApiError.notFound(`Sales order item "${sch.salesOrderItemId}" not found for schedule`);
        }
        const list = schedulePatchesByItem.get(sch.salesOrderItemId) ?? [];
        list.push(sch);
        schedulePatchesByItem.set(sch.salesOrderItemId, list);
      }

      const proposedCalcLines = detail.items.map((item) => {
        const patch = itemPatches.get(item.id);
        const nextQty = patch?.orderedQuantity ?? item.orderedQuantity;
        const req3 = parseDecimalScaled(nextQty, QTY_SCALE, 'orderedQuantity');
        const fulfilled3 = parseDecimalScaled(item.fulfilledQuantity, QTY_SCALE, 'fulfilledQuantity');
        if (req3 < fulfilled3) {
          throw ApiError.conflict(
            `Amended orderedQuantity (${nextQty}) cannot be lower than already fulfilledQuantity (${item.fulfilledQuantity}) on line #${item.lineNumber}`,
          );
        }

        const quoted3 = parseDecimalScaled(item.sourceQuotationQty, QTY_SCALE, 'sourceQuotationQty');
        const other3 = parseDecimalScaled(
          usage.convertedQtyByQuotationItemId.get(item.quotationItemId) ?? '0.000',
          QTY_SCALE,
          'otherConverted',
        );
        const remaining3 = quoted3 > other3 ? quoted3 - other3 : 0n;
        if (req3 > remaining3) {
          throw ApiError.conflict(
            `Amended orderedQuantity (${nextQty}) exceeds remaining unconverted quotation quantity (${formatScaled(remaining3, QTY_SCALE, QTY_SCALE)}) on line #${item.lineNumber}`,
          );
        }

        const targetSchedules = schedulePatchesByItem.get(item.id) ?? item.deliverySchedules;
        this.validateCumulativeScheduleQuantities(
          nextQty,
          targetSchedules,
          `line #${item.lineNumber}`,
        );

        return {
          lineNumber: item.lineNumber,
          quotationItemId: item.quotationItemId,
          rfqId: item.rfqId,
          rfqItemId: item.rfqItemId,
          orderedQuantity: nextQty,
          unitSellingPrice: item.unitSellingPrice,
          lineDiscountPct: item.lineDiscountPct,
          hsnSacCode: item.hsnSacCode,
          taxTreatment: item.taxTreatment,
          gstRatePct: item.gstRatePct,
          charges: item.charges.map((c) => ({
            quotationItemChargeId: c.quotationItemChargeId,
            chargeOrder: c.chargeOrder,
            chargeCategory: c.chargeCategory,
            description: c.description,
            amount: c.amount,
            hsnSacCode: c.hsnSacCode,
            taxTreatment: c.taxTreatment,
            gstRatePct: c.gstRatePct,
            discountEligible: c.discountEligible,
          })),
        };
      });

      const calculated = calculateSalesOrderTotals({
        organizationId: locked.organizationId,
        customerId: locked.customerId,
        quotationId: locked.quotationId,
        currencyCode: locked.currencyCode,
        exchangeRateToInr: locked.exchangeRateToInr,
        taxRegime: locked.taxRegime,
        gstSupplyType: locked.gstSupplyType,
        placeOfSupplyState: locked.placeOfSupplyState,
        headerDiscountType: locked.headerDiscountType,
        headerDiscountValue: locked.headerDiscountValue,
        roundingStep: locked.roundingStep,
        lines: proposedCalcLines,
      });

      const proposedChanges: SalesOrderAmendmentProposedChanges = {
        ...(input.customerPoNumber !== undefined ? { customerPoNumber: input.customerPoNumber } : {}),
        ...(input.customerPoDate !== undefined ? { customerPoDate: input.customerPoDate } : {}),
        ...(input.customerReference !== undefined
          ? { customerReference: input.customerReference }
          : {}),
        ...(input.customerInstructions !== undefined
          ? { customerInstructions: input.customerInstructions }
          : {}),
        ...(input.commercialReference !== undefined
          ? { commercialReference: input.commercialReference }
          : {}),
        ...(input.requestedDeliveryDate !== undefined
          ? { requestedDeliveryDate: input.requestedDeliveryDate }
          : {}),
        ...(input.committedDeliveryDate !== undefined
          ? { committedDeliveryDate: input.committedDeliveryDate }
          : {}),
        ...(input.items !== undefined ? { items: input.items } : {}),
        ...(input.deliverySchedules !== undefined
          ? { deliverySchedules: input.deliverySchedules }
          : {}),
      };

      const now = this.nowFn();
      const amendment = await this.repo.createAmendment(
        {
          salesOrderId: locked.id,
          fromRevisionNumber: locked.currentRevisionNumber,
          toRevisionNumber: locked.currentRevisionNumber + 1,
          status: 'PENDING_APPROVAL',
          amendmentReason: input.amendmentReason,
          proposedChangesJson: proposedChanges,
          previousGrandTotal: locked.grandTotal,
          proposedGrandTotal: calculated.header.grandTotal,
          previousCalculationHash: locked.calculationHash,
          proposedCalculationHash: calculated.calculationHash,
          requestedBy: authUser.id,
          requestedAt: now,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'SALES_ORDER_AMENDMENT_REQUESTED',
          module: 'sales_orders',
          entityType: 'sales_order_amendment',
          entityId: amendment.id,
          previousValues: {
            revisionNumber: locked.currentRevisionNumber,
            grandTotal: locked.grandTotal,
          },
          updatedValues: {
            toRevisionNumber: amendment.toRevisionNumber,
            proposedGrandTotal: amendment.proposedGrandTotal,
            amendmentReason: amendment.amendmentReason,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return amendment;
    });
  }

  async approveAmendment(
    salesOrderId: string,
    amendmentId: string,
    rawInput: ApproveAmendmentServiceInput,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDetailRecord> {
    const input = parseSalesOrderCommand(approveAmendmentInputSchema, rawInput ?? {});

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'sales_orders.records.approve', tx);
      const locked = await this.repo.lockHeaderByIdForUpdate(salesOrderId, tx);
      if (!locked) {
        throw ApiError.notFound('Sales order not found');
      }
      await this.assertOrderOrganizationMatchesActive(locked.organizationId, tx);
      if (!AMENDABLE_SALES_ORDER_STATUSES.has(locked.status)) {
        throw ApiError.conflict(
          `Cannot apply amendment to sales order in status ${locked.status}`,
        );
      }

      const amendment = await this.repo.findAmendmentByIdForUpdate(salesOrderId, amendmentId, tx);
      if (!amendment) {
        throw ApiError.notFound('Sales order amendment not found');
      }
      if (amendment.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict(`Amendment is already ${amendment.status}`);
      }
      const isSuperAdmin = authUser.roles.some((role) => role.code === 'SUPER_ADMIN');
      if (!this.allowSelfApproval && !isSuperAdmin && amendment.requestedBy === authUser.id) {
        throw ApiError.forbidden(
          'Separation of duties: users cannot approve their own sales order amendment request',
        );
      }
      if (amendment.fromRevisionNumber !== locked.currentRevisionNumber) {
        throw ApiError.conflict(
          `Amendment targets stale revision ${amendment.fromRevisionNumber}; current revision is ${locked.currentRevisionNumber}`,
        );
      }

      await this.repo.lockQuotationHeaderByIdForUpdate(locked.quotationId, tx);
      const detail = (await this.repo.findById(salesOrderId, tx))!;
      const usage = await this.repo.findActiveConversionUsageByQuotation(
        locked.quotationId,
        locked.id,
        tx,
      );

      const changes = amendment.proposedChangesJson;
      const itemPatches = new Map((changes.items ?? []).map((i) => [i.salesOrderItemId, i]));

      const schedulePatchesByItem = new Map<
        string,
        NonNullable<SalesOrderAmendmentProposedChanges['deliverySchedules']>
      >();
      for (const sch of changes.deliverySchedules ?? []) {
        const list = schedulePatchesByItem.get(sch.salesOrderItemId) ?? [];
        list.push(sch);
        schedulePatchesByItem.set(sch.salesOrderItemId, list);
      }

      const recalcInputLines = detail.items.map((item) => {
        const patch = itemPatches.get(item.id);
        const nextQty = patch?.orderedQuantity ?? item.orderedQuantity;
        const req3 = parseDecimalScaled(nextQty, QTY_SCALE, 'orderedQuantity');
        const fulfilled3 = parseDecimalScaled(item.fulfilledQuantity, QTY_SCALE, 'fulfilledQuantity');
        if (req3 < fulfilled3) {
          throw ApiError.conflict(
            `Amended quantity (${nextQty}) is lower than fulfilledQuantity (${item.fulfilledQuantity}) on line #${item.lineNumber}`,
          );
        }
        const quoted3 = parseDecimalScaled(item.sourceQuotationQty, QTY_SCALE, 'sourceQuotationQty');
        const other3 = parseDecimalScaled(
          usage.convertedQtyByQuotationItemId.get(item.quotationItemId) ?? '0.000',
          QTY_SCALE,
          'otherConverted',
        );
        const remaining3 = quoted3 > other3 ? quoted3 - other3 : 0n;
        if (req3 > remaining3) {
          throw ApiError.conflict(
            `Amended quantity (${nextQty}) exceeds remaining unconverted quotation quantity (${formatScaled(remaining3, QTY_SCALE, QTY_SCALE)}) on line #${item.lineNumber}`,
          );
        }

        const effectiveSchedules = schedulePatchesByItem.get(item.id) ?? item.deliverySchedules;
        this.validateCumulativeScheduleQuantities(
          nextQty,
          effectiveSchedules,
          `line #${item.lineNumber}`,
        );

        return {
          existingItem: item,
          patch,
          orderedQuantity: nextQty,
        };
      });

      const calculated = calculateSalesOrderTotals({
        organizationId: locked.organizationId,
        customerId: locked.customerId,
        quotationId: locked.quotationId,
        currencyCode: locked.currencyCode,
        exchangeRateToInr: locked.exchangeRateToInr,
        taxRegime: locked.taxRegime,
        gstSupplyType: locked.gstSupplyType,
        placeOfSupplyState: locked.placeOfSupplyState,
        headerDiscountType: locked.headerDiscountType,
        headerDiscountValue: locked.headerDiscountValue,
        roundingStep: locked.roundingStep,
        lines: recalcInputLines.map((u) => ({
          lineNumber: u.existingItem.lineNumber,
          quotationItemId: u.existingItem.quotationItemId,
          rfqId: u.existingItem.rfqId,
          rfqItemId: u.existingItem.rfqItemId,
          orderedQuantity: u.orderedQuantity,
          unitSellingPrice: u.existingItem.unitSellingPrice,
          lineDiscountPct: u.existingItem.lineDiscountPct,
          hsnSacCode: u.existingItem.hsnSacCode,
          taxTreatment: u.existingItem.taxTreatment,
          gstRatePct: u.existingItem.gstRatePct,
          charges: u.existingItem.charges.map((c) => ({
            quotationItemChargeId: c.quotationItemChargeId,
            chargeOrder: c.chargeOrder,
            chargeCategory: c.chargeCategory,
            description: c.description,
            amount: c.amount,
            hsnSacCode: c.hsnSacCode,
            taxTreatment: c.taxTreatment,
            gstRatePct: c.gstRatePct,
            discountEligible: c.discountEligible,
          })),
        })),
      });

      await this.repo.setAmendmentContextOnTx(tx);
      const now = this.nowFn();
      const calcLineByNum = new Map(calculated.lines.map((l) => [l.lineNumber, l]));

      const applySingleItemUpdate = async (u: (typeof recalcInputLines)[number]) => {
        const calcLine = calcLineByNum.get(u.existingItem.lineNumber)!;
        await this.repo.updateItemRow(
          u.existingItem.id,
          {
            orderedQuantity: u.orderedQuantity,
            allocatedHeaderDiscount: calcLine.allocatedHeaderDiscount,
            taxableAmount: calcLine.taxableAmount,
            cgstAmount: calcLine.cgstAmount,
            sgstAmount: calcLine.sgstAmount,
            igstAmount: calcLine.igstAmount,
            taxAmount: calcLine.taxAmount,
            lineTotal: calcLine.lineTotal,
            deliveryCommitmentDate:
              u.patch?.deliveryCommitmentDate !== undefined
                ? u.patch.deliveryCommitmentDate
                : u.existingItem.deliveryCommitmentDate,
            deliveryCommitmentRef:
              u.patch?.deliveryCommitmentRef !== undefined
                ? u.patch.deliveryCommitmentRef
                : u.existingItem.deliveryCommitmentRef,
            commercialNotes:
              u.patch?.commercialNotes !== undefined
                ? u.patch.commercialNotes
                : u.existingItem.commercialNotes,
            updatedAt: now,
          },
          tx,
        );

        for (const ch of calcLine.charges) {
          const existingCh = u.existingItem.charges.find(
            (ec) => ec.quotationItemChargeId === ch.quotationItemChargeId,
          );
          if (existingCh) {
            await this.repo.updateItemChargeRow(
              existingCh.id,
              {
                allocatedHeaderDiscount: ch.allocatedHeaderDiscount,
                taxableAmount: ch.taxableAmount,
                cgstAmount: ch.cgstAmount,
                sgstAmount: ch.sgstAmount,
                igstAmount: ch.igstAmount,
                taxAmount: ch.taxAmount,
                chargeTotal: ch.chargeTotal,
              },
              tx,
            );
          }
        }
      };

      // Phase A: apply item quantity increases / equal-qty updates BEFORE increasing schedules
      for (const u of recalcInputLines) {
        const prev3 = parseDecimalScaled(u.existingItem.orderedQuantity, QTY_SCALE, 'orderedQuantity');
        const next3 = parseDecimalScaled(u.orderedQuantity, QTY_SCALE, 'orderedQuantity');
        if (next3 >= prev3) {
          await applySingleItemUpdate(u);
        }
      }

      // Phase B: apply delivery schedule updates (decreases & cancellations first, then increases & inserts)
      for (const [itemId, schList] of schedulePatchesByItem.entries()) {
        const existingItemSchedules = await this.repo.lockSchedulesByItemIdForUpdate(
          salesOrderId,
          itemId,
          tx,
        );
        const existingSchedById = new Map(existingItemSchedules.map((s) => [s.id, s]));
        const sortedSchList = [...schList].sort((a, b) => {
          const rank = (s: (typeof schList)[number]) => {
            if (!s.scheduleId || !existingSchedById.has(s.scheduleId)) return 2;
            if (s.status === 'CANCELLED') return 0;
            const cur = existingSchedById.get(s.scheduleId)!;
            return parseDecimalScaled(s.scheduledQuantity, QTY_SCALE, 'scheduledQuantity') <
              parseDecimalScaled(cur.scheduledQuantity, QTY_SCALE, 'scheduledQuantity')
              ? 0
              : 1;
          };
          return rank(a) - rank(b);
        });
        for (const sch of sortedSchList) {
          if (sch.scheduleId && existingSchedById.has(sch.scheduleId)) {
            const cur = existingSchedById.get(sch.scheduleId)!;
            await this.repo.updateScheduleRow(
              cur.id,
              {
                scheduleNumber: sch.scheduleNumber,
                scheduledQuantity: sch.scheduledQuantity,
                requestedDeliveryDate: sch.requestedDeliveryDate,
                committedDeliveryDate:
                  sch.committedDeliveryDate !== undefined
                    ? sch.committedDeliveryDate
                    : cur.committedDeliveryDate,
                deliveryLocationName:
                  sch.deliveryLocationName !== undefined
                    ? sch.deliveryLocationName
                    : cur.deliveryLocationName,
                deliveryLocationSnapshot:
                  sch.deliveryLocationSnapshot !== undefined
                    ? sch.deliveryLocationSnapshot
                    : cur.deliveryLocationSnapshot,
                status: sch.status ?? cur.status,
                remarks: sch.remarks !== undefined ? sch.remarks : cur.remarks,
                updatedBy: authUser.id,
                updatedAt: now,
              },
              tx,
            );
          } else {
            await this.repo.createSchedules(
              [
                {
                  salesOrderId,
                  salesOrderItemId: itemId,
                  scheduleNumber: sch.scheduleNumber,
                  scheduledQuantity: sch.scheduledQuantity,
                  dispatchedQuantity: '0.000',
                  requestedDeliveryDate: sch.requestedDeliveryDate,
                  committedDeliveryDate: sch.committedDeliveryDate ?? null,
                  deliveryLocationName: sch.deliveryLocationName ?? null,
                  deliveryLocationSnapshot:
                    sch.deliveryLocationSnapshot ?? locked.shippingAddressSnapshot ?? null,
                  status: sch.status ?? 'PENDING',
                  remarks: sch.remarks ?? null,
                  createdBy: authUser.id,
                  updatedBy: authUser.id,
                },
              ],
              tx,
            );
          }
        }
      }

      // Phase C: apply item quantity decreases AFTER schedules for those items are already reduced
      for (const u of recalcInputLines) {
        const prev3 = parseDecimalScaled(u.existingItem.orderedQuantity, QTY_SCALE, 'orderedQuantity');
        const next3 = parseDecimalScaled(u.orderedQuantity, QTY_SCALE, 'orderedQuantity');
        if (next3 < prev3) {
          await applySingleItemUpdate(u);
        }
      }

      const nextRev = locked.currentRevisionNumber + 1;
      const nextDisplayNumber = formatSalesOrderDisplayNumber(locked.salesOrderNumber, nextRev);
      const updatedHeader = await this.repo.transitionHeaderStatus(
        locked.id,
        ['CONFIRMED', 'ON_HOLD', 'PARTIALLY_COMPLETED'],
        {
          currentRevisionNumber: nextRev,
          displayNumber: nextDisplayNumber,
          customerPoNumber:
            changes.customerPoNumber !== undefined
              ? changes.customerPoNumber
              : locked.customerPoNumber,
          customerPoDate:
            changes.customerPoDate !== undefined ? changes.customerPoDate : locked.customerPoDate,
          customerReference:
            changes.customerReference !== undefined
              ? changes.customerReference
              : locked.customerReference,
          customerInstructions:
            changes.customerInstructions !== undefined
              ? changes.customerInstructions
              : locked.customerInstructions,
          commercialReference:
            changes.commercialReference !== undefined
              ? changes.commercialReference
              : locked.commercialReference,
          requestedDeliveryDate:
            changes.requestedDeliveryDate !== undefined
              ? changes.requestedDeliveryDate
              : locked.requestedDeliveryDate,
          committedDeliveryDate:
            changes.committedDeliveryDate !== undefined
              ? changes.committedDeliveryDate
              : locked.committedDeliveryDate,
          linesSubtotal: calculated.header.linesSubtotal,
          oneTimeToolingSubtotal: calculated.header.oneTimeToolingSubtotal,
          oneTimeChargesSubtotal: calculated.header.oneTimeChargesSubtotal,
          discountTotal: calculated.header.discountTotal,
          taxableSubtotal: calculated.header.taxableSubtotal,
          cgstTotal: calculated.header.cgstTotal,
          sgstTotal: calculated.header.sgstTotal,
          igstTotal: calculated.header.igstTotal,
          taxTotal: calculated.header.taxTotal,
          roundingAdjustment: calculated.header.roundingAdjustment,
          grandTotal: calculated.header.grandTotal,
          calculationHash: calculated.calculationHash,
          updatedBy: authUser.id,
          updatedAt: now,
        },
        tx,
      );

      await this.repo.updateAmendmentDecision(
        amendment.id,
        {
          status: 'APPROVED',
          reviewedBy: authUser.id,
          reviewedAt: now,
          reviewNotes: input.reviewNotes ?? null,
          updatedAt: now,
        },
        tx,
      );

      const postDetail = (await this.repo.findById(salesOrderId, tx))!;
      await this.repo.insertRevisionSnapshot(
        {
          salesOrderId: updatedHeader.id,
          revisionNumber: nextRev,
          amendmentId: amendment.id,
          reason: amendment.amendmentReason,
          requestedBy: amendment.requestedBy,
          approvedBy: authUser.id,
          calculationHash: updatedHeader.calculationHash,
          grandTotal: updatedHeader.grandTotal,
          headerSnapshotJson: updatedHeader as unknown as Record<string, unknown>,
          itemsSnapshotJson: postDetail.items as unknown as Array<Record<string, unknown>>,
          schedulesSnapshotJson: postDetail.deliverySchedules as unknown as Array<
            Record<string, unknown>
          >,
          termsSnapshotJson: postDetail.terms as unknown as Array<Record<string, unknown>>,
        },
        tx,
      );

      await this.repo.appendStatusHistory(
        {
          salesOrderId: updatedHeader.id,
          fromStatus: locked.status,
          toStatus: updatedHeader.status,
          actorUserId: authUser.id,
          reason: `Approved amendment R${String(nextRev).padStart(2, '0')}: ${amendment.amendmentReason}`,
          remarks: input.reviewNotes ?? null,
          calculationHash: updatedHeader.calculationHash,
          metadataJson: {
            amendmentId: amendment.id,
            fromRevision: locked.currentRevisionNumber,
            toRevision: nextRev,
          },
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'SALES_ORDER_AMENDMENT_APPROVED',
          module: 'sales_orders',
          entityType: 'sales_order_amendment',
          entityId: amendment.id,
          previousValues: {
            revisionNumber: locked.currentRevisionNumber,
            grandTotal: locked.grandTotal,
          },
          updatedValues: {
            revisionNumber: nextRev,
            grandTotal: updatedHeader.grandTotal,
            calculationHash: updatedHeader.calculationHash,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.repo.findById(salesOrderId))!;
  }

  async rejectAmendment(
    salesOrderId: string,
    amendmentId: string,
    rawInput: RejectAmendmentServiceInput,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderAmendmentRecord> {
    const input = parseSalesOrderCommand(rejectAmendmentInputSchema, rawInput);

    return this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'sales_orders.records.approve', tx);
      const locked = await this.repo.lockHeaderByIdForUpdate(salesOrderId, tx);
      if (!locked) {
        throw ApiError.notFound('Sales order not found');
      }
      await this.assertOrderOrganizationMatchesActive(locked.organizationId, tx);

      const amendment = await this.repo.findAmendmentByIdForUpdate(salesOrderId, amendmentId, tx);
      if (!amendment) {
        throw ApiError.notFound('Sales order amendment not found');
      }
      if (amendment.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict(`Amendment is already ${amendment.status}`);
      }

      const now = this.nowFn();
      const updated = await this.repo.updateAmendmentDecision(
        amendment.id,
        {
          status: 'REJECTED',
          reviewedBy: authUser.id,
          reviewedAt: now,
          reviewNotes: input.reviewNotes,
          updatedAt: now,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'SALES_ORDER_AMENDMENT_REJECTED',
          module: 'sales_orders',
          entityType: 'sales_order_amendment',
          entityId: amendment.id,
          previousValues: { status: 'PENDING_APPROVAL' },
          updatedValues: { status: 'REJECTED', reviewNotes: input.reviewNotes },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return updated;
    });
  }

  async previewSalesOrderPdf(
    salesOrderId: string,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderPdfPreviewResult> {
    const detail = await this.getSalesOrderById(salesOrderId, actor);
    const rendered = await this.pdfService.renderSalesOrderConfirmationPdf(detail, {
      isPreview: true,
      generatedAt: this.nowFn(),
    });
    return {
      ...rendered,
      contentDisposition: buildSafeContentDisposition(rendered.fileName),
    };
  }

  async verifyOrderCanAcceptDocumentUpload(
    salesOrderId: string,
    actor: SalesOrderActorContext,
  ): Promise<void> {
    await this.authorizeActor(actor, 'sales_orders.documents.upload');
    const hint = await this.repo.findScopeHint(salesOrderId);
    if (!hint) {
      throw ApiError.notFound('Sales order not found');
    }
    await this.assertOrderOrganizationMatchesActive(hint.organizationId);
    if (TERMINAL_SALES_ORDER_STATUSES.has(hint.status)) {
      throw ApiError.conflict(
        `Cannot upload documents to sales order in terminal status ${hint.status}`,
      );
    }
  }

  async registerUploadedDocument(
    salesOrderId: string,
    options: { documentKind: SalesOrderDocumentKind; remarks?: string | null },
    uploaded: StreamedUploadResult,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDocumentRecord> {
    const storage = this.resolveStorageProviderByName(uploaded.storageProvider);

    try {
      const saved = await this.runTx(async (tx) => {
        const authUser = await this.authorizeActor(actor, 'sales_orders.documents.upload', tx);
        const locked = await this.repo.lockHeaderByIdForUpdate(salesOrderId, tx);
        if (!locked) {
          throw ApiError.notFound('Sales order not found');
        }
        await this.assertOrderOrganizationMatchesActive(locked.organizationId, tx);
        if (TERMINAL_SALES_ORDER_STATUSES.has(locked.status)) {
          throw ApiError.conflict(
            `Cannot upload documents to sales order in terminal status ${locked.status}`,
          );
        }

        const lockAcquired = await this.repo.tryAcquireObjectAdvisoryLock(uploaded.storageKey, tx);
        if (!lockAcquired) {
          throw ApiError.conflict('Document object lock could not be acquired; upload aborted');
        }

        const now = this.nowFn();
        const doc = await this.repo.createAndAttachDocument(
          {
            salesOrderId: locked.id,
            documentKind: options.documentKind,
            revisionNumber: locked.currentRevisionNumber,
            uploadedAt: now,
            uploadedBy: authUser.id,
            isOfficialConfirmation: false,
            remarks: options.remarks ?? null,
            originalFilename: uploaded.originalFilename,
            storageProvider: uploaded.storageProvider,
            storageKey: uploaded.storageKey,
            mimeType: uploaded.mimeType,
            fileSizeBytes: uploaded.fileSizeBytes,
            sha256Checksum: uploaded.sha256Checksum,
          },
          tx,
        );

        await this.auditService.record(
          {
            actorUserId: authUser.id,
            action: 'SALES_ORDER_DOCUMENT_REGISTERED',
            module: 'sales_orders',
            entityType: 'sales_order_document',
            entityId: doc.documentId,
            updatedValues: {
              salesOrderId: locked.id,
              documentKind: options.documentKind,
              fileName: doc.fileName,
              sha256Checksum: doc.sha256Checksum,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return doc;
      });

      await storage.removePendingMarker(uploaded.storageKey).catch(() => {});
      return saved;
    } catch (err) {
      await this.compensateAbortedUpload(uploaded);
      throw err;
    }
  }

  async prepareDocumentDownload(
    salesOrderId: string,
    documentId: string,
    actor: SalesOrderActorContext,
  ): Promise<SalesOrderDocumentDownloadResult> {
    await this.authorizeActor(actor, ['sales_orders.documents.read', 'sales_orders.records.read']);
    const hint = await this.repo.findScopeHint(salesOrderId);
    if (!hint) {
      throw ApiError.notFound('Sales order not found');
    }
    await this.assertOrderOrganizationMatchesActive(hint.organizationId);

    const initialDoc = await this.repo.findSalesOrderDocumentWithStorage(salesOrderId, documentId);
    if (!initialDoc || !initialDoc.isActive || initialDoc.deletedAt !== null) {
      throw ApiError.notFound('Sales order document not found');
    }

    const storage = this.resolveStorageProviderByName(initialDoc.storageProvider);
    const outcome = await this.runTx(async (tx) => {
      const lockAcquired = await this.repo.tryAcquireObjectSharedAdvisoryLock(
        initialDoc.storageKey,
        tx,
      );
      if (!lockAcquired) {
        throw ApiError.conflict('Document object is temporarily locked; retry download');
      }
      const doc = await this.repo.findSalesOrderDocumentWithStorage(salesOrderId, documentId, tx);
      if (!doc || !doc.isActive || doc.deletedAt !== null) {
        throw ApiError.notFound('Sales order document not found');
      }
      const opened = await storage.openVerifiedObjectStream(
        doc.storageKey,
        doc.sha256Checksum ?? '',
        doc.fileSizeBytes ?? 0,
      );
      return { doc, opened };
    });

    if (outcome.opened.status !== 'ok') {
      throw ApiError.notFound('Sales order document binary is unavailable or failed checksum verification');
    }

    const { storageProvider: _sp, storageKey: _sk, deletedAt: _da, ...publicDoc } = outcome.doc;
    return {
      metadata: publicDoc,
      stream: outcome.opened.stream,
      contentDisposition: buildSafeContentDisposition(publicDoc.fileName ?? 'document'),
      closeHandle: outcome.opened.closeHandle,
    };
  }

  async softDeleteDocument(
    salesOrderId: string,
    documentId: string,
    actor: SalesOrderActorContext,
  ): Promise<{ deleted: true; documentId: string }> {
    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'sales_orders.documents.delete', tx);
      const locked = await this.repo.lockHeaderByIdForUpdate(salesOrderId, tx);
      if (!locked) {
        throw ApiError.notFound('Sales order not found');
      }
      await this.assertOrderOrganizationMatchesActive(locked.organizationId, tx);
      if (locked.status !== 'DRAFT') {
        throw ApiError.conflict(
          `Cannot delete sales order documents once order leaves DRAFT (current status: ${locked.status})`,
        );
      }

      const doc = await this.repo.findSalesOrderDocumentWithStorage(salesOrderId, documentId, tx);
      if (!doc || !doc.isActive || doc.deletedAt !== null) {
        throw ApiError.notFound('Sales order document not found');
      }
      if (doc.isOfficialConfirmation) {
        throw ApiError.conflict('Official sales order confirmation documents cannot be deleted');
      }

      const lockAcquired = await this.repo.tryAcquireObjectAdvisoryLock(doc.storageKey, tx);
      if (!lockAcquired) {
        throw ApiError.conflict('Document object is currently locked; retry deletion');
      }

      const now = this.nowFn();
      await this.repo.softDeleteDocument(salesOrderId, documentId, authUser.id, now, tx);

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'SALES_ORDER_DOCUMENT_DELETED',
          module: 'sales_orders',
          entityType: 'sales_order_document',
          entityId: documentId,
          previousValues: { fileName: doc.fileName, documentKind: doc.documentKind },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return { deleted: true, documentId };
  }

  async applyFulfillmentProgressTx(
    contract: SalesOrderFulfillmentProgressContract,
    actorUserId: string,
    tx: DatabaseTransaction,
    meta?: { ipAddress?: string | null; userAgent?: string | null },
  ): Promise<{
    previousStatus: string;
    nextStatus: string;
    items: Array<{ id: string; dispatchedQuantity: string; fulfilledQuantity: string }>;
  }> {
    if (contract.itemUpdates.length === 0) {
      throw ApiError.badRequest('At least one fulfillment item update is required');
    }

    await tx.execute(sql`SELECT set_config('rollamo.so_fulfillment_ctx', 'FULFILLMENT_UPDATE', true)`);

    const [locked] = await tx
      .select()
      .from(salesOrderHeaders)
      .where(
        and(
          eq(salesOrderHeaders.id, contract.salesOrderId),
          eq(salesOrderHeaders.organizationId, contract.organizationId),
        ),
      )
      .for('update');
    if (!locked) {
      throw ApiError.notFound('Sales order not found in organization');
    }
    if (!['CONFIRMED', 'PARTIALLY_COMPLETED'].includes(locked.status)) {
      throw ApiError.conflict(
        `Sales order ${locked.salesOrderNumber} in status ${locked.status} cannot record ${contract.mode.toLowerCase()} progress`,
      );
    }

    const lockedItems = await tx
      .select()
      .from(salesOrderItems)
      .where(eq(salesOrderItems.salesOrderId, locked.id))
      .orderBy(salesOrderItems.lineNumber)
      .for('update');
    const itemMap = new Map(lockedItems.map((i) => [i.id, i]));

    const lockedSchedules = await tx
      .select()
      .from(salesOrderDeliverySchedules)
      .where(eq(salesOrderDeliverySchedules.salesOrderId, locked.id))
      .for('update');
    const scheduleMap = new Map(lockedSchedules.map((s) => [s.id, s]));

    const now = contract.eventAt ?? new Date();
    const updatedItemStates = new Map<
      string,
      { ordered3: bigint; dispatched3: bigint; fulfilled3: bigint }
    >();
    for (const item of lockedItems) {
      updatedItemStates.set(item.id, {
        ordered3: parseDecimalScaled(item.orderedQuantity, QTY_SCALE, 'orderedQuantity'),
        dispatched3: parseDecimalScaled(item.dispatchedQuantity, QTY_SCALE, 'dispatchedQuantity'),
        fulfilled3: parseDecimalScaled(item.fulfilledQuantity, QTY_SCALE, 'fulfilledQuantity'),
      });
    }

    for (const upd of contract.itemUpdates) {
      const item = itemMap.get(upd.salesOrderItemId);
      if (!item) {
        throw ApiError.badRequest(
          `Sales order item ${upd.salesOrderItemId} does not belong to ${locked.salesOrderNumber}`,
        );
      }
      const delta3 = parseDecimalScaled(upd.quantityDelta, QTY_SCALE, 'quantityDelta');
      if (delta3 <= 0n) {
        throw ApiError.badRequest('quantityDelta must be greater than zero');
      }

      const state = updatedItemStates.get(item.id)!;
      if (contract.mode === 'DISPATCH') {
        const nextDisp3 = state.dispatched3 + delta3;
        if (nextDisp3 > state.ordered3) {
          throw ApiError.conflict(
            `Dispatched quantity (${formatScaled(nextDisp3, QTY_SCALE, 3)}) exceeds ordered quantity (${item.orderedQuantity}) on ${item.partName}`,
          );
        }
        state.dispatched3 = nextDisp3;
      } else if (contract.mode === 'DISPATCH_REVERSAL') {
        const nextDisp3 = state.dispatched3 - delta3;
        if (nextDisp3 < 0n) {
          throw ApiError.conflict(
            `Dispatch reversal (${upd.quantityDelta}) exceeds dispatched quantity (${formatScaled(state.dispatched3, QTY_SCALE, 3)}) on ${item.partName}`,
          );
        }
        if (nextDisp3 < state.fulfilled3) {
          throw ApiError.conflict(
            `Cannot reverse dispatch below already delivered quantity (${formatScaled(state.fulfilled3, QTY_SCALE, 3)}) on ${item.partName}`,
          );
        }
        state.dispatched3 = nextDisp3;
      } else {
        const nextFulfilled3 = state.fulfilled3 + delta3;
        if (nextFulfilled3 > state.dispatched3) {
          throw ApiError.conflict(
            `Delivered quantity (${formatScaled(nextFulfilled3, QTY_SCALE, 3)}) exceeds dispatched quantity (${formatScaled(state.dispatched3, QTY_SCALE, 3)}) on ${item.partName}`,
          );
        }
        state.fulfilled3 = nextFulfilled3;
      }

      if (upd.scheduleId) {
        const sch = scheduleMap.get(upd.scheduleId);
        if (!sch || sch.salesOrderItemId !== item.id) {
          throw ApiError.badRequest(
            `Delivery schedule ${upd.scheduleId} does not belong to sales order item ${item.id}`,
          );
        }
        if (sch.status === 'CANCELLED') {
          throw ApiError.conflict(`Delivery schedule #${sch.scheduleNumber} is CANCELLED`);
        }
        const schSched3 = parseDecimalScaled(sch.scheduledQuantity, QTY_SCALE, 'scheduledQuantity');
        let schDisp3 = parseDecimalScaled(sch.dispatchedQuantity, QTY_SCALE, 'dispatchedQuantity');
        let schDeliv3 = parseDecimalScaled(sch.deliveredQuantity, QTY_SCALE, 'deliveredQuantity');

        if (contract.mode === 'DISPATCH') {
          schDisp3 += delta3;
          if (schDisp3 > schSched3) {
            throw ApiError.conflict(
              `Schedule #${sch.scheduleNumber} dispatched quantity exceeds scheduled quantity (${sch.scheduledQuantity})`,
            );
          }
        } else if (contract.mode === 'DISPATCH_REVERSAL') {
          schDisp3 -= delta3;
          if (schDisp3 < schDeliv3 || schDisp3 < 0n) {
            throw ApiError.conflict(
              `Cannot reverse schedule #${sch.scheduleNumber} dispatch below delivered quantity`,
            );
          }
        } else {
          schDeliv3 += delta3;
          if (schDeliv3 > schDisp3) {
            throw ApiError.conflict(
              `Schedule #${sch.scheduleNumber} delivered quantity exceeds dispatched quantity`,
            );
          }
        }

        const nextSchStatus =
          schDisp3 === 0n
            ? 'COMMITTED'
            : schDisp3 >= schSched3
              ? 'DISPATCHED'
              : 'PARTIALLY_DISPATCHED';

        await tx
          .update(salesOrderDeliverySchedules)
          .set({
            dispatchedQuantity: formatScaled(schDisp3, QTY_SCALE, 3),
            deliveredQuantity: formatScaled(schDeliv3, QTY_SCALE, 3),
            status: nextSchStatus,
            updatedBy: actorUserId,
            updatedAt: now,
          })
          .where(eq(salesOrderDeliverySchedules.id, sch.id));

        sch.dispatchedQuantity = formatScaled(schDisp3, QTY_SCALE, 3);
        sch.deliveredQuantity = formatScaled(schDeliv3, QTY_SCALE, 3);
      }
    }

    const resultItems: Array<{ id: string; dispatchedQuantity: string; fulfilledQuantity: string }> = [];
    for (const item of lockedItems) {
      const st = updatedItemStates.get(item.id)!;
      const dispStr = formatScaled(st.dispatched3, QTY_SCALE, 3);
      const fulStr = formatScaled(st.fulfilled3, QTY_SCALE, 3);
      if (dispStr !== item.dispatchedQuantity || fulStr !== item.fulfilledQuantity) {
        await tx
          .update(salesOrderItems)
          .set({
            dispatchedQuantity: dispStr,
            fulfilledQuantity: fulStr,
            updatedAt: now,
          })
          .where(eq(salesOrderItems.id, item.id));
      }
      resultItems.push({ id: item.id, dispatchedQuantity: dispStr, fulfilledQuantity: fulStr });
    }

    const allDelivered = lockedItems.every((item) => {
      const st = updatedItemStates.get(item.id)!;
      return st.fulfilled3 >= st.ordered3;
    });
    const anyProgress = lockedItems.some((item) => {
      const st = updatedItemStates.get(item.id)!;
      return st.dispatched3 > 0n || st.fulfilled3 > 0n;
    });

    const nextStatus = allDelivered
      ? 'COMPLETED'
      : anyProgress
        ? 'PARTIALLY_COMPLETED'
        : 'CONFIRMED';

    if (nextStatus !== locked.status) {
      await tx
        .update(salesOrderHeaders)
        .set({
          status: nextStatus,
          completedAt: nextStatus === 'COMPLETED' ? now : null,
          updatedBy: actorUserId,
          updatedAt: now,
        })
        .where(eq(salesOrderHeaders.id, locked.id));

      await tx.insert(salesOrderStatusHistory).values({
        salesOrderId: locked.id,
        fromStatus: locked.status,
        toStatus: nextStatus,
        actorUserId,
        remarks: `${contract.dispatchReference} (${contract.mode})`,
        metadataJson: { dispatchReference: contract.dispatchReference, mode: contract.mode },
      });
    }

    await this.auditService.record(
      {
        actorUserId,
        action: `SALES_ORDER_FULFILLMENT_${contract.mode}`,
        module: 'sales_orders',
        entityType: 'sales_order',
        entityId: locked.id,
        previousValues: { status: locked.status },
        updatedValues: {
          status: nextStatus,
          dispatchReference: contract.dispatchReference,
        },
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
      },
      tx,
    );

    return {
      previousStatus: locked.status,
      nextStatus,
      items: resultItems,
    };
  }

  async applyFulfillmentProgress(
    contract: SalesOrderFulfillmentProgressContract,
    actor: SalesOrderActorContext,
  ) {
    return this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'dispatch.notes.update', tx);
      return this.applyFulfillmentProgressTx(contract, authUser.id, tx, {
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
    });
  }
}

export const salesOrderService = new SalesOrderService();
