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

export interface ProductionLookups {
  salesOrders: Array<{
    id: string;
    salesOrderNumber: string;
    customerNameSnapshot: string;
    status: string;
    orderDate: string;
    items: Array<{
      id: string;
      salesOrderId: string;
      lineNumber: number;
      customerPartNumber: string | null;
      partName: string;
      orderedQuantity: string;
      uom: string;
    }>;
  }>;
  parts: Array<{
    id: string;
    partNumber: string;
    partName: string;
    uom: string;
    isActive: boolean;
  }>;
  routings: Array<{
    routingId: string;
    routingCode: string;
    routingName: string;
    partId: string;
    activeRevisionId: string | null;
    eligibleRevisions: Array<{
      id: string;
      routingId: string;
      revisionNumber: number;
      status: string;
      bomRevisionId: string | null;
    }>;
  }>;
  machines: Array<{
    id: string;
    machineCode: string;
    machineName: string;
    categoryId: string;
    categoryName: string | null;
    status: string;
    isActive: boolean;
  }>;
  employees: Array<{
    id: string;
    employeeCode: string;
    fullName: string;
    department: string | null;
    designation: string | null;
    userId: string | null;
  }>;
}

export interface ProductionWorkOrderRecord {
  id: string;
  organizationId: string;
  workOrderNumber: string;
  sourceType: WorkOrderSourceType;
  salesOrderId: string | null;
  salesOrderItemId: string | null;
  partId: string;
  bomRevisionId: string | null;
  routingId: string;
  routingRevisionId: string;
  routingCodeSnapshot: string;
  routingRevisionNumberSnapshot: number;
  partNumberSnapshot: string;
  partNameSnapshot: string;
  salesOrderNumberSnapshot: string | null;
  customerNameSnapshot: string | null;
  uom: string;
  plannedQty: string;
  releasedQty: string;
  completedGoodQty: string;
  reworkQty: string;
  scrapQty: string;
  priority: WorkOrderPriority;
  status: WorkOrderStatus;
  lotNumber: string | null;
  plannedStartDate: string | null;
  plannedDueDate: string | null;
  releasedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  holdReason: string | null;
  cancelReason: string | null;
  notes: string | null;
  qcWorkOrderId: string | null;
  routingSnapshotId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductionWorkOrderListItem extends ProductionWorkOrderRecord {
  operationCount: number;
  awaitingQcOperations: number;
  releasedOperations: number;
  heldOperations: number;
}

export interface WorkOrderOperationRecord {
  id: string;
  workOrderId: string;
  routingOperationId: string | null;
  qcPhaseId: string | null;
  operationSequence: number;
  phaseNumber: number;
  operationCode: string;
  operationName: string;
  workInstructions: string | null;
  machineCategoryId: string | null;
  assignedMachineId: string | null;
  assignedEmployeeId: string | null;
  setupTimeSnapshot: string | null;
  cycleTimeSnapshot: string | null;
  timeUnitSnapshot: string;
  expectedOutputBasisSnapshot: string;
  expectedOutputQtySnapshot: string | null;
  inputOutputRatioSnapshot: string | null;
  eligibleMachineIdsSnapshotJson: string[];
  requiredSkillsSnapshotJson: Array<{
    skillId: string;
    skillCode: string;
    skillName: string;
    minimumLevelId: string | null;
    minimumLevelRank: number | null;
    isMandatory: boolean;
  }>;
  checkpointType: string;
  qualityGateId: string | null;
  inspectionPlanId: string | null;
  isQcRequired: boolean;
  isFinalOperation: boolean;
  status: WorkOrderOperationStatus;
  eligibleInputQty: string;
  startedQty: string;
  actualGoodQty: string;
  actualScrapQty: string;
  qcAcceptedQty: string;
  qcReworkQty: string;
  qcRejectedQty: string;
  qcHeldQty: string;
  actualSetupMinutes: number;
  actualRunMinutes: number;
  actualDowntimeMinutes: number;
  startedAt: string | null;
  pausedAt: string | null;
  completedAt: string | null;
  assignedMachine: {
    id: string;
    machineCode: string;
    machineName: string;
    status: string;
  } | null;
  assignedEmployee: {
    id: string;
    employeeCode: string;
    fullName: string;
  } | null;
  eligibleMachines: Array<{
    id: string;
    machineCode: string;
    machineName: string;
    status: string;
  }>;
  qcInspections: Array<{
    id: string;
    inspectionNumber: string;
    inspectionType: string;
    checkpointType: string;
    status: string;
    inspectedQty: string;
    acceptedQty: string;
    reworkQty: string;
    rejectedQty: string;
    createdAt: string;
  }>;
  qcHandovers: Array<{
    id: string;
    handoverNumber: string;
    handoverQty: string;
    releasedQty: string;
    reworkQty: string;
    rejectedQty: string;
    status: string;
    handedOverAt: string;
  }>;
  qcReworkOrders: Array<{
    id: string;
    reworkNumber: string;
    reworkQty: string;
    completedReworkQty: string;
    scrapDuringReworkQty: string;
    status: string;
  }>;
}

export interface ProductionEntryRecord {
  id: string;
  entryNumber: string;
  operationId: string;
  operatorUserId: string;
  operatorName: string;
  employeeId: string | null;
  employeeCode: string | null;
  employeeName: string | null;
  machineId: string | null;
  machineCode: string | null;
  machineName: string | null;
  shiftCodeSnapshot: string | null;
  shiftNameSnapshot: string | null;
  productionDate: string;
  goodQty: string;
  scrapQty: string;
  reworkQty: string;
  setupMinutes: number;
  runMinutes: number;
  downtimeMinutes: number;
  downtimeReason: string | null;
  scrapReason: string | null;
  notes: string | null;
  recordedAt: string;
}

export interface WorkOrderStatusHistoryRecord {
  id: string;
  operationId: string | null;
  eventType: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  changedByName: string;
  changedAt: string;
}

export interface WorkOrderDocumentRecord {
  id: string;
  documentId: string;
  operationId: string | null;
  documentCategory: string;
  notes: string | null;
  attachedAt: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  uploadedByName: string;
}

export interface ProductionWorkOrderDetail {
  workOrder: ProductionWorkOrderRecord;
  operations: WorkOrderOperationRecord[];
  entries: ProductionEntryRecord[];
  statusHistory: WorkOrderStatusHistoryRecord[];
  documents: WorkOrderDocumentRecord[];
  qcSummary: {
    qcWorkOrderId: string | null;
    inspections: WorkOrderOperationRecord['qcInspections'];
    handovers: WorkOrderOperationRecord['qcHandovers'];
    reworkOrders: WorkOrderOperationRecord['qcReworkOrders'];
  };
}
