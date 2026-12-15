export type CustomerType = 'PROSPECT' | 'ACTIVE_CUSTOMER';
export type CustomerSortField = 'createdAt' | 'updatedAt' | 'name' | 'customerCode';
export type SortDirection = 'asc' | 'desc';

export interface CustomerRecord {
  id: string;
  customerCode: string;
  name: string;
  legalName: string | null;
  customerType: CustomerType;
  gstin: string | null;
  taxRegistrationNumber: string | null;
  pan: string | null;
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
  creditDays: number | null;
  isActive: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerContactRecord {
  id: string;
  customerId: string;
  name: string;
  designation: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
  isActive: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerDetailRecord extends CustomerRecord {
  contacts: CustomerContactRecord[];
}

export interface CustomerListFilters {
  page?: number;
  limit?: number;
  search?: string;
  customerType?: CustomerType;
  isActive?: boolean;
  sortBy?: CustomerSortField;
  sortOrder?: SortDirection;
}

export interface CustomerContactListFilters {
  isActive?: boolean;
  search?: string;
}

export interface CreateCustomerPayload {
  customerCode: string;
  name: string;
  legalName?: string | null;
  customerType?: CustomerType;
  gstin?: string | null;
  taxRegistrationNumber?: string | null;
  pan?: string | null;
  billingAddress?: string | null;
  billingCity?: string | null;
  billingState?: string | null;
  billingCountry?: string;
  billingPostalCode?: string | null;
  shippingAddress?: string | null;
  shippingCity?: string | null;
  shippingState?: string | null;
  shippingCountry?: string | null;
  shippingPostalCode?: string | null;
  currency?: string;
  paymentTerms?: string | null;
  creditDays?: number | null;
  isActive?: boolean;
}

export type UpdateCustomerPayload = Partial<CreateCustomerPayload>;

export interface CreateCustomerContactPayload {
  name: string;
  designation?: string | null;
  email?: string | null;
  phone?: string | null;
  isPrimary?: boolean;
  isActive?: boolean;
}

export type UpdateCustomerContactPayload = Partial<CreateCustomerContactPayload>;

export interface CustomerDocumentRecord {
  id: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  storageProvider: string;
  uploadedBy: string;
  uploadedAt: string;
  isActive: boolean;
  ownerType: 'CUSTOMER';
  ownerId: string;
}

export interface RelatedEnquirySummary {
  id: string;
  enquiryNumber: string;
  subject: string;
  status: string;
  priority: string;
  receivedAt: string;
}

export interface RelatedRfqSummary {
  id: string;
  rfqNumber: string;
  customerRfqRef: string | null;
  status: string;
  rfqDate: string;
  submissionDeadline: string | null;
}

export interface RelatedQuotationSummary {
  id: string;
  quotationNumber: string;
  revisionNumber: number;
  displayNumber: string;
  status: string;
  currencyCode: string;
  grandTotal: string;
  issueDate: string | null;
}
