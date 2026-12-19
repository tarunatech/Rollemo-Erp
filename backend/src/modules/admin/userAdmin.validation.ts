import { z } from 'zod';

export const listUsersValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().min(1).max(120).optional(),
    status: z.enum(['ACTIVE', 'DISABLED', 'LOCKED']).optional(),
    roleId: z.string().uuid().optional(),
  }),
};

export const userIdParamValidation = {
  params: z.object({
    userId: z.string().uuid(),
  }),
};

export const createUserValidation = {
  body: z.object({
    email: z.string().trim().email().max(255),
    password: z.string().min(12).max(128),
    status: z.enum(['ACTIVE', 'DISABLED', 'LOCKED']).default('ACTIVE'),
    roleIds: z.array(z.string().uuid()).optional(),
  }),
};

export const updateUserValidation = {
  params: userIdParamValidation.params,
  body: z
    .object({
      email: z.string().trim().email().max(255).optional(),
      status: z.enum(['ACTIVE', 'DISABLED', 'LOCKED']).optional(),
      reason: z.string().trim().min(3).max(500).optional(),
    })
    .refine((data) => data.email !== undefined || data.status !== undefined, {
      message: 'At least one field must be provided',
    }),
};

export const assignUserRolesValidation = {
  params: userIdParamValidation.params,
  body: z.object({
    roleIds: z.array(z.string().uuid()).max(50),
    reason: z.string().trim().min(3).max(500).optional(),
  }),
};

export const userSessionParamValidation = {
  params: z.object({
    userId: z.string().uuid(),
    sessionId: z.string().uuid(),
  }),
};

export const resetUserPasswordValidation = {
  params: userIdParamValidation.params,
  body: z.object({
    newPassword: z.string().min(12).max(128),
    reason: z.string().trim().min(3).max(500).optional(),
  }),
};
