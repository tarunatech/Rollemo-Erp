export type MaterialRequestSourceType = 'MANUAL' | 'WORK_ORDER' | 'MRP_SHORTAGE';

export type MaterialRequestStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'PARTIALLY_APPROVED'
  | 'APPROVED'
  | 'PARTIALLY_FULFILLED'
  | 'FULFILLED'
  | 'REJECTED'
  | 'CANCELLED';

export type MaterialRequestLineStatus =
  | 'PENDING'
  | 'PARTIALLY_APPROVED'
  | 'APPROVED'
  | 'REJECTED'
  | 'PARTIALLY_FULFILLED'
  | 'FULFILLED'
  | 'CANCELLED';

export interface MaterialRequest {
  id: string;
  requestNumber: string;
  sourceType: MaterialRequestSourceType;
  status: MaterialRequestStatus;
  requestingDepartment: string;
  requestedByUserId: string;
  workOrderId: string | null;
  mrpPlanId: string | null;
  mrpPlanRunId: string | null;
  requiredByDate: string;
  purpose: string;
  remarks: string | null;
  procurementIntegrationStatus: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  fulfilledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MaterialRequestLine {
  id: string;
  lineNumber: number;
  itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
  itemConfigId: string | null;
  partId: string | null;
  rawMaterialId: string | null;
  rawMaterialSizeId: string | null;
  itemKey: string;
  itemCodeSnapshot: string;
  itemNameSnapshot: string;
  uom: string;
  requestedQty: string;
  approvedQty: string;
  fulfilledQty: string;
  availableQtySnapshot: string;
  mrpShortageId: string | null;
  mrpRequirementId: string | null;
  inventoryIssueId: string | null;
  inventoryReservationId: string | null;
  lineStatus: MaterialRequestLineStatus;
  requiredByDate: string | null;
  remarks: string | null;
}

export interface MaterialRequestHistoryItem {
  id: string;
  action: string;
  fromStatus: MaterialRequestStatus | null;
  toStatus: MaterialRequestStatus;
  actorUserId: string;
  notes: string | null;
  createdAt: string;
}

export interface MaterialRequestDetailResponse {
  request: MaterialRequest;
  lines: MaterialRequestLine[];
  history: MaterialRequestHistoryItem[];
  idempotentHit?: boolean;
}

export interface MaterialRequestDashboardData {
  totalRequests: number;
  draftCount: number;
  submittedCount: number;
  approvedCount: number;
  partiallyFulfilledCount: number;
  fulfilledCount: number;
  rejectedCount: number;
  cancelledCount: number;
  recentRequests: MaterialRequest[];
  procurementIntegrationStatus: string;
}

export interface MaterialRequestLookupsData {
  parts: Array<{ id: string; partNumber: string; partDescription: string; uom: string }>;
  rawMaterialSizes: Array<{
    sizeId: string;
    rawMaterialId: string;
    materialGrade: string;
    sizeLabel: string;
  }>;
  activeWorkOrders: Array<{
    id: string;
    workOrderNumber: string;
    partNumberSnapshot: string;
    status: string;
    plannedDueDate: string | null;
  }>;
  eligibleMrpShortages: Array<{
    id: string;
    planId: string;
    planRunId: string;
    planNumber: string;
    itemKey: string;
    itemCodeSnapshot: string;
    itemNameSnapshot: string;
    baseUom: string;
    shortageQty: string;
    requiredByDate: string | null;
    status: string;
  }>;
}

export interface CreateMaterialRequestPayload {
  sourceType?: 'MANUAL' | 'WORK_ORDER';
  requestingDepartment: string;
  workOrderId?: string | null;
  requiredByDate: string;
  purpose: string;
  remarks?: string | null;
  lines: Array<{
    itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
    partId?: string | null;
    rawMaterialId?: string | null;
    rawMaterialSizeId?: string | null;
    requestedQty: string;
    uom: string;
    requiredByDate?: string | null;
    remarks?: string | null;
  }>;
}

export interface CreateFromMrpPayload {
  mrpPlanRunId: string;
  requestingDepartment: string;
  requiredByDate: string;
  purpose: string;
  remarks?: string | null;
  shortageSelections: Array<{
    mrpShortageId: string;
    requestedQty: string;
    remarks?: string | null;
  }>;
}

export interface ReviewMaterialRequestPayload {
  notes?: string | null;
  lineDecisions: Array<{
    lineId: string;
    approvedQty: string;
    decision: 'APPROVE' | 'REJECT';
    remarks?: string | null;
  }>;
}

export interface FulfillMaterialRequestPayload {
  notes?: string | null;
  lines: Array<{
    lineId: string;
    fulfillQty: string;
    inventoryIssueId?: string | null;
    inventoryReservationId?: string | null;
    remarks?: string | null;
  }>;
}
