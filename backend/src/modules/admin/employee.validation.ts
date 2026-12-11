import { z } from 'zod';

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null));

export const listEmployeesValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().min(1).max(120).optional(),
    department: z.string().trim().min(1).max(120).optional(),
    employmentStatus: z.enum(['ACTIVE', 'INACTIVE', 'ON_LEAVE', 'TERMINATED']).optional(),
    linkedOnly: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  }),
};

export const employeeIdParamValidation = {
  params: z.object({
    employeeId: z.string().uuid(),
  }),
};

export const createEmployeeValidation = {
  body: z.object({
    employeeCode: z.string().trim().min(2).max(50),
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    designation: optionalTrimmedString(120),
    department: optionalTrimmedString(120),
    phone: optionalTrimmedString(30),
    email: z
      .string()
      .trim()
      .email()
      .max(255)
      .optional()
      .nullable()
      .or(z.literal('').transform(() => null)),
    employmentStatus: z.enum(['ACTIVE', 'INACTIVE', 'ON_LEAVE', 'TERMINATED']).default('ACTIVE'),
    joinedAt: z.coerce.date().optional().nullable(),
    userId: z.string().uuid().optional().nullable(),
  }),
};

export const updateEmployeeValidation = {
  params: employeeIdParamValidation.params,
  body: z.object({
    employeeCode: z.string().trim().min(2).max(50).optional(),
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().min(1).max(100).optional(),
    designation: optionalTrimmedString(120),
    department: optionalTrimmedString(120),
    phone: optionalTrimmedString(30),
    email: z
      .string()
      .trim()
      .email()
      .max(255)
      .optional()
      .nullable()
      .or(z.literal('').transform(() => null)),
    employmentStatus: z.enum(['ACTIVE', 'INACTIVE', 'ON_LEAVE', 'TERMINATED']).optional(),
    joinedAt: z.coerce.date().optional().nullable(),
    userId: z.string().uuid().optional().nullable(),
  }),
};
