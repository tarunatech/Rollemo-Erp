import { z } from 'zod';
import type {
  CreateCustomerContactPayload,
  CreateCustomerPayload,
  CustomerRecord,
  UpdateCustomerPayload,
} from '../types/customers.types';

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const CUSTOMER_CODE_REGEX = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
export const POSTAL_CODE_REGEX = /^[A-Za-z0-9][A-Za-z0-9 -]{1,19}$/;
export const PHONE_REGEX = /^\+?[0-9][0-9\s().-]{5,38}$/;
export const CURRENCY_REGEX = /^[A-Z]{3}$/;

const optionalEmailField = z
  .string()
  .trim()
  .max(255, 'Email must be at most 255 characters')
  .refine((v) => v.length === 0 || z.string().email().safeParse(v).success, {
    message: 'Enter a valid email address',
  });

const optionalPhoneField = z
  .string()
  .trim()
  .max(40, 'Phone number must be at most 40 characters')
  .refine((v) => v.length === 0 || PHONE_REGEX.test(v), {
    message: 'Enter a valid phone number',
  });

const optionalPostalCodeField = z
  .string()
  .trim()
  .max(20, 'Postal code must be at most 20 characters')
  .refine((v) => v.length === 0 || POSTAL_CODE_REGEX.test(v), {
    message: 'Enter a valid postal / PIN code',
  });

export const customerMasterFormSchema = z.object({
  customerCode: z
    .string()
    .trim()
    .min(2, 'Customer code must be at least 2 characters')
    .max(50, 'Customer code must be at most 50 characters')
    .regex(
      CUSTOMER_CODE_REGEX,
      'Only letters, numbers, dots, underscores, slashes, and hyphens are allowed',
    ),
  name: z
    .string()
    .trim()
    .min(2, 'Customer name must be at least 2 characters')
    .max(200, 'Customer name must be at most 200 characters'),
  legalName: z.string().trim().max(255, 'Legal name must be at most 255 characters'),
  customerType: z.enum(['PROSPECT', 'ACTIVE_CUSTOMER']),
  gstin: z
    .string()
    .trim()
    .max(30, 'GSTIN must be at most 30 characters')
    .refine((v) => v.length === 0 || GSTIN_REGEX.test(v.toUpperCase()), {
      message: 'Enter a valid 15-character GSTIN (e.g. 24AABCR1234F1Z5)',
    }),
  pan: z
    .string()
    .trim()
    .max(20, 'PAN must be at most 20 characters')
    .refine((v) => v.length === 0 || PAN_REGEX.test(v.toUpperCase()), {
      message: 'Enter a valid 10-character PAN (e.g. AABCR1234F)',
    }),
  taxRegistrationNumber: z
    .string()
    .trim()
    .max(60, 'Tax registration number must be at most 60 characters'),
  currency: z
    .string()
    .trim()
    .refine((v) => CURRENCY_REGEX.test(v.toUpperCase()), {
      message: 'Currency must be a 3-letter ISO code (e.g. INR, USD)',
    }),
  paymentTerms: z.string().trim().max(120, 'Payment terms must be at most 120 characters'),
  creditDays: z
    .string()
    .trim()
    .refine((v) => v.length === 0 || (/^\d+$/.test(v) && Number(v) >= 0 && Number(v) <= 3650), {
      message: 'Credit days must be a whole number between 0 and 3650',
    }),
  isActive: z.boolean(),
  billingAddress: z.string().trim().max(1000, 'Billing address must be at most 1000 characters'),
  billingCity: z.string().trim().max(100, 'Billing city must be at most 100 characters'),
  billingState: z.string().trim().max(100, 'Billing state must be at most 100 characters'),
  billingPostalCode: optionalPostalCodeField,
  billingCountry: z
    .string()
    .trim()
    .min(2, 'Billing country must be at least 2 characters')
    .max(100, 'Billing country must be at most 100 characters'),
  shippingAddress: z.string().trim().max(1000, 'Shipping address must be at most 1000 characters'),
  shippingCity: z.string().trim().max(100, 'Shipping city must be at most 100 characters'),
  shippingState: z.string().trim().max(100, 'Shipping state must be at most 100 characters'),
  shippingPostalCode: optionalPostalCodeField,
  shippingCountry: z.string().trim().max(100, 'Shipping country must be at most 100 characters'),
  primaryContactName: z.string().trim().max(150, 'Contact name must be at most 150 characters'),
  primaryContactDesignation: z
    .string()
    .trim()
    .max(120, 'Designation must be at most 120 characters'),
  primaryContactEmail: optionalEmailField,
  primaryContactPhone: optionalPhoneField,
}).superRefine((values, ctx) => {
  const hasSecondaryContactDetail =
    values.primaryContactDesignation.trim().length > 0 ||
    values.primaryContactEmail.trim().length > 0 ||
    values.primaryContactPhone.trim().length > 0;
  if (hasSecondaryContactDetail && values.primaryContactName.trim().length === 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['primaryContactName'],
      message: 'Contact name is required when adding a primary contact',
    });
  }
});

export type CustomerMasterFormValues = z.infer<typeof customerMasterFormSchema>;

export const customerContactFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Contact name is required')
      .max(150, 'Contact name must be at most 150 characters'),
    designation: z.string().trim().max(120, 'Designation must be at most 120 characters'),
    email: optionalEmailField,
    phone: optionalPhoneField,
    isPrimary: z.boolean(),
    isActive: z.boolean(),
  })
  .superRefine((values, ctx) => {
    if (values.isPrimary && !values.isActive) {
      ctx.addIssue({
        code: 'custom',
        path: ['isPrimary'],
        message: 'An inactive contact cannot be marked as primary',
      });
    }
  });

export type CustomerContactFormValues = z.infer<typeof customerContactFormSchema>;

export function getDefaultCustomerFormValues(): CustomerMasterFormValues {
  return {
    customerCode: '',
    name: '',
    legalName: '',
    customerType: 'PROSPECT',
    gstin: '',
    pan: '',
    taxRegistrationNumber: '',
    currency: 'INR',
    paymentTerms: '',
    creditDays: '',
    isActive: true,
    billingAddress: '',
    billingCity: '',
    billingState: '',
    billingPostalCode: '',
    billingCountry: 'India',
    shippingAddress: '',
    shippingCity: '',
    shippingState: '',
    shippingPostalCode: '',
    shippingCountry: '',
    primaryContactName: '',
    primaryContactDesignation: '',
    primaryContactEmail: '',
    primaryContactPhone: '',
  };
}

export function mapCustomerToFormValues(customer: CustomerRecord): CustomerMasterFormValues {
  return {
    customerCode: customer.customerCode,
    name: customer.name,
    legalName: customer.legalName ?? '',
    customerType: customer.customerType,
    gstin: customer.gstin ?? '',
    pan: customer.pan ?? '',
    taxRegistrationNumber: customer.taxRegistrationNumber ?? '',
    currency: customer.currency || 'INR',
    paymentTerms: customer.paymentTerms ?? '',
    creditDays: customer.creditDays === null || customer.creditDays === undefined ? '' : String(customer.creditDays),
    isActive: customer.isActive,
    billingAddress: customer.billingAddress ?? '',
    billingCity: customer.billingCity ?? '',
    billingState: customer.billingState ?? '',
    billingPostalCode: customer.billingPostalCode ?? '',
    billingCountry: customer.billingCountry || 'India',
    shippingAddress: customer.shippingAddress ?? '',
    shippingCity: customer.shippingCity ?? '',
    shippingState: customer.shippingState ?? '',
    shippingPostalCode: customer.shippingPostalCode ?? '',
    shippingCountry: customer.shippingCountry ?? '',
    primaryContactName: '',
    primaryContactDesignation: '',
    primaryContactEmail: '',
    primaryContactPhone: '',
  };
}

function toNullableTrimmed(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function toCreateCustomerPayload(values: CustomerMasterFormValues): CreateCustomerPayload {
  const creditTrimmed = values.creditDays.trim();
  return {
    customerCode: values.customerCode.trim().toUpperCase(),
    name: values.name.trim(),
    legalName: toNullableTrimmed(values.legalName),
    customerType: values.customerType,
    gstin: toNullableTrimmed(values.gstin.toUpperCase()),
    taxRegistrationNumber: toNullableTrimmed(values.taxRegistrationNumber),
    pan: toNullableTrimmed(values.pan.toUpperCase()),
    billingAddress: toNullableTrimmed(values.billingAddress),
    billingCity: toNullableTrimmed(values.billingCity),
    billingState: toNullableTrimmed(values.billingState),
    billingCountry: values.billingCountry.trim() || 'India',
    billingPostalCode: toNullableTrimmed(values.billingPostalCode),
    shippingAddress: toNullableTrimmed(values.shippingAddress),
    shippingCity: toNullableTrimmed(values.shippingCity),
    shippingState: toNullableTrimmed(values.shippingState),
    shippingCountry: toNullableTrimmed(values.shippingCountry),
    shippingPostalCode: toNullableTrimmed(values.shippingPostalCode),
    currency: values.currency.trim().toUpperCase() || 'INR',
    paymentTerms: toNullableTrimmed(values.paymentTerms),
    creditDays: creditTrimmed.length > 0 ? Number(creditTrimmed) : null,
    isActive: values.isActive,
  };
}

export function toUpdateCustomerPayload(values: CustomerMasterFormValues): UpdateCustomerPayload {
  return toCreateCustomerPayload(values);
}

export function toOptionalPrimaryContactPayload(
  values: CustomerMasterFormValues,
): CreateCustomerContactPayload | null {
  const name = values.primaryContactName.trim();
  if (!name) return null;
  const email = values.primaryContactEmail.trim().toLowerCase();
  return {
    name,
    designation: toNullableTrimmed(values.primaryContactDesignation),
    email: email.length > 0 ? email : null,
    phone: toNullableTrimmed(values.primaryContactPhone),
    isPrimary: true,
    isActive: true,
  };
}
