export type QuotationStatus =
  | 'DRAFT'
  | 'SUBMITTED_FOR_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'ISSUED'
  | 'SENT'
  | 'ACCEPTED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'SUPERSEDED';

export type QuotationTaxRegime = 'GST' | 'NONE';

export type QuotationGstSupplyType =
  | 'INTRA_STATE'
  | 'INTER_STATE'
  | 'EXPORT_ZERO_RATED'
  | 'EXEMPT';

export type QuotationDiscountType = 'NONE' | 'PERCENTAGE' | 'FIXED_AMOUNT';
export type QuotationTaxTreatment = 'TAXABLE' | 'EXEMPT' | 'EXPORT_ZERO_RATED';
export type QuotationChargeCategory = 'TOOLING' | 'OTHER';
export type QuotationDocumentKind = 'QUOTATION_PDF' | 'COMMERCIAL_ANNEXURE';

export type QuotationTermCategory =
  | 'PAYMENT'
  | 'DELIVERY'
  | 'WARRANTY'
  | 'PACKING'
  | 'INSPECTION'
  | 'FREIGHT'
  | 'VALIDITY'
  | 'TAX_STATUTORY'
  | 'GENERAL';

export interface QuotationAddressSnapshot {
  addressLine?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  postalCode?: string | null;
}

export interface QuotationChargeTaxClassification {
  taxTreatment: QuotationTaxTreatment;
  hsnSacCode: string | null;
  gstRatePct: string;
  discountEligible?: boolean;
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
  calculatedAt: string | null;
  calculatedBy: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  approvalNotes: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  issuedBy: string | null;
  issuedAt: string | null;
  sentBy: string | null;
  sentAt: string | null;
  sentRecipientEmail: string | null;
  sentRemarks: string | null;
  acceptedBy: string | null;
  acceptedAt: string | null;
  customerPoReference: string | null;
  customerAcceptanceDate: string | null;
  acceptanceRemarks: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  expiredAt: string | null;
  supersededBy: string | null;
  supersededAt: string | null;
  revisionReason: string | null;
  internalNotes: string | null;
  createdAt: string;
  updatedAt: string;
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
  createdAt: string;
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
  sourceApprovedAt: string;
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
  createdAt: string;
  updatedAt: string;
  charges: QuotationItemChargeRecord[];
}

export interface QuotationTermRecord {
  id: string;
  quotationId: string;
  clauseOrder: number;
  category: QuotationTermCategory;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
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
  createdAt: string;
}

export interface QuotationDocumentRecord {
  id: string;
  quotationId: string;
  documentId: string;
  documentKind: QuotationDocumentKind;
  revisionNumber: number;
  generatedAt: string;
  generatedBy: string | null;
  isOfficialIssuedCopy: boolean;
  createdAt: string;
  fileName: string | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
  sha256Checksum: string | null;
}

export interface QuotationRevisionSummaryRecord {
  id: string;
  quotationNumber: string;
  revisionNumber: number;
  displayNumber: string;
  status: QuotationStatus;
  supersedesQuotationId: string | null;
  supersededBy: string | null;
  supersededAt: string | null;
  currencyCode: string;
  grandTotal: string;
  issuedAt: string | null;
  acceptedAt: string | null;
  createdAt: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface QuotationDetailRecord {
  header: QuotationHeaderRecord;
  items: QuotationItemRecord[];
  terms: QuotationTermRecord[];
  statusHistory: QuotationStatusHistoryRecord[];
  documents: QuotationDocumentRecord[];
  revisions: QuotationRevisionSummaryRecord[];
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
  search?: string;
  customerId?: string;
  primaryRfqId?: string;
  rfqItemId?: string;
  status?: QuotationStatus | '';
  quotationNumber?: string;
  currencyCode?: string;
  createdFrom?: string;
  createdTo?: string;
  sortBy?: QuotationSortField;
  sortOrder?: 'asc' | 'desc';
}

export interface QuotationTermInputPayload {
  clauseOrder?: number;
  category: QuotationTermCategory;
  title: string;
  body: string;
}

export interface QuotationLineCommandPayload {
  lineNumber?: number;
  rfqItemId: string;
  costingQuantityBreakId?: string | null;
  quotedQuantity?: string;
  unitSellingPrice?: string;
  lineDiscountPct?: string;
  hsnSacCode?: string | null;
  gstRatePct?: string;
  taxTreatment?: QuotationTaxTreatment;
  oneTimeToolingAmount?: string;
  oneTimeToolingDescription?: string | null;
  oneTimeToolingTax?: QuotationChargeTaxClassification | null;
  oneTimeChargesAmount?: string;
  oneTimeChargesDescription?: string | null;
  oneTimeChargesTax?: QuotationChargeTaxClassification | null;
  drawingReference?: string | null;
  commercialNotes?: string | null;
}

export interface CreateQuotationPayload {
  customerId: string;
  contactId?: string | null;
  primaryRfqId?: string | null;
  currencyCode?: string;
  exchangeRateToInr?: string;
  validityDays?: number;
  taxRegime?: QuotationTaxRegime;
  gstSupplyType?: QuotationGstSupplyType | null;
  placeOfSupplyState?: string | null;
  supplyTypeOverrideReason?: string | null;
  headerDiscountType?: QuotationDiscountType;
  headerDiscountValue?: string;
  roundingStep?: string;
  internalNotes?: string | null;
  items: QuotationLineCommandPayload[];
  terms?: QuotationTermInputPayload[];
}

export interface UpdateDraftQuotationPayload {
  contactId?: string | null;
  primaryRfqId?: string | null;
  currencyCode?: string;
  exchangeRateToInr?: string;
  validityDays?: number;
  taxRegime?: QuotationTaxRegime;
  gstSupplyType?: QuotationGstSupplyType | null;
  placeOfSupplyState?: string | null;
  supplyTypeOverrideReason?: string | null;
  headerDiscountType?: QuotationDiscountType;
  headerDiscountValue?: string;
  roundingStep?: string;
  internalNotes?: string | null;
  items?: QuotationLineCommandPayload[];
  terms?: QuotationTermInputPayload[];
}

export interface ReviseQuotationPayload extends UpdateDraftQuotationPayload {
  reason: string;
}
