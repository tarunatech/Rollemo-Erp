import { Badge } from '@/components/ui';
import type {
  MaintenanceDocumentKind,
  MaintenanceOrderStatus,
  MaintenanceSeverity,
  MaintenanceType,
} from '../types/maintenance.types';
import {
  formatMaintenanceDocKindLabel,
  formatMaintenanceOrderStatusLabel,
  formatMaintenanceSeverityLabel,
  formatMaintenanceTypeLabel,
} from '../utils/maintenanceFormat';

type BadgeTone = 'neutral' | 'gold' | 'success' | 'warning' | 'danger' | 'info';

const ORDER_STATUS_TONE: Record<MaintenanceOrderStatus, BadgeTone> = {
  SCHEDULED: 'neutral',
  DUE: 'gold',
  OVERDUE: 'danger',
  REPORTED: 'danger',
  ASSIGNED: 'info',
  IN_PROGRESS: 'warning',
  WORK_COMPLETED: 'info',
  VERIFIED: 'success',
  RELEASED: 'gold',
  CLOSED: 'success',
  CANCELLED: 'neutral',
};

const SEVERITY_TONE: Record<MaintenanceSeverity, BadgeTone> = {
  LOW: 'neutral',
  MEDIUM: 'info',
  HIGH: 'warning',
  CRITICAL: 'danger',
};

const DOC_KIND_TONE: Record<MaintenanceDocumentKind, BadgeTone> = {
  BREAKDOWN_PHOTO: 'warning',
  CHECKLIST_EVIDENCE: 'info',
  REPAIR_REPORT: 'neutral',
  VERIFICATION_EVIDENCE: 'success',
};

export function MaintenanceOrderStatusBadge({ status }: { status: MaintenanceOrderStatus }) {
  return (
    <Badge tone={ORDER_STATUS_TONE[status]}>{formatMaintenanceOrderStatusLabel(status)}</Badge>
  );
}

export function MaintenanceSeverityBadge({ severity }: { severity: MaintenanceSeverity }) {
  return <Badge tone={SEVERITY_TONE[severity]}>{formatMaintenanceSeverityLabel(severity)}</Badge>;
}

export function MaintenanceTypeBadge({ maintenanceType }: { maintenanceType: MaintenanceType }) {
  return (
    <Badge tone={maintenanceType === 'CORRECTIVE' ? 'warning' : 'info'}>
      {formatMaintenanceTypeLabel(maintenanceType)}
    </Badge>
  );
}

export function MaintenanceHoldBadge({ active }: { active: boolean }) {
  return active ? <Badge tone="danger">Blocking Hold</Badge> : <Badge tone="neutral">No Hold</Badge>;
}

export function MaintenanceDocumentKindBadge({ kind }: { kind: MaintenanceDocumentKind }) {
  return <Badge tone={DOC_KIND_TONE[kind]}>{formatMaintenanceDocKindLabel(kind)}</Badge>;
}
