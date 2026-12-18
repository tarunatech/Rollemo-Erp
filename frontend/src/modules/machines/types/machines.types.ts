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

export interface MachineDetailRecord extends MachineRecord {
  statusHistory: MachineStatusHistoryRecord[];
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
