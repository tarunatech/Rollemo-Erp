import { z } from 'zod';

export const listOperationalEmployeesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().min(1).max(120).optional(),
    department: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const listOperationalEmployeesValidation = {
  query: listOperationalEmployeesQuerySchema,
};

export type ListOperationalEmployeesQuery = z.infer<typeof listOperationalEmployeesQuerySchema>;
