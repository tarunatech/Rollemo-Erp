import type { AuthenticatedUser } from '../../types/api.types.js';

export type WorkOrderStatus =
  | 'DRAFT'
  | 'RELEASED'
  | 'IN_PROGRESS'
  | 'ON_HOLD'
  | 'COMPLETED'
  | 'CANCELLED';

export type WorkOrderPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

export type WorkOrderSourceType =
  | 'SALES_ORDER'
  | 'STOCK_REPLENISHMENT'
  | 'REWORK'
  | 'TRIAL';

export type WorkOrderOperationStatus =
  | 'LOCKED'
  | 'READY'
  | 'IN_PROGRESS'
  | 'PAUSED'
  | 'AWAITING_QC'
  | 'QC_PARTIALLY_RELEASED'
  | 'QC_RELEASED'
  | 'ON_HOLD'
  | 'CANCELLED';

export interface ProductionActorContext {
  userId: string;
  organizationId?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  authenticatedUser?: AuthenticatedUser;
}

export interface CreateWorkOrderInput {
  sourceType: WorkOrderSourceType;
  salesOrderId?: string | null;
  salesOrderItemId?: string | null;
  partId: string;
  routingId?: string | null;
  routingRevisionId?: string | null;
  bomRevisionId?: string | null;
  plannedQty: number;
  priority?: WorkOrderPriority;
  lotNumber?: string | null;
  plannedStartDate?: string | null;
  plannedDueDate?: string | null;
  notes?: string | null;
  releaseImmediately?: boolean;
  machineAssignments?: Record<string, string>;
  employeeAssignments?: Record<string, string>;
}

export interface UpdateWorkOrderInput {
  priority?: WorkOrderPriority;
  lotNumber?: string | null;
  plannedStartDate?: string | null;
  plannedDueDate?: string | null;
  notes?: string | null;
  plannedQty?: number;
}

export interface WorkOrderListFilters {
  page?: number;
  limit?: number;
  status?: WorkOrderStatus;
  priority?: WorkOrderPriority;
  sourceType?: WorkOrderSourceType;
  salesOrderId?: string;
  partId?: string;
  search?: string;
}

export interface AssignOperationResourcesInput {
  machineId?: string | null;
  employeeId?: string | null;
  reason?: string | null;
}

export interface LogProductionEntryInput {
  idempotencyKey?: string | null;
  machineId?: string | null;
  employeeId?: string | null;
  productionDate?: string | null;
  goodQty: number;
  scrapQty?: number;
  reworkQty?: number;
  setupMinutes?: number;
  runMinutes?: number;
  downtimeMinutes?: number;
  downtimeReason?: string | null;
  scrapReason?: string | null;
  notes?: string | null;
}

export interface SubmitOperationQcInput {
  batchQty?: number | null;
  notes?: string | null;
}
