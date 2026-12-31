import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected date format YYYY-MM-DD');

const positiveDecimal = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,4})?$/, 'Quantity must be a positive decimal with up to 4 decimals')
  .refine((v) => Number(v) > 0, 'Quantity must be greater than zero');

const nonNegativeDecimal = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,4})?$/, 'Value must be a non-negative decimal with up to 4 decimals');

const percentageDecimal = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,4})?$/, 'Percentage must be a decimal with up to 4 decimals')
  .refine((v) => Number(v) >= 0 && Number(v) <= 100, 'Percentage must be between 0 and 100');

const poLineSchema = z
  .object({
    itemKind: z.enum(['PART', 'RAW_MATERIAL_SIZE']),
    partId: z.string().uuid().nullable().optional(),
    rawMaterialId: z.string().uuid().nullable().optional(),
    rawMaterialSizeId: z.string().uuid().nullable().optional(),
    materialRequestId: z.string().uuid().nullable().optional(),
    materialRequestLineId: z.string().uuid().nullable().optional(),
    orderedQty: positiveDecimal,
    uom: z.string().trim().min(1).max(30),
    unitPrice: nonNegativeDecimal,
    discountPct: percentageDecimal.default('0'),
    taxPct: percentageDecimal.default('0'),
    requiresIncomingQc: z.boolean().default(true),
    expectedDeliveryDate: isoDate.nullable().optional(),
    remarks: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.itemKind === 'PART' && !v.partId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'partId is required when itemKind is PART',
        path: ['partId'],
      });
    }
    if (v.itemKind === 'RAW_MATERIAL_SIZE' && (!v.rawMaterialId || !v.rawMaterialSizeId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'rawMaterialId and rawMaterialSizeId are required for RAW_MATERIAL_SIZE',
        path: ['rawMaterialSizeId'],
      });
    }
  });

export const idParamValidation = {
  params: z.object({ id: z.string().uuid() }),
};

export const listPurchaseOrdersValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().max(120).optional(),
    status: z
      .enum([
        'DRAFT',
        'SUBMITTED',
        'APPROVED',
        'REJECTED',
        'PARTIALLY_RECEIVED',
        'FULLY_RECEIVED',
        'CLOSED',
        'CANCELLED',
      ])
      .optional(),
    vendorId: z.string().uuid().optional(),
    sourceType: z.enum(['MANUAL', 'MATERIAL_REQUEST']).optional(),
  }),
};

export const createPurchaseOrderValidation = {
  body: z.object({
    sourceType: z.enum(['MANUAL', 'MATERIAL_REQUEST']).default('MANUAL'),
    vendorId: z.string().uuid(),
    materialRequestId: z.string().uuid().nullable().optional(),
    orderDate: isoDate,
    expectedDeliveryDate: isoDate.nullable().optional(),
    deliveryAddress: z.string().trim().max(500).nullable().optional(),
    otherChargesAmount: nonNegativeDecimal.default('0'),
    notes: z.string().trim().max(1000).nullable().optional(),
    remarks: z.string().trim().max(1000).nullable().optional(),
    lines: z.array(poLineSchema).min(1).max(200),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
  }),
};

export const updatePurchaseOrderValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    expectedDeliveryDate: isoDate.nullable().optional(),
    deliveryAddress: z.string().trim().max(500).nullable().optional(),
    otherChargesAmount: nonNegativeDecimal.optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    remarks: z.string().trim().max(1000).nullable().optional(),
    lines: z.array(poLineSchema).min(1).max(200).optional(),
  }),
};

export const submitPoValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({ notes: z.string().trim().max(500).nullable().optional() }),
};

export const approvePoValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({ notes: z.string().trim().max(500).nullable().optional() }),
};

export const rejectPoValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({ reason: z.string().trim().min(3).max(500) }),
};

export const cancelPoValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({ reason: z.string().trim().min(3).max(500) }),
};

export const closePoValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({ reason: z.string().trim().min(3).max(500) }),
};

export const listGrnsValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().max(120).optional(),
    status: z
      .enum(['QC_PENDING', 'PARTIALLY_ACCEPTED', 'ACCEPTED', 'REJECTED', 'REVERSED'])
      .optional(),
    purchaseOrderId: z.string().uuid().optional(),
  }),
};

export const createGrnValidation = {
  body: z.object({
    purchaseOrderId: z.string().uuid(),
    receivedDate: isoDate,
    challanNumber: z.string().trim().max(80).nullable().optional(),
    challanDate: isoDate.nullable().optional(),
    vehicleNumber: z.string().trim().max(40).nullable().optional(),
    supplierInvoiceNumber: z.string().trim().max(80).nullable().optional(),
    supplierInvoiceDate: isoDate.nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    lines: z
      .array(
        z.object({
          purchaseOrderLineId: z.string().uuid(),
          receivedQty: positiveDecimal,
          supplierBatchNumber: z.string().trim().max(120).nullable().optional(),
          heatNumber: z.string().trim().max(120).nullable().optional(),
          storageBinRef: z.string().trim().max(120).nullable().optional(),
          expiryDate: isoDate.nullable().optional(),
          remarks: z.string().trim().max(500).nullable().optional(),
        }),
      )
      .min(1)
      .max(200),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
  }),
};

export const recordGrnQcValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    notes: z.string().trim().max(500).nullable().optional(),
    lines: z
      .array(
        z.object({
          grnLineId: z.string().uuid(),
          acceptedQty: nonNegativeDecimal,
          rejectedQty: nonNegativeDecimal,
          quarantinedQty: nonNegativeDecimal.default('0'),
          qcInspectionId: z.string().uuid().nullable().optional(),
          remarks: z.string().trim().max(500).nullable().optional(),
        }),
      )
      .min(1),
  }),
};

export const reverseGrnValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({ reason: z.string().trim().min(3).max(500) }),
};
