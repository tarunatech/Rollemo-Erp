import {
  apiClient,
  apiDelete,
  apiGet,
  apiGetPaginated,
  apiPatch,
  apiPost,
  apiPut,
} from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  InstantiateProductionResult,
  RoutingDetail,
  RoutingDocumentRole,
  RoutingListItem,
  RoutingLookups,
  RoutingOperationPayload,
  RoutingOperationRecord,
  RoutingRevisionComparison,
  RoutingRevisionRecord,
} from '../types/routing.types';

export const routingService = {
  getLookups() {
    return apiGet<RoutingLookups>(API_ENDPOINTS.ROUTINGS.LOOKUPS);
  },

  listRoutings(params?: Record<string, unknown>) {
    return apiGetPaginated<RoutingListItem>(API_ENDPOINTS.ROUTINGS.LIST, { params });
  },

  createRouting(body: Record<string, unknown>) {
    return apiPost<RoutingDetail>(API_ENDPOINTS.ROUTINGS.LIST, body);
  },

  getRoutingDetail(routingId: string, revisionId?: string) {
    return apiGet<RoutingDetail>(API_ENDPOINTS.ROUTINGS.detail(routingId, revisionId));
  },

  updateHeader(routingId: string, body: Record<string, unknown>) {
    return apiPatch(API_ENDPOINTS.ROUTINGS.updateHeader(routingId), body);
  },

  compareRevisions(routingId: string, baseRevisionId: string, targetRevisionId: string) {
    return apiGet<RoutingRevisionComparison>(
      API_ENDPOINTS.ROUTINGS.compareRevisions(routingId, baseRevisionId, targetRevisionId),
    );
  },

  createRevision(routingId: string, body: Record<string, unknown>) {
    return apiPost<RoutingRevisionRecord>(API_ENDPOINTS.ROUTINGS.revisions(routingId), body);
  },

  updateDraftRevision(routingId: string, revisionId: string, body: Record<string, unknown>) {
    return apiPatch<RoutingRevisionRecord>(
      API_ENDPOINTS.ROUTINGS.revisionDetail(routingId, revisionId),
      body,
    );
  },

  submitRevision(routingId: string, revisionId: string) {
    return apiPost<RoutingRevisionRecord>(
      API_ENDPOINTS.ROUTINGS.submitRevision(routingId, revisionId),
      {},
    );
  },

  rejectRevision(routingId: string, revisionId: string) {
    return apiPost<RoutingRevisionRecord>(
      API_ENDPOINTS.ROUTINGS.rejectRevision(routingId, revisionId),
      {},
    );
  },

  approveRevision(
    routingId: string,
    revisionId: string,
    body?: { activateImmediately?: boolean; notes?: string | null },
  ) {
    return apiPost<RoutingRevisionRecord>(
      API_ENDPOINTS.ROUTINGS.approveRevision(routingId, revisionId),
      body ?? { activateImmediately: true },
    );
  },

  activateRevision(routingId: string, revisionId: string) {
    return apiPost<RoutingRevisionRecord>(
      API_ENDPOINTS.ROUTINGS.activateRevision(routingId, revisionId),
      {},
    );
  },

  deactivateRevision(routingId: string, revisionId: string) {
    return apiPost<RoutingRevisionRecord>(
      API_ENDPOINTS.ROUTINGS.deactivateRevision(routingId, revisionId),
      {},
    );
  },

  addOperation(routingId: string, revisionId: string, body: RoutingOperationPayload) {
    return apiPost<RoutingOperationRecord>(
      API_ENDPOINTS.ROUTINGS.operations(routingId, revisionId),
      body,
    );
  },

  updateOperation(
    routingId: string,
    revisionId: string,
    operationId: string,
    body: RoutingOperationPayload,
  ) {
    return apiPut<RoutingOperationRecord>(
      API_ENDPOINTS.ROUTINGS.operationDetail(routingId, revisionId, operationId),
      body,
    );
  },

  deleteOperation(routingId: string, revisionId: string, operationId: string) {
    return apiDelete(API_ENDPOINTS.ROUTINGS.operationDetail(routingId, revisionId, operationId));
  },

  reorderOperations(
    routingId: string,
    revisionId: string,
    items: Array<{
      operationId: string;
      operationSequence: number;
      dependsOnOperationSequence?: number | null;
    }>,
  ) {
    return apiPost<RoutingOperationRecord[]>(
      API_ENDPOINTS.ROUTINGS.reorderOperations(routingId, revisionId),
      { items },
    );
  },

  attachDocument(
    routingId: string,
    revisionId: string,
    body: {
      routingOperationId?: string | null;
      documentId: string;
      drawingRevisionId?: string | null;
      documentRole?: RoutingDocumentRole;
      notes?: string | null;
    },
  ) {
    return apiPost(API_ENDPOINTS.ROUTINGS.documents(routingId, revisionId), body);
  },

  detachDocument(routingId: string, revisionId: string, documentLinkId: string) {
    return apiDelete(
      API_ENDPOINTS.ROUTINGS.documentDetail(routingId, revisionId, documentLinkId),
    );
  },

  async downloadDocumentBlob(
    routingId: string,
    revisionId: string,
    documentLinkId: string,
    fallbackFilename: string,
  ) {
    const res = await apiClient.get<Blob>(
      API_ENDPOINTS.ROUTINGS.documentDownload(routingId, revisionId, documentLinkId),
      { responseType: 'blob' },
    );
    const url = URL.createObjectURL(res.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = fallbackFilename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  instantiateProductionWorkOrder(
    routingId: string,
    body: {
      routingRevisionId?: string | null;
      bomRevisionId?: string | null;
      lotNumber?: string | null;
      plannedQty: number;
      notes?: string | null;
      machineAssignments?: Record<string, string>;
    },
  ) {
    return apiPost<InstantiateProductionResult>(
      API_ENDPOINTS.ROUTINGS.instantiateProduction(routingId),
      body,
    );
  },
};
