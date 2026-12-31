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

export interface MaterialRequestActorContext {
  userId: string;
  organizationId: string | null;
  roleCodes: string[];
  permissions: string[];
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface MaterialRequestLineInput {
  itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
  partId?: string | null;
  rawMaterialId?: string | null;
  rawMaterialSizeId?: string | null;
  requestedQty: string;
  uom: string;
  requiredByDate?: string | null;
  remarks?: string | null;
}

export interface CreateMaterialRequestInput {
  sourceType?: 'MANUAL' | 'WORK_ORDER';
  requestingDepartment: string;
  workOrderId?: string | null;
  requiredByDate: string;
  purpose: string;
  remarks?: string | null;
  lines: MaterialRequestLineInput[];
  idempotencyKey?: string | null;
}

export interface UpdateMaterialRequestInput {
  requestingDepartment?: string;
  requiredByDate?: string;
  purpose?: string;
  remarks?: string | null;
  lines?: MaterialRequestLineInput[];
}

export interface CreateFromMrpInput {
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
  idempotencyKey?: string | null;
}

export interface ReviewMaterialRequestInput {
  notes?: string | null;
  lineDecisions: Array<{
    lineId: string;
    approvedQty: string;
    decision: 'APPROVE' | 'REJECT';
    remarks?: string | null;
  }>;
}

export interface FulfillMaterialRequestInput {
  notes?: string | null;
  lines: Array<{
    lineId: string;
    fulfillQty: string;
    inventoryIssueId?: string | null;
    inventoryReservationId?: string | null;
    remarks?: string | null;
  }>;
}

export interface ListMaterialRequestsParams {
  page: number;
  limit: number;
  search?: string;
  status?: MaterialRequestStatus;
  sourceType?: MaterialRequestSourceType;
  department?: string;
}
