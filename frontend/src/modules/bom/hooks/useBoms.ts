import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { extractApiErrorMessage } from '@/modules/item-master/hooks/useRawMaterials';
import { bomService } from '../services/bom.service';
import type {
  BomListParams,
  CreateBomLinePayload,
  CreateBomPayload,
  CreateBomRevisionPayload,
  UpdateBomHeaderPayload,
  UpdateBomLinePayload,
} from '../types/bom.types';

export function useBoms(params: BomListParams = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.boms.list(params as Record<string, unknown>),
    queryFn: () => bomService.listBoms(params),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
    gcTime: CACHE_POLICIES.STANDARD.gcTime,
  });
}

export function useBom(bomId: string | undefined) {
  return useQuery({
    queryKey: QUERY_KEYS.boms.detail(bomId ?? ''),
    queryFn: () => bomService.getBomById(bomId!),
    enabled: Boolean(bomId),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
    gcTime: CACHE_POLICIES.STANDARD.gcTime,
  });
}

export function useBomRevisionDetail(
  bomId: string | undefined,
  revisionId: string | undefined,
) {
  return useQuery({
    queryKey: QUERY_KEYS.boms.revisionDetail(bomId ?? '', revisionId ?? ''),
    queryFn: () => bomService.getRevisionDetail(bomId!, revisionId!),
    enabled: Boolean(bomId && revisionId),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
    gcTime: CACHE_POLICIES.STANDARD.gcTime,
  });
}

export function useBomTree(
  bomId: string | undefined,
  revisionId: string | undefined,
  qty: string,
  maxDepth = 20,
  enabled = true,
) {
  return useQuery({
    queryKey: QUERY_KEYS.boms.tree(bomId ?? '', revisionId ?? '', qty, maxDepth),
    queryFn: () => bomService.getTree(bomId!, revisionId!, { qty, maxDepth }),
    enabled: Boolean(bomId && revisionId && enabled),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
    gcTime: CACHE_POLICIES.STANDARD.gcTime,
    retry: false,
  });
}

export function useBomExplosion(
  bomId: string | undefined,
  revisionId: string | undefined,
  qty: string,
  maxDepth = 20,
  enabled = true,
) {
  return useQuery({
    queryKey: QUERY_KEYS.boms.explosion(bomId ?? '', revisionId ?? '', qty, maxDepth),
    queryFn: () => bomService.getExplosion(bomId!, revisionId!, { qty, maxDepth }),
    enabled: Boolean(bomId && revisionId && enabled),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
    gcTime: CACHE_POLICIES.STANDARD.gcTime,
    retry: false,
  });
}

export function useWhereUsedPart(
  partId: string | undefined,
  includeHistorical = false,
  maxDepth = 20,
) {
  return useQuery({
    queryKey: QUERY_KEYS.boms.whereUsedPart(partId ?? '', includeHistorical, maxDepth),
    queryFn: () => bomService.whereUsedForPart(partId!, { includeHistorical, maxDepth }),
    enabled: Boolean(partId),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
    gcTime: CACHE_POLICIES.STANDARD.gcTime,
    retry: false,
  });
}

export function useWhereUsedMaterialSize(
  sizeId: string | undefined,
  includeHistorical = false,
  maxDepth = 20,
) {
  return useQuery({
    queryKey: QUERY_KEYS.boms.whereUsedMaterialSize(sizeId ?? '', includeHistorical, maxDepth),
    queryFn: () =>
      bomService.whereUsedForMaterialSize(sizeId!, { includeHistorical, maxDepth }),
    enabled: Boolean(sizeId),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
    gcTime: CACHE_POLICIES.STANDARD.gcTime,
    retry: false,
  });
}

export function useCreateBom() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateBomPayload) => bomService.createBom(payload),
    onSuccess: (created) => {
      toast.success(`BOM "${created.header.bomNumber}" created.`);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.boms.lists() });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to create BOM.'));
    },
  });
}

export function useUpdateBomHeader(bomId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: UpdateBomHeaderPayload) =>
      bomService.updateBomHeader(bomId, payload),
    onSuccess: () => {
      toast.success('BOM header updated.');
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.boms.lists() });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.boms.detail(bomId) });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to update BOM header.'));
    },
  });
}

export function useSetBomActiveStatus(bomId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (isActive: boolean) => bomService.setBomActiveStatus(bomId, { isActive }),
    onSuccess: (updated) => {
      toast.success(
        `BOM "${updated.bomNumber}" ${updated.isActive ? 'reactivated' : 'deactivated'}.`,
      );
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.boms.all });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to update BOM status.'));
    },
  });
}

export function useCreateBomRevision(bomId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateBomRevisionPayload = {}) =>
      bomService.createRevision(bomId, payload),
    onSuccess: (rev) => {
      toast.success(`Revision ${rev.revisionNumber} (DRAFT) created.`);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.boms.detail(bomId) });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.boms.lists() });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to create BOM revision.'));
    },
  });
}

export function useActivateBomRevision(bomId: string, revisionId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => bomService.activateRevision(bomId, revisionId),
    onSuccess: (rev) => {
      toast.success(`Revision ${rev.revisionNumber} is now ACTIVE.`);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.boms.all });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to activate BOM revision.'));
    },
  });
}

export function useAddBomLine(bomId: string, revisionId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateBomLinePayload) =>
      bomService.addLine(bomId, revisionId, payload),
    onSuccess: () => {
      toast.success('BOM component line added.');
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.boms.revisionDetail(bomId, revisionId),
      });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.boms.detail(bomId) });
      void queryClient.invalidateQueries({ queryKey: ['boms', 'tree', bomId, revisionId] });
      void queryClient.invalidateQueries({ queryKey: ['boms', 'explosion', bomId, revisionId] });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to add BOM line.'));
    },
  });
}

export function useUpdateBomLine(bomId: string, revisionId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ lineId, payload }: { lineId: string; payload: UpdateBomLinePayload }) =>
      bomService.updateLine(bomId, revisionId, lineId, payload),
    onSuccess: () => {
      toast.success('BOM component line updated.');
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.boms.revisionDetail(bomId, revisionId),
      });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.boms.detail(bomId) });
      void queryClient.invalidateQueries({ queryKey: ['boms', 'tree', bomId, revisionId] });
      void queryClient.invalidateQueries({ queryKey: ['boms', 'explosion', bomId, revisionId] });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to update BOM line.'));
    },
  });
}

export function useRemoveBomLine(bomId: string, revisionId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (lineId: string) => bomService.removeLine(bomId, revisionId, lineId),
    onSuccess: () => {
      toast.success('BOM component line removed.');
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.boms.revisionDetail(bomId, revisionId),
      });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.boms.detail(bomId) });
      void queryClient.invalidateQueries({ queryKey: ['boms', 'tree', bomId, revisionId] });
      void queryClient.invalidateQueries({ queryKey: ['boms', 'explosion', bomId, revisionId] });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to remove BOM line.'));
    },
  });
}
