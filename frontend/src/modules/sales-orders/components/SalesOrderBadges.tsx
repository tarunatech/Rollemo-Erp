import { Badge } from '@/components/ui';
import type {
  SalesOrderAmendmentStatus,
  SalesOrderDocumentKind,
  SalesOrderScheduleStatus,
  SalesOrderStatus,
} from '../types/salesOrders.types';
import { formatSalesOrderLabel } from '../utils/salesOrderFormat';

const STATUS_TONE_MAP: Record<
  SalesOrderStatus,
  'neutral' | 'gold' | 'success' | 'warning' | 'danger' | 'info'
> = {
  DRAFT: 'neutral',
  PENDING_APPROVAL: 'warning',
  CONFIRMED: 'success',
  ON_HOLD: 'warning',
  PARTIALLY_COMPLETED: 'info',
  COMPLETED: 'success',
  CANCELLED: 'danger',
};

const SCHEDULE_TONE_MAP: Record<
  SalesOrderScheduleStatus,
  'neutral' | 'gold' | 'success' | 'warning' | 'danger' | 'info'
> = {
  PENDING: 'neutral',
  COMMITTED: 'info',
  PARTIALLY_DISPATCHED: 'gold',
  DISPATCHED: 'success',
  CANCELLED: 'danger',
};

const AMENDMENT_TONE_MAP: Record<
  SalesOrderAmendmentStatus,
  'warning' | 'success' | 'danger'
> = {
  PENDING_APPROVAL: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
};

const DOC_KIND_TONE_MAP: Record<
  SalesOrderDocumentKind,
  'neutral' | 'gold' | 'info' | 'warning'
> = {
  CUSTOMER_PO: 'gold',
  SO_CONFIRMATION_PDF: 'info',
  AMENDMENT_DOC: 'warning',
  COMMERCIAL_ANNEXURE: 'neutral',
};

export function SalesOrderStatusBadge({ status }: { status: SalesOrderStatus }) {
  return <Badge tone={STATUS_TONE_MAP[status]}>{formatSalesOrderLabel(status)}</Badge>;
}

export function SalesOrderScheduleStatusBadge({ status }: { status: SalesOrderScheduleStatus }) {
  return <Badge tone={SCHEDULE_TONE_MAP[status]}>{formatSalesOrderLabel(status)}</Badge>;
}

export function SalesOrderAmendmentStatusBadge({ status }: { status: SalesOrderAmendmentStatus }) {
  return <Badge tone={AMENDMENT_TONE_MAP[status]}>{formatSalesOrderLabel(status)}</Badge>;
}

export function SalesOrderDocumentKindBadge({ kind }: { kind: SalesOrderDocumentKind }) {
  return <Badge tone={DOC_KIND_TONE_MAP[kind]}>{formatSalesOrderLabel(kind)}</Badge>;
}
