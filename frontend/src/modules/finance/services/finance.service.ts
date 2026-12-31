import { apiGet, apiGetPaginated, apiPost } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  EligiblePurchaseOrderLinesDto,
  EligibleSalesOrderLinesDto,
  FinanceDashboardDto,
  FinanceLookupsDto,
  FinancePaymentDto,
  PurchaseInvoiceDto,
  PurchaseInvoiceLineDto,
  SalesInvoiceDto,
  SalesInvoiceLineDto,
} from '../types/finance.types';

export const financeService = {
  getDashboard: () => apiGet<FinanceDashboardDto>(API_ENDPOINTS.FINANCE.DASHBOARD),
  getLookups: () => apiGet<FinanceLookupsDto>(API_ENDPOINTS.FINANCE.LOOKUPS),
  getEligibleSalesOrderLines: (salesOrderId: string) =>
    apiGet<EligibleSalesOrderLinesDto>(API_ENDPOINTS.FINANCE.eligibleSalesOrderLines(salesOrderId)),
  getEligiblePurchaseOrderLines: (purchaseOrderId: string) =>
    apiGet<EligiblePurchaseOrderLinesDto>(
      API_ENDPOINTS.FINANCE.eligiblePurchaseOrderLines(purchaseOrderId),
    ),

  listSalesInvoices: (params?: { page?: number; limit?: number; status?: string; search?: string }) =>
    apiGetPaginated<SalesInvoiceDto>(API_ENDPOINTS.FINANCE.SALES_INVOICES, { params }),
  getSalesInvoice: (id: string) =>
    apiGet<{ header: SalesInvoiceDto; lines: SalesInvoiceLineDto[] }>(
      API_ENDPOINTS.FINANCE.salesInvoiceDetail(id),
    ),
  createSalesInvoice: (body: unknown) =>
    apiPost<{ header: SalesInvoiceDto; lines: SalesInvoiceLineDto[] }>(
      API_ENDPOINTS.FINANCE.SALES_INVOICES,
      body,
    ),
  sendSalesInvoice: (id: string) =>
    apiPost<{ header: SalesInvoiceDto }>(API_ENDPOINTS.FINANCE.salesInvoiceSend(id), {}),
  cancelSalesInvoice: (id: string, reason: string) =>
    apiPost<{ header: SalesInvoiceDto }>(API_ENDPOINTS.FINANCE.salesInvoiceCancel(id), { reason }),

  listPurchaseInvoices: (params?: { page?: number; limit?: number; status?: string; search?: string }) =>
    apiGetPaginated<PurchaseInvoiceDto>(API_ENDPOINTS.FINANCE.PURCHASE_INVOICES, { params }),
  getPurchaseInvoice: (id: string) =>
    apiGet<{ header: PurchaseInvoiceDto; lines: PurchaseInvoiceLineDto[] }>(
      API_ENDPOINTS.FINANCE.purchaseInvoiceDetail(id),
    ),
  createPurchaseInvoice: (body: unknown) =>
    apiPost<{ header: PurchaseInvoiceDto; lines: PurchaseInvoiceLineDto[] }>(
      API_ENDPOINTS.FINANCE.PURCHASE_INVOICES,
      body,
    ),
  submitPurchaseInvoice: (id: string) =>
    apiPost<{ header: PurchaseInvoiceDto }>(API_ENDPOINTS.FINANCE.purchaseInvoiceSubmit(id), {}),
  approvePurchaseInvoice: (id: string, body: { overrideMismatch?: boolean; notes?: string }) =>
    apiPost<{ header: PurchaseInvoiceDto }>(API_ENDPOINTS.FINANCE.purchaseInvoiceApprove(id), body),
  cancelPurchaseInvoice: (id: string, reason: string) =>
    apiPost<{ header: PurchaseInvoiceDto }>(API_ENDPOINTS.FINANCE.purchaseInvoiceCancel(id), { reason }),

  listSalesPayments: (params?: { page?: number; limit?: number }) =>
    apiGetPaginated<FinancePaymentDto>(API_ENDPOINTS.FINANCE.SALES_PAYMENTS, { params }),
  recordSalesPayment: (body: unknown) =>
    apiPost<FinancePaymentDto>(API_ENDPOINTS.FINANCE.SALES_PAYMENTS, body),
  reverseSalesPayment: (id: string, reason: string) =>
    apiPost<FinancePaymentDto>(API_ENDPOINTS.FINANCE.salesPaymentReverse(id), { reason }),

  listVendorPayments: (params?: { page?: number; limit?: number }) =>
    apiGetPaginated<FinancePaymentDto>(API_ENDPOINTS.FINANCE.VENDOR_PAYMENTS, { params }),
  recordVendorPayment: (body: unknown) =>
    apiPost<FinancePaymentDto>(API_ENDPOINTS.FINANCE.VENDOR_PAYMENTS, body),
  reverseVendorPayment: (id: string, reason: string) =>
    apiPost<FinancePaymentDto>(API_ENDPOINTS.FINANCE.vendorPaymentReverse(id), { reason }),

  getReceivables: () => apiGet<SalesInvoiceDto[]>(API_ENDPOINTS.FINANCE.RECEIVABLES),
  getPayables: () => apiGet<PurchaseInvoiceDto[]>(API_ENDPOINTS.FINANCE.PAYABLES),
};
