import { z } from 'zod';

export const loginValidation = {
  body: z.object({
    email: z.string().trim().email('Valid email address is required').max(255),
    password: z.string().min(1, 'Password is required').max(128),
  }),
};

export const sessionIdParamValidation = {
  params: z.object({
    sessionId: z.string().uuid('Invalid session identifier'),
  }),
};
