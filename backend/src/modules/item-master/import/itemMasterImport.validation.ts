import { z } from 'zod';

const previewTokenSchema = z
  .string()
  .trim()
  .regex(/^[a-f0-9]{64}$/, 'Invalid preview token');

const decisionItemSchema = z
  .object({
    recordKey: z.string().trim().min(1).max(64),
    decision: z.enum(['UPDATE', 'KEEP_EXISTING']),
  })
  .strict();

export const getImportPreviewSliceValidation = {
  params: z.object({
    token: previewTokenSchema,
  }),
  query: z.object({
    section: z.enum(['materials', 'sizes', 'suppliers', 'parts']).default('parts'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  }),
};

export const updatePreviewDecisionsValidation = {
  params: z.object({
    token: previewTokenSchema,
  }),
  body: z
    .object({
      decisions: z.array(decisionItemSchema).min(1).max(500),
    })
    .strict(),
};

export const commitImportValidation = {
  body: z
    .object({
      previewToken: previewTokenSchema,
      decisions: z.array(decisionItemSchema).max(500).optional(),
    })
    .strict(),
};
