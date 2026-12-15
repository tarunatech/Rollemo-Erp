import { z } from 'zod';

export const rawMaterialFormSchema = z.object({
  materialGrade: z
    .string()
    .trim()
    .min(1, 'Material grade is required')
    .max(120, 'Material grade must be at most 120 characters'),
  materialNumber: z
    .string()
    .trim()
    .max(64, 'Material number must be at most 64 characters')
    .optional()
    .or(z.literal('')),
  description: z
    .string()
    .trim()
    .max(2000, 'Description must be at most 2000 characters')
    .optional()
    .or(z.literal('')),
});

export type RawMaterialFormValues = z.infer<typeof rawMaterialFormSchema>;
