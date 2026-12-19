import { z } from 'zod';

export const roleIdParamValidation = {
  params: z.object({
    roleId: z.string().uuid(),
  }),
};

export const createRoleValidation = {
  body: z.object({
    code: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[A-Za-z0-9_]+$/, 'Role code must contain only letters, numbers, and underscores')
      .transform((v) => v.toUpperCase()),
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(500).optional().nullable(),
    isActive: z.boolean().default(true),
    permissionIds: z.array(z.string().uuid()).optional(),
    reason: z.string().trim().min(3).max(500).optional(),
  }),
};

export const updateRoleValidation = {
  params: roleIdParamValidation.params,
  body: z
    .object({
      name: z.string().trim().min(2).max(120).optional(),
      description: z.string().trim().max(500).optional().nullable(),
      isActive: z.boolean().optional(),
      reason: z.string().trim().min(3).max(500).optional(),
    })
    .refine(
      (data) =>
        data.name !== undefined || data.description !== undefined || data.isActive !== undefined,
      { message: 'At least one field must be provided' },
    ),
};

export const assignRolePermissionsValidation = {
  params: roleIdParamValidation.params,
  body: z.object({
    permissionIds: z.array(z.string().uuid()),
    reason: z.string().trim().min(3).max(500).optional(),
  }),
};

export const syncRbacCatalogValidation = {
  body: z
    .object({
      reason: z.string().trim().min(3).max(500).optional(),
    })
    .optional(),
};
