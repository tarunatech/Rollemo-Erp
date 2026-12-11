import { z } from 'zod';

export const upsertDocumentSequenceValidation = {
  body: z.object({
    documentType: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .transform((v) => v.toUpperCase()),
    prefix: z
      .string()
      .trim()
      .min(1)
      .max(20)
      .transform((v) => v.toUpperCase()),
    padding: z.coerce.number().int().min(1).max(12),
    resetCycle: z.enum(['FINANCIAL_YEAR', 'CALENDAR_YEAR', 'NONE']),
    currentPeriod: z.string().trim().min(1).max(16),
    nextNumber: z.coerce.number().int().min(1).optional(),
    isActive: z.boolean().optional(),
  }),
};

export const previewNextNumberValidation = {
  params: z.object({
    documentType: z.string().trim().min(2).max(64),
  }),
};
