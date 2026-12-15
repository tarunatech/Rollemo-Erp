import { z } from 'zod';
import type {
  ConvertEnquiryToRfqPayload,
  CreateEnquiryPayload,
  EnquiryDetailRecord,
  EnquiryPriority,
  EnquirySource,
  EnquiryStatus,
  EnquiryTerminalStatus,
  UpdateEnquiryPayload,
} from '../types/enquiries.types';

export const ENQUIRY_SOURCES: readonly EnquirySource[] = [
  'EMAIL',
  'PHONE',
  'WEBSITE',
  'EXHIBITION',
  'REFERRAL',
  'DIRECT',
  'OTHER',
] as const;

export const ENQUIRY_PRIORITIES: readonly EnquiryPriority[] = [
  'LOW',
  'MEDIUM',
  'HIGH',
  'URGENT',
] as const;

export const ENQUIRY_STATUSES: readonly EnquiryStatus[] = [
  'NEW',
  'IN_REVIEW',
  'RFQ_CREATED',
  'DFM_PENDING',
  'COSTING_PENDING',
  'QUOTED',
  'WON',
  'LOST',
  'CLOSED',
  'CANCELLED',
] as const;

export const ENQUIRY_TERMINAL_STATUSES: readonly EnquiryTerminalStatus[] = [
  'WON',
  'LOST',
  'CLOSED',
  'CANCELLED',
] as const;

export const ENQUIRY_CUSTOMER_EDITABLE_STATUSES: readonly EnquiryStatus[] = ['NEW', 'IN_REVIEW'];

export const ENQUIRY_CONVERTIBLE_STATUSES: readonly EnquiryStatus[] = [
  'NEW',
  'IN_REVIEW',
  'RFQ_CREATED',
];

export const ENQUIRY_CLOSE_TRANSITIONS: Record<EnquiryStatus, readonly EnquiryTerminalStatus[]> = {
  NEW: ['LOST', 'CLOSED', 'CANCELLED'],
  IN_REVIEW: ['WON', 'LOST', 'CLOSED', 'CANCELLED'],
  RFQ_CREATED: ['WON', 'LOST', 'CLOSED', 'CANCELLED'],
  DFM_PENDING: ['WON', 'LOST', 'CLOSED', 'CANCELLED'],
  COSTING_PENDING: ['WON', 'LOST', 'CLOSED', 'CANCELLED'],
  QUOTED: ['WON', 'LOST', 'CLOSED', 'CANCELLED'],
  WON: [],
  LOST: [],
  CLOSED: [],
  CANCELLED: [],
};

export function isTerminalEnquiryStatus(status: EnquiryStatus): boolean {
  return (ENQUIRY_TERMINAL_STATUSES as readonly string[]).includes(status);
}

export function isCustomerEditableEnquiryStatus(status: EnquiryStatus): boolean {
  return (ENQUIRY_CUSTOMER_EDITABLE_STATUSES as readonly string[]).includes(status);
}

export function isEnquiryConvertibleStatus(status: EnquiryStatus): boolean {
  return (ENQUIRY_CONVERTIBLE_STATUSES as readonly string[]).includes(status);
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

export const enquiryMasterFormSchema = z.object({
  customerId: z.string().uuid('Please select a customer'),
  contactId: optionalUuidString,
  subject: z
    .string()
    .trim()
    .min(3, 'Subject must be at least 3 characters')
    .max(255, 'Subject must not exceed 255 characters'),
  source: z.enum(['EMAIL', 'PHONE', 'WEBSITE', 'EXHIBITION', 'REFERRAL', 'DIRECT', 'OTHER']),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
  assignedToUserId: optionalUuidString,
  receivedAt: optionalDateInput,
  targetQuoteDate: optionalDateInput,
  description: z.string().trim().max(4000, 'Description must not exceed 4000 characters'),
});

export type EnquiryMasterFormValues = z.infer<typeof enquiryMasterFormSchema>;

export const closeEnquiryFormSchema = z
  .object({
    status: z.enum(['WON', 'LOST', 'CLOSED', 'CANCELLED']),
    closureReason: z.string().trim().max(2000, 'Closure reason must not exceed 2000 characters'),
  })
  .superRefine((values, ctx) => {
    if (
      (values.status === 'LOST' || values.status === 'CANCELLED') &&
      values.closureReason.trim().length === 0
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['closureReason'],
        message: `Closure reason is required when closing an enquiry as ${values.status}`,
      });
    }
  });

export type CloseEnquiryFormValues = z.infer<typeof closeEnquiryFormSchema>;

export const convertEnquiryToRfqFormSchema = z.object({
  customerRfqRef: z
    .string()
    .trim()
    .max(120, 'Customer RFQ reference must not exceed 120 characters'),
  submissionDeadline: optionalDateInput,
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
});

export type ConvertEnquiryToRfqFormValues = z.infer<typeof convertEnquiryToRfqFormSchema>;

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(iso);
  if (match) return match[1]!;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
}

export function getTodayDateInputValue(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getDefaultEnquiryFormValues(preselectedCustomerId = ''): EnquiryMasterFormValues {
  return {
    customerId: preselectedCustomerId,
    contactId: '',
    subject: '',
    source: 'DIRECT',
    priority: 'MEDIUM',
    assignedToUserId: '',
    receivedAt: getTodayDateInputValue(),
    targetQuoteDate: '',
    description: '',
  };
}

export function mapEnquiryToFormValues(enquiry: EnquiryDetailRecord): EnquiryMasterFormValues {
  return {
    customerId: enquiry.customerId,
    contactId: enquiry.contactId ?? '',
    subject: enquiry.subject,
    source: enquiry.source,
    priority: enquiry.priority,
    assignedToUserId: enquiry.assignedToUserId ?? '',
    receivedAt: toDateInputValue(enquiry.receivedAt),
    targetQuoteDate: toDateInputValue(enquiry.targetQuoteDate),
    description: enquiry.description ?? '',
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

export function toCreateEnquiryPayload(values: EnquiryMasterFormValues): CreateEnquiryPayload {
  const descTrimmed = values.description.trim();
  return {
    customerId: values.customerId,
    contactId: values.contactId.trim() || null,
    subject: values.subject.trim(),
    description: descTrimmed.length > 0 ? descTrimmed : null,
    source: values.source,
    priority: values.priority,
    assignedToUserId: values.assignedToUserId.trim() || null,
    receivedAt: toIsoDateOrUndefined(values.receivedAt),
    targetQuoteDate: toNullableIsoDate(values.targetQuoteDate),
  };
}

export function toUpdateEnquiryPayload(
  values: EnquiryMasterFormValues,
  canEditCustomer: boolean,
): UpdateEnquiryPayload {
  const descTrimmed = values.description.trim();
  const payload: UpdateEnquiryPayload = {
    contactId: values.contactId.trim() || null,
    subject: values.subject.trim(),
    description: descTrimmed.length > 0 ? descTrimmed : null,
    source: values.source,
    priority: values.priority,
    receivedAt: toIsoDateOrUndefined(values.receivedAt),
    targetQuoteDate: toNullableIsoDate(values.targetQuoteDate),
  };
  if (canEditCustomer) {
    payload.customerId = values.customerId;
  }
  return payload;
}

export function toConvertEnquiryToRfqPayload(
  values: ConvertEnquiryToRfqFormValues,
): ConvertEnquiryToRfqPayload {
  const payload: ConvertEnquiryToRfqPayload = {
    customerRfqRef: values.customerRfqRef.trim() || null,
    submissionDeadline: toNullableIsoDate(values.submissionDeadline),
    commercialTerms: values.commercialTerms.trim() || null,
    deliveryExpectations: values.deliveryExpectations.trim() || null,
  };
  const currency = values.currency.trim().toUpperCase();
  if (currency) {
    payload.currency = currency;
  }
  return payload;
}
