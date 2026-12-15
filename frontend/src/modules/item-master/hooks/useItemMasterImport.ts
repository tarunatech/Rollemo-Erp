import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { itemMasterService } from '../services/itemMaster.service';
import type {
  ImportPreviewSliceParams,
  PreviewDecisionInput,
} from '../types/itemMaster.types';
import { extractApiErrorMessage } from './useRawMaterials';

export function useImportPreviewSlice(
  token: string | null,
  params: ImportPreviewSliceParams,
  enabled = true,
) {
  return useQuery({
    queryKey: QUERY_KEYS.itemMaster.importPreview.slice(
      token ?? '',
      params as unknown as Record<string, unknown>,
    ),
    queryFn: () => itemMasterService.getImportPreviewSlice(token!, params),
    enabled: Boolean(token) && enabled,
    staleTime: CACHE_POLICIES.STATIC.staleTime,
    gcTime: CACHE_POLICIES.STATIC.gcTime,
    retry: false,
  });
}

export function useUploadImportPreview() {
  return useMutation({
    mutationFn: ({
      file,
      onUploadProgress,
    }: {
      file: File;
      onUploadProgress?: (percent: number) => void;
    }) => itemMasterService.uploadImportPreview(file, onUploadProgress),
    onSuccess: (preview) => {
      toast.success(`Preview ready for "${preview.originalFilename}".`);
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to parse Excel workbook.'));
    },
  });
}

export function useUpdateImportDecisions(token: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (decisions: PreviewDecisionInput[]) => {
      if (!token) {
        throw new Error('Preview token is missing');
      }
      return itemMasterService.updateImportPreviewDecisions(token, decisions);
    },
    onSuccess: () => {
      if (token) {
        void queryClient.invalidateQueries({
          queryKey: QUERY_KEYS.itemMaster.importPreview.slices(token),
        });
      }
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to save import decision.'));
    },
  });
}

export function useCommitImport() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (previewToken: string) => itemMasterService.commitImport(previewToken),
    onSuccess: (report) => {
      toast.success(
        `Import completed: ${report.inserted} inserted, ${report.updated} updated.`,
      );
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterials.all,
      });
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.rawMaterialSizes.all,
      });
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.itemMaster.parts.all,
      });
    },
    onError: (error) => {
      toast.error(extractApiErrorMessage(error, 'Failed to commit import.'));
    },
  });
}
