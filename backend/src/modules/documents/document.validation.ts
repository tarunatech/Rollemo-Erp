import { z } from 'zod';

export const ownerIdParamValidation = {
  params: z.object({
    ownerId: z.string().uuid('Invalid owner entity ID format'),
  }),
};

export const ownerDocumentParamValidation = {
  params: z.object({
    ownerId: z.string().uuid('Invalid owner entity ID format'),
    documentId: z.string().uuid('Invalid document ID format'),
  }),
};

export const customerIdDocumentScopeValidation = {
  params: z.object({
    customerId: z.string().uuid('Invalid customer ID format'),
  }),
};

export const customerScopedDocumentParamValidation = {
  params: z.object({
    customerId: z.string().uuid('Invalid customer ID format'),
    documentId: z.string().uuid('Invalid document ID format'),
  }),
};

export const ownerScopeQueryValidation = {
  query: z.object({
    customerId: z.string().uuid('Invalid customerId scope filter').optional(),
    rfqId: z.string().uuid('Invalid rfqId scope filter').optional(),
  }),
};

export const listOwnerDocumentsValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    customerId: z.string().uuid('Invalid customerId scope filter').optional(),
    rfqId: z.string().uuid('Invalid rfqId scope filter').optional(),
  }),
};
