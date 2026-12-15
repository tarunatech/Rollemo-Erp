import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { itemMasterService } from '../services/itemMaster.service';
import type {
  CreateRawMaterialPayload,
  RawMaterialsListParams,
  UpdateRawMaterialPayload,
} from '../types/itemMaster.types';

export function extractApiErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim().length > 0) {
      return msg;
    }
  }
  return fallback;
}

export function extractApiErrorStatus(error: unknown): number | undefined {
  if (error && typeof error === 'object' && 'status' in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === 'number') {
      return status;
    }
  }
  return undefined;
}

export function useRawMaterials(params: RawMaterialsListParams = {}, enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.itemMaster.rawMaterials.list(params as Record<string, unknown>),
    queryFn: () => itemMasterService.listRawMaterials(params),
    enabled,
    staleTime: CACHE_POLICIES.STATIC.staleTime,
    gcTime: CACHE_POLICIES.STATIC.gcTime,
  });
}

export function useRawMaterial(id: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.itemMaster.rawMaterials.detail(id ?? ''),
    queryFn: () => itemMasterService.getRawMaterialById(id!),
    enabled: Boolean(id),
    staleTime: CACHE_POLICIES.STATIC.staleTime,
    gcTime: CACHE_POLICIES.STATIC.gcTime,
  });
}

export function useCreateRawMaterial() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateRawMaterialPayload) => itemMasterService.createRawMaterial(payload),
    onSuccess: (created) => {
      toast.success(`Raw material "${created.materialGrade}" created.`);
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterials.lists(),
      });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to create raw material.'));
    },
  });
}

export function useUpdateRawMaterial(id: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: UpdateRawMaterialPayload) =>
      itemMasterService.updateRawMaterial(id, payload),
    onSuccess: (updated) => {
      toast.success(`Raw material "${updated.materialGrade}" updated.`);
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterials.lists(),
      });
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterials.detail(id),
      });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to update raw material.'));
    },
  });
}
