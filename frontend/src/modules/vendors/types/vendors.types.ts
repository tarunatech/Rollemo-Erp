import type { AuditLogItem } from '@/modules/admin/types/admin.types';

export type VendorStatus = 'ACTIVE' | 'INACTIVE';
export type VendorType =
  | 'MANUFACTURER'
  | 'DISTRIBUTOR'
  | 'SERVICE_PROVIDER'
  | 'JOB_WORK'
  | 'TRADER'
  | 'OTHER';
export type VendorAddressType = 'REGISTERED' | 'BILLING' | 'OFFICE' | 'OTHER';
export type MsmeCategory = 'MICRO' | 'SMALL' | 'MEDIUM';
export type PaymentMethod = 'NEFT' | 'RTGS' | 'IMPS' | 'CHEQUE' | 'UPI' | 'WIRE' | 'OTHER';
export type VendorDocumentCategory =
  | 'GST_CERTIFICATE'
  | 'PAN_CARD'
  | 'MSME_CERTIFICATE'
  | 'COMPANY_REGISTRATION'
  | 'BANK_DETAILS'
  | 'OTHER';

export interface VendorCategory {lb
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
}

export interface VendorListItem {
  id: string;
  vendorCode: string;
  legalName: string;
  displayName: string;
  categoryId: string;
  categoryName: string;
  vendorType: VendorType;
  gstin: string | null;
  status: VendorStatus;
  primaryContactName: string | null;
  primaryContactPhone: string | null;
  primaryCity: string | null;
  primaryState: string | null;
  createdAt: string;
}

export interface VendorContact {
  id: string;
  vendorId: string;
  name: string;
  designation: string | null;
  department: string | null;
  email: string | null;
  mobile: string | null;
  alternatePhone: string | null;
  isPrimary: boolean;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VendorAddress {
  id: string;
  vendorId: string;
  addressType: VendorAddressType;
  addressLine1: string;
  addressLine2: string | null;
  country: string;
  state: string;
  city: string;
  district: string | null;
  pinCode: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VendorBankAccount {
  id: string;
  vendorId: string;
  bankName: string;
  branchName: string | null;
  accountHolderName: string;
  accountNumber: string;
  ifscCode: string;
  isPrimary: boolean;
  isActive: boolean;
  isMasked?: boolean;
}

export interface VendorDocument {
  id: string;
  module: string;
  entityType: string;
  entityId: string;
  documentCategory: VendorDocumentCategory;
  originalFileName: string;
  mimeType: string;
  sizeBytes: number;
  revision: number;
  uploadedBy: string | null;
  uploadedByEmail: string | null;
  createdAt: string;
}

export interface VendorDetail {
  id: string;
  vendorCode: string;
  legalName: string;
  displayName: string;
  categoryId: string;
  vendorType: VendorType;
  description: string | null;
  website: string | null;
  registrationDate: string | null;
  status: VendorStatus;
  statusReason: string | null;
  remarks: string | null;
  gstin: string | null;
  pan: string | null;
  cin: string | null;
  msmeNumber: string | null;
  msmeCategory: MsmeCategory | null;
  otherRegistrations: string | null;
  defaultCurrency: string;
  paymentTerms: string | null;
  creditPeriodDays: number;
  preferredPaymentMethod: PaymentMethod | null;
  taxInfo: string | null;
  tdsApplicable: boolean;
  commercialRemarks: string | null;
  createdAt: string;
  updatedAt: string;
  category: VendorCategory | null;
  contacts: VendorContact[];  
  addresses: VendorAddress[];
  bankAccounts: VendorBankAccount[];
  documents: VendorDocument[];
  activityHistory: AuditLogItem[];
  procurementSummary?: {
    totalPurchaseOrders: number | null;
    activePurchaseOrders: number | null;
    totalGrns: number | null;
    recentPurchaseOrders: Array<{
      id: string;
      poNumber: string;
      status: string;
      orderDate: string;
      grandTotalAmount: string;
      currencyCode: string;
    }>;
  } | null;
}
