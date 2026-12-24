import type { MachineTechnicalSpecifications } from '../../database/schema/machines.schema.js';
import type { AuthenticatedUser } from '../../types/api.types.js';

export const MACHINE_OPERATIONAL_STATUSES = [
  'RUNNING',
  'IDLE',
  'MAINTENANCE',
  'BREAKDOWN',
  'RETIRED',
] as const;

export type MachineOperationalStatus = (typeof MACHINE_OPERATIONAL_STATUSES)[number];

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

export type MachineAvailabilityStatus =
  | 'AVAILABLE'
  | 'RUNNING'
  | 'BREAKDOWN'
  | 'MAINTENANCE'
  | 'INACTIVE'
  | 'RETIRED';

/**
 * Administrative operational status transition graph for Phase 12A.1.
 * Automatic production-driven or maintenance-driven transitions are deferred
 * until Maintenance and Work Order modules are implemented.
 */
export const ALLOWED_MACHINE_STATUS_TRANSITIONS: Readonly<
  Record<MachineOperationalStatus, ReadonlySet<MachineOperationalStatus>>
> = {
  IDLE: new Set<MachineOperationalStatus>(['RUNNING', 'MAINTENANCE', 'BREAKDOWN', 'RETIRED']),
  RUNNING: new Set<MachineOperationalStatus>(['IDLE', 'MAINTENANCE', 'BREAKDOWN']),
  MAINTENANCE: new Set<MachineOperationalStatus>(['IDLE', 'RUNNING', 'BREAKDOWN', 'RETIRED']),
  BREAKDOWN: new Set<MachineOperationalStatus>(['MAINTENANCE', 'IDLE', 'RETIRED']),
  RETIRED: new Set<MachineOperationalStatus>([]),
};

export interface DefaultMachineCategorySeed {
  code: string;
  name: string;
  sortOrder: number;
  isSystem: boolean;
}

/**
 * Exact 8 confirmed Rollamo engineering machine categories.
 */
export const DEFAULT_MACHINE_CATEGORIES: readonly DefaultMachineCategorySeed[] = [
  { code: 'CNC_TURNING', name: 'CNC Turning', sortOrder: 1, isSystem: true },
  { code: 'CNC_MILLING', name: 'CNC Milling', sortOrder: 2, isSystem: true },
  { code: 'LASER_BANDSAW', name: 'Laser & Bandsaw', sortOrder: 3, isSystem: true },
  { code: 'INJECTION_MOULDING', name: 'Injection Moulding', sortOrder: 4, isSystem: true },
  { code: 'CENTRELESS_GRINDING', name: 'Centreless Grinding', sortOrder: 5, isSystem: true },
  { code: 'CNC_PRESS_BRAKE', name: 'CNC Press Brake', sortOrder: 6, isSystem: true },
  { code: 'SPARK_EROSION_EDM', name: 'Spark Erosion EDM', sortOrder: 7, isSystem: true },
  { code: 'CONVENTIONAL_MACHINES', name: 'Conventional Machines', sortOrder: 8, isSystem: true },
] as const;

export interface MachineActorContext {
  userId: string;
  organizationId?: string | null;
  authenticatedUser?: AuthenticatedUser;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface MachineCategoryRecord {
  id: string;
  code: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isSystem: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface MachineRowRecord {
  id: string;
  organizationId?: string | null;
  machineCode: string;
  machineName: string;
  categoryId: string;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  assetTag: string | null;
  commissioningDate: string | null;
  locationDescription: string | null;
  specificationsJson: MachineTechnicalSpecifications;
  status: MachineOperationalStatus;
  statusReason: string | null;
  statusUpdatedAt: Date;
  statusUpdatedBy: string | null;
  isActive: boolean;
  deactivatedAt: Date | null;
  deactivatedBy: string | null;
  deactivationReason: string | null;
  notes: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MachineStatusHistoryRecord {
  id: string;
  machineId: string;
  fromStatus: MachineOperationalStatus | null;
  toStatus: MachineOperationalStatus;
  reason: string | null;
  changedBy: string | null;
  changedAt: Date;
}

export interface MachineRecord extends MachineRowRecord {
  category: Pick<MachineCategoryRecord, 'id' | 'code' | 'name'>;
}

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

export type MachineSortBy =
  | 'machineCode'
  | 'machineName'
  | 'status'
  | 'createdAt'
  | 'updatedAt';

export type SortOrder = 'asc' | 'desc';

export interface MachineListFilters {
  page: number;
  limit: number;
  organizationId?: string | null;
  search?: string;
  categoryId?: string;
  categoryCode?: string;
  status?: MachineOperationalStatus;
  isActive?: boolean;
  sortBy?: MachineSortBy;
  sortOrder?: SortOrder;
}

/**
 * Integration summary contract for future Routing (Module 8),
 * Work Orders (Module 11), and Reports (Module 25) without creating
 * premature database foreign keys.
 */
export interface MachineMasterIntegrationSummary {
  id: string;
  machineCode: string;
  machineName: string;
  categoryCode: string;
  categoryName: string;
  status: MachineOperationalStatus;
  isActive: boolean;
}
