import { z } from 'zod';

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

export const updateOrganizationValidation = {
  body: z.object({
    name: z.string().trim().min(2).max(200),
    legalName: z.string().trim().min(2).max(255),
    code: z
      .string()
      .trim()
      .min(2)
      .max(50)
      .transform((v) => v.toUpperCase()),
    gstin: optionalTrimmedString(30),
    registeredAddress: optionalTrimmedString(1000),
    country: z.string().trim().min(2).max(100).default('India'),
    state: optionalTrimmedString(100),
    city: optionalTrimmedString(100),
    contactEmail: z
      .string()
      .trim()
      .email()
      .max(255)
      .optional()
      .nullable()
      .or(z.literal('').transform(() => null)),
    contactNumber: optionalTrimmedString(40),
    website: z
      .string()
      .trim()
      .url()
      .max(255)
      .optional()
      .nullable()
      .or(z.literal('').transform(() => null)),
    defaultCurrency: z
      .string()
      .trim()
      .min(3)
      .max(10)
      .transform((v) => v.toUpperCase()),
    timezone: z.string().trim().min(2).max(80),
    isActive: z.boolean().optional(),
  }),
};
