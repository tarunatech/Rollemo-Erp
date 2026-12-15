import { z } from 'zod';
import type {
  EditableScheduleStatus,
  SalesOrderAmendmentStatus,
  SalesOrderScheduleStatus,
  SalesOrderSortBy,
  SalesOrderStatus,
  UploadableSalesOrderDocumentKind,
} from '../types/salesOrders.types';

export const SALES_ORDER_STATUSES: ReadonlyArray<SalesOrderStatus> = [
  'DRAFT',
  'PENDING_APPROVAL',
  'CONFIRMED',
  'ON_HOLD',
  'PARTIALLY_COMPLETED',
  'COMPLETED',
  'CANCELLED',
];

export const SALES_ORDER_EDITABLE_SCHEDULE_STATUSES: ReadonlyArray<EditableScheduleStatus> = [
  'PENDING',
  'COMMITTED',
  'CANCELLED',
];

export const SALES_ORDER_SCHEDULE_STATUSES: ReadonlyArray<SalesOrderScheduleStatus> = [
  'PENDING',
  'COMMITTED',
  'PARTIALLY_DISPATCHED',
  'DISPATCHED',
  'CANCELLED',
];

export const SALES_ORDER_AMENDMENT_STATUSES: ReadonlyArray<SalesOrderAmendmentStatus> = [
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
];

export const SALES_ORDER_UPLOAD_DOCUMENT_KINDS: ReadonlyArray<UploadableSalesOrderDocumentKind> = [
  'CUSTOMER_PO',
  'AMENDMENT_DOC',
  'COMMERCIAL_ANNEXURE',
];

export const SALES_ORDER_SORT_OPTIONS: ReadonlyArray<{
  value: SalesOrderSortBy;
  label: string;
}> = [
  { value: 'createdAt', label: 'Created Date' },
  { value: 'updatedAt', label: 'Last Updated' },
  { value: 'orderDate', label: 'Order Date' },
  { value: 'salesOrderNumber', label: 'Sales Order Number' },
  { value: 'status', label: 'Status' },
  { value: 'grandTotal', label: 'Grand Total' },
];

export const AMENDABLE_SALES_ORDER_STATUSES: ReadonlySet<SalesOrderStatus> = new Set([
  'CONFIRMED',
  'ON_HOLD',
  'PARTIALLY_COMPLETED',
]);

export const TERMINAL_SALES_ORDER_STATUSES: ReadonlySet<SalesOrderStatus> = new Set([
  'COMPLETED',
  'CANCELLED',
]);

export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const QTY_STRING_PATTERN = /^(?:0|[1-9]\d{0,10})(?:\.\d{1,3})?$/;

export const isoDateSchema = z
  .string()
  .trim()
  .regex(ISO_DATE_PATTERN, 'Date must be formatted as YYYY-MM-DD')
  .refine((val) => {
    const d = new Date(`${val}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
  }, 'Invalid calendar date');

export function isValidPositiveQuantityString(raw: string): boolean {
  const trimmed = raw.trim();
  if (!QTY_STRING_PATTERN.test(trimmed)) return false;
  const scaled = toQuantityMilliUnits(trimmed);
  return scaled !== null && scaled > 0n;
}

/**
 * Exact 3-decimal integer comparison helper (e.g. "10.250" -> 10250n) to avoid
 * IEEE-754 floating-point drift in schedule/conversion quantity guards.
 */
export function toQuantityMilliUnits(raw: string | null | undefined): bigint | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!QTY_STRING_PATTERN.test(trimmed)) return null;
  const [intPart = '0', fracPart = ''] = trimmed.split('.');
  const paddedFrac = `${fracPart}000`.slice(0, 3);
  return BigInt(intPart) * 1000n + BigInt(paddedFrac);
}

export function formatMilliUnitsToQty(milliUnits: bigint): string {
  const safe = milliUnits < 0n ? 0n : milliUnits;
  const intPart = safe / 1000n;
  const fracPart = (safe % 1000n).toString().padStart(3, '0');
  return `${intPart.toString()}.${fracPart}`;
}

export const positiveQuantitySchema = z
  .string()
  .trim()
  .refine(isValidPositiveQuantityString, 'Quantity must be a positive decimal with up to 3 decimal places');

export const rejectOrHoldOrCancelReasonSchema = z.object({
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(2000),
});

export const amendmentReasonSchema = z.object({
  amendmentReason: z
    .string()
    .trim()
    .min(5, 'Amendment reason must be at least 5 characters')
    .max(2000),
});

export const rejectAmendmentSchema = z.object({
  reviewNotes: z
    .string()
    .trim()
    .min(3, 'Rejection notes must be at least 3 characters')
    .max(2000),
});

export const ALLOWED_SO_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);
