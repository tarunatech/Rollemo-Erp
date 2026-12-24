import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { inventoryService } from '../services/inventory.service';

export function useInventoryDashboardQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.inventory.dashboard,
    queryFn: () => inventoryService.getDashboard(),
  });
}

export function useInventoryLookupsQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.inventory.lookups,
    queryFn: () => inventoryService.getLookups(),
  });
}

export function useInventoryItemsQuery(params: Record<string, unknown> = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.inventory.items(params),
    queryFn: () => inventoryService.listItems(params),
  });
}

export function useInventoryItemDetailQuery(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.inventory.itemDetail(id),
    queryFn: () => inventoryService.getItemDetail(id),
    enabled: Boolean(id),
  });
}

export function useInventoryLotsQuery(params: Record<string, unknown> = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.inventory.lots(params),
    queryFn: () => inventoryService.listLots(params),
  });
}

export function useInventoryLotDetailQuery(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.inventory.lotDetail(id),
    queryFn: () => inventoryService.getLotDetail(id),
    enabled: Boolean(id),
  });
}

export function useInventoryReceiptsQuery(params: Record<string, unknown> = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.inventory.receipts(params),
    queryFn: () => inventoryService.listReceipts(params),
  });
}

export function useInventoryReservationsQuery(params: Record<string, unknown> = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.inventory.reservations(params),
    queryFn: () => inventoryService.listReservations(params),
  });
}

export function useInventoryIssuesQuery(params: Record<string, unknown> = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.inventory.issues(params),
    queryFn: () => inventoryService.listIssues(params),
  });
}

export function useInventoryTransactionsSummaryQuery(params: Record<string, unknown> = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.inventory.transactionsSummary(params),
    queryFn: () => inventoryService.getTransactionsSummary(params),
  });
}

export function useInventoryLedgerQuery(params: Record<string, unknown> = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.inventory.ledger(params),
    queryFn: () => inventoryService.listLedger(params),
  });
}

export function useWorkOrderMaterialsQuery(workOrderId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.inventory.workOrderMaterials(workOrderId),
    queryFn: () => inventoryService.getWorkOrderMaterialRequirements(workOrderId),
    enabled: Boolean(workOrderId),
  });
}

export function useInventoryMutation<TArgs>(fn: (args: TArgs) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.inventory.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.reports.all });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
