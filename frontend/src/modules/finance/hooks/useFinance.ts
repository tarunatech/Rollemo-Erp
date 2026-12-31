import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { financeService } from '../services/finance.service';

export function useFinanceDashboard() {
  return useQuery({
    queryKey: QUERY_KEYS.finance.dashboard(),
    queryFn: () => financeService.getDashboard(),
  });
}

export function useFinanceLookups() {
  return useQuery({
    queryKey: QUERY_KEYS.finance.lookups(),
    queryFn: () => financeService.getLookups(),
  });
}

export function useEligibleSalesOrderLines(salesOrderId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.finance.eligibleSalesOrderLines(salesOrderId),
    queryFn: () => financeService.getEligibleSalesOrderLines(salesOrderId),
    enabled: Boolean(salesOrderId),
  });
}

export function useEligiblePurchaseOrderLines(purchaseOrderId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.finance.eligiblePurchaseOrderLines(purchaseOrderId),
    queryFn: () => financeService.getEligiblePurchaseOrderLines(purchaseOrderId),
    enabled: Boolean(purchaseOrderId),
  });
}

export function useSalesInvoices(params?: { page?: number; limit?: number; status?: string; search?: string }) {
  return useQuery({
    queryKey: QUERY_KEYS.finance.salesInvoices(params),
    queryFn: () => financeService.listSalesInvoices(params),
  });
}

export function useSalesInvoiceDetail(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.finance.salesInvoiceDetail(id),
    queryFn: () => financeService.getSalesInvoice(id),
    enabled: Boolean(id),
  });
}

export function usePurchaseInvoices(params?: { page?: number; limit?: number; status?: string; search?: string }) {
  return useQuery({
    queryKey: QUERY_KEYS.finance.purchaseInvoices(params),
    queryFn: () => financeService.listPurchaseInvoices(params),
  });
}

export function usePurchaseInvoiceDetail(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.finance.purchaseInvoiceDetail(id),
    queryFn: () => financeService.getPurchaseInvoice(id),
    enabled: Boolean(id),
  });
}

export function useReceivables() {
  return useQuery({
    queryKey: QUERY_KEYS.finance.receivables(),
    queryFn: () => financeService.getReceivables(),
  });
}

export function usePayables() {
  return useQuery({
    queryKey: QUERY_KEYS.finance.payables(),
    queryFn: () => financeService.getPayables(),
  });
}

export function useSalesPayments() {
  return useQuery({
    queryKey: QUERY_KEYS.finance.salesPayments(),
    queryFn: () => financeService.listSalesPayments(),
  });
}

export function useVendorPayments() {
  return useQuery({
    queryKey: QUERY_KEYS.finance.vendorPayments(),
    queryFn: () => financeService.listVendorPayments(),
  });
}

export function useFinanceMutations() {
  const qc = useQueryClient();
  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.finance.root });
  };

  return {
    createSalesInvoice: useMutation({
      mutationFn: financeService.createSalesInvoice,
      onSuccess: invalidateAll,
    }),
    sendSalesInvoice: useMutation({
      mutationFn: financeService.sendSalesInvoice,
      onSuccess: invalidateAll,
    }),
    cancelSalesInvoice: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        financeService.cancelSalesInvoice(id, reason),
      onSuccess: invalidateAll,
    }),
    createPurchaseInvoice: useMutation({
      mutationFn: financeService.createPurchaseInvoice,
      onSuccess: invalidateAll,
    }),
    submitPurchaseInvoice: useMutation({
      mutationFn: financeService.submitPurchaseInvoice,
      onSuccess: invalidateAll,
    }),
    approvePurchaseInvoice: useMutation({
      mutationFn: ({ id, overrideMismatch, notes }: { id: string; overrideMismatch?: boolean; notes?: string }) =>
        financeService.approvePurchaseInvoice(id, { overrideMismatch, notes }),
      onSuccess: invalidateAll,
    }),
    cancelPurchaseInvoice: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        financeService.cancelPurchaseInvoice(id, reason),
      onSuccess: invalidateAll,
    }),
    recordSalesPayment: useMutation({
      mutationFn: financeService.recordSalesPayment,
      onSuccess: invalidateAll,
    }),
    reverseSalesPayment: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        financeService.reverseSalesPayment(id, reason),
      onSuccess: invalidateAll,
    }),
    recordVendorPayment: useMutation({
      mutationFn: financeService.recordVendorPayment,
      onSuccess: invalidateAll,
    }),
    reverseVendorPayment: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        financeService.reverseVendorPayment(id, reason),
      onSuccess: invalidateAll,
    }),
  };
}
