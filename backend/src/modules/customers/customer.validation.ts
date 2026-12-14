import { z } from 'zod';

const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const CUSTOMER_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const POSTAL_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 -]{1,19}$/;
const PHONE_PATTERN = /^\+?[0-9][0-9\s().-]{5,38}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => {
      if (v === undefined) return undefined;
      return v && v.length > 0 ? v : null;
    });

const optionalUpperPatternString = (max: number, pattern: RegExp, message: string) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => {
      if (v === undefined) return undefined;
      return v && v.length > 0 ? v.toUpperCase() : null;
    })
    .refine((v) => v === null || v === undefined || pattern.test(v), { message });

const optionalEmailString = z
  .union([
    z
      .string()
      .trim()
      .max(255)
      .email('Invalid email address')
      .transform((v) => v.toLowerCase()),
    z.literal('').transform(() => null),
    z.null(),
  ])
  .optional();

const optionalPhoneString = z
  .union([
    z
      .string()
      .trim()
      .max(40)
      .regex(PHONE_PATTERN, 'Invalid phone number format'),
    z.literal('').transform(() => null),
    z.null(),
  ])
  .optional();

const optionalPostalCodeString = optionalTrimmedString(20).refine(
  (v) => v === null || v === undefined || POSTAL_CODE_PATTERN.test(v),
  { message: 'Invalid postal code format' },
);

const booleanQueryParam = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional();

export const customerIdParamValidation = {
  params: z.object({
    customerId: z.string().uuid('Invalid customer ID format'),
  }),
};

export const customerContactParamValidation = {
  params: z.object({
    customerId: z.string().uuid('Invalid customer ID format'),
    contactId: z.string().uuid('Invalid contact ID format'),
  }),
};

export const listCustomersValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().min(1).max(120).optional(),
    customerType: z.enum(['PROSPECT', 'ACTIVE_CUSTOMER']).optional(),
    isActive: booleanQueryParam,
    sortBy: z.enum(['createdAt', 'updatedAt', 'name', 'customerCode']).optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
  }),
};

const customerBodyFields = {
  customerCode: z
    .string()
    .trim()
    .min(2, 'Customer code must be at least 2 characters')
    .max(50, 'Customer code must be at most 50 characters')
    .regex(
      CUSTOMER_CODE_PATTERN,
      'Customer code may contain only letters, numbers, dots, underscores, slashes, and hyphens',
    )
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2, 'Customer name must be at least 2 characters').max(200),
  legalName: optionalTrimmedString(255),
  customerType: z.enum(['PROSPECT', 'ACTIVE_CUSTOMER']).default('PROSPECT'),
  gstin: optionalUpperPatternString(30, GSTIN_PATTERN, 'Invalid 15-character GSTIN format'),
  taxRegistrationNumber: optionalTrimmedString(60),
  pan: optionalUpperPatternString(20, PAN_PATTERN, 'Invalid 10-character PAN format'),
  billingAddress: optionalTrimmedString(1000),
  billingCity: optionalTrimmedString(100),
  billingState: optionalTrimmedString(100),
  billingCountry: z.string().trim().min(2).max(100).default('India'),
  billingPostalCode: optionalPostalCodeString,
  shippingAddress: optionalTrimmedString(1000),
  shippingCity: optionalTrimmedString(100),
  shippingState: optionalTrimmedString(100),
  shippingCountry: optionalTrimmedString(100),
  shippingPostalCode: optionalPostalCodeString,
  currency: z
    .string()
    .trim()
    .max(10)
    .transform((v) => v.toUpperCase())
    .refine((v) => CURRENCY_PATTERN.test(v), {
      message: 'Currency must be a 3-letter ISO code (e.g. INR, USD)',
    })
    .default('INR'),
  paymentTerms: optionalTrimmedString(120),
  creditDays: z.number().int().min(0).max(3650).nullable().optional(),
  isActive: z.boolean().default(true),
};

export const createCustomerValidation = {
  body: z.object(customerBodyFields),
};

export const updateCustomerValidation = {
  params: customerIdParamValidation.params,
  body: z
    .object({
      customerCode: customerBodyFields.customerCode.optional(),
      name: customerBodyFields.name.optional(),
      legalName: customerBodyFields.legalName,
      customerType: z.enum(['PROSPECT', 'ACTIVE_CUSTOMER']).optional(),
      gstin: customerBodyFields.gstin,
      taxRegistrationNumber: customerBodyFields.taxRegistrationNumber,
      pan: customerBodyFields.pan,
      billingAddress: customerBodyFields.billingAddress,
      billingCity: customerBodyFields.billingCity,
      billingState: customerBodyFields.billingState,
      billingCountry: z.string().trim().min(2).max(100).optional(),
      billingPostalCode: customerBodyFields.billingPostalCode,
      shippingAddress: customerBodyFields.shippingAddress,
      shippingCity: customerBodyFields.shippingCity,
      shippingState: customerBodyFields.shippingState,
      shippingCountry: customerBodyFields.shippingCountry,
      shippingPostalCode: customerBodyFields.shippingPostalCode,
      currency: z
        .string()
        .trim()
        .max(10)
        .transform((v) => v.toUpperCase())
        .refine((v) => CURRENCY_PATTERN.test(v), {
          message: 'Currency must be a 3-letter ISO code (e.g. INR, USD)',
        })
        .optional(),
      paymentTerms: customerBodyFields.paymentTerms,
      creditDays: customerBodyFields.creditDays,
      isActive: z.boolean().optional(),
    })
    .refine((data) => Object.values(data).some((value) => value !== undefined), {
      message: 'At least one customer field must be provided for update',
    }),
};

export const listCustomerContactsValidation = {
  params: customerIdParamValidation.params,
  query: z.object({
    isActive: booleanQueryParam,
    search: z.string().trim().min(1).max(120).optional(),
  }),
};

export const createCustomerContactValidation = {
  params: customerIdParamValidation.params,
  body: z.object({
    name: z.string().trim().min(1, 'Contact name is required').max(150),
    designation: optionalTrimmedString(120),
    email: optionalEmailString,
    phone: optionalPhoneString,
    isPrimary: z.boolean().default(false),
    isActive: z.boolean().default(true),
  }),
};

export const updateCustomerContactValidation = {
  params: customerContactParamValidation.params,
  body: z
    .object({
      name: z.string().trim().min(1, 'Contact name cannot be empty').max(150).optional(),
      designation: optionalTrimmedString(120),
      email: optionalEmailString,
      phone: optionalPhoneString,
      isPrimary: z.boolean().optional(),
      isActive: z.boolean().optional(),
    })
    .refine((data) => Object.values(data).some((value) => value !== undefined), {
      message: 'At least one contact field must be provided for update',
    }),
};
