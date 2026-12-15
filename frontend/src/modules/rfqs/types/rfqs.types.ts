import type { EnquiryStatus } from '@/modules/enquiries/types/enquiries.types';

export type RfqStatus =
  | 'DRAFT'
  | 'RECEIVED'
  | 'UNDER_REVIEW'
  | 'FEASIBILITY_PENDING'
  | 'COSTING_READY'
  | 'QUOTED'
  | 'CLOSED'
  | 'CANCELLED';

export type RfqItemStatus =
  | 'PENDING_REVIEW'
  | 'DFM_IN_PROGRESS'
  | 'DFM_APPROVED'
  | 'COSTED'
  | 'QUOTED'
  | 'CANCELLED';

export type RfqActivityType = 'CALL' | 'EMAIL' | 'MEETING' | 'NOTE' | 'STATUS_CHANGE';

export type RfqSortField =
  | 'rfqDate'
  | 'submissionDeadline'
  | 'createdAt'
  | 'updatedAt'
  | 'rfqNumber'
  | 'status';

export type SortOrder = 'asc' | 'desc';

export interface RfqCustomerSummary {
  id: string;
  customerCode: string;
  name: string;
  currency: string;
  isActive: boolean;
}

export interface RfqContactSummary {
  id: string;
  name: string;
  designation: string | null;
  email: string | null;
  phone: string | null;
  isActive: boolean;
}

export interface RfqEnquirySummary {
  id: string;
  enquiryNumber: string;
  subject: string;
  status: EnquiryStatus;
}

export interface RfqAssigneeSummary {
  id: string;
  email: string;
}

export interface RfqRecord {
  id: string;
  rfqNumber: string;
  customerRfqRef: string | null;
  customerId: string;
  enquiryId: string | null;
  contactId: string | null;
  rfqDate: string;
  submissionDeadline: string | null;
  status: RfqStatus;
  assignedToUserId: string | null;
  commercialTerms: string | null;
  deliveryExpectations: string | null;
  currency: string;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RfqItemRecord {
  id: string;
  rfqId: string;
  lineNumber: number;
  customerPartNumber: string;
  partName: string;
  description: string | null;
  materialSpec: string | null;
  quantity: string;
  uom: string;
  targetPrice: string | null;
  toolingType: string | null;
  technicalNotes: string | null;
  status: RfqItemStatus;
  createdAt: string;
  updatedAt: string;
}

export interface RfqListItemRecord extends RfqRecord {
  customer: RfqCustomerSummary | null;
  contact: RfqContactSummary | null;
  enquiry: RfqEnquirySummary | null;
  assignedTo: RfqAssigneeSummary | null;
}

export interface RfqDetailRecord extends RfqListItemRecord {
  items: RfqItemRecord[];
}

export interface RfqActivityRecord {
  id: string;
  enquiryId: string | null;
  rfqId: string | null;
  activityType: RfqActivityType;
  summary: string;
  details: string | null;
  occurredAt: string;
  createdByUserId: string | null;
  createdByEmail: string | null;
  createdAt: string;
}

export interface RfqDocumentRecord {
  id: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  storageProvider: string;
  uploadedBy: string;
  uploadedAt: string;
  isActive: boolean;
  ownerType: 'RFQ' | 'RFQ_ITEM';
  ownerId: string;
}

export interface RfqListFilters {
  page?: number;
  limit?: number;
  search?: string;
  customerId?: string;
  enquiryId?: string;
  status?: RfqStatus;
  assignedToUserId?: string;
  unassignedOnly?: boolean;
  rfqDateFrom?: string;
  rfqDateTo?: string;
  deadlineFrom?: string;
  deadlineTo?: string;
  sortBy?: RfqSortField;
  sortOrder?: SortOrder;
}

export interface RfqActivityListFilters {
  page?: number;
  limit?: number;
  activityType?: RfqActivityType;
  sortOrder?: SortOrder;
}

export interface CreateRfqItemPayload {
  customerPartNumber: string;
  partName: string;
  description?: string | null;
  materialSpec?: string | null;
  quantity: string;
  uom: string;
  targetPrice?: string | null;
  toolingType?: string | null;
  technicalNotes?: string | null;
}

export type UpdateRfqItemPayload = Partial<CreateRfqItemPayload>;

export interface CreateRfqPayload {
  customerId: string;
  enquiryId?: string | null;
  contactId?: string | null;
  customerRfqRef?: string | null;
  rfqDate?: string;
  submissionDeadline?: string | null;
  assignedToUserId?: string | null;
  commercialTerms?: string | null;
  deliveryExpectations?: string | null;
  currency?: string;
  items?: CreateRfqItemPayload[];
}

export interface ConvertEnquiryToRfqPayload {
  contactId?: string | null;
  customerRfqRef?: string | null;
  rfqDate?: string;
  submissionDeadline?: string | null;
  assignedToUserId?: string | null;
  commercialTerms?: string | null;
  deliveryExpectations?: string | null;
  currency?: string;
  items?: CreateRfqItemPayload[];
}

export interface UpdateRfqPayload {
  contactId?: string | null;
  customerRfqRef?: string | null;
  rfqDate?: string;
  submissionDeadline?: string | null;
  commercialTerms?: string | null;
  deliveryExpectations?: string | null;
  currency?: string;
}

export interface DfmQueueItemSummary {
  rfqItemId: string;
  rfqId: string;
  rfqNumber: string;
  rfqStatus: RfqStatus;
  lineNumber: number;
  customerPartNumber: string;
  partName: string;
  materialSpec: string | null;
  quantity: string;
  uom: string;
  toolingType: string | null;
  itemStatus: RfqItemStatus;
  activeReview: {
    id: string;
    dfmNumber: string;
    reviewCycleNumber: number;
    status: string;
    riskLevel: string | null;
    feasibilityOutcome: string | null;
    assignedEngineer: { id: string; email: string } | null;
    createdAt: string;
  } | null;
}

export interface RfqCostingSummaryItemRecord {
  rfqItemId: string;
  lineNumber: number;
  customerPartNumber: string;
  partName: string;
  quantity: string;
  uom: string;
  itemStatus: RfqItemStatus;
  approvedCosting: {
    id: string;
    costingNumber: string;
    versionNumber: number;
    dfmReviewId: string;
    drawingRevisionId: string | null;
    currencyCode: string;
    recommendedSellingPricePerUnit: string | null;
    totalBatchSellingValue: string | null;
    effectiveMarginPct: string | null;
    validityDays: number;
    paymentTerms: string | null;
    isEngineeringValid?: boolean;
    hasUnacknowledgedInvalidation?: boolean;
  } | null;
}

export interface RfqCostingSummaryRecord {
  rfq: {
    id: string;
    rfqNumber: string;
    status: string;
    customerId: string;
    customerName: string;
  };
  totals: {
    activeItemsCount: number;
    dfmApprovedItemsCount: number;
    costedItemsCount: number;
    validApprovedCostingsCount: number;
    staleApprovedCostingsCount: number;
    inFlightWorkingCostingsCount: number;
    readyForQuotation: boolean;
  };
  items: RfqCostingSummaryItemRecord[];
}

export interface RfqQuotationSummary {
  id: string;
  quotationNumber: string;
  revisionNumber: number;
  displayNumber: string;
  status: string;
  currencyCode: string;
  grandTotal: string;
  issueDate: string | null;
}
