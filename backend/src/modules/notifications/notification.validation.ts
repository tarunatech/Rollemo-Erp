import { z } from 'zod';

export const listNotificationsValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    unreadOnly: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    category: z.enum(['ADMIN', 'SECURITY', 'SYSTEM']).optional(),
  }),
};

export const notificationIdParamValidation = {
  params: z.object({
    notificationId: z.string().uuid(),
  }),
};
