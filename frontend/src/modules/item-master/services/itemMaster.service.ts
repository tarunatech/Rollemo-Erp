import { apiGet, apiGetPaginated, apiPatch, apiPost, type PaginatedResult } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  AnyPreviewItem,
  CreatePartPayload,
  CreateRawMaterialPayload,
  CreateRawMaterialSizesPayload,
  CreateRawMaterialSupplierPayload,
  ImportPreviewResponse,
  ImportPreviewSliceParams,
  ImportReconciliationReport,
  PartRecord,
  PartsListParams,
  PartWithMaterialSummary,
  PreviewDecisionInput,
  RawMaterialDetails,
  RawMaterialListItem,
  RawMaterialRecord,
  RawMaterialSizeListItem,
  RawMaterialSizeRecord,
  RawMaterialSizesListParams,
  RawMaterialsListParams,
  RawMaterialSupplierListItem,
  RawMaterialSupplierRecord,
  RawMaterialSuppliersListParams,
  UpdatePartPayload,
  UpdatePreviewDecisionsResponse,
  UpdateRawMaterialPayload,
  UpdateRawMaterialSizePayload,
  UpdateRawMaterialSupplierPayload,
} from '../types/itemMaster.types';

export const itemMasterService = {
  listRawMaterials(params?: RawMaterialsListParams): Promise<PaginatedResult<RawMaterialListItem>> {
    return apiGetPaginated<RawMaterialListItem>(API_ENDPOINTS.ITEM_MASTER.RAW_MATERIALS, {
      params,
    });
  },

  getRawMaterialById(id: string): Promise<RawMaterialDetails> {
    return apiGet<RawMaterialDetails>(API_ENDPOINTS.ITEM_MASTER.rawMaterialDetail(id));
  },

  createRawMaterial(payload: CreateRawMaterialPayload): Promise<RawMaterialRecord> {
    return apiPost<RawMaterialRecord, CreateRawMaterialPayload>(
      API_ENDPOINTS.ITEM_MASTER.RAW_MATERIALS,
      payload,
    );
  },

  updateRawMaterial(id: string, payload: UpdateRawMaterialPayload): Promise<RawMaterialRecord> {
    return apiPatch<RawMaterialRecord, UpdateRawMaterialPayload>(
      API_ENDPOINTS.ITEM_MASTER.rawMaterialDetail(id),
      payload,
    );
  },

  listRawMaterialSizes(
    rawMaterialId: string,
    params?: RawMaterialSizesListParams,
  ): Promise<PaginatedResult<RawMaterialSizeListItem>> {
    return apiGetPaginated<RawMaterialSizeListItem>(
      API_ENDPOINTS.ITEM_MASTER.rawMaterialSizes(rawMaterialId),
      { params },
    );
  },

  createRawMaterialSizes(
    rawMaterialId: string,
    payload: CreateRawMaterialSizesPayload,
  ): Promise<RawMaterialSizeRecord[]> {
    return apiPost<RawMaterialSizeRecord[], CreateRawMaterialSizesPayload>(
      API_ENDPOINTS.ITEM_MASTER.rawMaterialSizes(rawMaterialId),
      payload,
    );
  },

  updateRawMaterialSize(
    rawMaterialId: string,
    sizeId: string,
    payload: UpdateRawMaterialSizePayload,
  ): Promise<RawMaterialSizeRecord> {
    return apiPatch<RawMaterialSizeRecord, UpdateRawMaterialSizePayload>(
      API_ENDPOINTS.ITEM_MASTER.rawMaterialSizeDetail(rawMaterialId, sizeId),
      payload,
    );
  },

  listRawMaterialSuppliers(
    rawMaterialId: string,
    params?: RawMaterialSuppliersListParams,
  ): Promise<PaginatedResult<RawMaterialSupplierListItem>> {
    return apiGetPaginated<RawMaterialSupplierListItem>(
      API_ENDPOINTS.ITEM_MASTER.rawMaterialSuppliers(rawMaterialId),
      { params },
    );
  },

  createRawMaterialSupplier(
    rawMaterialId: string,
    payload: CreateRawMaterialSupplierPayload,
  ): Promise<RawMaterialSupplierRecord> {
    return apiPost<RawMaterialSupplierRecord, CreateRawMaterialSupplierPayload>(
      API_ENDPOINTS.ITEM_MASTER.rawMaterialSuppliers(rawMaterialId),
      payload,
    );
  },

  updateRawMaterialSupplier(
    rawMaterialId: string,
    supplierId: string,
    payload: UpdateRawMaterialSupplierPayload,
  ): Promise<RawMaterialSupplierRecord> {
    return apiPatch<RawMaterialSupplierRecord, UpdateRawMaterialSupplierPayload>(
      API_ENDPOINTS.ITEM_MASTER.rawMaterialSupplierDetail(rawMaterialId, supplierId),
      payload,
    );
  },

  listParts(params?: PartsListParams): Promise<PaginatedResult<PartWithMaterialSummary>> {
    return apiGetPaginated<PartWithMaterialSummary>(API_ENDPOINTS.ITEM_MASTER.PARTS, {
      params,
    });
  },

  getPartById(id: string): Promise<PartWithMaterialSummary> {
    return apiGet<PartWithMaterialSummary>(API_ENDPOINTS.ITEM_MASTER.partDetail(id));
  },

  createPart(payload: CreatePartPayload): Promise<PartRecord> {
    return apiPost<PartRecord, CreatePartPayload>(API_ENDPOINTS.ITEM_MASTER.PARTS, payload);
  },

  updatePart(id: string, payload: UpdatePartPayload): Promise<PartRecord> {
    return apiPatch<PartRecord, UpdatePartPayload>(
      API_ENDPOINTS.ITEM_MASTER.partDetail(id),
      payload,
    );
  },

  uploadImportPreview(
    file: File,
    onUploadProgress?: (percent: number) => void,
  ): Promise<ImportPreviewResponse> {
    const formData = new FormData();
    formData.append('file', file);
    return apiPost<ImportPreviewResponse, FormData>(
      API_ENDPOINTS.ITEM_MASTER.IMPORT_PREVIEW,
      formData,
      {
        headers: {
          // Clear default application/json so browser/Axios sets multipart boundary
          'Content-Type': undefined,
        },
        onUploadProgress: onUploadProgress
          ? (event) => {
              if (event.total && event.total > 0) {
                onUploadProgress(Math.min(100, Math.round((event.loaded * 100) / event.total)));
              }
            }
          : undefined,
      },
    );
  },

  getImportPreviewSlice(
    token: string,
    params: ImportPreviewSliceParams,
  ): Promise<PaginatedResult<AnyPreviewItem>> {
    return apiGetPaginated<AnyPreviewItem>(API_ENDPOINTS.ITEM_MASTER.importPreviewSlice(token), {
      params,
    });
  },

  updateImportPreviewDecisions(
    token: string,
    decisions: PreviewDecisionInput[],
  ): Promise<UpdatePreviewDecisionsResponse> {
    return apiPatch<UpdatePreviewDecisionsResponse, { decisions: PreviewDecisionInput[] }>(
      API_ENDPOINTS.ITEM_MASTER.importPreviewDecisions(token),
      { decisions },
    );
  },

  commitImport(previewToken: string): Promise<ImportReconciliationReport> {
    return apiPost<ImportReconciliationReport, { previewToken: string }>(
      API_ENDPOINTS.ITEM_MASTER.IMPORT_COMMIT,
      { previewToken },
    );
  },
};
