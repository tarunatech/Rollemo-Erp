import type { MachineOperationalStatus } from './machines.types';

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

export const CANCELLABLE_MAINTENANCE_ORDER_STATUSES: ReadonlySet<MaintenanceOrderStatus> = new Set([
  'SCHEDULED',
  'DUE',
  'OVERDUE',
  'REPORTED',
  'ASSIGNED',
  'IN_PROGRESS',
]);

export const EDITABLE_MAINTENANCE_ORDER_STATUSES: ReadonlySet<MaintenanceOrderStatus> = new Set([
  'SCHEDULED',
  'DUE',
  'OVERDUE',
  'REPORTED',
  'ASSIGNED',
  'IN_PROGRESS',
]);

export const STARTABLE_MAINTENANCE_ORDER_STATUSES: ReadonlySet<MaintenanceOrderStatus> = new Set([
  'SCHEDULED',
  'DUE',
  'OVERDUE',
  'REPORTED',
  'ASSIGNED',
]);

export interface MaintenanceChecklistTemplateItem {
  stepKey: string;
  label: string;
  instructions?: string | null;
  isRequired: boolean;
}

export interface MaintenanceChecklistExecutionItem {
  stepKey: string;
  label: string;
  isRequired: boolean;
  completed: boolean;
  notes?: string | null;
}

export interface MaintenanceMachineSummary {
  id: string;
  machineCode: string;
  machineName: string;
  status: MachineOperationalStatus;
  isActive: boolean;
}

export interface MaintenancePlanRecord {
  id: string;
  machineId: string;
  planCode: string;
  planName: string;
  maintenanceCategory: string;
  description: string | null;
  recurrenceUnit: PmRecurrenceUnit;
  intervalValue: number;
  recurrenceAnchorMode: 'FIXED_CALENDAR';
  anchorDate: string;
  nextNominalDate: string;
  nextDueDate: string;
  leadTimeDays: number;
  checklistTemplateJson: MaintenanceChecklistTemplateItem[];
  requiresVerification: boolean;
  maxPostponementsPerCycle: number | null;
  maxPostponementExtensionDays: number | null;
  isActive: boolean;
  deactivatedAt: string | null;
  deactivatedBy: string | null;
  deactivationReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MaintenancePlanSummaryRecord extends MaintenancePlanRecord {
  machine: MaintenanceMachineSummary;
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
  approvedAt: string;
  createdAt: string;
}

export interface MaintenancePlanDetailRecord extends MaintenancePlanSummaryRecord {
  postponements: MaintenancePostponementRecord[];
}

export interface MaintenanceDocumentRecord {
  id: string;
  maintenanceOrderId: string;
  documentId: string;
  documentKind: MaintenanceDocumentKind;
  remarks: string | null;
  uploadedByUserId: string | null;
  uploadedAt: string;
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
  occurredAt: string;
}

export interface MaintenanceAssignedEmployeeSummary {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  designation: string | null;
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
  reportedAt: string;
  assignedEmployeeId: string | null;
  assignedByUserId: string | null;
  assignedAt: string | null;
  startedByUserId: string | null;
  startedAt: string | null;
  diagnosisSummary: string | null;
  workNotes: string | null;
  checklistExecutionJson: MaintenanceChecklistExecutionItem[];
  downtimeStartedAt: string | null;
  downtimeEndedAt: string | null;
  downtimeMinutes: number | null;
  completedByUserId: string | null;
  completedAt: string | null;
  verificationNotes: string | null;
  verifiedByUserId: string | null;
  verifiedAt: string | null;
  releasedByUserId: string | null;
  releasedAt: string | null;
  releaseNotes: string | null;
  closedByUserId: string | null;
  closedAt: string | null;
  closureNotes: string | null;
  cancelledByUserId: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MaintenanceOrderSummaryRecord extends MaintenanceOrderRowRecord {
  machine: MaintenanceMachineSummary;
  assignedEmployee: MaintenanceAssignedEmployeeSummary | null;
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

export interface ScheduleGenerationPlanResult {
  planId: string;
  planCode: string;
  machineId: string;
  nominalScheduledDate: string;
  action:
    | 'CREATED'
    | 'UPDATED_STATUS'
    | 'ALREADY_EXISTS'
    | 'NOT_YET_IN_LEAD_WINDOW'
    | 'SKIPPED_CANCELLED_OCCURRENCE'
    | 'SKIPPED_MACHINE_UNAVAILABLE';
  orderId?: string;
  ticketNumber?: string;
  status?: MaintenanceOrderStatus;
}

export interface GeneratePmSchedulesResponse {
  asOfDate: string;
  results: ScheduleGenerationPlanResult[];
}

export interface ListMaintenancePlansQuery {
  page?: number;
  limit?: number;
  machineId?: string;
  isActive?: boolean;
  search?: string;
}

export interface CreateMaintenancePlanInput {
  machineId: string;
  planCode: string;
  planName: string;
  maintenanceCategory: string;
  description?: string | null;
  recurrenceUnit: PmRecurrenceUnit;
  intervalValue: number;
  anchorDate: string;
  leadTimeDays: number;
  checklistTemplate: MaintenanceChecklistTemplateItem[];
  requiresVerification: boolean;
  maxPostponementsPerCycle?: number | null;
  maxPostponementExtensionDays?: number | null;
}

export interface UpdateMaintenancePlanInput {
  planName?: string;
  maintenanceCategory?: string;
  description?: string | null;
  leadTimeDays?: number;
  checklistTemplate?: MaintenanceChecklistTemplateItem[];
  requiresVerification?: boolean;
  maxPostponementsPerCycle?: number | null;
  maxPostponementExtensionDays?: number | null;
}

export interface PostponeMaintenancePlanInput {
  revisedDueDate: string;
  reason: string;
  requestedByUserId?: string;
}

export interface ListMaintenanceOrdersQuery {
  page?: number;
  limit?: number;
  machineId?: string;
  planId?: string;
  maintenanceType?: MaintenanceType;
  severity?: MaintenanceSeverity;
  status?: MaintenanceOrderStatus;
  blockingHoldActive?: boolean;
  assignedEmployeeId?: string;
  dueDate?: string;
  search?: string;
}

export interface CreateCorrectiveOrderInput {
  machineId: string;
  severity: MaintenanceSeverity;
  title: string;
  problemDescription?: string | null;
  dueDate?: string | null;
  assignedEmployeeId?: string;
}

export interface UpdateMaintenanceOrderInput {
  severity?: MaintenanceSeverity;
  title?: string;
  problemDescription?: string | null;
  diagnosisSummary?: string | null;
  workNotes?: string | null;
  checklistExecution?: MaintenanceChecklistExecutionItem[];
  downtimeStartedAt?: string | null;
  downtimeEndedAt?: string | null;
}

export interface CompleteMaintenanceOrderInput {
  diagnosisSummary?: string | null;
  workNotes?: string | null;
  checklistExecution?: MaintenanceChecklistExecutionItem[];
  downtimeStartedAt?: string;
  downtimeEndedAt?: string;
  downtimeMinutes?: number;
}
