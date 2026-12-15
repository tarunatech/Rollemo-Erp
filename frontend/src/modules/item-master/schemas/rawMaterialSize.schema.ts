import { z } from 'zod';

export function normalizeSizeLabelForComparison(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export const sizeLabelFieldSchema = z
  .string()
  .trim()
  .min(1, 'Size label is required')
  .max(80, 'Size label must be at most 80 characters');

export const rawMaterialSizeFormSchema = z.object({
  sizeLabel: sizeLabelFieldSchema,
});

export type RawMaterialSizeFormValues = z.infer<typeof rawMaterialSizeFormSchema>;

export const bulkRawMaterialSizesFormSchema = z
  .object({
    sizes: z
      .array(
        z.object({
          sizeLabel: sizeLabelFieldSchema,
        }),
      )
      .min(1, 'At least one size is required')
      .max(100, 'Cannot add more than 100 sizes in a single request'),
  })
  .superRefine((data, ctx) => {
    const seen = new Map<string, number>();
    data.sizes.forEach((item, index) => {
      const key = normalizeSizeLabelForComparison(item.sizeLabel);
      if (!key) {
        return;
      }
      const firstIndex = seen.get(key);
      if (firstIndex !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate of row ${firstIndex + 1}`,
          path: ['sizes', index, 'sizeLabel'],
        });
      } else {
        seen.set(key, index);
      }
    });
  });

export type BulkRawMaterialSizesFormValues = z.infer<typeof bulkRawMaterialSizesFormSchema>;
