import type { Readable } from 'node:stream';
import { Readable as NodeReadable } from 'node:stream';
import { env } from '../../config/env.js';
import { withTransaction, type DatabaseTransaction, type DbExecutor } from '../../database/index.js';
import type { QuotationAddressSnapshot } from '../../database/schema/quotation.schema.js';
import type { AuthenticatedUser, PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import { auditLogService } from '../audit/auditLog.service.js';
import {
  costingRepository,
  type CostingRepositoryContract,
  type QuotationCostingSourceSnapshot,
  type QuotationItemCostingSelection,
} from '../costing/costing.repository.js';
import { documentSequenceService } from '../document-sequences/documentSequence.service.js';
import {
  buildSafeContentDisposition,
  getDefaultLocalStorageProvider,
} from '../documents/document.service.js';
import type { StorageProvider, StorageProviderName } from '../documents/storage/storageProvider.js';
import type { OrganizationRecord } from '../organization/organization.repository.js';
import type { ActorContext } from '../organization/organization.service.js';
import { calculateQuotation } from './quotation.calculator.js';
import {
  quotationPdfService,
  type QuotationPdfService,
  type RenderedQuotationPdfResult,
} from './quotationPdf.service.js';
import {
  quotationRepository,
  type CreateQuotationItemChargeRepoInput,
  type CreateQuotationItemRepoInput,
  type CreateQuotationTermRepoInput,
  type QuotationCustomerRecord,
  type QuotationDetailRecord,
  type QuotationDocumentRecord,
  type QuotationHeaderRecord,
  type QuotationItemRecord,
  type QuotationListFilters,
  type QuotationListItemRecord,
  type QuotationRepositoryContract,
  type QuotationRevisionSummaryRecord,
  type QuotationStatusHistoryRecord,
} from './quotation.repository.js';
import {
  QUOTATION_LIFECYCLE_TRANSITIONS,
  QUOTATION_REVISABLE_STATUSES,
  type CalculatedQuotationLine,
  type QuotationCalculationInput,
  type QuotationCalculationResult,
  type QuotationChargeTaxClassification,
  type QuotationLineCalculationInput,
  type QuotationStatus,
  type QuotationTaxTreatment,
} from './quotation.types.js';
import {
  acceptQuotationInputSchema,
  approveQuotationInputSchema,
  cancelQuotationInputSchema,
  createQuotationInputSchema,
  expireQuotationInputSchema,
  issueQuotationInputSchema,
  parseQuotationCommand,
  recordQuotationSentInputSchema,
  rejectQuotationInputSchema,
  returnQuotationToDraftInputSchema,
  reviseQuotationInputSchema,
  submitQuotationInputSchema,
  updateDraftQuotationInputSchema,
  type AcceptQuotationServiceInput,
  type ApproveQuotationServiceInput,
  type CancelQuotationServiceInput,
  type CreateQuotationServiceInput,
  type ExpireQuotationServiceInput,
  type IssueQuotationServiceInput,
  type QuotationLineCommandInput,
  type QuotationTermInput,
  type RecordQuotationSentServiceInput,
  type RejectQuotationServiceInput,
  type ReturnQuotationToDraftServiceInput,
  type ReviseQuotationServiceInput,
  type SubmitQuotationServiceInput,
  type UpdateDraftQuotationServiceInput,
} from './quotation.validation.js';

export const QUOTATION_DOCUMENT_TYPE = 'QUOTATION';

const BLOCKED_RFQ_FOR_QUOTATION_STATUSES = new Set(['CLOSED', 'CANCELLED']);
const REVISABLE_QUOTATION_STATUSES = new Set<QuotationStatus>(QUOTATION_REVISABLE_STATUSES);
const MUTABLE_RFQ_VALIDATION_STATUSES = new Set<QuotationStatus>([
  'DRAFT',
  'SUBMITTED_FOR_APPROVAL',
  'APPROVED',
]);

export { QUOTATION_LIFECYCLE_TRANSITIONS };

export interface QuotationActorContext extends ActorContext {
  authenticatedUser?: AuthenticatedUser;
}

export interface QuotationPdfPreviewResult extends RenderedQuotationPdfResult {
  contentDisposition: string;
}

export interface QuotationDocumentDownloadResult {
  metadata: QuotationDocumentRecord;
  stream: Readable;
  contentDisposition: string;
  closeHandle: () => Promise<void>;
}

export interface QuotationServiceDeps {
  quotationRepo?: QuotationRepositoryContract;
  costingRepo?: Pick<CostingRepositoryContract, 'lockAndSnapshotApprovedCostingForItems'>;
  sequenceService?: Pick<typeof documentSequenceService, 'allocateNextNumber'>;
  auditService?: Pick<typeof auditLogService, 'record'>;
  pdfService?: Pick<QuotationPdfService, 'renderQuotationDocument'>;
  storageProvider?: StorageProvider;
  storageProviders?: Partial<Record<StorageProviderName, StorageProvider>>;
  runTx?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  now?: () => Date;
  supportedCurrencies?: ReadonlyArray<string>;
  allowSelfApproval?: boolean;
}

export function formatQuotationDisplayNumber(
  quotationNumber: string,
  revisionNumber: number,
): string {
  return `${quotationNumber} R${String(revisionNumber).padStart(2, '0')}`;
}

export function addUtcDaysToIsoDate(isoDate: string, days: number): string {
  const base = new Date(`${isoDate}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function buildCustomerBillingAddress(
  customer: QuotationCustomerRecord,
): QuotationAddressSnapshot | null {
  if (
    !customer.billingAddress &&
    !customer.billingCity &&
    !customer.billingState &&
    !customer.billingCountry &&
    !customer.billingPostalCode
  ) {
    return null;
  }
  return {
    address: customer.billingAddress,
    city: customer.billingCity,
    state: customer.billingState,
    country: customer.billingCountry,
    postalCode: customer.billingPostalCode,
  };
}

function buildCustomerShippingAddress(
  customer: QuotationCustomerRecord,
): QuotationAddressSnapshot | null {
  if (
    !customer.shippingAddress &&
    !customer.shippingCity &&
    !customer.shippingState &&
    !customer.shippingCountry &&
    !customer.shippingPostalCode
  ) {
    return null;
  }
  return {
    address: customer.shippingAddress,
    city: customer.shippingCity,
    state: customer.shippingState,
    country: customer.shippingCountry,
    postalCode: customer.shippingPostalCode,
  };
}

function buildIssuerAddress(org: OrganizationRecord): QuotationAddressSnapshot | null {
  if (!org.registeredAddress && !org.city && !org.state && !org.country) {
    return null;
  }
  return {
    address: org.registeredAddress,
    city: org.city,
    state: org.state,
    country: org.country,
    postalCode: null,
  };
}

export class QuotationService {
  private readonly quotationRepo: QuotationRepositoryContract;
  private readonly costingRepo: Pick<
    CostingRepositoryContract,
    'lockAndSnapshotApprovedCostingForItems'
  >;
  private readonly sequenceService: Pick<typeof documentSequenceService, 'allocateNextNumber'>;
  private readonly auditService: Pick<typeof auditLogService, 'record'>;
  private readonly pdfService: Pick<QuotationPdfService, 'renderQuotationDocument'>;
  private readonly configuredStorageProvider?: StorageProvider;
  private readonly configuredStorageProviders?: Partial<Record<StorageProviderName, StorageProvider>>;
  private readonly runTx: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  private readonly nowFn: () => Date;
  private readonly configuredSupportedCurrencies?: ReadonlyArray<string>;
  private readonly allowSelfApproval: boolean;

  constructor(deps: QuotationServiceDeps = {}) {
    this.quotationRepo = deps.quotationRepo ?? quotationRepository;
    this.costingRepo = deps.costingRepo ?? costingRepository;
    this.sequenceService = deps.sequenceService ?? documentSequenceService;
    this.auditService = deps.auditService ?? auditLogService;
    this.pdfService = deps.pdfService ?? quotationPdfService;
    this.configuredStorageProvider = deps.storageProvider;
    this.configuredStorageProviders = deps.storageProviders;
    this.runTx = deps.runTx ?? withTransaction;
    this.nowFn = deps.now ?? (() => new Date());
    this.configuredSupportedCurrencies = deps.supportedCurrencies;
    this.allowSelfApproval = deps.allowSelfApproval ?? false;
  }

  private resolveWriteStorageProvider(): StorageProvider {
    if (this.configuredStorageProvider) {
      return this.configuredStorageProvider;
    }
    if (env.STORAGE_TYPE !== 'local') {
      throw new ApiError(
        501,
        `Storage provider "${env.STORAGE_TYPE}" is not configured in this phase`,
        'UNSUPPORTED_STORAGE_PROVIDER',
      );
    }
    return getDefaultLocalStorageProvider();
  }

  private resolveStorageProviderByName(providerName: StorageProviderName): StorageProvider {
    const mapped = this.configuredStorageProviders?.[providerName];
    if (mapped) return mapped;
    if (
      this.configuredStorageProvider &&
      this.configuredStorageProvider.providerName === providerName
    ) {
      return this.configuredStorageProvider;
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

  private async resolveActiveOrganizationId(tx?: DbExecutor): Promise<string | null> {
    if (!this.quotationRepo.findOrganizationForRead) {
      return null;
    }
    const org = await this.quotationRepo.findOrganizationForRead(tx);
    return org ? org.id : null;
  }

  private async assertHeaderOrganizationMatchesActive(
    headerOrganizationId: string,
    tx?: DbExecutor,
  ): Promise<void> {
    const activeOrgId = await this.resolveActiveOrganizationId(tx);
    if (activeOrgId && headerOrganizationId !== activeOrgId) {
      throw ApiError.notFound('Quotation not found');
    }
  }

  private async compensateFailedStorageArtifact(
    storage: StorageProvider,
    storageKey: string,
  ): Promise<void> {
    try {
      await this.runTx(async (compTx) => {
        const lockAcquired = await this.quotationRepo.tryAcquireObjectAdvisoryLock(
          storageKey,
          compTx,
        );
        if (!lockAcquired) {
          logger.warn(
            { storageProvider: storage.providerName, storageKey },
            'Skipped quotation PDF compensation deletion because per-object lock could not be acquired',
          );
          return;
        }
        const existsInDb = await this.quotationRepo.existsDocumentByStorageKey(storageKey, compTx);
        if (existsInDb) {
          return;
        }
        const removed = await storage.deleteObject(storageKey);
        const stillExists = removed ? false : await storage.exists(storageKey);
        if (!stillExists) {
          await storage.removePendingMarker(storageKey).catch(() => {});
        } else {
          logger.error(
            { storageProvider: storage.providerName, storageKey },
            'ORPHANED_STORAGE_OBJECT_PENDING_CLEANUP: failed deleting quotation PDF object after rollback',
          );
        }
      });
    } catch (cleanupErr) {
      logger.error(
        {
          storageProvider: storage.providerName,
          storageKey,
          errMessage: cleanupErr instanceof Error ? cleanupErr.message : 'Cleanup error',
        },
        'ORPHANED_STORAGE_OBJECT_PENDING_CLEANUP: failed quotation PDF compensating cleanup',
      );
    }
  }

  private async stageAndPersistPdfArtifactInTx(params: {
    tx: DbExecutor;
    rendered: RenderedQuotationPdfResult;
    quotationId: string;
    revisionNumber: number;
    isOfficialIssuedCopy: boolean;
    generatedAt: Date;
    actorUserId: string;
    onStaged: (staged: { storage: StorageProvider; storageKey: string }) => void;
  }): Promise<QuotationDocumentRecord> {
    const {
      tx,
      rendered,
      quotationId,
      revisionNumber,
      isOfficialIssuedCopy,
      generatedAt,
      actorUserId,
      onStaged,
    } = params;

    const storage = this.resolveWriteStorageProvider();
    const storageKey = storage.generateStorageKey();

    const lockAcquired = await this.quotationRepo.tryAcquireObjectAdvisoryLock(storageKey, tx);
    if (!lockAcquired) {
      throw ApiError.conflict(
        'Document object lock could not be acquired; PDF persistence aborted',
      );
    }

    const keyExists = await this.quotationRepo.existsDocumentByStorageKey(storageKey, tx);
    if (keyExists) {
      throw ApiError.conflict('Document storage key conflict occurred');
    }

    await storage.createPendingMarker(storageKey);
    onStaged({ storage, storageKey });

    const written = await storage.putStream(storageKey, NodeReadable.from(rendered.buffer));
    if (written.fileSizeBytes !== rendered.buffer.length) {
      throw new ApiError(
        500,
        'Stored PDF byte count mismatch during quotation document persistence',
        'DOCUMENT_STORAGE_ERROR',
      );
    }

    return this.quotationRepo.createAndAttachQuotationDocument(
      {
        quotationId,
        documentKind: rendered.documentKind,
        revisionNumber,
        generatedAt,
        generatedBy: actorUserId,
        isOfficialIssuedCopy,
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

  private async authorizeActor(
    actor: QuotationActorContext,
    requiredPermissions: string | ReadonlyArray<string>,
    tx?: DbExecutor,
  ): Promise<AuthenticatedUser> {
    if (!actor || typeof actor.userId !== 'string' || actor.userId.trim().length === 0) {
      throw ApiError.unauthorized('Authenticated actor context is required');
    }
    if (actor.authenticatedUser && actor.authenticatedUser.id !== actor.userId) {
      throw ApiError.forbidden('Actor userId does not match authenticated user identity');
    }

    const authoritative = await this.quotationRepo.findAuthorizedUserById(actor.userId, tx);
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
    const hasAny = requiredList.some((perm) => granted.has(perm));
    if (!hasAny) {
      throw ApiError.forbidden(
        `Insufficient permissions: requires ${requiredList.join(' or ')}`,
      );
    }

    return authoritative;
  }

  private assertTransitionAllowed(fromStatus: QuotationStatus, toStatus: QuotationStatus): void {
    const allowed = QUOTATION_LIFECYCLE_TRANSITIONS[fromStatus];
    if (!allowed.includes(toStatus)) {
      throw ApiError.conflict(
        `Quotation transition from ${fromStatus} to ${toStatus} is not allowed`,
      );
    }
  }

  private resolveSupportedCurrencies(org: OrganizationRecord): string[] {
    if (this.configuredSupportedCurrencies && this.configuredSupportedCurrencies.length > 0) {
      return [...new Set(this.configuredSupportedCurrencies.map((c) => c.trim().toUpperCase()))];
    }
    return [org.defaultCurrency.trim().toUpperCase()];
  }

  private assertRequiredCommercialTerms(
    terms: ReadonlyArray<{ category: string }>,
    actionLabel: string,
  ): void {
    if (terms.length === 0) {
      throw ApiError.conflict(`At least one commercial term clause is required before ${actionLabel}`);
    }
    const categories = new Set(terms.map((t) => t.category));
    if (!categories.has('PAYMENT') || !categories.has('DELIVERY')) {
      throw ApiError.conflict(
        `Both PAYMENT and DELIVERY commercial term clauses are required before ${actionLabel}`,
      );
    }
  }

  private async lockUpstreamCustomerRfqsAndCostings(
    params: {
      customerId: string;
      selections: ReadonlyArray<QuotationItemCostingSelection>;
      primaryRfqId?: string | null;
    },
    tx: DbExecutor,
  ): Promise<{
    org: OrganizationRecord;
    customer: QuotationCustomerRecord;
    sortedRfqIds: string[];
    snapshotsByItemId: Map<string, QuotationCostingSourceSnapshot>;
    snapshotsInOrder: QuotationCostingSourceSnapshot[];
  }> {
    const { customerId, selections, primaryRfqId } = params;

    // Step 1: Customer (FOR SHARE)
    const customer = await this.quotationRepo.findCustomerForShare(customerId, tx);
    if (!customer) {
      throw ApiError.notFound('Customer not found');
    }
    if (!customer.isActive) {
      throw ApiError.conflict(`Customer ${customer.name} is inactive and cannot be quoted`);
    }

    const seenItemIds = new Set<string>();
    for (const sel of selections) {
      if (seenItemIds.has(sel.rfqItemId)) {
        throw ApiError.badRequest(`Duplicate rfqItemId in quotation lines: ${sel.rfqItemId}`);
      }
      seenItemIds.add(sel.rfqItemId);
    }
    const sortedItemIds = [...seenItemIds].sort((a, b) => a.localeCompare(b));

    // Read RFQ scope hints (no lock) so RFQs are locked deterministically before rfq_items
    const itemRfqPairs = await this.quotationRepo.readRfqIdsForItems(sortedItemIds, tx);
    const pairByItemId = new Map(itemRfqPairs.map((p) => [p.rfqItemId, p.rfqId]));
    for (const itemId of sortedItemIds) {
      if (!pairByItemId.has(itemId)) {
        throw ApiError.notFound(`RFQ item ${itemId} not found`);
      }
    }

    const sortedRfqIds = [...new Set(itemRfqPairs.map((p) => p.rfqId))].sort((a, b) =>
      a.localeCompare(b),
    );
    if (primaryRfqId && !sortedRfqIds.includes(primaryRfqId)) {
      throw ApiError.conflict(
        `primaryRfqId ${primaryRfqId} must reference an RFQ included in quotation line items`,
      );
    }

    // Step 2: RFQs in sorted UUID order (FOR SHARE)
    const lockedRfqs = await this.quotationRepo.lockRfqsByIdsForShare(sortedRfqIds, tx);
    const rfqById = new Map(lockedRfqs.map((r) => [r.id, r]));
    for (const rfqId of sortedRfqIds) {
      const rfq = rfqById.get(rfqId);
      if (!rfq) {
        throw ApiError.notFound(`RFQ ${rfqId} not found`);
      }
      if (rfq.customerId !== customer.id) {
        throw ApiError.conflict(
          `RFQ ${rfq.rfqNumber} belongs to a different customer and cannot be combined into this quotation`,
        );
      }
      if (BLOCKED_RFQ_FOR_QUOTATION_STATUSES.has(rfq.status)) {
        throw ApiError.conflict(
          `Cannot quote RFQ ${rfq.rfqNumber} because it is in status ${rfq.status}`,
        );
      }
    }

    // Step 3: RFQ Items in sorted UUID order (FOR UPDATE)
    const lockedItems = await this.quotationRepo.lockRfqItemsByIdsForUpdate(sortedItemIds, tx);
    const lockedItemById = new Map(lockedItems.map((it) => [it.id, it]));
    for (const itemId of sortedItemIds) {
      const it = lockedItemById.get(itemId);
      if (!it) {
        throw ApiError.notFound(`RFQ item ${itemId} not found`);
      }
      if (it.status === 'CANCELLED') {
        throw ApiError.conflict(
          `Cannot quote RFQ item ${it.customerPartNumber} because it is CANCELLED`,
        );
      }
    }

    // Steps 4–8: Authoritative Phase 2G.1 lock helper (DFM -> DrawingRev -> Costing -> Invalidations -> QtyBreaks)
    const snapshotsInOrder = await this.costingRepo.lockAndSnapshotApprovedCostingForItems(
      selections,
      tx,
    );

    const snapshotsByItemId = new Map<string, QuotationCostingSourceSnapshot>();
    for (const snap of snapshotsInOrder) {
      if (snap.customerId && snap.customerId !== customer.id) {
        throw ApiError.conflict(
          `Costing snapshot ${snap.costingNumber} belongs to another customer`,
        );
      }
      snapshotsByItemId.set(snap.rfqItemId, snap);
    }

    const org = await this.quotationRepo.findOrganizationForShare(tx);
    if (!org) {
      throw ApiError.notFound('Primary organization configuration not found');
    }
    if (!org.isActive) {
      throw ApiError.conflict('Primary organization is inactive');
    }

    return { org, customer, sortedRfqIds, snapshotsByItemId, snapshotsInOrder };
  }

  private buildCalculationAndPersistencePayload(params: {
    org: OrganizationRecord;
    customer: QuotationCustomerRecord;
    commandLines: ReadonlyArray<QuotationLineCommandInput>;
    snapshotsByItemId: Map<string, QuotationCostingSourceSnapshot>;
    currencyCode: string;
    exchangeRateToInr: string;
    taxRegime: QuotationCalculationInput['taxRegime'];
    gstSupplyType: QuotationCalculationInput['gstSupplyType'];
    placeOfSupplyState: string | null;
    supplyTypeOverrideReason: string | null;
    headerDiscountType: QuotationCalculationInput['headerDiscountType'];
    headerDiscountValue: string;
    roundingStep: string;
  }): {
    calcResult: QuotationCalculationResult;
    calcInput: QuotationCalculationInput;
    metaByLineNumber: Map<
      number,
      {
        cmd: QuotationLineCommandInput;
        snap: QuotationCostingSourceSnapshot;
        toolingDescription: string;
        otherChargesDescription: string;
      }
    >;
  } {
    const {
      org,
      customer,
      commandLines,
      snapshotsByItemId,
      currencyCode,
      exchangeRateToInr,
      taxRegime,
      gstSupplyType,
      placeOfSupplyState,
      supplyTypeOverrideReason,
      headerDiscountType,
      headerDiscountValue,
      roundingStep,
    } = params;

    const supportedCurrencies = this.resolveSupportedCurrencies(org);
    const metaByLineNumber = new Map<
      number,
      {
        cmd: QuotationLineCommandInput;
        snap: QuotationCostingSourceSnapshot;
        toolingDescription: string;
        otherChargesDescription: string;
      }
    >();

    const calcLines: QuotationLineCalculationInput[] = commandLines.map((cmd, index) => {
      const snap = snapshotsByItemId.get(cmd.rfqItemId);
      if (!snap) {
        throw ApiError.conflict(`Missing costing snapshot for RFQ item ${cmd.rfqItemId}`);
      }
      const lineNumber = cmd.lineNumber ?? index + 1;
      const toolingDescription =
        cmd.oneTimeToolingDescription?.trim() || 'One-Time Tooling & NRE';
      const otherChargesDescription =
        cmd.oneTimeChargesDescription?.trim() || 'Other Commercial Charges';

      metaByLineNumber.set(lineNumber, {
        cmd,
        snap,
        toolingDescription,
        otherChargesDescription,
      });

      const defaultTreatment: QuotationTaxTreatment =
        taxRegime === 'NONE'
          ? 'EXEMPT'
          : gstSupplyType === 'EXPORT_ZERO_RATED'
            ? 'EXPORT_ZERO_RATED'
            : gstSupplyType === 'EXEMPT'
              ? 'EXEMPT'
              : 'TAXABLE';

      return {
        lineNumber,
        rfqId: snap.rfqId,
        rfqItemId: snap.rfqItemId,
        costingSheetId: snap.costingSheetId,
        costingQuantityBreakId: snap.selectedQuantityBreak?.id ?? null,
        quotedQuantity: cmd.quotedQuantity ?? snap.referenceQuantity,
        unitSellingPrice: cmd.unitSellingPrice ?? snap.unitSellingPrice,
        lineDiscountPct: cmd.lineDiscountPct ?? '0.0000',
        hsnSacCode: cmd.hsnSacCode ?? null,
        gstRatePct: cmd.gstRatePct ?? '0.0000',
        taxTreatment: cmd.taxTreatment ?? defaultTreatment,
        oneTimeToolingAmount: cmd.oneTimeToolingAmount ?? '0.0000',
        oneTimeToolingDescription: toolingDescription,
        oneTimeToolingTax: cmd.oneTimeToolingTax ?? null,
        oneTimeChargesAmount: cmd.oneTimeChargesAmount ?? '0.0000',
        oneTimeChargesDescription: otherChargesDescription,
        oneTimeChargesTax: cmd.oneTimeChargesTax ?? null,
        costingSnapshot: snap,
      };
    });

    const calcInput: QuotationCalculationInput = {
      organizationId: org.id,
      customerId: customer.id,
      customerNameSnapshot: customer.legalName ?? customer.name,
      customerGstinSnapshot: customer.gstin,
      customerStateSnapshot: customer.billingState,
      customerCountrySnapshot: customer.billingCountry,
      billingAddressSnapshot: buildCustomerBillingAddress(customer),
      shippingAddressSnapshot: buildCustomerShippingAddress(customer),
      issuerLegalNameSnapshot: org.legalName,
      issuerGstinSnapshot: org.gstin,
      issuerStateSnapshot: org.state,
      issuerCountrySnapshot: org.country,
      currencyCode,
      exchangeRateToInr,
      supportedCurrencies,
      taxRegime,
      gstSupplyType,
      placeOfSupplyState,
      supplyTypeOverrideReason,
      headerDiscountType,
      headerDiscountValue,
      roundingStep,
      lines: calcLines,
    };

    const calcResult = calculateQuotation(calcInput);
    return { calcResult, calcInput, metaByLineNumber };
  }

  private async persistChildrenForHeader(
    params: {
      quotationId: string;
      calcResult: QuotationCalculationResult;
      metaByLineNumber: Map<
        number,
        {
          cmd: QuotationLineCommandInput;
          snap: QuotationCostingSourceSnapshot;
          toolingDescription: string;
          otherChargesDescription: string;
        }
      >;
      terms: ReadonlyArray<QuotationTermInput>;
    },
    tx: DbExecutor,
  ): Promise<void> {
    const { quotationId, calcResult, metaByLineNumber, terms } = params;

    const itemInputs: CreateQuotationItemRepoInput[] = calcResult.lines.map((calcLine) => {
      const meta = metaByLineNumber.get(calcLine.lineNumber)!;
      const { cmd, snap } = meta;
      return {
        quotationId,
        rfqId: snap.rfqId,
        rfqItemId: snap.rfqItemId,
        costingSheetId: snap.costingSheetId,
        costingQuantityBreakId: snap.selectedQuantityBreak?.id ?? null,
        dfmReviewId: snap.dfmReviewId,
        drawingRevisionId: snap.drawingRevisionId,
        lineNumber: calcLine.lineNumber,
        customerPartNumber: snap.customerPartNumber,
        partName: snap.partName ?? snap.customerPartNumber,
        frozenDescription: snap.frozenDescription ?? null,
        drawingReference: cmd.drawingReference ?? null,
        drawingRevisionCode: snap.drawingRevisionCode,
        uom: snap.unitOfMeasure,
        dfmNumber: snap.dfmNumber,
        sourceCostingNumber: snap.costingNumber,
        sourceCostingVersion: snap.versionNumber,
        sourceReferenceQty: snap.referenceQuantity,
        sourceCalculationHash: snap.calculationHash,
        sourceFormulaVersion: snap.formulaVersion,
        sourceEngineVersion: snap.engineVersion,
        sourceApprovedBy: snap.approvedBy,
        sourceApprovedAt: snap.approvedAt,
        quotedQuantity: calcLine.quotedQuantity,
        unitSellingPrice: calcLine.unitSellingPrice,
        lineDiscountPct: calcLine.lineDiscountPct,
        oneTimeToolingAmount: calcLine.oneTimeToolingAmount,
        oneTimeChargesAmount: calcLine.oneTimeChargesAmount,
        hsnSacCode: calcLine.hsnSacCode,
        gstRatePct: calcLine.gstRatePct,
        taxableAmount: calcLine.taxableAmount,
        taxAmount: calcLine.taxAmount,
        lineTotal: calcLine.lineTotal,
        commercialNotes: cmd.commercialNotes ?? null,
      };
    });

    const createdItems = await this.quotationRepo.createItems(itemInputs, tx);
    const createdByLineNumber = new Map(createdItems.map((row) => [row.lineNumber, row]));

    const chargeInputs: CreateQuotationItemChargeRepoInput[] = [];
    for (const calcLine of calcResult.lines) {
      const persistedItem = createdByLineNumber.get(calcLine.lineNumber)!;
      const meta = metaByLineNumber.get(calcLine.lineNumber)!;
      let chargeOrder = 1;
      for (const comp of calcLine.components) {
        if (comp.componentKind === 'RECURRING_LINE') continue;
        const isTooling = comp.componentKind === 'ONE_TIME_TOOLING';
        chargeInputs.push({
          quotationId,
          quotationItemId: persistedItem.id,
          chargeOrder: chargeOrder++,
          chargeCategory: isTooling ? 'TOOLING' : 'OTHER',
          description: isTooling ? meta.toolingDescription : meta.otherChargesDescription,
          amount: comp.grossAmount,
          hsnSacCode: comp.hsnSacCode,
          taxTreatment: comp.taxTreatment,
          gstRatePct: comp.gstRatePct,
          discountEligible: comp.discountEligible,
          allocatedHeaderDiscount: comp.allocatedHeaderDiscount,
          taxableAmount: comp.taxableAmount,
          cgstAmount: comp.cgstAmount,
          sgstAmount: comp.sgstAmount,
          igstAmount: comp.igstAmount,
          taxAmount: comp.taxAmount,
          chargeTotal: comp.totalAmount,
        });
      }
    }

    if (chargeInputs.length > 0) {
      await this.quotationRepo.createItemCharges(chargeInputs, tx);
    }

    if (terms.length > 0) {
      const termInputs: CreateQuotationTermRepoInput[] = terms.map((term, idx) => ({
        quotationId,
        clauseOrder: term.clauseOrder ?? idx + 1,
        category: term.category,
        title: term.title.trim(),
        body: term.body.trim(),
      }));
      await this.quotationRepo.createTerms(termInputs, tx);
    }
  }

  private reconstructCalculationFromDetail(
    detail: QuotationDetailRecord,
    org: OrganizationRecord,
  ): QuotationCalculationResult {
    const h = detail.header;
    const calcLines: QuotationLineCalculationInput[] = detail.items.map((item) => {
      const toolingCharge =
        item.charges.find((c) => c.chargeCategory === 'TOOLING') ?? null;
      const otherCharge = item.charges.find((c) => c.chargeCategory === 'OTHER') ?? null;

      return {
        lineNumber: item.lineNumber,
        rfqId: item.rfqId,
        rfqItemId: item.rfqItemId,
        costingSheetId: item.costingSheetId,
        costingQuantityBreakId: item.costingQuantityBreakId,
        quotedQuantity: item.quotedQuantity,
        unitSellingPrice: item.unitSellingPrice,
        lineDiscountPct: item.lineDiscountPct,
        hsnSacCode: item.hsnSacCode,
        gstRatePct: item.gstRatePct,
        taxTreatment:
          h.taxRegime === 'NONE'
            ? 'EXEMPT'
            : h.gstSupplyType === 'EXPORT_ZERO_RATED'
              ? 'EXPORT_ZERO_RATED'
              : h.gstSupplyType === 'EXEMPT'
                ? 'EXEMPT'
                : 'TAXABLE',
        oneTimeToolingAmount: toolingCharge?.amount ?? item.oneTimeToolingAmount,
        oneTimeToolingDescription: toolingCharge?.description ?? null,
        oneTimeToolingTax: toolingCharge
          ? {
              taxTreatment: toolingCharge.taxTreatment,
              hsnSacCode: toolingCharge.hsnSacCode,
              gstRatePct: toolingCharge.gstRatePct,
              discountEligible: toolingCharge.discountEligible,
            }
          : null,
        oneTimeChargesAmount: otherCharge?.amount ?? item.oneTimeChargesAmount,
        oneTimeChargesDescription: otherCharge?.description ?? null,
        oneTimeChargesTax: otherCharge
          ? {
              taxTreatment: otherCharge.taxTreatment,
              hsnSacCode: otherCharge.hsnSacCode,
              gstRatePct: otherCharge.gstRatePct,
              discountEligible: otherCharge.discountEligible,
            }
          : null,
        costingSnapshot: {
          costingSheetId: item.costingSheetId,
          costingNumber: item.sourceCostingNumber,
          versionNumber: item.sourceCostingVersion,
          customerId: h.customerId,
          rfqId: item.rfqId,
          rfqNumber: '',
          rfqItemId: item.rfqItemId,
          lineNumber: item.lineNumber,
          customerPartNumber: item.customerPartNumber,
          partName: item.partName,
          frozenDescription: item.frozenDescription,
          dfmReviewId: item.dfmReviewId,
          dfmNumber: item.dfmNumber,
          drawingRevisionId: item.drawingRevisionId,
          drawingRevisionCode: item.drawingRevisionCode,
          isEngineeringValid: true,
          selectedQuantityBreak: item.costingQuantityBreakId
            ? {
                id: item.costingQuantityBreakId,
                tierOrder: 1,
                minQty: item.sourceReferenceQty,
                maxQty: null,
                referenceQty: item.sourceReferenceQty,
                isPrimaryRfqTier: false,
                sellingPricePerUnit: item.unitSellingPrice,
                effectiveMarginPct: '0.0000',
                totalTierReferenceValue: '0.0000',
              }
            : null,
          referenceQuantity: item.sourceReferenceQty,
          unitOfMeasure: item.uom,
          currencyCode: h.currencyCode,
          exchangeRateToInr: h.exchangeRateToInr,
          unitSellingPrice: item.unitSellingPrice,
          totalReferenceSellingValue: '0.0000',
          effectiveMarginPct: '0.0000',
          oneTimeToolingTotal: item.oneTimeToolingAmount,
          oneTimeChargesTotal: item.oneTimeChargesAmount,
          validityDays: h.validityDays,
          paymentTerms: null,
          deliveryTerms: null,
          leadTimeDays: null,
          assumptions: null,
          approvedBy: item.sourceApprovedBy,
          approvedAt: item.sourceApprovedAt,
          calculationHash: item.sourceCalculationHash,
          formulaVersion: item.sourceFormulaVersion,
          engineVersion: item.sourceEngineVersion,
        },
      };
    });

    return calculateQuotation({
      organizationId: h.organizationId,
      customerId: h.customerId,
      customerNameSnapshot: h.customerNameSnapshot,
      customerGstinSnapshot: h.customerGstinSnapshot,
      customerStateSnapshot: h.customerStateSnapshot,
      customerCountrySnapshot: h.customerCountrySnapshot,
      billingAddressSnapshot: h.billingAddressSnapshot,
      shippingAddressSnapshot: h.shippingAddressSnapshot,
      issuerLegalNameSnapshot: h.issuerLegalNameSnapshot,
      issuerGstinSnapshot: h.issuerGstinSnapshot,
      issuerStateSnapshot: h.issuerStateSnapshot,
      issuerCountrySnapshot: h.issuerCountrySnapshot,
      currencyCode: h.currencyCode,
      exchangeRateToInr: h.exchangeRateToInr,
      supportedCurrencies: this.resolveSupportedCurrencies(org),
      taxRegime: h.taxRegime,
      gstSupplyType: h.gstSupplyType,
      placeOfSupplyState: h.placeOfSupplyState,
      supplyTypeOverrideReason: h.gstSupplyType === 'INTER_STATE' ? 'Persisted header override' : null,
      headerDiscountType: h.headerDiscountType,
      headerDiscountValue: h.headerDiscountValue,
      roundingStep: h.roundingStep,
      lines: calcLines,
    });
  }

  private assertFinancialIntegrity(
    detail: QuotationDetailRecord,
    org: OrganizationRecord,
  ): QuotationCalculationResult {
    const h = detail.header;
    const calc = this.reconstructCalculationFromDetail(detail, org);

    if (
      h.calculationHash !== calc.calculationHash ||
      h.linesSubtotal !== calc.header.linesSubtotal ||
      h.oneTimeToolingSubtotal !== calc.header.oneTimeToolingSubtotal ||
      h.oneTimeChargesSubtotal !== calc.header.oneTimeChargesSubtotal ||
      h.discountTotal !== calc.header.discountTotal ||
      h.taxableSubtotal !== calc.header.taxableSubtotal ||
      h.cgstTotal !== calc.header.cgstTotal ||
      h.sgstTotal !== calc.header.sgstTotal ||
      h.igstTotal !== calc.header.igstTotal ||
      h.taxTotal !== calc.header.taxTotal ||
      h.roundingAdjustment !== calc.header.roundingAdjustment ||
      h.grandTotal !== calc.header.grandTotal
    ) {
      throw ApiError.conflict(
        'Quotation persisted totals or calculation hash failed reconciliation check',
      );
    }

    for (const calcLine of calc.lines) {
      const dbLine = detail.items.find((i) => i.lineNumber === calcLine.lineNumber);
      if (
        !dbLine ||
        dbLine.taxableAmount !== calcLine.taxableAmount ||
        dbLine.taxAmount !== calcLine.taxAmount ||
        dbLine.lineTotal !== calcLine.lineTotal
      ) {
        throw ApiError.conflict(
          `Quotation line ${calcLine.lineNumber} persisted amounts failed reconciliation check`,
        );
      }
    }

    return calc;
  }

  // =========================================================================
  // Queries (RBAC enforced at service boundary)
  // =========================================================================

  async getQuotationById(
    quotationId: string,
    actor: QuotationActorContext,
  ): Promise<QuotationDetailRecord> {
    await this.authorizeActor(actor, 'quotations.records.read');
    const detail = await this.quotationRepo.findById(quotationId);
    if (!detail) {
      throw ApiError.notFound('Quotation not found');
    }
    await this.assertHeaderOrganizationMatchesActive(detail.header.organizationId);
    return detail;
  }

  async listQuotations(
    filters: QuotationListFilters,
    actor: QuotationActorContext,
  ): Promise<{ items: QuotationListItemRecord[]; meta: PaginationMeta }> {
    await this.authorizeActor(actor, 'quotations.records.read');
    const activeOrgId = await this.resolveActiveOrganizationId();
    if (activeOrgId && filters.organizationId && filters.organizationId !== activeOrgId) {
      const page = Math.max(1, filters.page ?? 1);
      const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
      return {
        items: [],
        meta: { page, limit, total: 0, totalPages: 1 },
      };
    }
    return this.quotationRepo.list({
      ...filters,
      organizationId: activeOrgId ?? filters.organizationId,
    });
  }

  async listQuotationRevisions(
    quotationId: string,
    actor: QuotationActorContext,
  ): Promise<QuotationRevisionSummaryRecord[]> {
    await this.authorizeActor(actor, 'quotations.records.read');
    const hint = await this.quotationRepo.findScopeHint(quotationId);
    if (!hint) {
      throw ApiError.notFound('Quotation not found');
    }
    if (hint.organizationId) {
      await this.assertHeaderOrganizationMatchesActive(hint.organizationId);
    }
    return this.quotationRepo.listRevisions(hint.quotationNumber);
  }

  async listQuotationStatusHistory(
    quotationId: string,
    actor: QuotationActorContext,
  ): Promise<QuotationStatusHistoryRecord[]> {
    await this.authorizeActor(actor, 'quotations.records.read');
    const hint = await this.quotationRepo.findScopeHint(quotationId);
    if (!hint) {
      throw ApiError.notFound('Quotation not found');
    }
    if (hint.organizationId) {
      await this.assertHeaderOrganizationMatchesActive(hint.organizationId);
    }
    return this.quotationRepo.listStatusHistory(quotationId);
  }

  async listQuotationDocuments(
    quotationId: string,
    actor: QuotationActorContext,
  ): Promise<QuotationDocumentRecord[]> {
    await this.authorizeActor(actor, 'quotations.records.read');
    const hint = await this.quotationRepo.findScopeHint(quotationId);
    if (!hint) {
      throw ApiError.notFound('Quotation not found');
    }
    if (hint.organizationId) {
      await this.assertHeaderOrganizationMatchesActive(hint.organizationId);
    }
    return this.quotationRepo.listDocuments(quotationId);
  }

  async getQuotationDocumentMetadata(
    quotationId: string,
    documentId: string,
    actor: QuotationActorContext,
  ): Promise<QuotationDocumentRecord> {
    await this.authorizeActor(actor, 'quotations.records.read');
    const hint = await this.quotationRepo.findScopeHint(quotationId);
    if (!hint) {
      throw ApiError.notFound('Quotation not found');
    }
    if (hint.organizationId) {
      await this.assertHeaderOrganizationMatchesActive(hint.organizationId);
    }

    const doc = await this.quotationRepo.findQuotationDocumentWithStorage(quotationId, documentId);
    if (!doc || !doc.isActive || doc.deletedAt !== null) {
      throw ApiError.notFound('Quotation document not found');
    }

    return {
      id: doc.quotationDocumentId,
      quotationId: doc.quotationId,
      documentId: doc.documentId,
      documentKind: doc.documentKind,
      revisionNumber: doc.revisionNumber,
      generatedAt: doc.generatedAt,
      generatedBy: doc.generatedBy,
      isOfficialIssuedCopy: doc.isOfficialIssuedCopy,
      createdAt: doc.createdAt,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      fileSizeBytes: doc.fileSizeBytes,
      sha256Checksum: doc.sha256Checksum,
    };
  }

  async previewQuotationPdf(
    quotationId: string,
    actor: QuotationActorContext,
  ): Promise<QuotationPdfPreviewResult> {
    const authUser = await this.authorizeActor(actor, 'quotations.records.read');
    const detail = await this.quotationRepo.findById(quotationId);
    if (!detail) {
      throw ApiError.notFound('Quotation not found');
    }
    await this.assertHeaderOrganizationMatchesActive(detail.header.organizationId);

    const isUnissuedDraftLike =
      detail.header.status === 'DRAFT' ||
      detail.header.status === 'SUBMITTED_FOR_APPROVAL' ||
      detail.header.status === 'APPROVED' ||
      detail.header.status === 'REJECTED';

    const rendered = await this.pdfService.renderQuotationDocument(detail, {
      documentKind: 'QUOTATION_PDF',
      isPreview: true,
      watermarkText: isUnissuedDraftLike
        ? `DRAFT PREVIEW — ${detail.header.status}`
        : `PREVIEW COPY — ${detail.header.status}`,
      generatedAt: this.nowFn(),
    });

    await this.auditService.record({
      actorUserId: authUser.id,
      action: 'QUOTATION_PDF_PREVIEWED',
      module: 'quotations',
      entityType: 'quotation',
      entityId: detail.header.id,
      metadata: {
        displayNumber: detail.header.displayNumber,
        status: detail.header.status,
        pageCount: rendered.pageCount,
        byteSize: rendered.buffer.length,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    return {
      ...rendered,
      contentDisposition: buildSafeContentDisposition(rendered.fileName),
    };
  }

  async generateCommercialAnnexure(
    quotationId: string,
    rawInput: { remarks?: string | null },
    actor: QuotationActorContext,
  ): Promise<QuotationDocumentRecord> {
    let stagedArtifact: { storage: StorageProvider; storageKey: string } | null = null;
    const remarks =
      typeof rawInput?.remarks === 'string' && rawInput.remarks.trim().length > 0
        ? rawInput.remarks.trim().slice(0, 1000)
        : null;

    let createdDoc: QuotationDocumentRecord;
    try {
      createdDoc = await this.runTx(async (tx) => {
        const authUser = await this.authorizeActor(
          actor,
          ['quotations.records.update', 'quotations.records.issue'],
          tx,
        );

        const lockedHeader = await this.quotationRepo.lockHeaderByIdForUpdate(quotationId, tx);
        if (!lockedHeader) {
          throw ApiError.notFound('Quotation not found');
        }
        await this.assertHeaderOrganizationMatchesActive(lockedHeader.organizationId, tx);

        if (lockedHeader.status === 'CANCELLED' || lockedHeader.status === 'SUPERSEDED') {
          throw ApiError.conflict(
            `Commercial annexure cannot be generated when quotation status is ${lockedHeader.status}`,
          );
        }

        const detail = await this.quotationRepo.findById(quotationId, tx);
        if (!detail || detail.items.length === 0) {
          throw ApiError.conflict('Quotation must contain at least one line item');
        }

        const now = this.nowFn();
        const isDraftOrUnapproved =
          detail.header.status === 'DRAFT' ||
          detail.header.status === 'SUBMITTED_FOR_APPROVAL' ||
          detail.header.status === 'REJECTED';

        const rendered = await this.pdfService.renderQuotationDocument(detail, {
          documentKind: 'COMMERCIAL_ANNEXURE',
          isPreview: isDraftOrUnapproved,
          watermarkText: isDraftOrUnapproved ? `DRAFT ANNEXURE — ${detail.header.status}` : null,
          generatedAt: now,
        });

        const attached = await this.stageAndPersistPdfArtifactInTx({
          tx,
          rendered,
          quotationId: detail.header.id,
          revisionNumber: detail.header.revisionNumber,
          isOfficialIssuedCopy: false,
          generatedAt: now,
          actorUserId: authUser.id,
          onStaged: (staged) => {
            stagedArtifact = staged;
          },
        });

        await this.auditService.record(
          {
            actorUserId: authUser.id,
            action: 'QUOTATION_ANNEXURE_GENERATED',
            module: 'quotations',
            entityType: 'quotation',
            entityId: detail.header.id,
            updatedValues: {
              quotationDocumentId: attached.id,
              documentId: attached.documentId,
              documentKind: attached.documentKind,
              fileName: attached.fileName,
              sha256Checksum: attached.sha256Checksum,
              fileSizeBytes: attached.fileSizeBytes,
            },
            metadata: {
              displayNumber: detail.header.displayNumber,
              revisionNumber: detail.header.revisionNumber,
              status: detail.header.status,
              pageCount: rendered.pageCount,
              remarks,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return attached;
      });
    } catch (err) {
      if (stagedArtifact !== null) {
        const artifact: { storage: StorageProvider; storageKey: string } = stagedArtifact;
        await this.compensateFailedStorageArtifact(artifact.storage, artifact.storageKey);
      }
      throw err;
    }

    if (stagedArtifact !== null) {
      const artifact: { storage: StorageProvider; storageKey: string } = stagedArtifact;
      await artifact.storage.removePendingMarker(artifact.storageKey).catch((markerErr) => {
        logger.warn(
          {
            storageProvider: artifact.storage.providerName,
            storageKey: artifact.storageKey,
            errMessage: markerErr instanceof Error ? markerErr.message : 'Marker cleanup error',
          },
          'Failed removing pending marker after quotation annexure commit; will expire safely',
        );
      });
    }

    return createdDoc;
  }

  async prepareQuotationDocumentDownload(
    quotationId: string,
    documentId: string,
    actor: QuotationActorContext,
  ): Promise<QuotationDocumentDownloadResult> {
    const authUser = await this.authorizeActor(actor, 'quotations.records.read');
    const hint = await this.quotationRepo.findScopeHint(quotationId);
    if (!hint) {
      throw ApiError.notFound('Quotation not found');
    }
    if (hint.organizationId) {
      await this.assertHeaderOrganizationMatchesActive(hint.organizationId);
    }

    const initialDoc = await this.quotationRepo.findQuotationDocumentWithStorage(
      quotationId,
      documentId,
    );
    if (!initialDoc || !initialDoc.isActive || initialDoc.deletedAt !== null) {
      throw ApiError.notFound('Quotation document not found');
    }

    const storage = this.resolveStorageProviderByName(initialDoc.storageProvider);
    let openedHandleForCleanup: { stream: Readable; closeHandle: () => Promise<void> } | null = null;

    type OpenOutcome =
      | { status: 'missing'; doc: typeof initialDoc }
      | {
          status: 'mismatch';
          doc: typeof initialDoc;
          actualChecksum: string;
          actualSizeBytes: number;
        }
      | {
          status: 'ok';
          doc: typeof initialDoc;
          stream: Readable;
          closeHandle: () => Promise<void>;
        };

    let outcome: OpenOutcome;
    try {
      outcome = await this.runTx(async (tx): Promise<OpenOutcome> => {
        const lockAcquired = await this.quotationRepo.tryAcquireObjectSharedAdvisoryLock(
          initialDoc.storageKey,
          tx,
        );
        if (!lockAcquired) {
          throw ApiError.conflict('Document object is temporarily locked; retry download');
        }

        const doc = await this.quotationRepo.findQuotationDocumentWithStorage(
          quotationId,
          documentId,
          tx,
        );
        if (!doc || !doc.isActive || doc.deletedAt !== null) {
          throw ApiError.notFound('Quotation document not found');
        }

        const opened = await storage.openVerifiedObjectStream(
          doc.storageKey,
          doc.sha256Checksum,
          doc.fileSizeBytes,
        );

        if (opened.status === 'missing') {
          return { status: 'missing', doc };
        }
        if (opened.status === 'mismatch') {
          return {
            status: 'mismatch',
            doc,
            actualChecksum: opened.actualChecksum,
            actualSizeBytes: opened.actualSizeBytes,
          };
        }

        openedHandleForCleanup = {
          stream: opened.stream,
          closeHandle: opened.closeHandle,
        };
        return {
          status: 'ok',
          doc,
          stream: opened.stream,
          closeHandle: opened.closeHandle,
        };
      });
    } catch (openErr) {
      if (openedHandleForCleanup !== null) {
        const cleanupTarget: { stream: Readable; closeHandle: () => Promise<void> } =
          openedHandleForCleanup;
        cleanupTarget.stream.destroy();
        await cleanupTarget.closeHandle().catch(() => {});
      }
      throw openErr;
    }

    if (outcome.status === 'missing') {
      logger.error(
        {
          quotationId,
          documentId: outcome.doc.documentId,
          storageProvider: outcome.doc.storageProvider,
        },
        'DOCUMENT_STORAGE_MISSING: quotation document metadata exists without stored binary',
      );
      await this.auditService
        .record({
          actorUserId: authUser.id,
          action: 'DOCUMENT_INTEGRITY_FAILED',
          module: 'quotations',
          entityType: 'quotation_document',
          entityId: outcome.doc.documentId,
          metadata: {
            quotationId,
            reason: 'storage_object_missing',
            documentKind: outcome.doc.documentKind,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        })
        .catch(() => {});
      throw ApiError.notFound('Quotation document binary object is unavailable');
    }

    if (outcome.status === 'mismatch') {
      logger.error(
        {
          quotationId,
          documentId: outcome.doc.documentId,
          expectedSha256: outcome.doc.sha256Checksum,
          actualSha256: outcome.actualChecksum,
          expectedSize: outcome.doc.fileSizeBytes,
          actualSize: outcome.actualSizeBytes,
        },
        'DOCUMENT_INTEGRITY_FAILED: quotation document failed SHA-256 checksum or size verification',
      );
      await this.auditService
        .record({
          actorUserId: authUser.id,
          action: 'DOCUMENT_INTEGRITY_FAILED',
          module: 'quotations',
          entityType: 'quotation_document',
          entityId: outcome.doc.documentId,
          metadata: {
            quotationId,
            reason: 'checksum_or_size_mismatch',
            expectedChecksum: outcome.doc.sha256Checksum,
            actualChecksum: outcome.actualChecksum,
            expectedSizeBytes: outcome.doc.fileSizeBytes,
            actualSizeBytes: outcome.actualSizeBytes,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        })
        .catch(() => {});
      throw new ApiError(
        500,
        'Document integrity verification failed',
        'DOCUMENT_INTEGRITY_ERROR',
      );
    }

    try {
      await this.auditService.record({
        actorUserId: authUser.id,
        action: 'QUOTATION_DOCUMENT_DOWNLOADED',
        module: 'quotations',
        entityType: 'quotation_document',
        entityId: outcome.doc.documentId,
        metadata: {
          quotationId,
          displayNumber: hint.quotationNumber,
          revisionNumber: outcome.doc.revisionNumber,
          documentKind: outcome.doc.documentKind,
          isOfficialIssuedCopy: outcome.doc.isOfficialIssuedCopy,
          checksumVerified: true,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
    } catch (auditErr) {
      outcome.stream.destroy();
      await outcome.closeHandle().catch(() => {});
      throw auditErr;
    }

    return {
      metadata: {
        id: outcome.doc.quotationDocumentId,
        quotationId: outcome.doc.quotationId,
        documentId: outcome.doc.documentId,
        documentKind: outcome.doc.documentKind,
        revisionNumber: outcome.doc.revisionNumber,
        generatedAt: outcome.doc.generatedAt,
        generatedBy: outcome.doc.generatedBy,
        isOfficialIssuedCopy: outcome.doc.isOfficialIssuedCopy,
        createdAt: outcome.doc.createdAt,
        fileName: outcome.doc.fileName,
        mimeType: outcome.doc.mimeType,
        fileSizeBytes: outcome.doc.fileSizeBytes,
        sha256Checksum: outcome.doc.sha256Checksum,
      },
      stream: outcome.stream,
      contentDisposition: buildSafeContentDisposition(outcome.doc.fileName),
      closeHandle: outcome.closeHandle,
    };
  }

  // =========================================================================
  // Create & Update DRAFT Workflows
  // =========================================================================

  async createQuotation(
    rawInput: CreateQuotationServiceInput,
    actor: QuotationActorContext,
  ): Promise<QuotationDetailRecord> {
    const input = parseQuotationCommand(createQuotationInputSchema, rawInput);

    const createdId = await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'quotations.records.create', tx);

      const selections: QuotationItemCostingSelection[] = input.items.map((item) => ({
        rfqItemId: item.rfqItemId,
        quantityBreakId: item.costingQuantityBreakId ?? undefined,
      }));

      const { org, customer, sortedRfqIds, snapshotsByItemId, snapshotsInOrder } =
        await this.lockUpstreamCustomerRfqsAndCostings(
          {
            customerId: input.customerId,
            selections,
            primaryRfqId: input.primaryRfqId ?? null,
          },
          tx,
        );

      let contactNameSnapshot: string | null = null;
      let contactEmailSnapshot: string | null = null;
      let contactPhoneSnapshot: string | null = null;
      if (input.contactId) {
        const contact = await this.quotationRepo.findContactForShare(
          customer.id,
          input.contactId,
          tx,
        );
        if (!contact) {
          throw ApiError.notFound('Customer contact not found for this customer');
        }
        if (!contact.isActive) {
          throw ApiError.conflict(`Customer contact ${contact.name} is inactive`);
        }
        contactNameSnapshot = contact.name;
        contactEmailSnapshot = contact.email;
        contactPhoneSnapshot = contact.phone;
      }

      const defaultCurrency = snapshotsInOrder[0]?.currencyCode ?? customer.currency ?? org.defaultCurrency;
      const currencyCode = (input.currencyCode ?? defaultCurrency).toUpperCase();
      const exchangeRateToInr =
        input.exchangeRateToInr ??
        (currencyCode === 'INR'
          ? '1.000000'
          : (snapshotsInOrder[0]?.exchangeRateToInr ?? '1.000000'));
      const taxRegime = input.taxRegime ?? 'GST';
      const gstSupplyType =
        input.gstSupplyType !== undefined
          ? input.gstSupplyType
          : taxRegime === 'GST'
            ? 'INTRA_STATE'
            : null;
      const placeOfSupplyState =
        input.placeOfSupplyState !== undefined
          ? input.placeOfSupplyState
          : (customer.shippingState ?? customer.billingState ?? null);

      const { calcResult, calcInput, metaByLineNumber } = this.buildCalculationAndPersistencePayload({
        org,
        customer,
        commandLines: input.items,
        snapshotsByItemId,
        currencyCode,
        exchangeRateToInr,
        taxRegime,
        gstSupplyType,
        placeOfSupplyState,
        supplyTypeOverrideReason: input.supplyTypeOverrideReason ?? null,
        headerDiscountType: input.headerDiscountType ?? 'NONE',
        headerDiscountValue: input.headerDiscountValue ?? '0.0000',
        roundingStep: input.roundingStep ?? '0.0100',
      });

      const allocated = await this.sequenceService.allocateNextNumber(QUOTATION_DOCUMENT_TYPE, {
        tx: tx as unknown as DatabaseTransaction,
      });
      const now = this.nowFn();
      const revisionNumber = 1;
      const displayNumber = formatQuotationDisplayNumber(
        allocated.documentNumber,
        revisionNumber,
      );

      const createdHeader = await this.quotationRepo.createHeader(
        {
          organizationId: org.id,
          customerId: customer.id,
          contactId: input.contactId ?? null,
          primaryRfqId: input.primaryRfqId ?? sortedRfqIds[0] ?? null,
          quotationNumber: allocated.documentNumber,
          revisionNumber,
          displayNumber,
          supersedesQuotationId: null,
          status: 'DRAFT',
          customerNameSnapshot: calcInput.customerNameSnapshot,
          customerGstinSnapshot: calcInput.customerGstinSnapshot,
          customerStateSnapshot: calcInput.customerStateSnapshot,
          customerCountrySnapshot: calcInput.customerCountrySnapshot,
          billingAddressSnapshot: calcInput.billingAddressSnapshot ?? null,
          shippingAddressSnapshot: calcInput.shippingAddressSnapshot ?? null,
          contactNameSnapshot,
          contactEmailSnapshot,
          contactPhoneSnapshot,
          issuerLegalNameSnapshot: calcInput.issuerLegalNameSnapshot,
          issuerGstinSnapshot: calcInput.issuerGstinSnapshot,
          issuerStateSnapshot: calcInput.issuerStateSnapshot,
          issuerCountrySnapshot: calcInput.issuerCountrySnapshot,
          issuerAddressSnapshot: buildIssuerAddress(org),
          currencyCode: calcResult.currencyCode,
          exchangeRateToInr: calcResult.exchangeRateToInr,
          validityDays: input.validityDays ?? 30,
          taxRegime: calcResult.taxRegime,
          gstSupplyType: calcResult.gstSupplyType,
          placeOfSupplyState: calcInput.placeOfSupplyState,
          headerDiscountType: calcResult.headerDiscountType,
          headerDiscountValue: calcResult.headerDiscountValue,
          roundingStep: calcResult.roundingStep,
          linesSubtotal: calcResult.header.linesSubtotal,
          oneTimeToolingSubtotal: calcResult.header.oneTimeToolingSubtotal,
          oneTimeChargesSubtotal: calcResult.header.oneTimeChargesSubtotal,
          discountTotal: calcResult.header.discountTotal,
          taxableSubtotal: calcResult.header.taxableSubtotal,
          cgstTotal: calcResult.header.cgstTotal,
          sgstTotal: calcResult.header.sgstTotal,
          igstTotal: calcResult.header.igstTotal,
          taxTotal: calcResult.header.taxTotal,
          roundingAdjustment: calcResult.header.roundingAdjustment,
          grandTotal: calcResult.header.grandTotal,
          calculationHash: calcResult.calculationHash,
          calculatedAt: now,
          calculatedBy: authUser.id,
          createdBy: authUser.id,
          updatedBy: authUser.id,
          internalNotes: input.internalNotes ?? null,
        },
        tx,
      );

      await this.persistChildrenForHeader(
        {
          quotationId: createdHeader.id,
          calcResult,
          metaByLineNumber,
          terms: input.terms ?? [],
        },
        tx,
      );

      await this.quotationRepo.appendStatusHistory(
        {
          quotationId: createdHeader.id,
          fromStatus: null,
          toStatus: 'DRAFT',
          actorUserId: authUser.id,
          reason: 'Quotation created',
          calculationHash: calcResult.calculationHash,
          metadataJson: {
            quotationNumber: createdHeader.quotationNumber,
            revisionNumber,
            rfqIds: sortedRfqIds,
          },
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'QUOTATION_CREATED',
          module: 'quotations',
          entityType: 'quotation',
          entityId: createdHeader.id,
          previousValues: null,
          updatedValues: {
            quotationNumber: createdHeader.quotationNumber,
            displayNumber: createdHeader.displayNumber,
            status: 'DRAFT',
            grandTotal: createdHeader.grandTotal,
            currencyCode: createdHeader.currencyCode,
            calculationHash: createdHeader.calculationHash,
          },
          metadata: {
            customerId: customer.id,
            rfqIds: sortedRfqIds,
            itemCount: calcResult.lines.length,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return createdHeader.id;
    });

    return (await this.quotationRepo.findById(createdId))!;
  }

  async updateDraftQuotation(
    quotationId: string,
    rawInput: UpdateDraftQuotationServiceInput,
    actor: QuotationActorContext,
  ): Promise<QuotationDetailRecord> {
    const input = parseQuotationCommand(updateDraftQuotationInputSchema, rawInput);

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'quotations.records.update', tx);

      const hint = await this.quotationRepo.findScopeHint(quotationId, tx);
      if (!hint) {
        throw ApiError.notFound('Quotation not found');
      }
      if (hint.status !== 'DRAFT') {
        throw ApiError.conflict(
          `Quotation ${hint.quotationNumber} is in status ${hint.status} and cannot be edited; changes require a revision or return to DRAFT`,
        );
      }

      const existingDetail = await this.quotationRepo.findById(quotationId, tx);
      if (!existingDetail) {
        throw ApiError.notFound('Quotation not found');
      }

      const commandLines: QuotationLineCommandInput[] =
        input.items ??
        existingDetail.items.map((it) => {
          const toolingCharge = it.charges.find((c) => c.chargeCategory === 'TOOLING') ?? null;
          const otherCharge = it.charges.find((c) => c.chargeCategory === 'OTHER') ?? null;
          return {
            lineNumber: it.lineNumber,
            rfqItemId: it.rfqItemId,
            costingQuantityBreakId: it.costingQuantityBreakId,
            quotedQuantity: it.quotedQuantity,
            unitSellingPrice: it.unitSellingPrice,
            lineDiscountPct: it.lineDiscountPct,
            hsnSacCode: it.hsnSacCode,
            gstRatePct: it.gstRatePct,
            oneTimeToolingAmount: toolingCharge?.amount ?? it.oneTimeToolingAmount,
            oneTimeToolingDescription: toolingCharge?.description ?? null,
            oneTimeToolingTax: toolingCharge
              ? {
                  taxTreatment: toolingCharge.taxTreatment,
                  hsnSacCode: toolingCharge.hsnSacCode,
                  gstRatePct: toolingCharge.gstRatePct,
                  discountEligible: toolingCharge.discountEligible,
                }
              : null,
            oneTimeChargesAmount: otherCharge?.amount ?? it.oneTimeChargesAmount,
            oneTimeChargesDescription: otherCharge?.description ?? null,
            oneTimeChargesTax: otherCharge
              ? {
                  taxTreatment: otherCharge.taxTreatment,
                  hsnSacCode: otherCharge.hsnSacCode,
                  gstRatePct: otherCharge.gstRatePct,
                  discountEligible: otherCharge.discountEligible,
                }
              : null,
            drawingReference: it.drawingReference,
            commercialNotes: it.commercialNotes,
          };
        });

      const selections: QuotationItemCostingSelection[] = commandLines.map((item) => ({
        rfqItemId: item.rfqItemId,
        quantityBreakId: item.costingQuantityBreakId ?? undefined,
      }));

      const targetPrimaryRfqId =
        input.primaryRfqId !== undefined ? input.primaryRfqId : existingDetail.header.primaryRfqId;

      const { org, customer, sortedRfqIds, snapshotsByItemId } =
        await this.lockUpstreamCustomerRfqsAndCostings(
          {
            customerId: hint.customerId,
            selections,
            primaryRfqId: targetPrimaryRfqId,
          },
          tx,
        );

      // Lock quotation header AFTER upstream customer/RFQ/Costing locks
      const lockedHeader = await this.quotationRepo.lockHeaderByIdForUpdate(quotationId, tx);
      if (!lockedHeader) {
        throw ApiError.notFound('Quotation not found');
      }
      await this.assertHeaderOrganizationMatchesActive(lockedHeader.organizationId, tx);
      if (lockedHeader.status !== 'DRAFT') {
        throw ApiError.conflict(
          `Quotation ${lockedHeader.displayNumber} transitioned to ${lockedHeader.status} concurrently and can no longer be edited`,
        );
      }

      const contactId =
        input.contactId !== undefined ? input.contactId : lockedHeader.contactId;
      let contactNameSnapshot: string | null = null;
      let contactEmailSnapshot: string | null = null;
      let contactPhoneSnapshot: string | null = null;
      if (contactId) {
        const contact = await this.quotationRepo.findContactForShare(customer.id, contactId, tx);
        if (!contact) {
          throw ApiError.notFound('Customer contact not found for this customer');
        }
        if (!contact.isActive) {
          throw ApiError.conflict(`Customer contact ${contact.name} is inactive`);
        }
        contactNameSnapshot = contact.name;
        contactEmailSnapshot = contact.email;
        contactPhoneSnapshot = contact.phone;
      }

      const currencyCode = (input.currencyCode ?? lockedHeader.currencyCode).toUpperCase();
      const exchangeRateToInr = input.exchangeRateToInr ?? lockedHeader.exchangeRateToInr;
      const taxRegime = input.taxRegime ?? lockedHeader.taxRegime;
      const gstSupplyType =
        input.gstSupplyType !== undefined
          ? input.gstSupplyType
          : taxRegime === 'GST'
            ? (lockedHeader.gstSupplyType ?? 'INTRA_STATE')
            : null;
      const placeOfSupplyState =
        input.placeOfSupplyState !== undefined
          ? input.placeOfSupplyState
          : lockedHeader.placeOfSupplyState;

      const { calcResult, calcInput, metaByLineNumber } = this.buildCalculationAndPersistencePayload({
        org,
        customer,
        commandLines,
        snapshotsByItemId,
        currencyCode,
        exchangeRateToInr,
        taxRegime,
        gstSupplyType,
        placeOfSupplyState,
        supplyTypeOverrideReason: input.supplyTypeOverrideReason ?? null,
        headerDiscountType: input.headerDiscountType ?? lockedHeader.headerDiscountType,
        headerDiscountValue: input.headerDiscountValue ?? lockedHeader.headerDiscountValue,
        roundingStep: input.roundingStep ?? lockedHeader.roundingStep,
      });

      const mergedTerms: QuotationTermInput[] =
        input.terms !== undefined
          ? input.terms
          : existingDetail.terms.map((t) => ({
              clauseOrder: t.clauseOrder,
              category: t.category,
              title: t.title,
              body: t.body,
            }));

      await this.quotationRepo.deleteItemsAndTermsForDraft(lockedHeader.id, tx);
      await this.persistChildrenForHeader(
        {
          quotationId: lockedHeader.id,
          calcResult,
          metaByLineNumber,
          terms: mergedTerms,
        },
        tx,
      );

      const now = this.nowFn();
      const updatedHeader = await this.quotationRepo.updateDraftHeader(
        lockedHeader.id,
        {
          contactId,
          primaryRfqId: targetPrimaryRfqId ?? sortedRfqIds[0] ?? null,
          customerNameSnapshot: calcInput.customerNameSnapshot,
          customerGstinSnapshot: calcInput.customerGstinSnapshot,
          customerStateSnapshot: calcInput.customerStateSnapshot,
          customerCountrySnapshot: calcInput.customerCountrySnapshot,
          billingAddressSnapshot: calcInput.billingAddressSnapshot ?? null,
          shippingAddressSnapshot: calcInput.shippingAddressSnapshot ?? null,
          contactNameSnapshot,
          contactEmailSnapshot,
          contactPhoneSnapshot,
          issuerLegalNameSnapshot: calcInput.issuerLegalNameSnapshot,
          issuerGstinSnapshot: calcInput.issuerGstinSnapshot,
          issuerStateSnapshot: calcInput.issuerStateSnapshot,
          issuerCountrySnapshot: calcInput.issuerCountrySnapshot,
          issuerAddressSnapshot: buildIssuerAddress(org),
          currencyCode: calcResult.currencyCode,
          exchangeRateToInr: calcResult.exchangeRateToInr,
          validityDays: input.validityDays ?? lockedHeader.validityDays,
          taxRegime: calcResult.taxRegime,
          gstSupplyType: calcResult.gstSupplyType,
          placeOfSupplyState: calcInput.placeOfSupplyState,
          headerDiscountType: calcResult.headerDiscountType,
          headerDiscountValue: calcResult.headerDiscountValue,
          roundingStep: calcResult.roundingStep,
          linesSubtotal: calcResult.header.linesSubtotal,
          oneTimeToolingSubtotal: calcResult.header.oneTimeToolingSubtotal,
          oneTimeChargesSubtotal: calcResult.header.oneTimeChargesSubtotal,
          discountTotal: calcResult.header.discountTotal,
          taxableSubtotal: calcResult.header.taxableSubtotal,
          cgstTotal: calcResult.header.cgstTotal,
          sgstTotal: calcResult.header.sgstTotal,
          igstTotal: calcResult.header.igstTotal,
          taxTotal: calcResult.header.taxTotal,
          roundingAdjustment: calcResult.header.roundingAdjustment,
          grandTotal: calcResult.header.grandTotal,
          calculationHash: calcResult.calculationHash,
          calculatedAt: now,
          calculatedBy: authUser.id,
          updatedBy: authUser.id,
          internalNotes:
            input.internalNotes !== undefined ? input.internalNotes : lockedHeader.internalNotes,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'QUOTATION_DRAFT_UPDATED',
          module: 'quotations',
          entityType: 'quotation',
          entityId: lockedHeader.id,
          previousValues: {
            grandTotal: lockedHeader.grandTotal,
            calculationHash: lockedHeader.calculationHash,
          },
          updatedValues: {
            grandTotal: updatedHeader.grandTotal,
            calculationHash: updatedHeader.calculationHash,
          },
          metadata: { displayNumber: updatedHeader.displayNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.quotationRepo.findById(quotationId))!;
  }

  // =========================================================================
  // Lifecycle Operations
  // =========================================================================

  private async lockForEngineeringVerifiedProgression(
    quotationId: string,
    expectedStatus: QuotationStatus,
    tx: DbExecutor,
  ): Promise<{
    org: OrganizationRecord;
    detail: QuotationDetailRecord;
    lockedHeader: QuotationHeaderRecord;
  }> {
    const hint = await this.quotationRepo.findScopeHint(quotationId, tx);
    if (!hint) {
      throw ApiError.notFound('Quotation not found');
    }
    if (hint.status !== expectedStatus) {
      throw ApiError.conflict(
        `Quotation ${hint.quotationNumber} must be in status ${expectedStatus} (current: ${hint.status})`,
      );
    }

    const selections: QuotationItemCostingSelection[] = hint.itemRefs.map((ref) => ({
      rfqItemId: ref.rfqItemId,
      quantityBreakId: ref.costingQuantityBreakId ?? undefined,
    }));

    const { org, snapshotsByItemId } = await this.lockUpstreamCustomerRfqsAndCostings(
      {
        customerId: hint.customerId,
        selections,
        primaryRfqId: hint.primaryRfqId,
      },
      tx,
    );

    const lockedHeader = await this.quotationRepo.lockHeaderByIdForUpdate(quotationId, tx);
    if (!lockedHeader) {
      throw ApiError.notFound('Quotation not found');
    }
    await this.assertHeaderOrganizationMatchesActive(lockedHeader.organizationId, tx);
    if (lockedHeader.status !== expectedStatus) {
      throw ApiError.conflict(
        `Quotation ${lockedHeader.displayNumber} status changed concurrently to ${lockedHeader.status}`,
      );
    }

    const detail = await this.quotationRepo.findById(quotationId, tx);
    if (!detail || detail.items.length === 0) {
      throw ApiError.conflict('Quotation must contain at least one line item');
    }

    // Detect concurrent draft replacement or engineering/costing drift
    if (detail.items.length !== hint.itemRefs.length) {
      throw ApiError.conflict('Quotation items changed concurrently; retry action');
    }
    for (const item of detail.items) {
      const snap = snapshotsByItemId.get(item.rfqItemId);
      if (
        !snap ||
        snap.costingSheetId !== item.costingSheetId ||
        snap.dfmReviewId !== item.dfmReviewId ||
        snap.drawingRevisionId !== item.drawingRevisionId ||
        snap.calculationHash !== item.sourceCalculationHash
      ) {
        throw ApiError.conflict(
          `Quotation line ${item.lineNumber} (${item.customerPartNumber}) references an invalidated or superseded Costing/DFM snapshot; update draft or create a new revision`,
        );
      }
    }

    return { org, detail, lockedHeader };
  }

  async submitQuotationForApproval(
    quotationId: string,
    rawInput: SubmitQuotationServiceInput,
    actor: QuotationActorContext,
  ): Promise<QuotationDetailRecord> {
    const input = parseQuotationCommand(submitQuotationInputSchema, rawInput ?? {});

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'quotations.records.submit', tx);
      const { org, detail, lockedHeader } = await this.lockForEngineeringVerifiedProgression(
        quotationId,
        'DRAFT',
        tx,
      );

      this.assertTransitionAllowed(lockedHeader.status, 'SUBMITTED_FOR_APPROVAL');
      this.assertRequiredCommercialTerms(detail.terms, 'submitting for approval');
      this.assertFinancialIntegrity(detail, org);

      const now = this.nowFn();
      const updated = await this.quotationRepo.transitionHeaderStatus(
        lockedHeader.id,
        ['DRAFT'],
        {
          status: 'SUBMITTED_FOR_APPROVAL',
          submittedBy: authUser.id,
          submittedAt: now,
          updatedBy: authUser.id,
        },
        tx,
      );

      await this.quotationRepo.appendStatusHistory(
        {
          quotationId: updated.id,
          fromStatus: lockedHeader.status,
          toStatus: 'SUBMITTED_FOR_APPROVAL',
          actorUserId: authUser.id,
          reason: 'Submitted for commercial approval',
          remarks: input.remarks ?? null,
          calculationHash: updated.calculationHash,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'QUOTATION_SUBMITTED',
          module: 'quotations',
          entityType: 'quotation',
          entityId: updated.id,
          previousValues: { status: lockedHeader.status },
          updatedValues: {
            status: 'SUBMITTED_FOR_APPROVAL',
            calculationHash: updated.calculationHash,
            grandTotal: updated.grandTotal,
          },
          metadata: { displayNumber: updated.displayNumber, remarks: input.remarks ?? null },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.quotationRepo.findById(quotationId))!;
  }

  async approveQuotation(
    quotationId: string,
    rawInput: ApproveQuotationServiceInput,
    actor: QuotationActorContext,
  ): Promise<QuotationDetailRecord> {
    const input = parseQuotationCommand(approveQuotationInputSchema, rawInput ?? {});

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'quotations.records.approve', tx);
      const { org, detail, lockedHeader } = await this.lockForEngineeringVerifiedProgression(
        quotationId,
        'SUBMITTED_FOR_APPROVAL',
        tx,
      );

      const isSuperAdmin = authUser.roles.some((role) => role.code === 'SUPER_ADMIN');
      if (!this.allowSelfApproval && !isSuperAdmin && lockedHeader.submittedBy === authUser.id) {
        throw ApiError.forbidden('Submitter cannot approve their own quotation');
      }

      this.assertTransitionAllowed(lockedHeader.status, 'APPROVED');
      this.assertRequiredCommercialTerms(detail.terms, 'approval');
      this.assertFinancialIntegrity(detail, org);

      const now = this.nowFn();
      const updated = await this.quotationRepo.transitionHeaderStatus(
        lockedHeader.id,
        ['SUBMITTED_FOR_APPROVAL'],
        {
          status: 'APPROVED',
          approvedBy: authUser.id,
          approvedAt: now,
          approvalNotes: input.approvalNotes ?? null,
          updatedBy: authUser.id,
        },
        tx,
      );

      await this.quotationRepo.appendStatusHistory(
        {
          quotationId: updated.id,
          fromStatus: lockedHeader.status,
          toStatus: 'APPROVED',
          actorUserId: authUser.id,
          reason: 'Quotation approved',
          remarks: input.approvalNotes ?? null,
          calculationHash: updated.calculationHash,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'QUOTATION_APPROVED',
          module: 'quotations',
          entityType: 'quotation',
          entityId: updated.id,
          previousValues: { status: lockedHeader.status },
          updatedValues: {
            status: 'APPROVED',
            approvedAt: updated.approvedAt,
            calculationHash: updated.calculationHash,
          },
          metadata: { displayNumber: updated.displayNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.quotationRepo.findById(quotationId))!;
  }

  async rejectQuotation(
    quotationId: string,
    rawInput: RejectQuotationServiceInput,
    actor: QuotationActorContext,
  ): Promise<QuotationDetailRecord> {
    const input = parseQuotationCommand(rejectQuotationInputSchema, rawInput);

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'quotations.records.approve', tx);
      const lockedHeader = await this.quotationRepo.lockHeaderByIdForUpdate(quotationId, tx);
      if (!lockedHeader) {
        throw ApiError.notFound('Quotation not found');
      }
      await this.assertHeaderOrganizationMatchesActive(lockedHeader.organizationId, tx);

      this.assertTransitionAllowed(lockedHeader.status, 'REJECTED');

      const now = this.nowFn();
      const updated = await this.quotationRepo.transitionHeaderStatus(
        lockedHeader.id,
        ['SUBMITTED_FOR_APPROVAL'],
        {
          status: 'REJECTED',
          rejectedBy: authUser.id,
          rejectedAt: now,
          rejectionReason: input.reason,
          updatedBy: authUser.id,
        },
        tx,
      );

      await this.quotationRepo.appendStatusHistory(
        {
          quotationId: updated.id,
          fromStatus: lockedHeader.status,
          toStatus: 'REJECTED',
          actorUserId: authUser.id,
          reason: input.reason,
          remarks: input.remarks ?? null,
          calculationHash: updated.calculationHash,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'QUOTATION_REJECTED',
          module: 'quotations',
          entityType: 'quotation',
          entityId: updated.id,
          previousValues: { status: lockedHeader.status },
          updatedValues: { status: 'REJECTED', rejectionReason: input.reason },
          metadata: { displayNumber: updated.displayNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.quotationRepo.findById(quotationId))!;
  }

  async returnQuotationToDraft(
    quotationId: string,
    rawInput: ReturnQuotationToDraftServiceInput,
    actor: QuotationActorContext,
  ): Promise<QuotationDetailRecord> {
    const input = parseQuotationCommand(returnQuotationToDraftInputSchema, rawInput);

    await this.runTx(async (tx) => {
      const hint = await this.quotationRepo.findScopeHint(quotationId, tx);
      if (!hint) {
        throw ApiError.notFound('Quotation not found');
      }

      // Returning APPROVED back to DRAFT always requires approval authority; SUBMITTED/REJECTED
      // may be returned by either an approver or commercial editor.
      const requiredPerms =
        hint.status === 'APPROVED'
          ? 'quotations.records.approve'
          : (['quotations.records.approve', 'quotations.records.update'] as const);
      const authUser = await this.authorizeActor(actor, requiredPerms, tx);

      const lockedHeader = await this.quotationRepo.lockHeaderByIdForUpdate(quotationId, tx);
      if (!lockedHeader) {
        throw ApiError.notFound('Quotation not found');
      }
      await this.assertHeaderOrganizationMatchesActive(lockedHeader.organizationId, tx);

      if (lockedHeader.status === 'APPROVED') {
        await this.authorizeActor(actor, 'quotations.records.approve', tx);
      }

      this.assertTransitionAllowed(lockedHeader.status, 'DRAFT');

      const updated = await this.quotationRepo.transitionHeaderStatus(
        lockedHeader.id,
        ['SUBMITTED_FOR_APPROVAL', 'APPROVED', 'REJECTED'],
        {
          status: 'DRAFT',
          submittedBy: null,
          submittedAt: null,
          approvedBy: null,
          approvedAt: null,
          approvalNotes: null,
          rejectedBy: null,
          rejectedAt: null,
          rejectionReason: null,
          updatedBy: authUser.id,
        },
        tx,
      );

      await this.quotationRepo.appendStatusHistory(
        {
          quotationId: updated.id,
          fromStatus: lockedHeader.status,
          toStatus: 'DRAFT',
          actorUserId: authUser.id,
          reason: input.reason,
          remarks: input.remarks ?? null,
          calculationHash: updated.calculationHash,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'QUOTATION_RETURNED_TO_DRAFT',
          module: 'quotations',
          entityType: 'quotation',
          entityId: updated.id,
          previousValues: { status: lockedHeader.status },
          updatedValues: { status: 'DRAFT' },
          metadata: { displayNumber: updated.displayNumber, reason: input.reason },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.quotationRepo.findById(quotationId))!;
  }

  async issueQuotation(
    quotationId: string,
    rawInput: IssueQuotationServiceInput,
    actor: QuotationActorContext,
  ): Promise<QuotationDetailRecord> {
    const input = parseQuotationCommand(issueQuotationInputSchema, rawInput ?? {});
    let stagedArtifact: { storage: StorageProvider; storageKey: string } | null = null;

    try {
      await this.runTx(async (tx) => {
        const authUser = await this.authorizeActor(actor, 'quotations.records.issue', tx);
        const { org, detail, lockedHeader } = await this.lockForEngineeringVerifiedProgression(
          quotationId,
          'APPROVED',
          tx,
        );

        await this.assertHeaderOrganizationMatchesActive(lockedHeader.organizationId, tx);
        this.assertTransitionAllowed(lockedHeader.status, 'ISSUED');
        this.assertRequiredCommercialTerms(detail.terms, 'issuing quotation');
        this.assertFinancialIntegrity(detail, org);

        const now = this.nowFn();
        const issueDate = input.issueDate ?? now.toISOString().slice(0, 10);
        const validUntil = addUtcDaysToIsoDate(issueDate, lockedHeader.validityDays);

        if (input.officialPdfDocumentId) {
          const doc = await this.quotationRepo.findDocumentByIdForShare(
            input.officialPdfDocumentId,
            tx,
          );
          if (!doc || doc.deletedAt !== null) {
            throw ApiError.notFound('Referenced official quotation document does not exist');
          }
          if (doc.mimeType.toLowerCase() !== 'application/pdf') {
            throw ApiError.badRequest('Official quotation document must be a PDF');
          }
        }

        const updated = await this.quotationRepo.transitionHeaderStatus(
          lockedHeader.id,
          ['APPROVED'],
          {
            status: 'ISSUED',
            issueDate,
            validUntil,
            issuedBy: authUser.id,
            issuedAt: now,
            updatedBy: authUser.id,
          },
          tx,
        );

        let officialDoc: QuotationDocumentRecord;
        if (input.officialPdfDocumentId) {
          officialDoc = await this.quotationRepo.attachExistingOfficialPdfDocument(
            {
              quotationId: updated.id,
              documentId: input.officialPdfDocumentId,
              revisionNumber: updated.revisionNumber,
              generatedAt: now,
              generatedBy: authUser.id,
            },
            tx,
          );
        } else {
          const frozenIssuedSnapshot: QuotationDetailRecord = {
            ...detail,
            header: updated,
          };
          const rendered = await this.pdfService.renderQuotationDocument(frozenIssuedSnapshot, {
            documentKind: 'QUOTATION_PDF',
            isPreview: false,
            watermarkText: null,
            generatedAt: now,
          });
          officialDoc = await this.stageAndPersistPdfArtifactInTx({
            tx,
            rendered,
            quotationId: updated.id,
            revisionNumber: updated.revisionNumber,
            isOfficialIssuedCopy: true,
            generatedAt: now,
            actorUserId: authUser.id,
            onStaged: (staged) => {
              stagedArtifact = staged;
            },
          });
        }

        await this.quotationRepo.appendStatusHistory(
          {
            quotationId: updated.id,
            fromStatus: lockedHeader.status,
            toStatus: 'ISSUED',
            actorUserId: authUser.id,
            reason: 'Quotation officially issued',
            remarks: input.remarks ?? null,
            calculationHash: updated.calculationHash,
            metadataJson: {
              issueDate,
              validUntil,
              officialPdfDocumentId: officialDoc.documentId,
              officialQuotationDocumentId: officialDoc.id,
              sha256Checksum: officialDoc.sha256Checksum,
            },
          },
          tx,
        );

        await this.auditService.record(
          {
            actorUserId: authUser.id,
            action: 'QUOTATION_ISSUED',
            module: 'quotations',
            entityType: 'quotation',
            entityId: updated.id,
            previousValues: { status: lockedHeader.status },
            updatedValues: {
              status: 'ISSUED',
              issueDate,
              validUntil,
              calculationHash: updated.calculationHash,
              grandTotal: updated.grandTotal,
              officialPdfDocumentId: officialDoc.documentId,
              sha256Checksum: officialDoc.sha256Checksum,
            },
            metadata: {
              displayNumber: updated.displayNumber,
              officialQuotationDocumentId: officialDoc.id,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
      });
    } catch (err) {
      if (stagedArtifact !== null) {
        const artifact: { storage: StorageProvider; storageKey: string } = stagedArtifact;
        await this.compensateFailedStorageArtifact(artifact.storage, artifact.storageKey);
      }
      throw err;
    }

    if (stagedArtifact !== null) {
      const artifact: { storage: StorageProvider; storageKey: string } = stagedArtifact;
      await artifact.storage.removePendingMarker(artifact.storageKey).catch((markerErr) => {
        logger.warn(
          {
            storageProvider: artifact.storage.providerName,
            storageKey: artifact.storageKey,
            errMessage: markerErr instanceof Error ? markerErr.message : 'Marker cleanup error',
          },
          'Failed removing pending marker after quotation issue commit; will expire safely',
        );
      });
    }

    return (await this.quotationRepo.findById(quotationId))!;
  }

  async recordQuotationSent(
    quotationId: string,
    rawInput: RecordQuotationSentServiceInput,
    actor: QuotationActorContext,
  ): Promise<QuotationDetailRecord> {
    const input = parseQuotationCommand(recordQuotationSentInputSchema, rawInput);

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'quotations.records.send', tx);
      const lockedHeader = await this.quotationRepo.lockHeaderByIdForUpdate(quotationId, tx);
      if (!lockedHeader) {
        throw ApiError.notFound('Quotation not found');
      }
      await this.assertHeaderOrganizationMatchesActive(lockedHeader.organizationId, tx);

      this.assertTransitionAllowed(lockedHeader.status, 'SENT');

      const now = this.nowFn();
      const updated = await this.quotationRepo.transitionHeaderStatus(
        lockedHeader.id,
        ['ISSUED'],
        {
          status: 'SENT',
          sentBy: authUser.id,
          sentAt: now,
          sentRecipientEmail: input.recipientEmail.toLowerCase(),
          sentRemarks: input.remarks ?? null,
          updatedBy: authUser.id,
        },
        tx,
      );

      await this.quotationRepo.appendStatusHistory(
        {
          quotationId: updated.id,
          fromStatus: lockedHeader.status,
          toStatus: 'SENT',
          actorUserId: authUser.id,
          reason: `Quotation sent to ${input.recipientEmail.toLowerCase()}`,
          remarks: input.remarks ?? null,
          calculationHash: updated.calculationHash,
          metadataJson: { recipientEmail: input.recipientEmail.toLowerCase() },
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'QUOTATION_SENT_RECORDED',
          module: 'quotations',
          entityType: 'quotation',
          entityId: updated.id,
          previousValues: { status: lockedHeader.status },
          updatedValues: {
            status: 'SENT',
            sentRecipientEmail: updated.sentRecipientEmail,
            sentAt: updated.sentAt,
          },
          metadata: { displayNumber: updated.displayNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.quotationRepo.findById(quotationId))!;
  }

  async acceptQuotation(
    quotationId: string,
    rawInput: AcceptQuotationServiceInput,
    actor: QuotationActorContext,
  ): Promise<QuotationDetailRecord> {
    const input = parseQuotationCommand(acceptQuotationInputSchema, rawInput);

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'quotations.records.accept', tx);
      const lockedHeader = await this.quotationRepo.lockHeaderByIdForUpdate(quotationId, tx);
      if (!lockedHeader) {
        throw ApiError.notFound('Quotation not found');
      }
      await this.assertHeaderOrganizationMatchesActive(lockedHeader.organizationId, tx);

      this.assertTransitionAllowed(lockedHeader.status, 'ACCEPTED');

      if (!lockedHeader.issueDate || !lockedHeader.validUntil) {
        throw ApiError.conflict('Quotation must have valid issueDate and validUntil metadata before acceptance');
      }
      if (input.customerAcceptanceDate < lockedHeader.issueDate) {
        throw ApiError.badRequest(
          `customerAcceptanceDate (${input.customerAcceptanceDate}) cannot precede quotation issueDate (${lockedHeader.issueDate})`,
        );
      }
      if (input.customerAcceptanceDate > lockedHeader.validUntil) {
        throw ApiError.conflict(
          `Quotation expired on ${lockedHeader.validUntil} and cannot be accepted without a new revision`,
        );
      }

      const now = this.nowFn();
      const updated = await this.quotationRepo.transitionHeaderStatus(
        lockedHeader.id,
        ['ISSUED', 'SENT'],
        {
          status: 'ACCEPTED',
          acceptedBy: authUser.id,
          acceptedAt: now,
          customerPoReference: input.customerPoReference,
          customerAcceptanceDate: input.customerAcceptanceDate,
          acceptanceRemarks: input.acceptanceRemarks ?? null,
          updatedBy: authUser.id,
        },
        tx,
      );

      await this.quotationRepo.appendStatusHistory(
        {
          quotationId: updated.id,
          fromStatus: lockedHeader.status,
          toStatus: 'ACCEPTED',
          actorUserId: authUser.id,
          reason: `Accepted by customer (PO Ref: ${input.customerPoReference})`,
          remarks: input.acceptanceRemarks ?? null,
          calculationHash: updated.calculationHash,
          metadataJson: {
            customerPoReference: input.customerPoReference,
            customerAcceptanceDate: input.customerAcceptanceDate,
          },
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'QUOTATION_ACCEPTED',
          module: 'quotations',
          entityType: 'quotation',
          entityId: updated.id,
          previousValues: { status: lockedHeader.status },
          updatedValues: {
            status: 'ACCEPTED',
            customerPoReference: updated.customerPoReference,
            customerAcceptanceDate: updated.customerAcceptanceDate,
            acceptedAt: updated.acceptedAt,
          },
          metadata: { displayNumber: updated.displayNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.quotationRepo.findById(quotationId))!;
  }

  async expireQuotation(
    quotationId: string,
    rawInput: ExpireQuotationServiceInput,
    actor: QuotationActorContext,
  ): Promise<QuotationDetailRecord> {
    const input = parseQuotationCommand(expireQuotationInputSchema, rawInput ?? {});

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(
        actor,
        ['quotations.records.issue', 'quotations.records.cancel', 'quotations.records.update'],
        tx,
      );
      const lockedHeader = await this.quotationRepo.lockHeaderByIdForUpdate(quotationId, tx);
      if (!lockedHeader) {
        throw ApiError.notFound('Quotation not found');
      }
      await this.assertHeaderOrganizationMatchesActive(lockedHeader.organizationId, tx);

      // Idempotent behavior if already expired
      if (lockedHeader.status === 'EXPIRED') {
        return;
      }

      if (lockedHeader.status === 'ACCEPTED') {
        throw ApiError.conflict('Accepted quotation commitments cannot be expired');
      }

      this.assertTransitionAllowed(lockedHeader.status, 'EXPIRED');

      const now = this.nowFn();
      const asOfDate = input.asOfDate ?? now.toISOString().slice(0, 10);
      if (!lockedHeader.validUntil) {
        throw ApiError.conflict('Quotation cannot expire without validUntil');
      }
      if (asOfDate <= lockedHeader.validUntil) {
        throw ApiError.conflict(
          `Quotation ${lockedHeader.displayNumber} is still valid through ${lockedHeader.validUntil} and cannot be marked EXPIRED on ${asOfDate}`,
        );
      }

      const updated = await this.quotationRepo.transitionHeaderStatus(
        lockedHeader.id,
        ['ISSUED', 'SENT'],
        {
          status: 'EXPIRED',
          expiredAt: now,
          updatedBy: authUser.id,
        },
        tx,
      );

      await this.quotationRepo.appendStatusHistory(
        {
          quotationId: updated.id,
          fromStatus: lockedHeader.status,
          toStatus: 'EXPIRED',
          actorUserId: authUser.id,
          reason: input.reason?.trim() || `Validity expired after ${lockedHeader.validUntil}`,
          calculationHash: updated.calculationHash,
          metadataJson: { validUntil: lockedHeader.validUntil, asOfDate },
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'QUOTATION_EXPIRED',
          module: 'quotations',
          entityType: 'quotation',
          entityId: updated.id,
          previousValues: { status: lockedHeader.status },
          updatedValues: { status: 'EXPIRED', expiredAt: updated.expiredAt },
          metadata: {
            displayNumber: updated.displayNumber,
            validUntil: lockedHeader.validUntil,
            asOfDate,
          },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.quotationRepo.findById(quotationId))!;
  }

  async cancelQuotation(
    quotationId: string,
    rawInput: CancelQuotationServiceInput,
    actor: QuotationActorContext,
  ): Promise<QuotationDetailRecord> {
    const input = parseQuotationCommand(cancelQuotationInputSchema, rawInput);

    await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'quotations.records.cancel', tx);
      const lockedHeader = await this.quotationRepo.lockHeaderByIdForUpdate(quotationId, tx);
      if (!lockedHeader) {
        throw ApiError.notFound('Quotation not found');
      }
      await this.assertHeaderOrganizationMatchesActive(lockedHeader.organizationId, tx);

      this.assertTransitionAllowed(lockedHeader.status, 'CANCELLED');

      const now = this.nowFn();
      const updated = await this.quotationRepo.transitionHeaderStatus(
        lockedHeader.id,
        ['DRAFT', 'SUBMITTED_FOR_APPROVAL', 'APPROVED', 'REJECTED', 'ISSUED', 'SENT'],
        {
          status: 'CANCELLED',
          cancelledBy: authUser.id,
          cancelledAt: now,
          cancellationReason: input.reason,
          updatedBy: authUser.id,
        },
        tx,
      );

      await this.quotationRepo.appendStatusHistory(
        {
          quotationId: updated.id,
          fromStatus: lockedHeader.status,
          toStatus: 'CANCELLED',
          actorUserId: authUser.id,
          reason: input.reason,
          remarks: input.remarks ?? null,
          calculationHash: updated.calculationHash,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'QUOTATION_CANCELLED',
          module: 'quotations',
          entityType: 'quotation',
          entityId: updated.id,
          previousValues: { status: lockedHeader.status },
          updatedValues: { status: 'CANCELLED', cancellationReason: input.reason },
          metadata: { displayNumber: updated.displayNumber },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );
    });

    return (await this.quotationRepo.findById(quotationId))!;
  }

  async reviseQuotation(
    sourceQuotationId: string,
    rawInput: ReviseQuotationServiceInput,
    actor: QuotationActorContext,
  ): Promise<QuotationDetailRecord> {
    const input = parseQuotationCommand(reviseQuotationInputSchema, rawInput);

    const newRevisionId = await this.runTx(async (tx) => {
      const authUser = await this.authorizeActor(actor, 'quotations.records.revise', tx);

      const hint = await this.quotationRepo.findScopeHint(sourceQuotationId, tx);
      if (!hint) {
        throw ApiError.notFound('Quotation not found');
      }
      if (!REVISABLE_QUOTATION_STATUSES.has(hint.status)) {
        throw ApiError.conflict(
          `Quotation ${hint.quotationNumber} in status ${hint.status} cannot be revised (allowed only for ISSUED, SENT, EXPIRED, REJECTED)`,
        );
      }

      const sourceDetail = await this.quotationRepo.findById(sourceQuotationId, tx);
      if (!sourceDetail) {
        throw ApiError.notFound('Quotation not found');
      }
      await this.assertHeaderOrganizationMatchesActive(sourceDetail.header.organizationId, tx);

      const commandLines: QuotationLineCommandInput[] =
        input.items ??
        sourceDetail.items.map((it) => {
          const toolingCharge = it.charges.find((c) => c.chargeCategory === 'TOOLING') ?? null;
          const otherCharge = it.charges.find((c) => c.chargeCategory === 'OTHER') ?? null;
          return {
            lineNumber: it.lineNumber,
            rfqItemId: it.rfqItemId,
            costingQuantityBreakId: it.costingQuantityBreakId,
            quotedQuantity: it.quotedQuantity,
            // Revising without an explicit price override refreshes from latest valid approved Costing snapshot
            unitSellingPrice: undefined,
            lineDiscountPct: it.lineDiscountPct,
            hsnSacCode: it.hsnSacCode,
            gstRatePct: it.gstRatePct,
            oneTimeToolingAmount: toolingCharge?.amount ?? it.oneTimeToolingAmount,
            oneTimeToolingDescription: toolingCharge?.description ?? null,
            oneTimeToolingTax: toolingCharge
              ? {
                  taxTreatment: toolingCharge.taxTreatment,
                  hsnSacCode: toolingCharge.hsnSacCode,
                  gstRatePct: toolingCharge.gstRatePct,
                  discountEligible: toolingCharge.discountEligible,
                }
              : null,
            oneTimeChargesAmount: otherCharge?.amount ?? it.oneTimeChargesAmount,
            oneTimeChargesDescription: otherCharge?.description ?? null,
            oneTimeChargesTax: otherCharge
              ? {
                  taxTreatment: otherCharge.taxTreatment,
                  hsnSacCode: otherCharge.hsnSacCode,
                  gstRatePct: otherCharge.gstRatePct,
                  discountEligible: otherCharge.discountEligible,
                }
              : null,
            drawingReference: it.drawingReference,
            commercialNotes: it.commercialNotes,
          };
        });

      const selections: QuotationItemCostingSelection[] = commandLines.map((item) => ({
        rfqItemId: item.rfqItemId,
        quantityBreakId: item.costingQuantityBreakId ?? undefined,
      }));

      const targetPrimaryRfqId =
        input.primaryRfqId !== undefined ? input.primaryRfqId : sourceDetail.header.primaryRfqId;

      // Global lock order: Customer -> RFQs -> RFQ Items -> Costing lockAndSnapshot
      const { org, customer, sortedRfqIds, snapshotsByItemId } =
        await this.lockUpstreamCustomerRfqsAndCostings(
          {
            customerId: hint.customerId,
            selections,
            primaryRfqId: targetPrimaryRfqId,
          },
          tx,
        );

      // Step 9: Serialize all revisions for quotation_number in ascending order (FOR UPDATE)
      const lockedFamily = await this.quotationRepo.lockHeadersByNumberForUpdate(
        hint.quotationNumber,
        tx,
      );
      const lockedSource = lockedFamily.find((h) => h.id === sourceQuotationId);
      if (!lockedSource) {
        throw ApiError.notFound('Source quotation not found');
      }
      if (!REVISABLE_QUOTATION_STATUSES.has(lockedSource.status)) {
        throw ApiError.conflict(
          `Quotation ${lockedSource.displayNumber} transitioned concurrently to ${lockedSource.status} and cannot be revised`,
        );
      }

      const contactId =
        input.contactId !== undefined ? input.contactId : lockedSource.contactId;
      let contactNameSnapshot: string | null = null;
      let contactEmailSnapshot: string | null = null;
      let contactPhoneSnapshot: string | null = null;
      if (contactId) {
        const contact = await this.quotationRepo.findContactForShare(customer.id, contactId, tx);
        if (!contact) {
          throw ApiError.notFound('Customer contact not found for this customer');
        }
        if (!contact.isActive) {
          throw ApiError.conflict(`Customer contact ${contact.name} is inactive`);
        }
        contactNameSnapshot = contact.name;
        contactEmailSnapshot = contact.email;
        contactPhoneSnapshot = contact.phone;
      }

      const currencyCode = (input.currencyCode ?? lockedSource.currencyCode).toUpperCase();
      const exchangeRateToInr = input.exchangeRateToInr ?? lockedSource.exchangeRateToInr;
      const taxRegime = input.taxRegime ?? lockedSource.taxRegime;
      const gstSupplyType =
        input.gstSupplyType !== undefined
          ? input.gstSupplyType
          : taxRegime === 'GST'
            ? (lockedSource.gstSupplyType ?? 'INTRA_STATE')
            : null;
      const placeOfSupplyState =
        input.placeOfSupplyState !== undefined
          ? input.placeOfSupplyState
          : lockedSource.placeOfSupplyState;

      const { calcResult, calcInput, metaByLineNumber } = this.buildCalculationAndPersistencePayload({
        org,
        customer,
        commandLines,
        snapshotsByItemId,
        currencyCode,
        exchangeRateToInr,
        taxRegime,
        gstSupplyType,
        placeOfSupplyState,
        supplyTypeOverrideReason: input.supplyTypeOverrideReason ?? null,
        headerDiscountType: input.headerDiscountType ?? lockedSource.headerDiscountType,
        headerDiscountValue: input.headerDiscountValue ?? lockedSource.headerDiscountValue,
        roundingStep: input.roundingStep ?? lockedSource.roundingStep,
      });

      const mergedTerms: QuotationTermInput[] =
        input.terms !== undefined
          ? input.terms
          : sourceDetail.terms.map((t) => ({
              clauseOrder: t.clauseOrder,
              category: t.category,
              title: t.title,
              body: t.body,
            }));

      const maxRev = await this.quotationRepo.findMaxRevisionNumber(
        lockedSource.quotationNumber,
        tx,
      );
      const nextRevisionNumber = maxRev + 1;
      const displayNumber = formatQuotationDisplayNumber(
        lockedSource.quotationNumber,
        nextRevisionNumber,
      );
      const now = this.nowFn();

      await this.quotationRepo.transitionHeaderStatus(
        lockedSource.id,
        ['ISSUED', 'SENT', 'EXPIRED', 'REJECTED'],
        {
          status: 'SUPERSEDED',
          supersededBy: authUser.id,
          supersededAt: now,
          updatedBy: authUser.id,
        },
        tx,
      );

      const newHeader = await this.quotationRepo.createHeader(
        {
          organizationId: org.id,
          customerId: customer.id,
          contactId,
          primaryRfqId: targetPrimaryRfqId ?? sortedRfqIds[0] ?? null,
          quotationNumber: lockedSource.quotationNumber,
          revisionNumber: nextRevisionNumber,
          displayNumber,
          supersedesQuotationId: lockedSource.id,
          status: 'DRAFT',
          customerNameSnapshot: calcInput.customerNameSnapshot,
          customerGstinSnapshot: calcInput.customerGstinSnapshot,
          customerStateSnapshot: calcInput.customerStateSnapshot,
          customerCountrySnapshot: calcInput.customerCountrySnapshot,
          billingAddressSnapshot: calcInput.billingAddressSnapshot ?? null,
          shippingAddressSnapshot: calcInput.shippingAddressSnapshot ?? null,
          contactNameSnapshot,
          contactEmailSnapshot,
          contactPhoneSnapshot,
          issuerLegalNameSnapshot: calcInput.issuerLegalNameSnapshot,
          issuerGstinSnapshot: calcInput.issuerGstinSnapshot,
          issuerStateSnapshot: calcInput.issuerStateSnapshot,
          issuerCountrySnapshot: calcInput.issuerCountrySnapshot,
          issuerAddressSnapshot: buildIssuerAddress(org),
          currencyCode: calcResult.currencyCode,
          exchangeRateToInr: calcResult.exchangeRateToInr,
          validityDays: input.validityDays ?? lockedSource.validityDays,
          taxRegime: calcResult.taxRegime,
          gstSupplyType: calcResult.gstSupplyType,
          placeOfSupplyState: calcInput.placeOfSupplyState,
          headerDiscountType: calcResult.headerDiscountType,
          headerDiscountValue: calcResult.headerDiscountValue,
          roundingStep: calcResult.roundingStep,
          linesSubtotal: calcResult.header.linesSubtotal,
          oneTimeToolingSubtotal: calcResult.header.oneTimeToolingSubtotal,
          oneTimeChargesSubtotal: calcResult.header.oneTimeChargesSubtotal,
          discountTotal: calcResult.header.discountTotal,
          taxableSubtotal: calcResult.header.taxableSubtotal,
          cgstTotal: calcResult.header.cgstTotal,
          sgstTotal: calcResult.header.sgstTotal,
          igstTotal: calcResult.header.igstTotal,
          taxTotal: calcResult.header.taxTotal,
          roundingAdjustment: calcResult.header.roundingAdjustment,
          grandTotal: calcResult.header.grandTotal,
          calculationHash: calcResult.calculationHash,
          calculatedAt: now,
          calculatedBy: authUser.id,
          createdBy: authUser.id,
          updatedBy: authUser.id,
          revisionReason: input.reason,
          internalNotes:
            input.internalNotes !== undefined ? input.internalNotes : lockedSource.internalNotes,
        },
        tx,
      );

      await this.persistChildrenForHeader(
        {
          quotationId: newHeader.id,
          calcResult,
          metaByLineNumber,
          terms: mergedTerms,
        },
        tx,
      );

      await this.quotationRepo.appendStatusHistory(
        {
          quotationId: lockedSource.id,
          fromStatus: lockedSource.status,
          toStatus: 'SUPERSEDED',
          actorUserId: authUser.id,
          reason: input.reason,
          calculationHash: lockedSource.calculationHash,
          metadataJson: {
            supersededByQuotationId: newHeader.id,
            supersededByDisplayNumber: displayNumber,
          },
        },
        tx,
      );

      await this.quotationRepo.appendStatusHistory(
        {
          quotationId: newHeader.id,
          fromStatus: null,
          toStatus: 'DRAFT',
          actorUserId: authUser.id,
          reason: `Revision R${String(nextRevisionNumber).padStart(2, '0')} created from ${lockedSource.displayNumber}: ${input.reason}`,
          calculationHash: newHeader.calculationHash,
          metadataJson: {
            supersedesQuotationId: lockedSource.id,
            supersedesDisplayNumber: lockedSource.displayNumber,
          },
        },
        tx,
      );

      await this.auditService.record(
        {
          actorUserId: authUser.id,
          action: 'QUOTATION_REVISED',
          module: 'quotations',
          entityType: 'quotation',
          entityId: newHeader.id,
          previousValues: {
            supersedesQuotationId: lockedSource.id,
            supersedesDisplayNumber: lockedSource.displayNumber,
            previousStatus: lockedSource.status,
          },
          updatedValues: {
            displayNumber: newHeader.displayNumber,
            revisionNumber: newHeader.revisionNumber,
            status: 'DRAFT',
            grandTotal: newHeader.grandTotal,
            calculationHash: newHeader.calculationHash,
          },
          metadata: { reason: input.reason },
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        },
        tx,
      );

      return newHeader.id;
    });

    return (await this.quotationRepo.findById(newRevisionId))!;
  }
}

export const quotationService = new QuotationService();
export type { QuotationDetailRecord, QuotationItemRecord, QuotationHeaderRecord };
export { MUTABLE_RFQ_VALIDATION_STATUSES };
