import {
  apiClient,
  apiDelete,
  apiGet,
  apiGetPaginated,
  apiPatch,
  apiPost,
  type PaginatedResult,
} from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  MsmeCategory,
  PaymentMethod,
  VendorAddress,
  VendorAddressType,
  VendorBankAccount,
  VendorCategory,
  VendorContact,
  VendorDetail,
  VendorDocument,
  VendorDocumentCategory,
  VendorListItem,
  VendorStatus,
  VendorType,
} from '../types/vendors.types';

export interface ListVendorsParams {
  page?: number;
  limit?: number;
  search?: string;
  categoryId?: string;
  status?: VendorStatus;
  city?: string;
  state?: string;
  gstin?: string;
  vendorCode?: string;
  sortBy?: 'displayName' | 'vendorCode' | 'createdAt' | 'status';
  sortOrder?: 'asc' | 'desc';
}

export interface CreateVendorPayload {
  legalName: string;
  displayName: string;
  categoryId: string;
  vendorType: VendorType;
  description?: string | null;
  website?: string | null;
  registrationDate?: string | null;
  remarks?: string | null;
  gstin?: string | null;
  pan?: string | null;
  cin?: string | null;
  msmeNumber?: string | null;
  msmeCategory?: MsmeCategory | null;
  otherRegistrations?: string | null;
  defaultCurrency: string;
  paymentTerms?: string | null;
  creditPeriodDays: number;
  preferredPaymentMethod?: PaymentMethod | null;
  taxInfo?: string | null;
  tdsApplicable: boolean;
  commercialRemarks?: string | null;
  contacts?: Array<{
    name: string;
    designation?: string | null;
    department?: string | null;
    email?: string | null;
    mobile?: string | null;
    alternatePhone?: string | null;
    isPrimary: boolean;
    remarks?: string | null;
  }>;
  addresses?: Array<{
    addressType: VendorAddressType;
    addressLine1: string;
    addressLine2?: string | null;
    country: string;
    state: string;
    city: string;
    district?: string | null;
    pinCode: string;
    isDefault: boolean;
  }>;
}

export const vendorsService = {
  listCategories(): Promise<VendorCategory[]> {
    return apiGet<VendorCategory[]>(API_ENDPOINTS.VENDORS.CATEGORIES);
  },

  listVendors(params: ListVendorsParams): Promise<PaginatedResult<VendorListItem>> {
    return apiGetPaginated<VendorListItem>(API_ENDPOINTS.VENDORS.LIST, { params });
  },

  getVendor(vendorId: string): Promise<VendorDetail> {
    return apiGet<VendorDetail>(API_ENDPOINTS.VENDORS.detail(vendorId));
  },

  createVendor(payload: CreateVendorPayload): Promise<VendorDetail> {
    return apiPost<VendorDetail>(API_ENDPOINTS.VENDORS.LIST, payload);
  },

  updateVendor(
    vendorId: string,
    payload: Partial<Omit<CreateVendorPayload, 'contacts' | 'addresses'>>,
  ): Promise<VendorDetail> {
    return apiPatch<VendorDetail>(API_ENDPOINTS.VENDORS.detail(vendorId), payload);
  },

  updateVendorStatus(
    vendorId: string,
    status: VendorStatus,
    reason?: string | null,
  ): Promise<VendorDetail> {
    return apiPatch<VendorDetail>(API_ENDPOINTS.VENDORS.status(vendorId), { status, reason });
  },

  addContact(
    vendorId: string,
    payload: Omit<VendorContact, 'id' | 'vendorId' | 'createdAt' | 'updatedAt'>,
  ): Promise<VendorContact> {
    return apiPost<VendorContact>(API_ENDPOINTS.VENDORS.contacts(vendorId), payload);
  },

  updateContact(
    vendorId: string,
    contactId: string,
    payload: Partial<Omit<VendorContact, 'id' | 'vendorId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<VendorContact> {
    return apiPatch<VendorContact>(
      API_ENDPOINTS.VENDORS.contactDetail(vendorId, contactId),
      payload,
    );
  },

  deleteContact(vendorId: string, contactId: string): Promise<{ deleted: boolean }> {
    return apiDelete<{ deleted: boolean }>(
      API_ENDPOINTS.VENDORS.contactDetail(vendorId, contactId),
    );
  },

  addAddress(
    vendorId: string,
    payload: Omit<VendorAddress, 'id' | 'vendorId' | 'createdAt' | 'updatedAt'>,
  ): Promise<VendorAddress> {
    return apiPost<VendorAddress>(API_ENDPOINTS.VENDORS.addresses(vendorId), payload);
  },

  deleteAddress(vendorId: string, addressId: string): Promise<{ deleted: boolean }> {
    return apiDelete<{ deleted: boolean }>(
      API_ENDPOINTS.VENDORS.addressDetail(vendorId, addressId),
    );
  },

  addBankAccount(
    vendorId: string,
    payload: {
      bankName: string;
      branchName?: string | null;
      accountHolderName: string;
      accountNumber: string;
      ifscCode: string;
      isPrimary: boolean;
      isActive?: boolean;
    },
  ): Promise<VendorBankAccount> {
    return apiPost<VendorBankAccount>(API_ENDPOINTS.VENDORS.bankAccounts(vendorId), payload);
  },

  deleteBankAccount(vendorId: string, bankAccountId: string): Promise<{ deleted: boolean }> {
    return apiDelete<{ deleted: boolean }>(
      API_ENDPOINTS.VENDORS.bankAccountDetail(vendorId, bankAccountId),
    );
  },

  uploadDocument(
    vendorId: string,
    payload: {
      documentCategory: VendorDocumentCategory;
      fileName: string;
      mimeType: string;
      contentBase64: string;
    },
  ): Promise<VendorDocument> {
    return apiPost<VendorDocument>(API_ENDPOINTS.VENDORS.documents(vendorId), payload);
  },

  deleteDocument(vendorId: string, documentId: string): Promise<{ deleted: boolean }> {
    return apiDelete<{ deleted: boolean }>(
      API_ENDPOINTS.VENDORS.documentDetail(vendorId, documentId),
    );
  },

  async downloadDocument(documentId: string, fileName: string): Promise<void> {
    const response = await apiClient.get<Blob>(API_ENDPOINTS.DOCUMENTS.download(documentId), {
      responseType: 'blob',
    });
    const url = URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },
};
