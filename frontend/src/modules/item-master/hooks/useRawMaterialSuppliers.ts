import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { itemMasterService } from '../services/itemMaster.service';
import type {
  CreateRawMaterialSupplierPayload,
  RawMaterialSuppliersListParams,
  UpdateRawMaterialSupplierPayload,
} from '../types/itemMaster.types';
import { extractApiErrorMessage } from './useRawMaterials';

export function useRawMaterialSuppliers(
  rawMaterialId: string | undefined,
  params: RawMaterialSuppliersListParams = {},
  enabled = true,
) {
  return useQuery({
    queryKey: QUERY_KEYS.itemMaster.rawMaterialSuppliers.list(
      rawMaterialId ?? '',
      params as Record<string, unknown>,
    ),
    queryFn: () => itemMasterService.listRawMaterialSuppliers(rawMaterialId!, params),
    enabled: Boolean(rawMaterialId) && enabled,
    staleTime: CACHE_POLICIES.STATIC.staleTime,
    gcTime: CACHE_POLICIES.STATIC.gcTime,
  });
}

export function useCreateRawMaterialSupplier(rawMaterialId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateRawMaterialSupplierPayload) =>
      itemMasterService.createRawMaterialSupplier(rawMaterialId, payload),
    onSuccess: () => {
      toast.success('Supplier association added.');
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterialSuppliers.lists(rawMaterialId),
      });
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterials.detail(rawMaterialId),
      });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to add supplier association.'));
    },
  });
}

export function useUpdateRawMaterialSupplier(rawMaterialId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      supplierId,
      payload,
    }: {
      supplierId: string;
      payload: UpdateRawMaterialSupplierPayload;
    }) => itemMasterService.updateRawMaterialSupplier(rawMaterialId, supplierId, payload),
    onSuccess: () => {
      toast.success('Supplier association updated.');
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterialSuppliers.lists(rawMaterialId),
      });
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterials.detail(rawMaterialId),
      });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to update supplier association.'));
    },
  });
}
