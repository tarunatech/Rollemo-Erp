import { hasPermission } from '@/modules/auth/utils/permissions';
import type { AuthenticatedUser } from '@/types/api.types';
import type {
  MaintenanceDocumentKind,
  MaintenanceOrderDetailRecord,
  MaintenanceOrderStatus,
  MaintenanceSeverity,
  MaintenanceType,
  PmRecurrenceUnit,
} from '../types/maintenance.types';

const ORDER_STATUS_LABELS: Record<MaintenanceOrderStatus, string> = {
  SCHEDULED: 'Scheduled',
  DUE: 'Due',
  OVERDUE: 'Overdue',
  REPORTED: 'Reported',
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'In Progress',
  WORK_COMPLETED: 'Work Completed',
  VERIFIED: 'Verified',
  RELEASED: 'Released',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
};

const SEVERITY_LABELS: Record<MaintenanceSeverity, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  CRITICAL: 'Critical',
};

const TYPE_LABELS: Record<MaintenanceType, string> = {
  PREVENTIVE: 'Preventive (PM)',
  CORRECTIVE: 'Corrective Breakdown',
};

const RECURRENCE_LABELS: Record<PmRecurrenceUnit, string> = {
  DAILY: 'Daily',
  WEEKLY: 'Weekly',
  MONTHLY: 'Monthly',
  QUARTERLY: 'Quarterly',
  SEMI_ANNUAL: 'Semi-Annual',
  ANNUAL: 'Annual',
  CUSTOM_DAYS: 'Custom Days',
};

const DOC_KIND_LABELS: Record<MaintenanceDocumentKind, string> = {
  BREAKDOWN_PHOTO: 'Breakdown Photo',
  CHECKLIST_EVIDENCE: 'Checklist Evidence',
  REPAIR_REPORT: 'Repair Report',
  VERIFICATION_EVIDENCE: 'Verification Evidence',
};

export function formatMaintenanceOrderStatusLabel(status: MaintenanceOrderStatus): string {
  return ORDER_STATUS_LABELS[status] ?? status;
}

export function formatMaintenanceSeverityLabel(severity: MaintenanceSeverity): string {
  return SEVERITY_LABELS[severity] ?? severity;
}

export function formatMaintenanceTypeLabel(type: MaintenanceType): string {
  return TYPE_LABELS[type] ?? type;
}

export function formatPmRecurrenceLabel(unit: PmRecurrenceUnit, interval = 1): string {
  const base = RECURRENCE_LABELS[unit] ?? unit;
  return interval === 1 ? base : `Every ${interval} (${base})`;
}

export function formatMaintenanceDocKindLabel(kind: MaintenanceDocumentKind): string {
  return DOC_KIND_LABELS[kind] ?? kind;
}

export function formatDowntimeMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return '—';
  if (minutes < 60) return `${minutes} min`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins === 0 ? `${hrs} hr` : `${hrs} hr ${mins} min`;
}

export function formatFileSizeBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Mirrors backend document upload authorization rules as a UI hint.
 * Authoritative validation is always enforced by the backend service inside runTx.
 */
export function getPermittedUploadDocumentKinds(
  user: Pick<AuthenticatedUser, 'id' | 'status' | 'permissions'> | null | undefined,
  order: Pick<
    MaintenanceOrderDetailRecord,
    'status' | 'maintenanceType' | 'reportedByUserId' | 'completedByUserId'
  >,
): MaintenanceDocumentKind[] {
  if (!user) return [];
  if (order.status === 'RELEASED' || order.status === 'CLOSED' || order.status === 'CANCELLED') {
    return [];
  }

  const hasReport = hasPermission(user, 'machines.maintenance.report');
  const hasManage = hasPermission(user, 'machines.maintenance.manage');
  const hasVerify = hasPermission(user, 'machines.maintenance.verify');
  const hasAssign = hasPermission(user, 'machines.maintenance.assign');

  const kinds: MaintenanceDocumentKind[] = [];

  if (
    order.status !== 'VERIFIED' &&
    (hasManage ||
      (hasReport &&
        !hasAssign &&
        order.maintenanceType === 'CORRECTIVE' &&
        order.reportedByUserId === user.id &&
        order.status !== 'WORK_COMPLETED'))
  ) {
    kinds.push('BREAKDOWN_PHOTO');
  }

  if (hasManage && order.status !== 'VERIFIED') {
    kinds.push('CHECKLIST_EVIDENCE', 'REPAIR_REPORT');
  }

  if (
    hasVerify &&
    (order.status === 'WORK_COMPLETED' || order.status === 'VERIFIED') &&
    order.completedByUserId !== user.id
  ) {
    kinds.push('VERIFICATION_EVIDENCE');
  }

  return kinds;
}
