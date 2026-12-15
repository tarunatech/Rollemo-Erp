export type EnquirySource =
  | 'EMAIL'
  | 'PHONE'
  | 'WEBSITE'
  | 'EXHIBITION'
  | 'REFERRAL'
  | 'DIRECT'
  | 'OTHER';

export type EnquiryPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export type EnquiryStatus =
  | 'NEW'
  | 'IN_REVIEW'
  | 'RFQ_CREATED'
  | 'DFM_PENDING'
  | 'COSTING_PENDING'
  | 'QUOTED'
  | 'WON'
  | 'LOST'
  | 'CLOSED'
  | 'CANCELLED';

export type EnquiryTerminalStatus = 'WON' | 'LOST' | 'CLOSED' | 'CANCELLED';

export type CommercialActivityType = 'CALL' | 'EMAIL' | 'MEETING' | 'NOTE' | 'STATUS_CHANGE';

export type EnquirySortField =
  | 'receivedAt'
  | 'createdAt'
  | 'updatedAt'
  | 'enquiryNumber'
  | 'priority'
  | 'status'
  | 'targetQuoteDate';

export type SortOrder = 'asc' | 'desc';

export interface EnquiryCustomerSummary {
  id: string;
  customerCode: string;
  name: string;
  isActive: boolean;
}

export interface EnquiryContactSummary {
  id: string;
  name: string;
  designation: string | null;
  email: string | null;
  phone: string | null;
  isActive: boolean;
}

export interface EnquiryAssigneeSummary {
  id: string;
  email: string;
}

export interface EnquiryRecord {
  id: string;
  enquiryNumber: string;
  customerId: string;
  contactId: string | null;
  subject: string;
  description: string | null;
  source: EnquirySource;
  priority: EnquiryPriority;
  status: EnquiryStatus;
  assignedToUserId: string | null;
  receivedAt: string;
  targetQuoteDate: string | null;
  closureReason: string | null;
  closedAt: string | null;
  closedByUserId: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EnquiryDetailRecord extends EnquiryRecord {
  customer: EnquiryCustomerSummary | null;
  contact: EnquiryContactSummary | null;
  assignedTo: EnquiryAssigneeSummary | null;
}

export interface CommercialActivityRecord {
  id: string;
  enquiryId: string | null;
  rfqId: string | null;
  activityType: CommercialActivityType;
  summary: string;
  details: string | null;
  occurredAt: string;
  createdByUserId: string | null;
  createdByEmail: string | null;
  createdAt: string;
}

export interface EnquiryDocumentRecord {
  id: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  storageProvider: string;
  uploadedBy: string;
  uploadedAt: string;
  isActive: boolean;
  ownerType: 'ENQUIRY';
  ownerId: string;
}

export interface EnquiryListFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: EnquiryStatus;
  priority?: EnquiryPriority;
  source?: EnquirySource;
  customerId?: string;
  assignedToUserId?: string;
  unassignedOnly?: boolean;
  receivedFrom?: string;
  receivedTo?: string;
  sortBy?: EnquirySortField;
  sortOrder?: SortOrder;
}

export interface EnquiryActivityListFilters {
  page?: number;
  limit?: number;
  activityType?: CommercialActivityType;
  sortOrder?: SortOrder;
}

export interface CreateEnquiryPayload {
  customerId: string;
  contactId?: string | null;
  subject: string;
  description?: string | null;
  source?: EnquirySource;
  priority?: EnquiryPriority;
  assignedToUserId?: string | null;
  receivedAt?: string;
  targetQuoteDate?: string | null;
}

export interface UpdateEnquiryPayload {
  customerId?: string;
  contactId?: string | null;
  subject?: string;
  description?: string | null;
  source?: EnquirySource;
  priority?: EnquiryPriority;
  receivedAt?: string;
  targetQuoteDate?: string | null;
}

export interface AssignEnquiryPayload {
  assignedToUserId: string | null;
}

export interface UpdateEnquiryStatusPayload {
  status: EnquiryStatus;
  reason?: string | null;
}

export interface CloseEnquiryPayload {
  status: EnquiryTerminalStatus;
  closureReason?: string | null;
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
}

export interface LinkedRfqSummary {
  id: string;
  rfqNumber: string;
  customerRfqRef: string | null;
  customerId: string;
  enquiryId: string | null;
  status: string;
  rfqDate: string;
  submissionDeadline: string | null;
  currency: string;
  createdAt: string;
}
