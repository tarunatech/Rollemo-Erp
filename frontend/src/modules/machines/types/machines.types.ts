export const MACHINE_OPERATIONAL_STATUSES = [
  'RUNNING',
  'IDLE',
  'MAINTENANCE',
  'BREAKDOWN',
  'RETIRED',
] as const;

export type MachineOperationalStatus = (typeof MACHINE_OPERATIONAL_STATUSES)[number];

export const INITIAL_MACHINE_OPERATIONAL_STATUSES = [
  'IDLE',
  'RUNNING',
  'MAINTENANCE',
  'BREAKDOWN',
] as const;

export type InitialMachineOperationalStatus =
  (typeof INITIAL_MACHINE_OPERATIONAL_STATUSES)[number];

export const ALLOWED_MACHINE_STATUS_TRANSITIONS: Record<
  MachineOperationalStatus,
  readonly MachineOperationalStatus[]
> = {
  IDLE: ['RUNNING', 'MAINTENANCE', 'BREAKDOWN', 'RETIRED'],
  RUNNING: ['IDLE', 'MAINTENANCE', 'BREAKDOWN'],
  MAINTENANCE: ['IDLE', 'RUNNING', 'BREAKDOWN', 'RETIRED'],
  BREAKDOWN: ['MAINTENANCE', 'IDLE', 'RETIRED'],
  RETIRED: [],
};

export const POWER_REQUIREMENT_UNITS = ['kW', 'kVA', 'HP'] as const;
export type PowerRequirementUnit = (typeof POWER_REQUIREMENT_UNITS)[number];

export const MACHINE_SORT_FIELDS = [
  'machineCode',
  'machineName',
  'status',
  'createdAt',
  'updatedAt',
] as const;

export type MachineSortBy = (typeof MACHINE_SORT_FIELDS)[number];

export interface MachinePowerRequirement {
  value: number;
  unit: PowerRequirementUnit;
}

export interface MachineCapacityMetric {
  key: string;
  label: string;
  value: string | number;
  unit?: string | null;
}

export interface MachineSpecifications {
  summary?: string;
  controller?: string;
  powerRequirement?: MachinePowerRequirement | null;
  axesCount?: number | null;
  capacityMetrics?: MachineCapacityMetric[];
  notes?: string;
}

export interface MachineCategoryRecord {
  id: string;
  code: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isSystem: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MachineStatusHistoryRecord {
  id: string;
  machineId: string;
  fromStatus: MachineOperationalStatus | null;
  toStatus: MachineOperationalStatus;
  reason: string | null;
  changedBy: string | null;
  changedAt: string;
}

export interface MachineCategorySummary {
  id: string;
  code: string;
  name: string;
}

export interface MachineRecord {
  id: string;
  machineCode: string;
  machineName: string;
  categoryId: string;
  category: MachineCategorySummary;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  assetTag: string | null;
  commissioningDate: string | null;
  locationDescription: string | null;
  specificationsJson: MachineSpecifications;
  status: MachineOperationalStatus;
  statusReason: string | null;
  statusUpdatedAt: string;
  statusUpdatedBy: string | null;
  isActive: boolean;
  deactivatedAt: string | null;
  deactivatedBy: string | null;
  deactivationReason: string | null;
  notes: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export const MACHINE_AVAILABILITY_STATUSES = [
  'AVAILABLE',
  'RUNNING',
  'BREAKDOWN',
  'MAINTENANCE',
  'INACTIVE',
  'RETIRED',
] as const;

export type MachineAvailabilityStatus = (typeof MACHINE_AVAILABILITY_STATUSES)[number];

export interface MachineAvailabilitySummary {
  availabilityStatus: MachineAvailabilityStatus;
  isAvailableForAssignment: boolean;
  blockingReason: string | null;
  blockingHoldCount: number;
  blockingTicketNumbers: string[];
  activeOperation: {
    operationId: string;
    workOrderId: string;
    workOrderNumber: string;
    operationSequence: number;
    operationCode: string;
    operationName: string;
    operationStatus: string;
    plannedQty: string;
  } | null;
}

export interface MachineDetailRecord extends MachineRecord {
  statusHistory: MachineStatusHistoryRecord[];
  availability?: MachineAvailabilitySummary;
}

export interface ListMachinesQuery {
  page?: number;
  limit?: number;
  search?: string;
  categoryId?: string;
  categoryCode?: string;
  status?: MachineOperationalStatus;
  isActive?: boolean;
  sortBy?: MachineSortBy;
  sortOrder?: 'asc' | 'desc';
}

export interface CreateMachineInput {
  machineCode: string;
  machineName: string;
  categoryId: string;
  manufacturer?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  assetTag?: string | null;
  commissioningDate?: string | null;
  locationDescription?: string | null;
  specifications?: MachineSpecifications;
  initialStatus?: InitialMachineOperationalStatus;
  statusReason?: string | null;
  notes?: string | null;
}

export interface UpdateMachineInput {
  machineCode?: string;
  machineName?: string;
  categoryId?: string;
  manufacturer?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  assetTag?: string | null;
  commissioningDate?: string | null;
  locationDescription?: string | null;
  specifications?: MachineSpecifications;
  notes?: string | null;
}

export interface ChangeMachineStatusInput {
  status: MachineOperationalStatus;
  expectedCurrentStatus?: MachineOperationalStatus;
  reason: string;
}

export interface DeactivateMachineInput {
  reason: string;
}

export interface ReactivateMachineInput {
  reason: string;
}

export interface RetireMachineInput {
  reason: string;
}

export const MACHINE_DOWNTIME_CATEGORIES = [
  'BREAKDOWN',
  'SETUP',
  'MATERIAL_WAIT',
  'REWORK',
  'MAINTENANCE',
  'OTHER',
] as const;

export type MachineDowntimeCategory = (typeof MACHINE_DOWNTIME_CATEGORIES)[number];

export const MACHINE_DOWNTIME_STATUSES = ['OPEN', 'RESOLVED'] as const;
export type MachineDowntimeStatus = (typeof MACHINE_DOWNTIME_STATUSES)[number];

export interface ListDowntimeQuery {
  page?: number;
  limit?: number;
  category?: MachineDowntimeCategory;
  status?: MachineDowntimeStatus;
  dateFrom?: string;
  dateTo?: string;
}

export interface MachineDowntimeLogRecord {
  id: string;
  machineId: string;
  downtimeNumber: string;
  category: MachineDowntimeCategory;
  status: MachineDowntimeStatus;
  workOrderId: string | null;
  workOrderNumber: string | null;
  operationId: string | null;
  operationCode: string | null;
  operationName: string | null;
  maintenanceOrderId: string | null;
  maintenanceTicketNumber: string | null;
  shiftId: string | null;
  shiftCodeSnapshot: string | null;
  shiftNameSnapshot: string | null;
  shiftProductionDate: string;
  startedAt: string;
  endedAt: string | null;
  durationMinutes: number | null;
  reasonDetail: string;
  resolutionNotes: string | null;
  reportedByUserId: string;
  reportedByEmail: string;
  resolvedByUserId: string | null;
  resolvedByEmail: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateDowntimeInput {
  category: MachineDowntimeCategory;
  workOrderId?: string | null;
  operationId?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  reasonDetail: string;
  resolutionNotes?: string | null;
}

export interface ResolveDowntimeInput {
  endedAt?: string | null;
  resolutionNotes: string;
}

export interface MachineOutcomesQuery {
  dateFrom?: string;
  dateTo?: string;
}

export interface MachineOutcomesKpis {
  producedGoodQty: number;
  operatorScrapQty: number;
  totalLoggedOutputQty: number;
  qcAcceptedQty: number;
  qcRejectedQty: number;
  qcReworkQty: number;
  qcHeldQty: number;
  expectedOutputQty: number | null;
  expectedOutputAvailable: boolean;
  varianceQty: number | null;
  qcAcceptedVarianceQty: number | null;
  totalRunMinutes: number;
  totalSetupMinutes: number;
  totalEntryDowntimeMinutes: number;
  controlledDowntimeMinutes: number;
  openDowntimeCount: number;
  utilizationPct: number | null;
  utilizationStatus: 'CALCULATED' | 'UNAVAILABLE';
}

export interface MachineOutcomeOperationRow {
  operationId: string;
  workOrderId: string;
  workOrderNumber: string;
  workOrderStatus: string;
  partNumberSnapshot: string;
  partNameSnapshot: string;
  uom: string;
  operationSequence: number;
  operationCode: string;
  operationName: string;
  operationStatus: string;
  eligibleInputQty: number;
  producedGoodQty: number;
  operatorScrapQty: number;
  qcAcceptedQty: number;
  qcRejectedQty: number;
  qcReworkQty: number;
  qcHeldQty: number;
  actualSetupMinutes: number;
  actualRunMinutes: number;
  actualDowntimeMinutes: number;
  cycleTimeSnapshot: number | null;
  timeUnitSnapshot: string | null;
  expectedOutputQty: number | null;
  varianceQty: number | null;
}

export interface MachineOutcomeEntryRow {
  id: string;
  workOrderId: string;
  operationId: string;
  workOrderNumber: string;
  partNumberSnapshot: string;
  operationSequence: number;
  operationCode: string;
  operationName: string;
  operatorEmail: string;
  productionDate: string;
  shiftCode: string | null;
  goodQty: string;
  scrapQty: string;
  setupMinutes: number;
  runMinutes: number;
  downtimeMinutes: number;
  notes: string | null;
  recordedAt: string;
  expectedOutputQty: number | null;
  varianceQty: number | null;
}

export interface MachineOutcomesResponse {
  machineId: string;
  machineCode: string;
  availability?: MachineAvailabilitySummary;
  formulaDocumentation: {
    expectedOutputFormula: string;
    actualOutputRule: string;
    varianceFormula: string;
  };
  kpis: MachineOutcomesKpis;
  downtimeByCategory: Array<{
    category: MachineDowntimeCategory;
    totalMinutes: number;
    eventCount: number;
  }>;
  operationsHistory: MachineOutcomeOperationRow[];
  recentEntries: MachineOutcomeEntryRow[];
}
