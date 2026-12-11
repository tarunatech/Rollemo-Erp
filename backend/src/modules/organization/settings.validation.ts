import { z } from 'zod';

export const listSettingsValidation = {
  query: z.object({
    category: z.enum(['ORGANIZATION', 'OPERATIONAL', 'SECURITY', 'FINANCIAL']).optional(),
  }),
};

export const updateSettingsValidation = {
  body: z.object({
    settings: z
      .array(
        z.object({
          key: z.string().trim().min(2).max(120),
          value: z.unknown(),
        }),
      )
      .min(1)
      .max(50),
  }),
};
