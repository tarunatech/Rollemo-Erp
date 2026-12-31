export type DeliveryChallanStatus =
  | 'DRAFT'
  | 'DISPATCHED'
  | 'PARTIALLY_DELIVERED'
  | 'DELIVERED'
  | 'CANCELLED';

export interface DeliveryChallanDto {
  id: string;
  organizationId: string;
  challanNumber: string;
  salesOrderId: string;
  customerId: string;
  customerNameSnapshot: string;
  customerCodeSnapshot: string;
  salesOrderNumberSnapshot: string;
  status: DeliveryChallanStatus;
  dispatchDate: string;
  vehicleNumber: string | null;
  driverName: string | null;
  driverContact: string | null;
  lrNumber: string | null;
  transporterName: string | null;
  ewayBillNumber: string | null;
  remarks: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryChallanLineDto {
  id: string;
  deliveryChallanId: string;
  lineNumber: number;
  salesOrderItemId: string;
  salesOrderScheduleId: string | null;
  itemConfigId: string;
  requestedLotId: string | null;
  qcEligibilityId: string | null;
  inventoryIssueId: string | null;
  itemDescription: string;
  uom: string;
  dispatchedQty: string;
  deliveredQty: string;
  remarks: string | null;
}

export interface DeliveryChallanLotAllocationDto {
  id: string;
  deliveryChallanLineId: string;
  inventoryLotId: string;
  inventoryIssueAllocationId: string | null;
  lotNumberSnapshot: string;
  allocatedQty: string;
}

export interface DeliveryChallanHistoryDto {
  id: string;
  deliveryChallanId: string;
  fromStatus: DeliveryChallanStatus | null;
  toStatus: DeliveryChallanStatus;
  action: string;
  remarks: string | null;
  createdAt: string;
}

export interface DeliveryChallanDetailDto {
  header: DeliveryChallanDto;
  lines: DeliveryChallanLineDto[];
  lotAllocations: DeliveryChallanLotAllocationDto[];
  history: DeliveryChallanHistoryDto[];
}

export interface DispatchLookupsDto {
  salesOrders: Array<{
    id: string;
    salesOrderNumber: string;
    customerId: string;
    customerNameSnapshot: string;
    customerCodeSnapshot: string;
    status: string;
  }>;
  inventoryItems: Array<{
    id: string;
    itemKey: string;
    itemCodeSnapshot: string;
    itemNameSnapshot: string;
    baseUom: string;
  }>;
  availableLots: Array<{
    id: string;
    itemConfigId: string;
    lotNumber: string;
    stockStage: string;
    availableQty: string;
    qualityStatus: string;
    hasQcHold: boolean;
    hasExpiryHold: boolean;
    receivedAt: string;
  }>;
  qcEligibilities: Array<{
    id: string;
    workOrderId: string;
    inventoryLotId: string | null;
    eligibleQty: string;
    dispatchedQty: string;
    status: string;
  }>;
}

export interface DispatchSalesOrderContextDto {
  header: {
    id: string;
    salesOrderNumber: string;
    customerId: string;
    customerNameSnapshot: string;
    customerCodeSnapshot: string;
    status: string;
  };
  items: Array<{
    id: string;
    lineNumber: number;
    partId: string | null;
    partNumberSnapshot: string | null;
    partDescriptionSnapshot: string | null;
    uom: string;
    orderedQuantity: string;
    dispatchedQuantity: string;
    fulfilledQuantity: string;
  }>;
  schedules: Array<{
    id: string;
    salesOrderItemId: string;
    scheduleNumber: number;
    deliveryDate: string;
    quantity: string;
    deliveredQuantity: string;
    status: string;
  }>;
}
