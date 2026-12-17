import {
  apiDelete,
  apiGet,
  apiGetPaginated,
  apiPatch,
  apiPost,
  type PaginatedResult,
} from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  BomDetailView,
  BomExplosionResponse,
  BomHeaderRecord,
  BomLineRecord,
  BomLineView,
  BomListItem,
  BomListParams,
  BomRevisionDetailView,
  BomRevisionRecord,
  BomRevisionSummary,
  BomTreeResponse,
  CreateBomLinePayload,
  CreateBomPayload,
  CreateBomResponse,
  CreateBomRevisionPayload,
  SetBomActiveStatusPayload,
  UpdateBomHeaderPayload,
  UpdateBomLinePayload,
  WhereUsedEntry,
} from '../types/bom.types';

export const bomService = {
  listBoms(params?: BomListParams): Promise<PaginatedResult<BomListItem>> {
    return apiGetPaginated<BomListItem>(API_ENDPOINTS.BOMS.LIST, { params });
  },

  createBom(payload: CreateBomPayload): Promise<CreateBomResponse> {
    return apiPost<CreateBomResponse, CreateBomPayload>(API_ENDPOINTS.BOMS.LIST, payload);
  },

  getBomById(bomId: string): Promise<BomDetailView> {
    return apiGet<BomDetailView>(API_ENDPOINTS.BOMS.detail(bomId));
  },

  updateBomHeader(bomId: string, payload: UpdateBomHeaderPayload): Promise<BomHeaderRecord> {
    return apiPatch<BomHeaderRecord, UpdateBomHeaderPayload>(
      API_ENDPOINTS.BOMS.detail(bomId),
      payload,
    );
  },

  setBomActiveStatus(
    bomId: string,
    payload: SetBomActiveStatusPayload,
  ): Promise<BomHeaderRecord> {
    return apiPatch<BomHeaderRecord, SetBomActiveStatusPayload>(
      API_ENDPOINTS.BOMS.status(bomId),
      payload,
    );
  },

  listRevisions(bomId: string): Promise<BomRevisionSummary[]> {
    return apiGet<BomRevisionSummary[]>(API_ENDPOINTS.BOMS.revisions(bomId));
  },

  createRevision(
    bomId: string,
    payload: CreateBomRevisionPayload = {},
  ): Promise<BomRevisionRecord> {
    return apiPost<BomRevisionRecord, CreateBomRevisionPayload>(
      API_ENDPOINTS.BOMS.revisions(bomId),
      payload,
    );
  },

  getRevisionDetail(bomId: string, revisionId: string): Promise<BomRevisionDetailView> {
    return apiGet<BomRevisionDetailView>(
      API_ENDPOINTS.BOMS.revisionDetail(bomId, revisionId),
    );
  },

  activateRevision(bomId: string, revisionId: string): Promise<BomRevisionRecord> {
    return apiPost<BomRevisionRecord>(
      API_ENDPOINTS.BOMS.revisionActivate(bomId, revisionId),
    );
  },

  listLines(bomId: string, revisionId: string): Promise<BomLineView[]> {
    return apiGet<BomLineView[]>(API_ENDPOINTS.BOMS.lines(bomId, revisionId));
  },

  addLine(
    bomId: string,
    revisionId: string,
    payload: CreateBomLinePayload,
  ): Promise<BomLineRecord> {
    return apiPost<BomLineRecord, CreateBomLinePayload>(
      API_ENDPOINTS.BOMS.lines(bomId, revisionId),
      payload,
    );
  },

  updateLine(
    bomId: string,
    revisionId: string,
    lineId: string,
    payload: UpdateBomLinePayload,
  ): Promise<BomLineRecord> {
    return apiPatch<BomLineRecord, UpdateBomLinePayload>(
      API_ENDPOINTS.BOMS.lineDetail(bomId, revisionId, lineId),
      payload,
    );
  },

  removeLine(bomId: string, revisionId: string, lineId: string): Promise<{ deleted: boolean }> {
    return apiDelete<{ deleted: boolean }>(
      API_ENDPOINTS.BOMS.lineDetail(bomId, revisionId, lineId),
    );
  },

  getTree(
    bomId: string,
    revisionId: string,
    params?: { qty?: string; maxDepth?: number },
  ): Promise<BomTreeResponse> {
    return apiGet<BomTreeResponse>(API_ENDPOINTS.BOMS.tree(bomId, revisionId), { params });
  },

  getExplosion(
    bomId: string,
    revisionId: string,
    params?: { qty?: string; maxDepth?: number },
  ): Promise<BomExplosionResponse> {
    return apiGet<BomExplosionResponse>(API_ENDPOINTS.BOMS.explosion(bomId, revisionId), {
      params,
    });
  },

  whereUsedForPart(
    partId: string,
    params?: { includeHistorical?: boolean; maxDepth?: number },
  ): Promise<WhereUsedEntry[]> {
    return apiGet<WhereUsedEntry[]>(API_ENDPOINTS.BOMS.whereUsedPart(partId), { params });
  },

  whereUsedForMaterialSize(
    sizeId: string,
    params?: { includeHistorical?: boolean; maxDepth?: number },
  ): Promise<WhereUsedEntry[]> {
    return apiGet<WhereUsedEntry[]>(API_ENDPOINTS.BOMS.whereUsedMaterialSize(sizeId), {
      params,
    });
  },
};
