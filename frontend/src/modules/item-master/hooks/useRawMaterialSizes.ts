import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { itemMasterService } from '../services/itemMaster.service';
import type {
  CreateRawMaterialSizesPayload,
  RawMaterialSizesListParams,
  UpdateRawMaterialSizePayload,
} from '../types/itemMaster.types';
import { extractApiErrorMessage } from './useRawMaterials';

export interface SizeApiDuplicateDetail {
  index: number;
  sizeLabel: string;
  firstIndex?: number;
}

export function extractSizeApiDuplicates(error: unknown): SizeApiDuplicateDetail[] {
  if (!error || typeof error !== 'object' || !('details' in error)) {
    return [];
  }
  const details = (error as { details?: unknown }).details;
  if (!details || typeof details !== 'object' || !('duplicates' in details)) {
    return [];
  }
  const duplicates = (details as { duplicates?: unknown }).duplicates;
  return Array.isArray(duplicates) ? (duplicates as SizeApiDuplicateDetail[]) : [];
}

export function useRawMaterialSizes(
  rawMaterialId: string | undefined,
  params: RawMaterialSizesListParams = {},
  enabled = true,
) {
  return useQuery({
    queryKey: QUERY_KEYS.itemMaster.rawMaterialSizes.list(
      rawMaterialId ?? '',
      params as Record<string, unknown>,
    ),
    queryFn: () => itemMasterService.listRawMaterialSizes(rawMaterialId!, params),
    enabled: Boolean(rawMaterialId) && enabled,
    staleTime: CACHE_POLICIES.STATIC.staleTime,
    gcTime: CACHE_POLICIES.STATIC.gcTime,
  });
}

export function useCreateRawMaterialSizes(rawMaterialId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateRawMaterialSizesPayload) =>
      itemMasterService.createRawMaterialSizes(rawMaterialId, payload),
    onSuccess: (created) => {
      const count = created.length;
      toast.success(count === 1 ? `Size "${created[0].sizeLabel}" added.` : `${count} sizes added.`);
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterialSizes.lists(rawMaterialId),
      });
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterials.detail(rawMaterialId),
      });
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterials.lists(),
      });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to add raw material size(s).'));
    },
  });
}

export function useUpdateRawMaterialSize(rawMaterialId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      sizeId,
      payload,
    }: {
      sizeId: string;
      payload: UpdateRawMaterialSizePayload;
    }) => itemMasterService.updateRawMaterialSize(rawMaterialId, sizeId, payload),
    onSuccess: (updated) => {
      toast.success(`Size "${updated.sizeLabel}" updated.`);
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterialSizes.lists(rawMaterialId),
      });
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterials.detail(rawMaterialId),
      });
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterials.lists(),
      });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to update raw material size.'));
    },
  });
}
