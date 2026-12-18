import type {
  MaintenanceChecklistExecutionItem,
  MaintenanceChecklistTemplateItem,
} from '../../database/schema/maintenance.schema.js';
import type { MachineOperationalStatus } from './machines.types.js';

export const MAINTENANCE_TYPES = ['PREVENTIVE', 'CORRECTIVE'] as const;
export type MaintenanceType = (typeof MAINTENANCE_TYPES)[number];

export const MAINTENANCE_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type MaintenanceSeverity = (typeof MAINTENANCE_SEVERITIES)[number];

export const PM_RECURRENCE_UNITS = [
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'SEMI_ANNUAL',
  'ANNUAL',
  'CUSTOM_DAYS',
] as const;
export type PmRecurrenceUnit = (typeof PM_RECURRENCE_UNITS)[number];

export const PM_ANCHOR_MODES = ['FIXED_CALENDAR'] as const;
export type PmAnchorMode = (typeof PM_ANCHOR_MODES)[number];

export const MAINTENANCE_ORDER_STATUSES = [
  'SCHEDULED',
  'DUE',
  'OVERDUE',
  'REPORTED',
  'ASSIGNED',
  'IN_PROGRESS',
  'WORK_COMPLETED',
  'VERIFIED',
  'RELEASED',
  'CLOSED',
  'CANCELLED',
] as const;
export type MaintenanceOrderStatus = (typeof MAINTENANCE_ORDER_STATUSES)[number];

export const MAINTENANCE_DOCUMENT_KINDS = [
  'BREAKDOWN_PHOTO',
  'CHECKLIST_EVIDENCE',
  'REPAIR_REPORT',
  'VERIFICATION_EVIDENCE',
] as const;
export type MaintenanceDocumentKind = (typeof MAINTENANCE_DOCUMENT_KINDS)[number];

export const CANCELLABLE_MAINTENANCE_ORDER_STATUSES = new Set<MaintenanceOrderStatus>([
  'SCHEDULED',
  'DUE',
  'OVERDUE',
  'REPORTED',
  'ASSIGNED',
  'IN_PROGRESS',
]);

export const EDITABLE_MAINTENANCE_ORDER_STATUSES = new Set<MaintenanceOrderStatus>([
  'SCHEDULED',
  'DUE',
  'OVERDUE',
  'REPORTED',
  'ASSIGNED',
  'IN_PROGRESS',
]);

export interface MaintenancePlanRecord {
  id: string;
  machineId: string;
  planCode: string;
  planName: string;
  maintenanceCategory: string;
  description: string | null;
  recurrenceUnit: PmRecurrenceUnit;
  intervalValue: number;
  recurrenceAnchorMode: PmAnchorMode;
  anchorDate: string;
  nextNominalDate: string;
  nextDueDate: string;
  leadTimeDays: number;
  checklistTemplateJson: MaintenanceChecklistTemplateItem[];
  requiresVerification: boolean;
  maxPostponementsPerCycle: number | null;
  maxPostponementExtensionDays: number | null;
  isActive: boolean;
  deactivatedAt: Date | null;
  deactivatedBy: string | null;
  deactivationReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MaintenancePlanSummaryRecord extends MaintenancePlanRecord {
  machine: {
    id: string;
    machineCode: string;
    machineName: string;
    status: MachineOperationalStatus;
    isActive: boolean;
  };
}

export interface MaintenancePostponementRecord {
  id: string;
  planId: string;
  maintenanceOrderId: string | null;
  nominalScheduledDate: string;
  occurrenceKey: string | null;
  previousDueDate: string;
  revisedDueDate: string;
  reason: string;
  requestedByUserId: string;
  approvedByUserId: string;
  approvedAt: Date;
  createdAt: Date;
}

export interface MaintenancePlanDetailRecord extends MaintenancePlanSummaryRecord {
  postponements: MaintenancePostponementRecord[];
}

export interface MaintenanceOrderRowRecord {
  id: string;
  ticketNumber: string;
  machineId: string;
  planId: string | null;
  maintenanceType: MaintenanceType;
  severity: MaintenanceSeverity;
  status: MaintenanceOrderStatus;
  occurrenceKey: string | null;
  nominalScheduledDate: string | null;
  dueDate: string | null;
  title: string;
  problemDescription: string | null;
  requiresVerification: boolean;
  blockingHoldActive: boolean;
  reportedByUserId: string | null;
  reportedAt: Date;
  assignedEmployeeId: string | null;
  assignedByUserId: string | null;
  assignedAt: Date | null;
  startedByUserId: string | null;
  startedAt: Date | null;
  diagnosisSummary: string | null;
  workNotes: string | null;
  checklistExecutionJson: MaintenanceChecklistExecutionItem[];
  downtimeStartedAt: Date | null;
  downtimeEndedAt: Date | null;
  downtimeMinutes: number | null;
  completedByUserId: string | null;
  completedAt: Date | null;
  verificationNotes: string | null;
  verifiedByUserId: string | null;
  verifiedAt: Date | null;
  releasedByUserId: string | null;
  releasedAt: Date | null;
  releaseNotes: string | null;
  closedByUserId: string | null;
  closedAt: Date | null;
  closureNotes: string | null;
  cancelledByUserId: string | null;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MaintenanceDocumentRecord {
  id: string;
  maintenanceOrderId: string;
  documentId: string;
  documentKind: MaintenanceDocumentKind;
  remarks: string | null;
  uploadedByUserId: string | null;
  uploadedAt: Date;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  isActive: boolean;
}

export interface MaintenanceOrderEventRecord {
  id: string;
  maintenanceOrderId: string;
  eventType: string;
  fromStatus: MaintenanceOrderStatus | null;
  toStatus: MaintenanceOrderStatus;
  machineStatusFrom: MachineOperationalStatus | null;
  machineStatusTo: MachineOperationalStatus | null;
  summary: string | null;
  actorUserId: string | null;
  occurredAt: Date;
}

export interface MaintenanceOrderSummaryRecord extends MaintenanceOrderRowRecord {
  machine: {
    id: string;
    machineCode: string;
    machineName: string;
    status: MachineOperationalStatus;
    isActive: boolean;
  };
  assignedEmployee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    designation: string | null;
  } | null;
}

export interface MaintenanceOrderDetailRecord extends MaintenanceOrderSummaryRecord {
  plan: {
    id: string;
    planCode: string;
    planName: string;
  } | null;
  documents: MaintenanceDocumentRecord[];
  events: MaintenanceOrderEventRecord[];
}

export interface EligibleEmployeeRecord {
  id: string;
  userId: string | null;
  employeeCode: string;
  firstName: string;
  lastName: string;
  designation: string | null;
  department: string | null;
  employmentStatus: string;
  isActive: boolean;
}
