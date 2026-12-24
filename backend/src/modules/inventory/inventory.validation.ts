import { z } from 'zod';

const decimalPosSchema = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+(\.\d{1,6})?$/.test(v) && Number(v) > 0, {
    message: 'Must be a positive decimal number',
  });

const decimalNonNegSchema = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+(\.\d{1,6})?$/.test(v), {
    message: 'Must be a non-negative decimal number',
  });

const optionalDateIsoSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
  .nullable()
  .optional();

export const inventoryIdParamValidation = {
  params: z.object({
    id: z.string().uuid(),
  }),
};

export const inventoryWorkOrderIdParamValidation = {
  params: z.object({
    workOrderId: z.string().uuid(),
  }),
};

export const createItemConfigValidation = {
  body: z
    .object({
      itemKind: z.enum(['PART', 'RAW_MATERIAL_SIZE']),
      partId: z.string().uuid().nullable().optional(),
      rawMaterialId: z.string().uuid().nullable().optional(),
      rawMaterialSizeId: z.string().uuid().nullable().optional(),
      baseUom: z.string().trim().min(1).max(30).optional(),
      allowFractionalQty: z.boolean().optional().default(false),
      isInventoryManaged: z.boolean().optional().default(true),
      requiresQcOnReceipt: z.boolean().optional().default(false),
      reorderPointQty: decimalNonNegSchema.nullable().optional(),
      safetyStockQty: decimalNonNegSchema.nullable().optional(),
      defaultStorageBin: z.string().trim().max(64).nullable().optional(),
      isActive: z.boolean().optional().default(true),
    })
    .refine(
      (b) =>
        (b.itemKind === 'PART' && Boolean(b.partId) && !b.rawMaterialId && !b.rawMaterialSizeId) ||
        (b.itemKind === 'RAW_MATERIAL_SIZE' &&
          !b.partId &&
          Boolean(b.rawMaterialId) &&
          Boolean(b.rawMaterialSizeId)),
      { message: 'Provide exactly partId (for PART) or rawMaterialId + rawMaterialSizeId (for RAW_MATERIAL_SIZE)' },
    ),
};

export const updateItemConfigValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    baseUom: z.string().trim().min(1).max(30).optional(),
    allowFractionalQty: z.boolean().optional(),
    isInventoryManaged: z.boolean().optional(),
    requiresQcOnReceipt: z.boolean().optional(),
    reorderPointQty: decimalNonNegSchema.nullable().optional(),
    safetyStockQty: decimalNonNegSchema.nullable().optional(),
    defaultStorageBin: z.string().trim().max(64).nullable().optional(),
    isActive: z.boolean().optional(),
  }),
};

export const createUomConversionValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    fromUom: z.string().trim().min(1).max(30),
    toBaseFactor: decimalPosSchema,
  }),
};

export const toggleUomConversionValidation = {
  params: z.object({
    id: z.string().uuid(),
    conversionId: z.string().uuid(),
  }),
  body: z.object({
    isActive: z.boolean(),
  }),
};

export const listItemsValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().max(120).optional(),
    itemKind: z.enum(['PART', 'RAW_MATERIAL_SIZE']).optional(),
    isActive: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    lowStockOnly: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  }),
};

export const listLotsValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().max(120).optional(),
    itemConfigId: z.string().uuid().optional(),
    qualityStatus: z
      .enum(['PENDING_QC', 'PARTIALLY_ACCEPTED', 'ACCEPTED', 'QUARANTINED', 'REJECTED'])
      .optional(),
    stockStage: z
      .enum(['RAW_MATERIAL', 'BOUGHT_OUT', 'WIP_COMPONENT', 'FINISHED_GOOD', 'TOOLING_SPARE'])
      .optional(),
    expiredOnly: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    onHandOnly: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    vendorId: z.string().uuid().optional(),
  }),
};

export const createReceiptValidation = {
  body: z.object({
    receiptType: z.enum([
      'OPENING_BALANCE',
      'MANUAL_RECEIPT',
      'PURCHASE_GRN_REF',
      'PRODUCTION_FG_RECEIPT',
      'SUBCONTRACT_RETURN_REF',
    ]),
    vendorId: z.string().uuid().nullable().optional(),
    workOrderId: z.string().uuid().nullable().optional(),
    sourceReference: z.string().trim().max(120).nullable().optional(),
    externalSourceId: z.string().uuid().nullable().optional(),
    receivedAt: z.string().datetime().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
    lines: z
      .array(
        z.object({
          itemConfigId: z.string().uuid(),
          stockStage: z.enum([
            'RAW_MATERIAL',
            'BOUGHT_OUT',
            'WIP_COMPONENT',
            'FINISHED_GOOD',
            'TOOLING_SPARE',
          ]),
          enteredUom: z.string().trim().min(1).max(30).optional(),
          enteredQty: decimalPosSchema,
          unitCostInr: decimalNonNegSchema.optional(),
          extendedCostInr: decimalNonNegSchema.optional(),
          requiresQc: z.boolean().optional(),
          supplierBatchNumber: z.string().trim().max(80).nullable().optional(),
          heatNumber: z.string().trim().max(80).nullable().optional(),
          millCertificateDocId: z.string().uuid().nullable().optional(),
          qcEligibilityId: z.string().uuid().nullable().optional(),
          storageBinRef: z.string().trim().max(64).nullable().optional(),
          expiryDate: optionalDateIsoSchema,
          notes: z.string().trim().max(500).nullable().optional(),
        }),
      )
      .min(1)
      .max(100),
  }),
};

export const reverseReceiptValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
    lines: z
      .array(
        z.object({
          receiptLineId: z.string().uuid(),
          reverseQty: decimalPosSchema,
        }),
      )
      .min(1)
      .max(100),
  }),
};

export const lotQcDispositionValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    actionType: z.enum([
      'INITIAL_INSPECTION_DISPOSITION',
      'REINSPECTION_HOLD',
      'REINSPECTION_RELEASE',
      'FG_ELIGIBILITY_RECEIPT',
    ]),
    qualityInspectionId: z.string().uuid().nullable().optional(),
    qcEligibilityId: z.string().uuid().nullable().optional(),
    acceptedQty: decimalNonNegSchema.optional().default('0.0000'),
    quarantinedQty: decimalNonNegSchema.optional().default('0.0000'),
    rejectedQty: decimalNonNegSchema.optional().default('0.0000'),
    reason: z.string().trim().max(500).nullable().optional(),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
  }),
};

export const quarantineLotExpiryValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    reason: z.string().trim().min(3).max(500).optional(),
  }),
};

export const createReservationValidation = {
  body: z.object({
    itemConfigId: z.string().uuid(),
    sourceType: z.enum(['WORK_ORDER', 'SALES_ORDER', 'MATERIAL_REQUEST', 'MANUAL']),
    sourceId: z.string().uuid().nullable().optional(),
    workOrderId: z.string().uuid().nullable().optional(),
    salesOrderId: z.string().uuid().nullable().optional(),
    sourceReference: z.string().trim().max(120).nullable().optional(),
    requestedUom: z.string().trim().min(1).max(30).optional(),
    requestedQty: decimalPosSchema,
    expiresAt: z.string().datetime().nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
  }),
};

export const releaseReservationValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    releaseQty: decimalPosSchema.optional(),
    reason: z.string().trim().min(3).max(500).optional(),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
  }),
};

export const cancelReservationValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    reason: z.string().trim().min(3).max(500),
  }),
};

export const createIssueValidation = {
  body: z.object({
    itemConfigId: z.string().uuid(),
    issueType: z.enum(['FIFO_GENERAL', 'RESERVATION_CONSUMPTION', 'WORK_ORDER_ISSUE']),
    reservationId: z.string().uuid().nullable().optional(),
    workOrderId: z.string().uuid().nullable().optional(),
    requestedUom: z.string().trim().min(1).max(30).optional(),
    requestedQty: decimalPosSchema,
    allowPartialFulfillment: z.boolean().optional().default(false),
    reason: z.string().trim().min(3).max(500),
    issuedAt: z.string().datetime().optional(),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
  }),
};

export const reverseIssueValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
    allocations: z
      .array(
        z.object({
          issueAllocationId: z.string().uuid(),
          reverseQty: decimalPosSchema,
        }),
      )
      .min(1)
      .max(100)
      .optional(),
    reverseQty: decimalPosSchema.optional(),
  }),
};

export const createReturnValidation = {
  body: z.object({
    issueId: z.string().uuid(),
    requiresQc: z.boolean().optional().default(false),
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
    allocations: z
      .array(
        z.object({
          issueAllocationId: z.string().uuid(),
          returnQty: decimalPosSchema,
        }),
      )
      .min(1)
      .max(100)
      .optional(),
    returnQty: decimalPosSchema.optional(),
  }),
};

export const reverseReturnValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
    allocations: z
      .array(
        z.object({
          returnAllocationId: z.string().uuid(),
          reverseQty: decimalPosSchema,
        }),
      )
      .min(1)
      .max(100)
      .optional(),
    reverseQty: decimalPosSchema.optional(),
  }),
};

export const createSupplierReturnValidation = {
  body: z.object({
    vendorId: z.string().uuid(),
    receiptId: z.string().uuid().nullable().optional(),
    qualityRejectionId: z.string().uuid().nullable().optional(),
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
    lines: z
      .array(
        z.object({
          lotId: z.string().uuid(),
          sourceBucket: z.enum(['AVAILABLE', 'QUARANTINED']).optional(),
          returnQty: decimalPosSchema,
        }),
      )
      .min(1)
      .max(100),
  }),
};

export const createAdjustmentValidation = {
  body: z.object({
    itemConfigId: z.string().uuid(),
    lotId: z.string().uuid(),
    adjustmentType: z.enum(['INCREASE', 'DECREASE', 'SCRAP_WRITE_OFF']),
    qty: decimalPosSchema,
    sourceBucket: z.enum(['AVAILABLE', 'QUARANTINED']).optional().default('AVAILABLE'),
    reasonCode: z.string().trim().min(2).max(64),
    reasonNotes: z.string().trim().min(5).max(500),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
  }),
};

export const reverseAdjustmentValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
  }),
};

export const approveAdjustmentValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({}).optional(),
};

export const listLedgerValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    itemConfigId: z.string().uuid().optional(),
    lotId: z.string().uuid().optional(),
    movementType: z.string().trim().max(60).optional(),
    sourceReference: z.string().trim().max(120).optional(),
    dateFrom: optionalDateIsoSchema,
    dateTo: optionalDateIsoSchema,
    search: z.string().trim().max(120).optional(),
  }),
};

export const listPaginationSearchValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().max(120).optional(),
    status: z.string().trim().max(40).optional(),
    itemConfigId: z.string().uuid().optional(),
    workOrderId: z.string().uuid().optional(),
    vendorId: z.string().uuid().optional(),
  }),
};
