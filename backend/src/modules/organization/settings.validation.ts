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
    reason: z.string().trim().min(3).max(500).optional(),
  }),
};

export const listSettingsHistoryValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    fromDate: z.coerce.date().optional(),
    toDate: z.coerce.date().optional(),
    actorUserId: z.string().uuid().optional(),
    search: z.string().trim().min(1).max(120).optional(),
  }),
};
