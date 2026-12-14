import {
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  inArray,
  ilike,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { getDb, schema, type DbExecutor } from '../../database/index.js';
import type { QuotationAddressSnapshot } from '../../database/schema/quotation.schema.js';
import type { AuthenticatedUser, PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { userRepository } from '../auth/repositories/user.repository.js';
import { deriveObjectAdvisoryLockKeys } from '../documents/document.repository.js';
import type { StorageProviderName } from '../documents/storage/storageProvider.js';
import {
  organizationRepository,
  type OrganizationRecord,
} from '../organization/organization.repository.js';
import { escapeIlikePattern, type RfqItemRecord, type RfqRecord } from '../rfqs/rfq.repository.js';
import {
  assertDraftHeaderPatchSafe,
  assertValidQuotationTransitionPatch,
  type QuotationDiscountType,
  type QuotationGstSupplyType,
  type QuotationStatus,
  type QuotationTaxRegime,
  type QuotationTaxTreatment,
} from './quotation.types.js';

const {
  customerContacts,
  customers,
  documents,
  organizations,
  quotationDocuments,
  quotationHeaders,
  quotationItemCharges,
  quotationItems,
  quotationStatusHistory,
  quotationTerms,
  rfqItems,
  rfqs,
} = schema;

export type QuotationTermCategory = (typeof schema.quotationTermCategoryEnum.enumValues)[number];
export type QuotationDocumentKind = (typeof schema.quotationDocumentKindEnum.enumValues)[number];
export type QuotationChargeCategory =
  (typeof schema.quotationChargeCategoryEnum.enumValues)[number];

export interface QuotationCustomerRecord {
  id: string;
  customerCode: string;
  name: string;
  legalName: string | null;
  gstin: string | null;
  billingAddress: string | null;
  billingCity: string | null;
  billingState: string | null;
  billingCountry: string;
  billingPostalCode: string | null;
  shippingAddress: string | null;
  shippingCity: string | null;
  shippingState: string | null;
  shippingCountry: string | null;
  shippingPostalCode: string | null;
  currency: string;
  paymentTerms: string | null;
  isActive: boolean;
}

export interface QuotationContactRecord {
  id: string;
  customerId: string;
  name: string;
  email: string | null;
  phone: string | null;
  isActive: boolean;
}

export interface QuotationHeaderRecord {
  id: string;
  organizationId: string;
  customerId: string;
  contactId: string | null;
  primaryRfqId: string | null;
  quotationNumber: string;
  revisionNumber: number;
  displayNumber: string;
  supersedesQuotationId: string | null;
  status: QuotationStatus;
  customerNameSnapshot: string;
  customerGstinSnapshot: string | null;
  customerStateSnapshot: string | null;
  customerCountrySnapshot: string | null;
  billingAddressSnapshot: QuotationAddressSnapshot | null;
  shippingAddressSnapshot: QuotationAddressSnapshot | null;
  contactNameSnapshot: string | null;
  contactEmailSnapshot: string | null;
  contactPhoneSnapshot: string | null;
  issuerLegalNameSnapshot: string;
  issuerGstinSnapshot: string | null;
  issuerStateSnapshot: string | null;
  issuerCountrySnapshot: string | null;
  issuerAddressSnapshot: QuotationAddressSnapshot | null;
  currencyCode: string;
  exchangeRateToInr: string;
  issueDate: string | null;
  validityDays: number;
  validUntil: string | null;
  taxRegime: QuotationTaxRegime;
  gstSupplyType: QuotationGstSupplyType | null;
  placeOfSupplyState: string | null;
  headerDiscountType: QuotationDiscountType;
  headerDiscountValue: string;
  roundingStep: string;
  linesSubtotal: string;
  oneTimeToolingSubtotal: string;
  oneTimeChargesSubtotal: string;
  discountTotal: string;
  taxableSubtotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  taxTotal: string;
  roundingAdjustment: string;
  grandTotal: string;
  calculationHash: string | null;
  calculatedAt: Date | null;
  calculatedBy: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  submittedBy: string | null;
  submittedAt: Date | null;
  approvedBy: string | null;
  approvedAt: Date | null;
  approvalNotes: string | null;
  rejectedBy: string | null;
  rejectedAt: Date | null;
  rejectionReason: string | null;
  issuedBy: string | null;
  issuedAt: Date | null;
  sentBy: string | null;
  sentAt: Date | null;
  sentRecipientEmail: string | null;
  sentRemarks: string | null;
  acceptedBy: string | null;
  acceptedAt: Date | null;
  customerPoReference: string | null;
  customerAcceptanceDate: string | null;
  acceptanceRemarks: string | null;
  cancelledBy: string | null;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  expiredAt: Date | null;
  supersededBy: string | null;
  supersededAt: Date | null;
  revisionReason: string | null;
  internalNotes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface QuotationItemChargeRecord {
  id: string;
  quotationId: string;
  quotationItemId: string;
  chargeOrder: number;
  chargeCategory: QuotationChargeCategory;
  description: string;
  amount: string;
  hsnSacCode: string | null;
  taxTreatment: QuotationTaxTreatment;
  gstRatePct: string;
  discountEligible: boolean;
  allocatedHeaderDiscount: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  chargeTotal: string;
  createdAt: Date;
}

export interface QuotationItemRecord {
  id: string;
  quotationId: string;
  rfqId: string;
  rfqItemId: string;
  costingSheetId: string;
  costingQuantityBreakId: string | null;
  dfmReviewId: string;
  drawingRevisionId: string | null;
  lineNumber: number;
  customerPartNumber: string;
  partName: string;
  frozenDescription: string | null;
  drawingReference: string | null;
  drawingRevisionCode: string | null;
  uom: string;
  dfmNumber: string;
  sourceCostingNumber: string;
  sourceCostingVersion: number;
  sourceReferenceQty: string;
  sourceCalculationHash: string;
  sourceFormulaVersion: string;
  sourceEngineVersion: string;
  sourceApprovedBy: string | null;
  sourceApprovedAt: Date;
  quotedQuantity: string;
  unitSellingPrice: string;
  lineDiscountPct: string;
  oneTimeToolingAmount: string;
  oneTimeChargesAmount: string;
  hsnSacCode: string | null;
  gstRatePct: string;
  taxableAmount: string;
  taxAmount: string;
  lineTotal: string;
  commercialNotes: string | null;
  createdAt: Date;
  updatedAt: Date;
  charges: QuotationItemChargeRecord[];
}

export interface QuotationTermRecord {
  id: string;
  quotationId: string;
  clauseOrder: number;
  category: QuotationTermCategory;
  title: string;
  body: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface QuotationStatusHistoryRecord {
  id: string;
  quotationId: string;
  fromStatus: QuotationStatus | null;
  toStatus: QuotationStatus;
  actorUserId: string | null;
  reason: string | null;
  remarks: string | null;
  metadataJson: Record<string, unknown> | null;
  calculationHash: string | null;
  createdAt: Date;
}

export interface QuotationDocumentRecord {
  id: string;
  quotationId: string;
  documentId: string;
  documentKind: QuotationDocumentKind;
  revisionNumber: number;
  generatedAt: Date;
  generatedBy: string | null;
  isOfficialIssuedCopy: boolean;
  createdAt: Date;
  fileName: string | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
  sha256Checksum: string | null;
}

export interface QuotationDocumentStoredRecord {
  quotationDocumentId: string;
  quotationId: string;
  documentId: string;
  documentKind: QuotationDocumentKind;
  revisionNumber: number;
  generatedAt: Date;
  generatedBy: string | null;
  isOfficialIssuedCopy: boolean;
  createdAt: Date;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  storageProvider: StorageProviderName;
  storageKey: string;
  isActive: boolean;
  deletedAt: Date | null;
}

export interface CreateAndAttachQuotationDocumentRepoInput {
  quotationId: string;
  documentKind: QuotationDocumentKind;
  revisionNumber: number;
  generatedAt: Date;
  generatedBy: string;
  isOfficialIssuedCopy: boolean;
  originalFilename: string;
  storageProvider: StorageProviderName;
  storageKey: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
}

export interface AttachExistingOfficialPdfRepoInput {
  quotationId: string;
  documentId: string;
  revisionNumber: number;
  generatedAt: Date;
  generatedBy: string;
}

export interface QuotationRevisionSummaryRecord {
  id: string;
  quotationNumber: string;
  revisionNumber: number;
  displayNumber: string;
  status: QuotationStatus;
  supersedesQuotationId: string | null;
  supersededBy: string | null;
  supersededAt: Date | null;
  currencyCode: string;
  grandTotal: string;
  issuedAt: Date | null;
  acceptedAt: Date | null;
  createdAt: Date;
}

export interface QuotationListItemRecord {
  id: string;
  quotationNumber: string;
  revisionNumber: number;
  displayNumber: string;
  status: QuotationStatus;
  customerId: string;
  customerNameSnapshot: string;
  primaryRfqId: string | null;
  currencyCode: string;
  taxRegime: QuotationTaxRegime;
  taxableSubtotal: string;
  taxTotal: string;
  grandTotal: string;
  issueDate: string | null;
  validUntil: string | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface QuotationDetailRecord {
  header: QuotationHeaderRecord;
  items: QuotationItemRecord[];
  terms: QuotationTermRecord[];
  statusHistory: QuotationStatusHistoryRecord[];
  documents: QuotationDocumentRecord[];
  revisions: QuotationRevisionSummaryRecord[];
}

export interface QuotationScopeHint {
  id: string;
  organizationId?: string;
  quotationNumber: string;
  revisionNumber: number;
  customerId: string;
  contactId: string | null;
  primaryRfqId: string | null;
  status: QuotationStatus;
  itemRefs: Array<{
    id: string;
    rfqId: string;
    rfqItemId: string;
    costingSheetId: string;
    costingQuantityBreakId: string | null;
  }>;
}

export type QuotationSortField =
  | 'createdAt'
  | 'updatedAt'
  | 'quotationNumber'
  | 'status'
  | 'grandTotal'
  | 'issueDate'
  | 'validUntil';

export interface QuotationListFilters {
  page?: number;
  limit?: number;
  organizationId?: string;
  search?: string;
  customerId?: string;
  primaryRfqId?: string;
  rfqItemId?: string;
  status?: QuotationStatus;
  quotationNumber?: string;
  currencyCode?: string;
  createdFrom?: Date;
  createdTo?: Date;
  sortBy?: QuotationSortField;
  sortOrder?: 'asc' | 'desc';
}

export interface CreateQuotationHeaderRepoInput {
  organizationId: string;
  customerId: string;
  contactId: string | null;
  primaryRfqId: string | null;
  quotationNumber: string;
  revisionNumber: number;
  displayNumber: string;
  supersedesQuotationId: string | null;
  status: QuotationStatus;
  customerNameSnapshot: string;
  customerGstinSnapshot: string | null;
  customerStateSnapshot: string | null;
  customerCountrySnapshot: string | null;
  billingAddressSnapshot: QuotationAddressSnapshot | null;
  shippingAddressSnapshot: QuotationAddressSnapshot | null;
  contactNameSnapshot: string | null;
  contactEmailSnapshot: string | null;
  contactPhoneSnapshot: string | null;
  issuerLegalNameSnapshot: string;
  issuerGstinSnapshot: string | null;
  issuerStateSnapshot: string | null;
  issuerCountrySnapshot: string | null;
  issuerAddressSnapshot: QuotationAddressSnapshot | null;
  currencyCode: string;
  exchangeRateToInr: string;
  issueDate?: string | null;
  validityDays: number;
  validUntil?: string | null;
  taxRegime: QuotationTaxRegime;
  gstSupplyType: QuotationGstSupplyType | null;
  placeOfSupplyState: string | null;
  headerDiscountType: QuotationDiscountType;
  headerDiscountValue: string;
  roundingStep: string;
  linesSubtotal: string;
  oneTimeToolingSubtotal: string;
  oneTimeChargesSubtotal: string;
  discountTotal: string;
  taxableSubtotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  taxTotal: string;
  roundingAdjustment: string;
  grandTotal: string;
  calculationHash: string;
  calculatedAt: Date;
  calculatedBy: string;
  createdBy: string;
  updatedBy: string;
  revisionReason?: string | null;
  internalNotes?: string | null;
}

export type UpdateQuotationHeaderPatch = Partial<
  Omit<QuotationHeaderRecord, 'id' | 'quotationNumber' | 'revisionNumber' | 'createdAt'>
>;

export interface CreateQuotationItemRepoInput {
  quotationId: string;
  rfqId: string;
  rfqItemId: string;
  costingSheetId: string;
  costingQuantityBreakId: string | null;
  dfmReviewId: string;
  drawingRevisionId: string | null;
  lineNumber: number;
  customerPartNumber: string;
  partName: string;
  frozenDescription: string | null;
  drawingReference: string | null;
  drawingRevisionCode: string | null;
  uom: string;
  dfmNumber: string;
  sourceCostingNumber: string;
  sourceCostingVersion: number;
  sourceReferenceQty: string;
  sourceCalculationHash: string;
  sourceFormulaVersion: string;
  sourceEngineVersion: string;
  sourceApprovedBy: string | null;
  sourceApprovedAt: Date;
  quotedQuantity: string;
  unitSellingPrice: string;
  lineDiscountPct: string;
  oneTimeToolingAmount: string;
  oneTimeChargesAmount: string;
  hsnSacCode: string | null;
  gstRatePct: string;
  taxableAmount: string;
  taxAmount: string;
  lineTotal: string;
  commercialNotes: string | null;
}

export interface CreateQuotationItemChargeRepoInput {
  quotationId: string;
  quotationItemId: string;
  chargeOrder: number;
  chargeCategory: QuotationChargeCategory;
  description: string;
  amount: string;
  hsnSacCode: string | null;
  taxTreatment: QuotationTaxTreatment;
  gstRatePct: string;
  discountEligible: boolean;
  allocatedHeaderDiscount: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  chargeTotal: string;
}

export interface CreateQuotationTermRepoInput {
  quotationId: string;
  clauseOrder: number;
  category: QuotationTermCategory;
  title: string;
  body: string;
}

export interface AppendQuotationStatusHistoryInput {
  quotationId: string;
  fromStatus: QuotationStatus | null;
  toStatus: QuotationStatus;
  actorUserId: string;
  reason?: string | null;
  remarks?: string | null;
  metadataJson?: Record<string, unknown> | null;
  calculationHash?: string | null;
}

export interface QuotationRepositoryContract {
  findAuthorizedUserById(userId: string, tx?: DbExecutor): Promise<AuthenticatedUser | null>;
  findOrganizationForShare(tx: DbExecutor): Promise<OrganizationRecord | null>;
  findOrganizationForRead?(tx?: DbExecutor): Promise<OrganizationRecord | null>;
  findCustomerForShare(customerId: string, tx: DbExecutor): Promise<QuotationCustomerRecord | null>;
  findContactForShare(
    customerId: string,
    contactId: string,
    tx: DbExecutor,
  ): Promise<QuotationContactRecord | null>;
  readRfqIdsForItems(
    sortedItemIds: ReadonlyArray<string>,
    tx: DbExecutor,
  ): Promise<Array<{ rfqItemId: string; rfqId: string }>>;
  lockRfqsByIdsForShare(sortedRfqIds: ReadonlyArray<string>, tx: DbExecutor): Promise<RfqRecord[]>;
  lockRfqItemsByIdsForUpdate(
    sortedItemIds: ReadonlyArray<string>,
    tx: DbExecutor,
  ): Promise<RfqItemRecord[]>;

  findScopeHint(quotationId: string, tx?: DbExecutor): Promise<QuotationScopeHint | null>;
  lockHeaderByIdForUpdate(
    quotationId: string,
    tx: DbExecutor,
  ): Promise<QuotationHeaderRecord | null>;
  lockHeadersByNumberForUpdate(
    quotationNumber: string,
    tx: DbExecutor,
  ): Promise<QuotationHeaderRecord[]>;
  findMaxRevisionNumber(quotationNumber: string, tx: DbExecutor): Promise<number>;
  findDocumentByIdForShare(
    documentId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; fileName: string; mimeType: string; deletedAt: Date | null } | null>;

  createHeader(input: CreateQuotationHeaderRepoInput, tx: DbExecutor): Promise<QuotationHeaderRecord>;
  createItems(inputs: ReadonlyArray<CreateQuotationItemRepoInput>, tx: DbExecutor): Promise<QuotationItemRecord[]>;
  createItemCharges(
    inputs: ReadonlyArray<CreateQuotationItemChargeRepoInput>,
    tx: DbExecutor,
  ): Promise<QuotationItemChargeRecord[]>;
  createTerms(inputs: ReadonlyArray<CreateQuotationTermRepoInput>, tx: DbExecutor): Promise<QuotationTermRecord[]>;
  deleteItemsAndTermsForDraft(quotationId: string, tx: DbExecutor): Promise<void>;
  updateDraftHeader(
    quotationId: string,
    patch: UpdateQuotationHeaderPatch,
    tx: DbExecutor,
  ): Promise<QuotationHeaderRecord>;
  transitionHeaderStatus(
    quotationId: string,
    expectedFromStatuses: ReadonlyArray<QuotationStatus>,
    patch: UpdateQuotationHeaderPatch & { status: QuotationStatus },
    tx: DbExecutor,
  ): Promise<QuotationHeaderRecord>;
  appendStatusHistory(
    input: AppendQuotationStatusHistoryInput,
    tx: DbExecutor,
  ): Promise<QuotationStatusHistoryRecord>;

  findById(quotationId: string, tx?: DbExecutor): Promise<QuotationDetailRecord | null>;
  list(
    filters: QuotationListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: QuotationListItemRecord[]; meta: PaginationMeta }>;
  listRevisions(
    quotationNumber: string,
    tx?: DbExecutor,
  ): Promise<QuotationRevisionSummaryRecord[]>;
  listStatusHistory(
    quotationId: string,
    tx?: DbExecutor,
  ): Promise<QuotationStatusHistoryRecord[]>;
  listDocuments(quotationId: string, tx?: DbExecutor): Promise<QuotationDocumentRecord[]>;
  findQuotationDocumentWithStorage(
    quotationId: string,
    documentId: string,
    tx?: DbExecutor,
  ): Promise<QuotationDocumentStoredRecord | null>;
  createAndAttachQuotationDocument(
    input: CreateAndAttachQuotationDocumentRepoInput,
    tx: DbExecutor,
  ): Promise<QuotationDocumentRecord>;
  attachExistingOfficialPdfDocument(
    input: AttachExistingOfficialPdfRepoInput,
    tx: DbExecutor,
  ): Promise<QuotationDocumentRecord>;
  tryAcquireObjectAdvisoryLock(storageKey: string, tx: DbExecutor): Promise<boolean>;
  tryAcquireObjectSharedAdvisoryLock(storageKey: string, tx: DbExecutor): Promise<boolean>;
  existsDocumentByStorageKey(storageKey: string, tx?: DbExecutor): Promise<boolean>;
}

function getPgConstraintInfo(err: unknown): { code?: string; constraint?: string } {
  let cur: unknown = err;
  for (let depth = 0; depth < 4 && cur && typeof cur === 'object'; depth++) {
    const rec = cur as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (typeof rec.code === 'string') {
      return {
        code: rec.code,
        constraint: typeof rec.constraint === 'string' ? rec.constraint : undefined,
      };
    }
    cur = rec.cause;
  }
  return {};
}

export function translateQuotationDbError(err: unknown): never {
  const { code, constraint } = getPgConstraintInfo(err);

  if (code === '23505') {
    if (constraint === 'quotation_headers_num_rev_uq') {
      throw ApiError.conflict(
        'Quotation revision number already exists for this quotation number',
      );
    }
    if (constraint === 'quotation_headers_display_num_uq') {
      throw ApiError.conflict('Quotation display number already exists');
    }
    if (constraint === 'quotation_items_quote_line_uq') {
      throw ApiError.conflict('Duplicate quotation line number within quotation');
    }
    if (constraint === 'quotation_items_quote_rfq_item_uq') {
      throw ApiError.conflict('Duplicate RFQ item within quotation');
    }
    if (constraint === 'quotation_terms_quote_order_uq') {
      throw ApiError.conflict('Duplicate clause order within quotation terms');
    }
    if (constraint === 'quotation_item_charges_item_order_uq') {
      throw ApiError.conflict('Duplicate charge order within quotation item charges');
    }
    if (constraint === 'quotation_docs_official_pdf_uq') {
      throw ApiError.conflict('An official PDF copy already exists for this quotation revision');
    }
    throw ApiError.conflict('Quotation record conflicts with an existing unique constraint');
  }

  if (code === '23503' || code === '23001') {
    throw ApiError.conflict(
      constraint
        ? `Quotation foreign key integrity violation (${constraint})`
        : 'Referenced quotation, customer, RFQ, costing, or document record is invalid',
    );
  }

  if (code === '23514' || code === 'P0001') {
    throw ApiError.conflict(
      constraint
        ? `Quotation immutability or check constraint violation (${constraint})`
        : 'Quotation row violates a database immutability or check constraint',
    );
  }

  if (code === '22P02') {
    throw ApiError.badRequest('Invalid identifier or numeric format in quotation operation');
  }

  throw err;
}

function mapHeaderRow(row: typeof quotationHeaders.$inferSelect): QuotationHeaderRecord {
  return { ...row };
}

function mapChargeRow(row: typeof quotationItemCharges.$inferSelect): QuotationItemChargeRecord {
  return { ...row };
}

function mapItemRow(
  row: typeof quotationItems.$inferSelect,
  charges: QuotationItemChargeRecord[] = [],
): QuotationItemRecord {
  return {
    ...row,
    charges,
  };
}

function resolveSortColumns(sortBy?: QuotationSortField, sortOrder?: 'asc' | 'desc') {
  const dir = sortOrder === 'asc' ? asc : desc;
  switch (sortBy) {
    case 'quotationNumber':
      return [dir(quotationHeaders.quotationNumber), asc(quotationHeaders.revisionNumber), asc(quotationHeaders.id)];
    case 'status':
      return [dir(quotationHeaders.status), desc(quotationHeaders.createdAt), asc(quotationHeaders.id)];
    case 'grandTotal':
      return [dir(quotationHeaders.grandTotal), asc(quotationHeaders.id)];
    case 'issueDate':
      return [dir(quotationHeaders.issueDate), asc(quotationHeaders.id)];
    case 'validUntil':
      return [dir(quotationHeaders.validUntil), asc(quotationHeaders.id)];
    case 'updatedAt':
      return [dir(quotationHeaders.updatedAt), asc(quotationHeaders.id)];
    case 'createdAt':
    default:
      return [dir(quotationHeaders.createdAt), asc(quotationHeaders.id)];
  }
}

export class QuotationRepository implements QuotationRepositoryContract {
  constructor(private readonly getExecutor: () => DbExecutor = () => getDb()) {}

  async findAuthorizedUserById(
    userId: string,
    tx?: DbExecutor,
  ): Promise<AuthenticatedUser | null> {
    return userRepository.findAuthoritativeContextById(userId, tx ?? this.getExecutor());
  }

  async findOrganizationForShare(tx: DbExecutor): Promise<OrganizationRecord | null> {
    const [row] = await tx
      .select()
      .from(organizations)
      .orderBy(asc(organizations.createdAt))
      .for('share')
      .limit(1);
    return row ?? (await organizationRepository.getPrimary(tx));
  }

  async findOrganizationForRead(tx?: DbExecutor): Promise<OrganizationRecord | null> {
    return organizationRepository.getPrimary(tx ?? this.getExecutor());
  }

  async findCustomerForShare(
    customerId: string,
    tx: DbExecutor,
  ): Promise<QuotationCustomerRecord | null> {
    const [row] = await tx
      .select({
        id: customers.id,
        customerCode: customers.customerCode,
        name: customers.name,
        legalName: customers.legalName,
        gstin: customers.gstin,
        billingAddress: customers.billingAddress,
        billingCity: customers.billingCity,
        billingState: customers.billingState,
        billingCountry: customers.billingCountry,
        billingPostalCode: customers.billingPostalCode,
        shippingAddress: customers.shippingAddress,
        shippingCity: customers.shippingCity,
        shippingState: customers.shippingState,
        shippingCountry: customers.shippingCountry,
        shippingPostalCode: customers.shippingPostalCode,
        currency: customers.currency,
        paymentTerms: customers.paymentTerms,
        isActive: customers.isActive,
      })
      .from(customers)
      .where(eq(customers.id, customerId))
      .for('share')
      .limit(1);
    return row ?? null;
  }

  async findContactForShare(
    customerId: string,
    contactId: string,
    tx: DbExecutor,
  ): Promise<QuotationContactRecord | null> {
    const [row] = await tx
      .select({
        id: customerContacts.id,
        customerId: customerContacts.customerId,
        name: customerContacts.name,
        email: customerContacts.email,
        phone: customerContacts.phone,
        isActive: customerContacts.isActive,
      })
      .from(customerContacts)
      .where(and(eq(customerContacts.id, contactId), eq(customerContacts.customerId, customerId)))
      .for('share')
      .limit(1);
    return row ?? null;
  }

  async readRfqIdsForItems(
    sortedItemIds: ReadonlyArray<string>,
    tx: DbExecutor,
  ): Promise<Array<{ rfqItemId: string; rfqId: string }>> {
    if (sortedItemIds.length === 0) return [];
    const rows = await tx
      .select({
        rfqItemId: rfqItems.id,
        rfqId: rfqItems.rfqId,
      })
      .from(rfqItems)
      .where(inArray(rfqItems.id, [...sortedItemIds]))
      .orderBy(asc(rfqItems.id));
    return rows;
  }

  async lockRfqsByIdsForShare(
    sortedRfqIds: ReadonlyArray<string>,
    tx: DbExecutor,
  ): Promise<RfqRecord[]> {
    if (sortedRfqIds.length === 0) return [];
    return tx
      .select()
      .from(rfqs)
      .where(inArray(rfqs.id, [...sortedRfqIds]))
      .orderBy(asc(rfqs.id))
      .for('share');
  }

  async lockRfqItemsByIdsForUpdate(
    sortedItemIds: ReadonlyArray<string>,
    tx: DbExecutor,
  ): Promise<RfqItemRecord[]> {
    if (sortedItemIds.length === 0) return [];
    return tx
      .select()
      .from(rfqItems)
      .where(inArray(rfqItems.id, [...sortedItemIds]))
      .orderBy(asc(rfqItems.id))
      .for('update');
  }

  async findScopeHint(quotationId: string, tx?: DbExecutor): Promise<QuotationScopeHint | null> {
    const executor = tx ?? this.getExecutor();
    const [header] = await executor
      .select({
        id: quotationHeaders.id,
        organizationId: quotationHeaders.organizationId,
        quotationNumber: quotationHeaders.quotationNumber,
        revisionNumber: quotationHeaders.revisionNumber,
        customerId: quotationHeaders.customerId,
        contactId: quotationHeaders.contactId,
        primaryRfqId: quotationHeaders.primaryRfqId,
        status: quotationHeaders.status,
      })
      .from(quotationHeaders)
      .where(eq(quotationHeaders.id, quotationId))
      .limit(1);

    if (!header) {
      return null;
    }

    const itemRefs = await executor
      .select({
        id: quotationItems.id,
        rfqId: quotationItems.rfqId,
        rfqItemId: quotationItems.rfqItemId,
        costingSheetId: quotationItems.costingSheetId,
        costingQuantityBreakId: quotationItems.costingQuantityBreakId,
      })
      .from(quotationItems)
      .where(eq(quotationItems.quotationId, quotationId))
      .orderBy(asc(quotationItems.lineNumber), asc(quotationItems.rfqItemId));

    return {
      ...header,
      itemRefs,
    };
  }

  async lockHeaderByIdForUpdate(
    quotationId: string,
    tx: DbExecutor,
  ): Promise<QuotationHeaderRecord | null> {
    const [row] = await tx
      .select()
      .from(quotationHeaders)
      .where(eq(quotationHeaders.id, quotationId))
      .for('update')
      .limit(1);
    return row ? mapHeaderRow(row) : null;
  }

  async lockHeadersByNumberForUpdate(
    quotationNumber: string,
    tx: DbExecutor,
  ): Promise<QuotationHeaderRecord[]> {
    const rows = await tx
      .select()
      .from(quotationHeaders)
      .where(eq(quotationHeaders.quotationNumber, quotationNumber))
      .orderBy(asc(quotationHeaders.revisionNumber), asc(quotationHeaders.id))
      .for('update');
    return rows.map(mapHeaderRow);
  }

  async findMaxRevisionNumber(quotationNumber: string, tx: DbExecutor): Promise<number> {
    const [row] = await tx
      .select({
        maxRev: sql<number>`COALESCE(MAX(${quotationHeaders.revisionNumber}), 0)::int`,
      })
      .from(quotationHeaders)
      .where(eq(quotationHeaders.quotationNumber, quotationNumber));
    return row?.maxRev ?? 0;
  }

  async findDocumentByIdForShare(
    documentId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; fileName: string; mimeType: string; deletedAt: Date | null } | null> {
    const [row] = await tx
      .select({
        id: documents.id,
        fileName: documents.originalFilename,
        mimeType: documents.mimeType,
        deletedAt: documents.deletedAt,
      })
      .from(documents)
      .where(eq(documents.id, documentId))
      .for('share')
      .limit(1);
    return row ?? null;
  }

  private async assertParentQuotationsAreDraft(
    quotationIds: ReadonlyArray<string>,
    tx: DbExecutor,
  ): Promise<void> {
    const sortedIds = [...new Set(quotationIds)].sort((a, b) => a.localeCompare(b));
    if (sortedIds.length === 0) return;

    const parents = await tx
      .select({ id: quotationHeaders.id, status: quotationHeaders.status })
      .from(quotationHeaders)
      .where(inArray(quotationHeaders.id, sortedIds))
      .orderBy(asc(quotationHeaders.id))
      .for('share');

    const byId = new Map(parents.map((p) => [p.id, p]));
    for (const id of sortedIds) {
      const parent = byId.get(id);
      if (!parent) {
        throw ApiError.notFound(`Quotation header ${id} not found`);
      }
      if (parent.status !== 'DRAFT') {
        throw ApiError.conflict(
          `Cannot modify child items, charges, or terms when quotation status is ${parent.status}`,
        );
      }
    }
  }

  async createHeader(
    input: CreateQuotationHeaderRepoInput,
    tx: DbExecutor,
  ): Promise<QuotationHeaderRecord> {
    if (input.status !== 'DRAFT') {
      throw ApiError.conflict('New quotation records must be created in DRAFT status');
    }
    try {
      const [created] = await tx
        .insert(quotationHeaders)
        .values({
          organizationId: input.organizationId,
          customerId: input.customerId,
          contactId: input.contactId,
          primaryRfqId: input.primaryRfqId,
          quotationNumber: input.quotationNumber,
          revisionNumber: input.revisionNumber,
          displayNumber: input.displayNumber,
          supersedesQuotationId: input.supersedesQuotationId,
          status: input.status,
          customerNameSnapshot: input.customerNameSnapshot,
          customerGstinSnapshot: input.customerGstinSnapshot,
          customerStateSnapshot: input.customerStateSnapshot,
          customerCountrySnapshot: input.customerCountrySnapshot,
          billingAddressSnapshot: input.billingAddressSnapshot,
          shippingAddressSnapshot: input.shippingAddressSnapshot,
          contactNameSnapshot: input.contactNameSnapshot,
          contactEmailSnapshot: input.contactEmailSnapshot,
          contactPhoneSnapshot: input.contactPhoneSnapshot,
          issuerLegalNameSnapshot: input.issuerLegalNameSnapshot,
          issuerGstinSnapshot: input.issuerGstinSnapshot,
          issuerStateSnapshot: input.issuerStateSnapshot,
          issuerCountrySnapshot: input.issuerCountrySnapshot,
          issuerAddressSnapshot: input.issuerAddressSnapshot,
          currencyCode: input.currencyCode,
          exchangeRateToInr: input.exchangeRateToInr,
          issueDate: input.issueDate ?? null,
          validityDays: input.validityDays,
          validUntil: input.validUntil ?? null,
          taxRegime: input.taxRegime,
          gstSupplyType: input.gstSupplyType,
          placeOfSupplyState: input.placeOfSupplyState,
          headerDiscountType: input.headerDiscountType,
          headerDiscountValue: input.headerDiscountValue,
          roundingStep: input.roundingStep,
          linesSubtotal: input.linesSubtotal,
          oneTimeToolingSubtotal: input.oneTimeToolingSubtotal,
          oneTimeChargesSubtotal: input.oneTimeChargesSubtotal,
          discountTotal: input.discountTotal,
          taxableSubtotal: input.taxableSubtotal,
          cgstTotal: input.cgstTotal,
          sgstTotal: input.sgstTotal,
          igstTotal: input.igstTotal,
          taxTotal: input.taxTotal,
          roundingAdjustment: input.roundingAdjustment,
          grandTotal: input.grandTotal,
          calculationHash: input.calculationHash,
          calculatedAt: input.calculatedAt,
          calculatedBy: input.calculatedBy,
          createdBy: input.createdBy,
          updatedBy: input.updatedBy,
          revisionReason: input.revisionReason ?? null,
          internalNotes: input.internalNotes ?? null,
        })
        .returning();
      return mapHeaderRow(created);
    } catch (error) {
      translateQuotationDbError(error);
    }
  }

  async createItems(
    inputs: ReadonlyArray<CreateQuotationItemRepoInput>,
    tx: DbExecutor,
  ): Promise<QuotationItemRecord[]> {
    if (inputs.length === 0) return [];
    await this.assertParentQuotationsAreDraft(
      inputs.map((i) => i.quotationId),
      tx,
    );
    try {
      const inserted = await tx.insert(quotationItems).values([...inputs]).returning();
      return inserted.map((row) => mapItemRow(row, []));
    } catch (error) {
      translateQuotationDbError(error);
    }
  }

  async createItemCharges(
    inputs: ReadonlyArray<CreateQuotationItemChargeRepoInput>,
    tx: DbExecutor,
  ): Promise<QuotationItemChargeRecord[]> {
    if (inputs.length === 0) return [];
    await this.assertParentQuotationsAreDraft(
      inputs.map((i) => i.quotationId),
      tx,
    );
    try {
      const inserted = await tx.insert(quotationItemCharges).values([...inputs]).returning();
      return inserted.map(mapChargeRow);
    } catch (error) {
      translateQuotationDbError(error);
    }
  }

  async createTerms(
    inputs: ReadonlyArray<CreateQuotationTermRepoInput>,
    tx: DbExecutor,
  ): Promise<QuotationTermRecord[]> {
    if (inputs.length === 0) return [];
    await this.assertParentQuotationsAreDraft(
      inputs.map((i) => i.quotationId),
      tx,
    );
    try {
      const inserted = await tx.insert(quotationTerms).values([...inputs]).returning();
      return inserted.map((row) => ({ ...row }));
    } catch (error) {
      translateQuotationDbError(error);
    }
  }

  async deleteItemsAndTermsForDraft(quotationId: string, tx: DbExecutor): Promise<void> {
    await this.assertParentQuotationsAreDraft([quotationId], tx);
    try {
      await tx.delete(quotationItemCharges).where(eq(quotationItemCharges.quotationId, quotationId));
      await tx.delete(quotationItems).where(eq(quotationItems.quotationId, quotationId));
      await tx.delete(quotationTerms).where(eq(quotationTerms.quotationId, quotationId));
    } catch (error) {
      translateQuotationDbError(error);
    }
  }

  async updateDraftHeader(
    quotationId: string,
    patch: UpdateQuotationHeaderPatch,
    tx: DbExecutor,
  ): Promise<QuotationHeaderRecord> {
    assertDraftHeaderPatchSafe(patch as Record<string, unknown>);
    try {
      const [updated] = await tx
        .update(quotationHeaders)
        .set({
          ...patch,
          updatedAt: new Date(),
        })
        .where(and(eq(quotationHeaders.id, quotationId), eq(quotationHeaders.status, 'DRAFT')))
        .returning();
      if (!updated) {
        throw ApiError.conflict('Quotation could not be updated because it is no longer DRAFT');
      }
      return mapHeaderRow(updated);
    } catch (error) {
      translateQuotationDbError(error);
    }
  }

  async transitionHeaderStatus(
    quotationId: string,
    expectedFromStatuses: ReadonlyArray<QuotationStatus>,
    patch: UpdateQuotationHeaderPatch & { status: QuotationStatus },
    tx: DbExecutor,
  ): Promise<QuotationHeaderRecord> {
    assertValidQuotationTransitionPatch(
      expectedFromStatuses,
      patch as Record<string, unknown> & { status: QuotationStatus },
    );
    try {
      const [updated] = await tx
        .update(quotationHeaders)
        .set({
          ...patch,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(quotationHeaders.id, quotationId),
            inArray(quotationHeaders.status, [...expectedFromStatuses]),
          ),
        )
        .returning();

      if (!updated) {
        throw ApiError.conflict(
          'Quotation status transition conflict: concurrent state change detected',
        );
      }
      return mapHeaderRow(updated);
    } catch (error) {
      translateQuotationDbError(error);
    }
  }

  async appendStatusHistory(
    input: AppendQuotationStatusHistoryInput,
    tx: DbExecutor,
  ): Promise<QuotationStatusHistoryRecord> {
    try {
      const [inserted] = await tx
        .insert(quotationStatusHistory)
        .values({
          quotationId: input.quotationId,
          fromStatus: input.fromStatus,
          toStatus: input.toStatus,
          actorUserId: input.actorUserId,
          reason: input.reason ?? null,
          remarks: input.remarks ?? null,
          metadataJson: input.metadataJson ?? null,
          calculationHash: input.calculationHash ?? null,
        })
        .returning();
      return { ...inserted };
    } catch (error) {
      translateQuotationDbError(error);
    }
  }

  async findById(quotationId: string, tx?: DbExecutor): Promise<QuotationDetailRecord | null> {
    const executor = tx ?? this.getExecutor();
    const [headerRow] = await executor
      .select()
      .from(quotationHeaders)
      .where(eq(quotationHeaders.id, quotationId))
      .limit(1);

    if (!headerRow) {
      return null;
    }

    // Execute sequentially so transactional callers using a single pg.Client never queue concurrent client.query() calls.
    const itemRows = await executor
      .select()
      .from(quotationItems)
      .where(eq(quotationItems.quotationId, quotationId))
      .orderBy(asc(quotationItems.lineNumber), asc(quotationItems.id));
    const chargeRows = await executor
      .select()
      .from(quotationItemCharges)
      .where(eq(quotationItemCharges.quotationId, quotationId))
      .orderBy(asc(quotationItemCharges.quotationItemId), asc(quotationItemCharges.chargeOrder));
    const termRows = await executor
      .select()
      .from(quotationTerms)
      .where(eq(quotationTerms.quotationId, quotationId))
      .orderBy(asc(quotationTerms.clauseOrder), asc(quotationTerms.id));
    const historyRows = await this.listStatusHistory(quotationId, executor);
    const docRows = await this.listDocuments(quotationId, executor);
    const revRows = await this.listRevisions(headerRow.quotationNumber, executor);

    const chargesByItemId = new Map<string, QuotationItemChargeRecord[]>();
    for (const c of chargeRows) {
      const list = chargesByItemId.get(c.quotationItemId) ?? [];
      list.push(mapChargeRow(c));
      chargesByItemId.set(c.quotationItemId, list);
    }

    return {
      header: mapHeaderRow(headerRow),
      items: itemRows.map((item) => mapItemRow(item, chargesByItemId.get(item.id) ?? [])),
      terms: termRows.map((t) => ({ ...t })),
      statusHistory: historyRows,
      documents: docRows,
      revisions: revRows,
    };
  }

  async list(
    filters: QuotationListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: QuotationListItemRecord[]; meta: PaginationMeta }> {
    const executor = tx ?? this.getExecutor();
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
    const conditions: SQL[] = [];

    if (filters.organizationId) {
      conditions.push(eq(quotationHeaders.organizationId, filters.organizationId));
    }
    if (filters.customerId) {
      conditions.push(eq(quotationHeaders.customerId, filters.customerId));
    }
    if (filters.primaryRfqId) {
      conditions.push(eq(quotationHeaders.primaryRfqId, filters.primaryRfqId));
    }
    if (filters.rfqItemId) {
      conditions.push(
        exists(
          executor
            .select({ one: sql<number>`1` })
            .from(quotationItems)
            .where(
              and(
                eq(quotationItems.quotationId, quotationHeaders.id),
                eq(quotationItems.rfqItemId, filters.rfqItemId),
              ),
            ),
        ),
      );
    }
    if (filters.status) {
      conditions.push(eq(quotationHeaders.status, filters.status));
    }
    if (filters.quotationNumber) {
      conditions.push(eq(quotationHeaders.quotationNumber, filters.quotationNumber));
    }
    if (filters.currencyCode) {
      conditions.push(eq(quotationHeaders.currencyCode, filters.currencyCode.toUpperCase()));
    }
    if (filters.createdFrom) {
      conditions.push(gte(quotationHeaders.createdAt, filters.createdFrom));
    }
    if (filters.createdTo) {
      conditions.push(lte(quotationHeaders.createdAt, filters.createdTo));
    }
    if (filters.search && filters.search.trim().length > 0) {
      const pattern = `%${escapeIlikePattern(filters.search.trim())}%`;
      conditions.push(
        or(
          ilike(quotationHeaders.quotationNumber, pattern),
          ilike(quotationHeaders.displayNumber, pattern),
          ilike(quotationHeaders.customerNameSnapshot, pattern),
          ilike(quotationHeaders.customerPoReference, pattern),
        )!,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const [countRow] = await executor
      .select({ total: sql<number>`count(*)::int` })
      .from(quotationHeaders)
      .where(whereClause);
    const total = countRow?.total ?? 0;

    const rows = await executor
      .select({
        id: quotationHeaders.id,
        quotationNumber: quotationHeaders.quotationNumber,
        revisionNumber: quotationHeaders.revisionNumber,
        displayNumber: quotationHeaders.displayNumber,
        status: quotationHeaders.status,
        customerId: quotationHeaders.customerId,
        customerNameSnapshot: quotationHeaders.customerNameSnapshot,
        primaryRfqId: quotationHeaders.primaryRfqId,
        currencyCode: quotationHeaders.currencyCode,
        taxRegime: quotationHeaders.taxRegime,
        taxableSubtotal: quotationHeaders.taxableSubtotal,
        taxTotal: quotationHeaders.taxTotal,
        grandTotal: quotationHeaders.grandTotal,
        issueDate: quotationHeaders.issueDate,
        validUntil: quotationHeaders.validUntil,
        createdBy: quotationHeaders.createdBy,
        createdAt: quotationHeaders.createdAt,
        updatedAt: quotationHeaders.updatedAt,
      })
      .from(quotationHeaders)
      .where(whereClause)
      .orderBy(...resolveSortColumns(filters.sortBy, filters.sortOrder))
      .limit(limit)
      .offset((page - 1) * limit);

    return {
      items: rows,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async listRevisions(
    quotationNumber: string,
    tx?: DbExecutor,
  ): Promise<QuotationRevisionSummaryRecord[]> {
    const executor = tx ?? this.getExecutor();
    return executor
      .select({
        id: quotationHeaders.id,
        quotationNumber: quotationHeaders.quotationNumber,
        revisionNumber: quotationHeaders.revisionNumber,
        displayNumber: quotationHeaders.displayNumber,
        status: quotationHeaders.status,
        supersedesQuotationId: quotationHeaders.supersedesQuotationId,
        supersededBy: quotationHeaders.supersededBy,
        supersededAt: quotationHeaders.supersededAt,
        currencyCode: quotationHeaders.currencyCode,
        grandTotal: quotationHeaders.grandTotal,
        issuedAt: quotationHeaders.issuedAt,
        acceptedAt: quotationHeaders.acceptedAt,
        createdAt: quotationHeaders.createdAt,
      })
      .from(quotationHeaders)
      .where(eq(quotationHeaders.quotationNumber, quotationNumber))
      .orderBy(asc(quotationHeaders.revisionNumber), asc(quotationHeaders.id));
  }

  async listStatusHistory(
    quotationId: string,
    tx?: DbExecutor,
  ): Promise<QuotationStatusHistoryRecord[]> {
    const executor = tx ?? this.getExecutor();
    return executor
      .select()
      .from(quotationStatusHistory)
      .where(eq(quotationStatusHistory.quotationId, quotationId))
      .orderBy(asc(quotationStatusHistory.createdAt), asc(quotationStatusHistory.id));
  }

  async listDocuments(quotationId: string, tx?: DbExecutor): Promise<QuotationDocumentRecord[]> {
    const executor = tx ?? this.getExecutor();
    const rows = await executor
      .select({
        id: quotationDocuments.id,
        quotationId: quotationDocuments.quotationId,
        documentId: quotationDocuments.documentId,
        documentKind: quotationDocuments.documentKind,
        revisionNumber: quotationDocuments.revisionNumber,
        generatedAt: quotationDocuments.generatedAt,
        generatedBy: quotationDocuments.generatedBy,
        isOfficialIssuedCopy: quotationDocuments.isOfficialIssuedCopy,
        createdAt: quotationDocuments.createdAt,
        fileName: documents.originalFilename,
        mimeType: documents.mimeType,
        fileSizeBytes: documents.fileSizeBytes,
        sha256Checksum: documents.sha256Checksum,
      })
      .from(quotationDocuments)
      .leftJoin(documents, eq(quotationDocuments.documentId, documents.id))
      .where(eq(quotationDocuments.quotationId, quotationId))
      .orderBy(asc(quotationDocuments.createdAt), asc(quotationDocuments.id));
    return rows;
  }

  async findQuotationDocumentWithStorage(
    quotationId: string,
    documentId: string,
    tx?: DbExecutor,
  ): Promise<QuotationDocumentStoredRecord | null> {
    const executor = tx ?? this.getExecutor();
    const [row] = await executor
      .select({
        quotationDocumentId: quotationDocuments.id,
        quotationId: quotationDocuments.quotationId,
        documentId: quotationDocuments.documentId,
        documentKind: quotationDocuments.documentKind,
        revisionNumber: quotationDocuments.revisionNumber,
        generatedAt: quotationDocuments.generatedAt,
        generatedBy: quotationDocuments.generatedBy,
        isOfficialIssuedCopy: quotationDocuments.isOfficialIssuedCopy,
        createdAt: quotationDocuments.createdAt,
        fileName: documents.originalFilename,
        mimeType: documents.mimeType,
        fileSizeBytes: documents.fileSizeBytes,
        sha256Checksum: documents.sha256Checksum,
        storageProvider: documents.storageProvider,
        storageKey: documents.storageKey,
        isActive: documents.isActive,
        deletedAt: documents.deletedAt,
      })
      .from(quotationDocuments)
      .innerJoin(documents, eq(quotationDocuments.documentId, documents.id))
      .where(
        and(
          eq(quotationDocuments.quotationId, quotationId),
          eq(quotationDocuments.documentId, documentId),
        ),
      )
      .limit(1);

    if (!row) {
      return null;
    }

    return {
      ...row,
      storageProvider: (row.storageProvider as StorageProviderName) ?? 'local',
    };
  }

  async createAndAttachQuotationDocument(
    input: CreateAndAttachQuotationDocumentRepoInput,
    tx: DbExecutor,
  ): Promise<QuotationDocumentRecord> {
    try {
      const [docRow] = await tx
        .insert(documents)
        .values({
          originalFilename: input.originalFilename,
          storageProvider: input.storageProvider,
          storageKey: input.storageKey,
          mimeType: input.mimeType,
          fileSizeBytes: input.fileSizeBytes,
          sha256Checksum: input.sha256Checksum,
          uploadedBy: input.generatedBy,
          uploadedAt: input.generatedAt,
          isActive: true,
          deletedAt: null,
          deletedBy: null,
        })
        .returning();

      const [qdRow] = await tx
        .insert(quotationDocuments)
        .values({
          quotationId: input.quotationId,
          documentId: docRow.id,
          documentKind: input.documentKind,
          revisionNumber: input.revisionNumber,
          generatedAt: input.generatedAt,
          generatedBy: input.generatedBy,
          isOfficialIssuedCopy: input.isOfficialIssuedCopy,
        })
        .returning();

      return {
        id: qdRow.id,
        quotationId: qdRow.quotationId,
        documentId: qdRow.documentId,
        documentKind: qdRow.documentKind,
        revisionNumber: qdRow.revisionNumber,
        generatedAt: qdRow.generatedAt,
        generatedBy: qdRow.generatedBy,
        isOfficialIssuedCopy: qdRow.isOfficialIssuedCopy,
        createdAt: qdRow.createdAt,
        fileName: docRow.originalFilename,
        mimeType: docRow.mimeType,
        fileSizeBytes: docRow.fileSizeBytes,
        sha256Checksum: docRow.sha256Checksum,
      };
    } catch (error) {
      translateQuotationDbError(error);
    }
  }

  async attachExistingOfficialPdfDocument(
    input: AttachExistingOfficialPdfRepoInput,
    tx: DbExecutor,
  ): Promise<QuotationDocumentRecord> {
    try {
      const [existingLink] = await tx
        .select({ id: quotationDocuments.id })
        .from(quotationDocuments)
        .where(eq(quotationDocuments.documentId, input.documentId))
        .limit(1);
      if (existingLink) {
        throw ApiError.conflict('Referenced PDF document is already attached to a quotation');
      }

      const [qdRow] = await tx
        .insert(quotationDocuments)
        .values({
          quotationId: input.quotationId,
          documentId: input.documentId,
          documentKind: 'QUOTATION_PDF',
          revisionNumber: input.revisionNumber,
          generatedAt: input.generatedAt,
          generatedBy: input.generatedBy,
          isOfficialIssuedCopy: true,
        })
        .returning();

      const [docRow] = await tx
        .select({
          originalFilename: documents.originalFilename,
          mimeType: documents.mimeType,
          fileSizeBytes: documents.fileSizeBytes,
          sha256Checksum: documents.sha256Checksum,
        })
        .from(documents)
        .where(eq(documents.id, input.documentId))
        .limit(1);

      return {
        id: qdRow.id,
        quotationId: qdRow.quotationId,
        documentId: qdRow.documentId,
        documentKind: qdRow.documentKind,
        revisionNumber: qdRow.revisionNumber,
        generatedAt: qdRow.generatedAt,
        generatedBy: qdRow.generatedBy,
        isOfficialIssuedCopy: qdRow.isOfficialIssuedCopy,
        createdAt: qdRow.createdAt,
        fileName: docRow?.originalFilename ?? null,
        mimeType: docRow?.mimeType ?? null,
        fileSizeBytes: docRow?.fileSizeBytes ?? null,
        sha256Checksum: docRow?.sha256Checksum ?? null,
      };
    } catch (error) {
      translateQuotationDbError(error);
    }
  }

  async tryAcquireObjectAdvisoryLock(storageKey: string, tx: DbExecutor): Promise<boolean> {
    const [key1, key2] = deriveObjectAdvisoryLockKeys(storageKey);
    const result = await tx.execute<{ locked: boolean }>(
      sql`SELECT pg_try_advisory_xact_lock(${key1}::int4, ${key2}::int4) AS locked`,
    );
    const firstRow = result.rows[0] as { locked?: boolean } | undefined;
    return firstRow?.locked === true;
  }

  async tryAcquireObjectSharedAdvisoryLock(storageKey: string, tx: DbExecutor): Promise<boolean> {
    const [key1, key2] = deriveObjectAdvisoryLockKeys(storageKey);
    const result = await tx.execute<{ locked: boolean }>(
      sql`SELECT pg_try_advisory_xact_lock_shared(${key1}::int4, ${key2}::int4) AS locked`,
    );
    const firstRow = result.rows[0] as { locked?: boolean } | undefined;
    return firstRow?.locked === true;
  }

  async existsDocumentByStorageKey(storageKey: string, tx?: DbExecutor): Promise<boolean> {
    const executor = tx ?? this.getExecutor();
    const [row] = await executor
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.storageKey, storageKey))
      .limit(1);
    return Boolean(row);
  }
}

export const quotationRepository = new QuotationRepository();
