import { z } from 'zod';

export const rawMaterialSupplierFormSchema = z
  .object({
    mode: z.enum(['LINK_VENDOR', 'UNMATCHED_TEXT']),
    vendorId: z.string().trim().optional().or(z.literal('')),
    rawSupplierText: z
      .string()
      .trim()
      .max(2000, 'Supplier text must be at most 2000 characters')
      .optional()
      .or(z.literal('')),
  })
  .superRefine((data, ctx) => {
    if (data.mode === 'LINK_VENDOR') {
      if (!data.vendorId || !z.string().uuid().safeParse(data.vendorId).success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Please select a valid vendor',
          path: ['vendorId'],
        });
      }
    } else if (!data.rawSupplierText || data.rawSupplierText.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Supplier name / text is required for unmatched suppliers',
        path: ['rawSupplierText'],
      });
    }
  });

export type RawMaterialSupplierFormValues = z.infer<typeof rawMaterialSupplierFormSchema>;
