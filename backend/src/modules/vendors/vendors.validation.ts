import { z } from 'zod';
import {
  CIN_REGEX,
  GSTIN_REGEX,
  IFSC_REGEX,
  PAN_REGEX,
  VENDOR_DOCUMENT_CATEGORIES,
} from './vendors.constants.js';

const optionalTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

const optionalUpperRegex = (regex: RegExp, message: string) =>
  z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => v.length === 0 || regex.test(v), { message })
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

export const vendorIdParamValidation = {
  params: z.object({
    vendorId: z.string().uuid(),
  }),
};

export const contactInputSchema = z.object({
  name: z.string().trim().min(1, 'Contact name is required').max(150),
  designation: optionalTrimmed(120),
  department: optionalTrimmed(120),
  email: z
    .string()
    .trim()
    .email('Invalid contact email')
    .max(255)
    .optional()
    .nullable()
    .or(z.literal('').transform(() => null)),
  mobile: optionalTrimmed(30),
  alternatePhone: optionalTrimmed(30),
  isPrimary: z.boolean().default(false),
  remarks: optionalTrimmed(500),
});

export const addressInputSchema = z.object({
  addressType: z.enum(['REGISTERED', 'BILLING', 'OFFICE', 'OTHER']).default('REGISTERED'),
  addressLine1: z.string().trim().min(1, 'Address line 1 is required').max(255),
  addressLine2: optionalTrimmed(255),
  country: z.string().trim().min(2).max(100).default('India'),
  state: z.string().trim().min(1, 'State is required').max(100),
  city: z.string().trim().min(1, 'City is required').max(100),
  district: optionalTrimmed(100),
  pinCode: z.string().trim().min(3, 'PIN code is required').max(20),
  isDefault: z.boolean().default(false),
});

export const bankAccountInputSchema = z.object({
  bankName: z.string().trim().min(2).max(150),
  branchName: optionalTrimmed(150),
  accountHolderName: z.string().trim().min(2).max(150),
  accountNumber: z.string().trim().min(6).max(64),
  ifscCode: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => IFSC_REGEX.test(v), 'Invalid IFSC code (e.g. HDFC0001234)'),
  isPrimary: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const listVendorsValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().min(1).max(120).optional(),
    categoryId: z.string().uuid().optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
    city: z.string().trim().min(1).max(100).optional(),
    state: z.string().trim().min(1).max(100).optional(),
    gstin: z.string().trim().min(1).max(15).optional(),
    vendorCode: z.string().trim().min(1).max(50).optional(),
    sortBy: z.enum(['displayName', 'vendorCode', 'createdAt', 'status']).default('createdAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  }),
};

export const createVendorValidation = {
  body: z.object({
    legalName: z.string().trim().min(2, 'Legal name is required').max(255),
    displayName: z.string().trim().min(2, 'Display name is required').max(255),
    categoryId: z.string().uuid('Valid vendor category is required'),
    vendorType: z
      .enum(['MANUFACTURER', 'DISTRIBUTOR', 'SERVICE_PROVIDER', 'JOB_WORK', 'TRADER', 'OTHER'])
      .default('MANUFACTURER'),
    description: optionalTrimmed(2000),
    website: z
      .string()
      .trim()
      .url('Invalid website URL')
      .max(255)
      .optional()
      .nullable()
      .or(z.literal('').transform(() => null)),
    registrationDate: z.coerce.date().optional().nullable(),
    remarks: optionalTrimmed(2000),

    gstin: optionalUpperRegex(GSTIN_REGEX, 'Invalid 15-character GSTIN format'),
    pan: optionalUpperRegex(PAN_REGEX, 'Invalid 10-character PAN format'),
    cin: optionalUpperRegex(CIN_REGEX, 'Invalid 21-character CIN format'),
    msmeNumber: optionalTrimmed(40),
    msmeCategory: z.enum(['MICRO', 'SMALL', 'MEDIUM']).optional().nullable(),
    otherRegistrations: optionalTrimmed(1000),

    defaultCurrency: z
      .string()
      .trim()
      .min(3)
      .max(10)
      .default('INR')
      .transform((v) => v.toUpperCase()),
    paymentTerms: optionalTrimmed(120),
    creditPeriodDays: z.coerce.number().int().min(0).max(3650).default(0),
    preferredPaymentMethod: z
      .enum(['NEFT', 'RTGS', 'IMPS', 'CHEQUE', 'UPI', 'WIRE', 'OTHER'])
      .optional()
      .nullable(),
    taxInfo: optionalTrimmed(1000),
    tdsApplicable: z.boolean().default(false),
    commercialRemarks: optionalTrimmed(1000),

    contacts: z.array(contactInputSchema).max(50).optional(),
    addresses: z.array(addressInputSchema).max(50).optional(),
  }),
};

export const updateVendorValidation = {
  params: vendorIdParamValidation.params,
  body: createVendorValidation.body
    .omit({ contacts: true, addresses: true })
    .partial(),
};

export const updateVendorStatusValidation = {
  params: vendorIdParamValidation.params,
  body: z.object({
    status: z.enum(['ACTIVE', 'INACTIVE']),
    reason: optionalTrimmed(500),
  }),
};

export const contactIdParamValidation = {
  params: z.object({
    vendorId: z.string().uuid(),
    contactId: z.string().uuid(),
  }),
};

export const createContactValidation = {
  params: vendorIdParamValidation.params,
  body: contactInputSchema,
};

export const updateContactValidation = {
  params: contactIdParamValidation.params,
  body: contactInputSchema.partial(),
};

export const addressIdParamValidation = {
  params: z.object({
    vendorId: z.string().uuid(),
    addressId: z.string().uuid(),
  }),
};

export const createAddressValidation = {
  params: vendorIdParamValidation.params,
  body: addressInputSchema,
};

export const updateAddressValidation = {
  params: addressIdParamValidation.params,
  body: addressInputSchema.partial(),
};

export const bankAccountIdParamValidation = {
  params: z.object({
    vendorId: z.string().uuid(),
    bankAccountId: z.string().uuid(),
  }),
};

export const createBankAccountValidation = {
  params: vendorIdParamValidation.params,
  body: bankAccountInputSchema,
};

export const updateBankAccountValidation = {
  params: bankAccountIdParamValidation.params,
  body: bankAccountInputSchema.partial(),
};

export const uploadVendorDocumentValidation = {
  params: vendorIdParamValidation.params,
  body: z.object({
    documentCategory: z.enum(VENDOR_DOCUMENT_CATEGORIES),
    fileName: z.string().trim().min(1).max(255),
    mimeType: z.string().trim().min(3).max(120),
    contentBase64: z.string().min(1),
  }),
};

export const vendorDocumentIdParamValidation = {
  params: z.object({
    vendorId: z.string().uuid(),
    documentId: z.string().uuid(),
  }),
};

export const createCategoryValidation = {
  body: z.object({
    code: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[A-Za-z0-9_]+$/)
      .transform((v) => v.toUpperCase()),
    name: z.string().trim().min(2).max(120),
    description: optionalTrimmed(500),
  }),
};

export const updateCategoryValidation = {
  params: z.object({
    categoryId: z.string().uuid(),
  }),
  body: z.object({
    name: z.string().trim().min(2).max(120).optional(),
    description: optionalTrimmed(500),
    isActive: z.boolean().optional(),
  }),
};
