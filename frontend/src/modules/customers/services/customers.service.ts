import type { AxiosHeaders } from 'axios';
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
import type { ApiSuccessResponse } from '@/types/api.types';
import type {
  CreateCustomerContactPayload,
  CreateCustomerPayload,
  CustomerContactListFilters,
  CustomerContactRecord,
  CustomerDetailRecord,
  CustomerDocumentRecord,
  CustomerListFilters,
  CustomerRecord,
  RelatedEnquirySummary,
  RelatedQuotationSummary,
  RelatedRfqSummary,
  UpdateCustomerContactPayload,
  UpdateCustomerPayload,
} from '../types/customers.types';

export const customersService = {
  listCustomers(filters: CustomerListFilters): Promise<PaginatedResult<CustomerRecord>> {
    const params: Record<string, string | number | boolean> = {};
    if (filters.page !== undefined) params.page = filters.page;
    if (filters.limit !== undefined) params.limit = filters.limit;
    if (filters.search) params.search = filters.search;
    if (filters.customerType) params.customerType = filters.customerType;
    if (filters.isActive !== undefined) params.isActive = String(filters.isActive);
    if (filters.sortBy) params.sortBy = filters.sortBy;
    if (filters.sortOrder) params.sortOrder = filters.sortOrder;

    return apiGetPaginated<CustomerRecord>(API_ENDPOINTS.CUSTOMERS.LIST, { params });
  },

  getCustomer(customerId: string): Promise<CustomerDetailRecord> {
    return apiGet<CustomerDetailRecord>(API_ENDPOINTS.CUSTOMERS.detail(customerId));
  },

  createCustomer(payload: CreateCustomerPayload): Promise<CustomerRecord> {
    return apiPost<CustomerRecord, CreateCustomerPayload>(API_ENDPOINTS.CUSTOMERS.LIST, payload);
  },

  updateCustomer(customerId: string, payload: UpdateCustomerPayload): Promise<CustomerRecord> {
    return apiPatch<CustomerRecord, UpdateCustomerPayload>(
      API_ENDPOINTS.CUSTOMERS.detail(customerId),
      payload,
    );
  },

  listContacts(
    customerId: string,
    filters: CustomerContactListFilters = {},
  ): Promise<CustomerContactRecord[]> {
    const params: Record<string, string> = {};
    if (filters.isActive !== undefined) params.isActive = String(filters.isActive);
    if (filters.search) params.search = filters.search;

    return apiGet<CustomerContactRecord[]>(API_ENDPOINTS.CUSTOMERS.contacts(customerId), {
      params,
    });
  },

  createContact(
    customerId: string,
    payload: CreateCustomerContactPayload,
  ): Promise<CustomerContactRecord> {
    return apiPost<CustomerContactRecord, CreateCustomerContactPayload>(
      API_ENDPOINTS.CUSTOMERS.contacts(customerId),
      payload,
    );
  },

  updateContact(
    customerId: string,
    contactId: string,
    payload: UpdateCustomerContactPayload,
  ): Promise<CustomerContactRecord> {
    return apiPatch<CustomerContactRecord, UpdateCustomerContactPayload>(
      API_ENDPOINTS.CUSTOMERS.contactDetail(customerId, contactId),
      payload,
    );
  },

  setPrimaryContact(customerId: string, contactId: string): Promise<CustomerContactRecord> {
    return apiPatch<CustomerContactRecord>(
      API_ENDPOINTS.CUSTOMERS.setPrimaryContact(customerId, contactId),
    );
  },

  deactivateContact(customerId: string, contactId: string): Promise<CustomerContactRecord> {
    return apiPost<CustomerContactRecord>(
      API_ENDPOINTS.CUSTOMERS.deactivateContact(customerId, contactId),
    );
  },

  listDocuments(
    customerId: string,
    params: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResult<CustomerDocumentRecord>> {
    return apiGetPaginated<CustomerDocumentRecord>(API_ENDPOINTS.CUSTOMERS.documents(customerId), {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 25,
      },
    });
  },

  async uploadDocument(customerId: string, file: File): Promise<CustomerDocumentRecord> {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.post<ApiSuccessResponse<CustomerDocumentRecord>>(
      API_ENDPOINTS.CUSTOMERS.documents(customerId),
      formData,
      {
        // Clear the default application/json Content-Type so the browser generates the multipart boundary.
        headers: { 'Content-Type': undefined },
        transformRequest: (data: unknown, reqHeaders: AxiosHeaders) => {
          reqHeaders.delete('Content-Type');
          return data;
        },
      },
    );
    return response.data.data;
  },

  async downloadDocument(customerId: string, documentId: string, fileName: string): Promise<void> {
    const response = await apiClient.get<Blob>(
      API_ENDPOINTS.CUSTOMERS.documentDownload(customerId, documentId),
      { responseType: 'blob' },
    );
    const url = URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  deleteDocument(customerId: string, documentId: string): Promise<CustomerDocumentRecord> {
    return apiDelete<CustomerDocumentRecord>(
      API_ENDPOINTS.CUSTOMERS.documentDetail(customerId, documentId),
    );
  },

  listRelatedEnquiries(customerId: string): Promise<PaginatedResult<RelatedEnquirySummary>> {
    return apiGetPaginated<RelatedEnquirySummary>(API_ENDPOINTS.ENQUIRIES.LIST, {
      params: { customerId, page: 1, limit: 10 },
    });
  },

  listRelatedRfqs(customerId: string): Promise<PaginatedResult<RelatedRfqSummary>> {
    return apiGetPaginated<RelatedRfqSummary>(API_ENDPOINTS.RFQS.LIST, {
      params: { customerId, page: 1, limit: 10 },
    });
  },

  listRelatedQuotations(customerId: string): Promise<PaginatedResult<RelatedQuotationSummary>> {
    return apiGetPaginated<RelatedQuotationSummary>(API_ENDPOINTS.QUOTATIONS.LIST, {
      params: { customerId, page: 1, limit: 10 },
    });
  },
};
