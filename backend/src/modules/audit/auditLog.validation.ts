import { z } from 'zod';

export const listAuditLogsValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    actorUserId: z.string().uuid().optional(),
    module: z.string().trim().min(1).max(64).optional(),
    action: z.string().trim().min(1).max(80).optional(),
    entityType: z.string().trim().min(1).max(80).optional(),
    fromDate: z.coerce.date().optional(),
    toDate: z.coerce.date().optional(),
    search: z.string().trim().min(1).max(120).optional(),
  }),
};
