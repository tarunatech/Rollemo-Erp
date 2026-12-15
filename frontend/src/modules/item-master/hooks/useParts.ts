import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { itemMasterService } from '../services/itemMaster.service';
import type {
  CreatePartPayload,
  PartsListParams,
  UpdatePartPayload,
} from '../types/itemMaster.types';
import { extractApiErrorMessage } from './useRawMaterials';

export function useParts(params: PartsListParams = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.itemMaster.parts.list(params as Record<string, unknown>),
    queryFn: () => itemMasterService.listParts(params),
    staleTime: CACHE_POLICIES.STATIC.staleTime,
    gcTime: CACHE_POLICIES.STATIC.gcTime,
  });
}

export function usePart(id: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.itemMaster.parts.detail(id ?? ''),
    queryFn: () => itemMasterService.getPartById(id!),
    enabled: Boolean(id),
    staleTime: CACHE_POLICIES.STATIC.staleTime,
    gcTime: CACHE_POLICIES.STATIC.gcTime,
  });
}

export function useCreatePart() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreatePartPayload) => itemMasterService.createPart(payload),
    onSuccess: (created) => {
      toast.success(`Part "${created.partNumber}" created.`);
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.parts.lists(),
      });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to create part.'));
    },
  });
}

export function useUpdatePart(id: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: UpdatePartPayload) => itemMasterService.updatePart(id, payload),
    onSuccess: (updated) => {
      toast.success(`Part "${updated.partNumber}" updated.`);
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.parts.lists(),
      });
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.parts.detail(id),
      });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to update part.'));
    },
  });
}
