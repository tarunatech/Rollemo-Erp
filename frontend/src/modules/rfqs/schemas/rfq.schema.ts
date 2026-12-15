import { z } from 'zod';
import type {
  ConvertEnquiryToRfqPayload,
  CreateRfqItemPayload,
  CreateRfqPayload,
  RfqDetailRecord,
  RfqItemRecord,
  RfqItemStatus,
  RfqStatus,
  UpdateRfqItemPayload,
  UpdateRfqPayload,
} from '../types/rfqs.types';

export const RFQ_STATUSES: readonly RfqStatus[] = [
  'DRAFT',
  'RECEIVED',
  'UNDER_REVIEW',
  'FEASIBILITY_PENDING',
  'COSTING_READY',
  'QUOTED',
  'CLOSED',
  'CANCELLED',
] as const;

export const RFQ_TERMINAL_STATUSES: readonly RfqStatus[] = ['CLOSED', 'CANCELLED'] as const;
export const RFQ_DOWNSTREAM_RESERVED_STATUSES: readonly RfqStatus[] = [
  'COSTING_READY',
  'QUOTED',
] as const;

export const RFQ_STATUS_TRANSITIONS: Record<RfqStatus, readonly RfqStatus[]> = {
  DRAFT: ['RECEIVED', 'CANCELLED'],
  RECEIVED: ['UNDER_REVIEW', 'CANCELLED'],
  UNDER_REVIEW: ['FEASIBILITY_PENDING', 'CLOSED', 'CANCELLED'],
  FEASIBILITY_PENDING: ['CLOSED', 'CANCELLED'],
  COSTING_READY: [],
  QUOTED: [],
  CLOSED: [],
  CANCELLED: [],
};

export function isTerminalRfqStatus(status: RfqStatus): boolean {
  return (RFQ_TERMINAL_STATUSES as readonly string[]).includes(status);
}

export function isDownstreamReservedRfqStatus(status: RfqStatus): boolean {
  return (RFQ_DOWNSTREAM_RESERVED_STATUSES as readonly string[]).includes(status);
}

export function isEditableRfqStatus(status: RfqStatus): boolean {
  return !isTerminalRfqStatus(status) && !isDownstreamReservedRfqStatus(status);
}

export function isEditableRfqItemStatus(status: RfqItemStatus): boolean {
  return status === 'PENDING_REVIEW';
}

const STRICT_DECIMAL_PATTERN = /^([+-])?(?:(\d+)(?:\.(\d+))?)$/;

export function parseStrictFixedDecimalInput(
  raw: string,
  options: {
    fieldName: string;
    precision: number;
    scale: number;
    allowZero: boolean;
  },
): { ok: true; value: string } | { ok: false; message: string } {
  const maxIntegerDigits = options.precision - options.scale;
  const text = raw.trim();
  if (!text) {
    return { ok: false, message: `${options.fieldName} is required` };
  }

  const match = STRICT_DECIMAL_PATTERN.exec(text);
  if (!match) {
    return { ok: false, message: `${options.fieldName} must be a valid decimal value` };
  }

  const [, sign, rawInt = '', rawFrac = ''] = match;
  if (sign === '-') {
    return {
      ok: false,
      message: options.allowZero
        ? `${options.fieldName} cannot be negative`
        : `${options.fieldName} must be greater than zero`,
    };
  }

  if (rawFrac.length > options.scale) {
    return {
      ok: false,
      message: `${options.fieldName} must not exceed ${options.scale} decimal places`,
    };
  }

  const normalizedInt = rawInt.replace(/^0+/, '') || '0';
  if (normalizedInt.length > maxIntegerDigits) {
    return {
      ok: false,
      message: `${options.fieldName} exceeds maximum precision`,
    };
  }

  const isZero = normalizedInt === '0' && /^0*$/.test(rawFrac);
  if (isZero && !options.allowZero) {
    return { ok: false, message: `${options.fieldName} must be greater than zero` };
  }

  return {
    ok: true,
    value: `${normalizedInt}.${rawFrac.padEnd(options.scale, '0')}`,
  };
}

const optionalUuidString = z
  .string()
  .trim()
  .refine((v) => v.length === 0 || z.string().uuid().safeParse(v).success, {
    message: 'Enter a valid UUID',
  });

const optionalDateInput = z
  .string()
  .trim()
  .refine((v) => v.length === 0 || !Number.isNaN(new Date(v).getTime()), {
    message: 'Enter a valid date',
  });

export const rfqItemFormSchema = z.object({
  customerPartNumber: z
    .string()
    .trim()
    .min(1, 'Customer part number is required')
    .max(120, 'Customer part number must not exceed 120 characters'),
  partName: z
    .string()
    .trim()
    .min(2, 'Part name must be at least 2 characters')
    .max(200, 'Part name must not exceed 200 characters'),
  description: z.string().trim().max(4000, 'Description must not exceed 4000 characters'),
  materialSpec: z.string().trim().max(200, 'Material spec must not exceed 200 characters'),
  quantity: z
    .string()
    .trim()
    .superRefine((val, ctx) => {
      const parsed = parseStrictFixedDecimalInput(val, {
        fieldName: 'Quantity',
        precision: 14,
        scale: 3,
        allowZero: false,
      });
      if (!parsed.ok && 'message' in parsed) {
        ctx.addIssue({ code: 'custom', message: parsed.message });
      }
    }),
  uom: z
    .string()
    .trim()
    .min(1, 'UOM is required')
    .max(30, 'UOM must not exceed 30 characters'),
  targetPrice: z
    .string()
    .trim()
    .superRefine((val, ctx) => {
      if (val.length === 0) return;
      const parsed = parseStrictFixedDecimalInput(val, {
        fieldName: 'Target price',
        precision: 14,
        scale: 4,
        allowZero: true,
      });
      if (!parsed.ok && 'message' in parsed) {
        ctx.addIssue({ code: 'custom', message: parsed.message });
      }
    }),
  toolingType: z.string().trim().max(120, 'Tooling type must not exceed 120 characters'),
  technicalNotes: z.string().trim().max(4000, 'Technical notes must not exceed 4000 characters'),
});

export type RfqItemFormValues = z.infer<typeof rfqItemFormSchema>;

export const rfqMasterFormSchema = z
  .object({
    customerId: z.string().uuid('Please select a customer'),
    enquiryId: optionalUuidString,
    contactId: optionalUuidString,
    customerRfqRef: z
      .string()
      .trim()
      .max(120, 'Customer RFQ reference must not exceed 120 characters'),
    rfqDate: optionalDateInput,
    submissionDeadline: optionalDateInput,
    assignedToUserId: optionalUuidString,
    currency: z
      .string()
      .trim()
      .refine((v) => v.length === 0 || /^[A-Za-z]{3}$/.test(v), {
        message: 'Currency must be a 3-letter ISO code (e.g. INR, USD)',
      }),
    commercialTerms: z
      .string()
      .trim()
      .max(8000, 'Commercial terms must not exceed 8000 characters'),
    deliveryExpectations: z
      .string()
      .trim()
      .max(4000, 'Delivery expectations must not exceed 4000 characters'),
  })
  .superRefine((values, ctx) => {
    if (values.rfqDate && values.submissionDeadline) {
      const rfqDate = new Date(`${values.rfqDate}T00:00:00.000Z`);
      const deadline = new Date(`${values.submissionDeadline}T00:00:00.000Z`);
      if (deadline < rfqDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['submissionDeadline'],
          message: 'Submission deadline must be on or after the RFQ date',
        });
      }
    }
  });

export type RfqMasterFormValues = z.infer<typeof rfqMasterFormSchema>;

export const cancelRfqItemFormSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Cancellation reason must be at least 3 characters')
    .max(1000, 'Cancellation reason must not exceed 1000 characters'),
});

export type CancelRfqItemFormValues = z.infer<typeof cancelRfqItemFormSchema>;

export const transitionRfqStatusFormSchema = z.object({
  status: z.enum([
    'DRAFT',
    'RECEIVED',
    'UNDER_REVIEW',
    'FEASIBILITY_PENDING',
    'COSTING_READY',
    'QUOTED',
    'CLOSED',
    'CANCELLED',
  ]),
  reason: z.string().trim().max(1000, 'Reason must not exceed 1000 characters'),
});

export type TransitionRfqStatusFormValues = z.infer<typeof transitionRfqStatusFormSchema>;

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(iso);
  if (match) return match[1]!;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
}

export function getDefaultRfqFormValues(preselected?: {
  customerId?: string;
  enquiryId?: string;
}): RfqMasterFormValues {
  return {
    customerId: preselected?.customerId ?? '',
    enquiryId: preselected?.enquiryId ?? '',
    contactId: '',
    customerRfqRef: '',
    rfqDate: new Date().toISOString().slice(0, 10),
    submissionDeadline: '',
    assignedToUserId: '',
    currency: '',
    commercialTerms: '',
    deliveryExpectations: '',
  };
}

export function mapRfqToFormValues(rfq: RfqDetailRecord): RfqMasterFormValues {
  return {
    customerId: rfq.customerId,
    enquiryId: rfq.enquiryId ?? '',
    contactId: rfq.contactId ?? '',
    customerRfqRef: rfq.customerRfqRef ?? '',
    rfqDate: toDateInputValue(rfq.rfqDate),
    submissionDeadline: toDateInputValue(rfq.submissionDeadline),
    assignedToUserId: rfq.assignedToUserId ?? '',
    currency: rfq.currency,
    commercialTerms: rfq.commercialTerms ?? '',
    deliveryExpectations: rfq.deliveryExpectations ?? '',
  };
}

export function getDefaultRfqItemFormValues(): RfqItemFormValues {
  return {
    customerPartNumber: '',
    partName: '',
    description: '',
    materialSpec: '',
    quantity: '',
    uom: 'NOS',
    targetPrice: '',
    toolingType: '',
    technicalNotes: '',
  };
}

export function mapRfqItemToFormValues(item: RfqItemRecord): RfqItemFormValues {
  return {
    customerPartNumber: item.customerPartNumber,
    partName: item.partName,
    description: item.description ?? '',
    materialSpec: item.materialSpec ?? '',
    quantity: item.quantity,
    uom: item.uom,
    targetPrice: item.targetPrice ?? '',
    toolingType: item.toolingType ?? '',
    technicalNotes: item.technicalNotes ?? '',
  };
}

function toIsoDateOrUndefined(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return new Date(`${trimmed}T00:00:00.000Z`).toISOString();
}

function toNullableIsoDate(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return new Date(`${trimmed}T00:00:00.000Z`).toISOString();
}

function toNullableTrimmed(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function toCreateRfqItemPayload(values: RfqItemFormValues): CreateRfqItemPayload {
  const qtyParsed = parseStrictFixedDecimalInput(values.quantity, {
    fieldName: 'Quantity',
    precision: 14,
    scale: 3,
    allowZero: false,
  });
  const priceTrimmed = values.targetPrice.trim();
  const priceParsed = priceTrimmed
    ? parseStrictFixedDecimalInput(priceTrimmed, {
        fieldName: 'Target price',
        precision: 14,
        scale: 4,
        allowZero: true,
      })
    : null;

  return {
    customerPartNumber: values.customerPartNumber.trim(),
    partName: values.partName.trim(),
    description: toNullableTrimmed(values.description),
    materialSpec: toNullableTrimmed(values.materialSpec),
    quantity: qtyParsed.ok ? qtyParsed.value : values.quantity.trim(),
    uom: values.uom.trim() || 'NOS',
    targetPrice: priceTrimmed ? (priceParsed && priceParsed.ok ? priceParsed.value : priceTrimmed) : null,
    toolingType: toNullableTrimmed(values.toolingType),
    technicalNotes: toNullableTrimmed(values.technicalNotes),
  };
}

export function toUpdateRfqItemPayload(values: RfqItemFormValues): UpdateRfqItemPayload {
  return toCreateRfqItemPayload(values);
}

export function toStandaloneCreateRfqPayload(
  values: RfqMasterFormValues,
  items: readonly CreateRfqItemPayload[] = [],
): CreateRfqPayload {
  const currency = values.currency.trim().toUpperCase();
  const payload: CreateRfqPayload = {
    customerId: values.customerId,
    contactId: values.contactId.trim() || null,
    customerRfqRef: toNullableTrimmed(values.customerRfqRef),
    rfqDate: toIsoDateOrUndefined(values.rfqDate),
    submissionDeadline: toNullableIsoDate(values.submissionDeadline),
    assignedToUserId: values.assignedToUserId.trim() || null,
    commercialTerms: toNullableTrimmed(values.commercialTerms),
    deliveryExpectations: toNullableTrimmed(values.deliveryExpectations),
  };
  if (currency) payload.currency = currency;
  if (items.length > 0) payload.items = [...items];
  return payload;
}

export function toConvertFromRfqCreatePayload(
  values: RfqMasterFormValues,
  items: readonly CreateRfqItemPayload[] = [],
): ConvertEnquiryToRfqPayload {
  const currency = values.currency.trim().toUpperCase();
  const payload: ConvertEnquiryToRfqPayload = {
    contactId: values.contactId.trim() || null,
    customerRfqRef: toNullableTrimmed(values.customerRfqRef),
    rfqDate: toIsoDateOrUndefined(values.rfqDate),
    submissionDeadline: toNullableIsoDate(values.submissionDeadline),
    assignedToUserId: values.assignedToUserId.trim() || null,
    commercialTerms: toNullableTrimmed(values.commercialTerms),
    deliveryExpectations: toNullableTrimmed(values.deliveryExpectations),
  };
  if (currency) payload.currency = currency;
  if (items.length > 0) payload.items = [...items];
  return payload;
}

export function toUpdateRfqPayload(values: RfqMasterFormValues): UpdateRfqPayload {
  const currency = values.currency.trim().toUpperCase();
  const payload: UpdateRfqPayload = {
    contactId: values.contactId.trim() || null,
    customerRfqRef: toNullableTrimmed(values.customerRfqRef),
    rfqDate: toIsoDateOrUndefined(values.rfqDate),
    submissionDeadline: toNullableIsoDate(values.submissionDeadline),
    commercialTerms: toNullableTrimmed(values.commercialTerms),
    deliveryExpectations: toNullableTrimmed(values.deliveryExpectations),
  };
  if (currency) payload.currency = currency;
  return payload;
}
