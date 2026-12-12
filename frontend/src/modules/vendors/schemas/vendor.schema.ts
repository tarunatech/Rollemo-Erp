import { z } from 'zod';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;

export const vendorContactFormSchema = z.object({
  name: z.string().trim().min(1, 'Contact name is required').max(150),
  designation: z.string().trim().max(120).optional().or(z.literal('')),
  department: z.string().trim().max(120).optional().or(z.literal('')),
  email: z.string().trim().email('Invalid email').max(255).optional().or(z.literal('')),
  mobile: z.string().trim().max(30).optional().or(z.literal('')),
  alternatePhone: z.string().trim().max(30).optional().or(z.literal('')),
  isPrimary: z.boolean(),
  remarks: z.string().trim().max(500).optional().or(z.literal('')),
});

export const vendorAddressFormSchema = z.object({
  addressType: z.enum(['REGISTERED', 'BILLING', 'OFFICE', 'OTHER']),
  addressLine1: z.string().trim().min(1, 'Address line 1 is required').max(255),
  addressLine2: z.string().trim().max(255).optional().or(z.literal('')),
  country: z.string().trim().min(2, 'Country is required').max(100),
  state: z.string().trim().min(1, 'State is required').max(100),
  city: z.string().trim().min(1, 'City is required').max(100),
  district: z.string().trim().max(100).optional().or(z.literal('')),
  pinCode: z.string().trim().min(3, 'PIN code is required').max(20),
  isDefault: z.boolean(),
});

export const createVendorFormSchema = z.object({
  legalName: z.string().trim().min(2, 'Legal name is required').max(255),
  displayName: z.string().trim().min(2, 'Display name is required').max(255),
  categoryId: z.string().uuid('Please select a vendor category'),
  vendorType: z.enum([
    'MANUFACTURER',
    'DISTRIBUTOR',
    'SERVICE_PROVIDER',
    'JOB_WORK',
    'TRADER',
    'OTHER',
  ]),
  description: z.string().trim().max(2000).optional().or(z.literal('')),
  website: z.string().trim().url('Invalid URL').max(255).optional().or(z.literal('')),
  remarks: z.string().trim().max(2000).optional().or(z.literal('')),
  gstin: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => v.length === 0 || GSTIN_REGEX.test(v), 'Invalid 15-char GSTIN')
    .optional()
    .or(z.literal('')),
  pan: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => v.length === 0 || PAN_REGEX.test(v), 'Invalid 10-char PAN')
    .optional()
    .or(z.literal('')),
  cin: z.string().trim().max(21).optional().or(z.literal('')),
  msmeNumber: z.string().trim().max(40).optional().or(z.literal('')),
  msmeCategory: z.enum(['MICRO', 'SMALL', 'MEDIUM', '']).optional(),
  otherRegistrations: z.string().trim().max(1000).optional().or(z.literal('')),
  defaultCurrency: z.string().trim().min(3).max(10),
  paymentTerms: z.string().trim().max(120).optional().or(z.literal('')),
  creditPeriodDays: z.coerce.number().int().min(0).max(3650),
  preferredPaymentMethod: z
    .enum(['NEFT', 'RTGS', 'IMPS', 'CHEQUE', 'UPI', 'WIRE', 'OTHER', ''])
    .optional(),
  taxInfo: z.string().trim().max(1000).optional().or(z.literal('')),
  tdsApplicable: z.boolean(),
  commercialRemarks: z.string().trim().max(1000).optional().or(z.literal('')),
  contacts: z.array(vendorContactFormSchema),
  addresses: z.array(vendorAddressFormSchema),
});

export type CreateVendorFormValues = z.infer<typeof createVendorFormSchema>;
export const editVendorFormSchema = createVendorFormSchema.omit({ contacts: true, addresses: true });
export type EditVendorFormValues = z.infer<typeof editVendorFormSchema>;
