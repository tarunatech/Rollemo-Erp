import { z } from 'zod';
import { schema } from '../../database/index.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { parseStrictFixedDecimal } from '../rfqs/rfq.validation.js';

type RequestValidationSchemas = Parameters<typeof validateRequest>[0];

const {
  costingChargeAllocationTypeEnum,
  costingChargeDomainEnum,
  costingLabourBasisEnum,
  costingMaterialInputBasisEnum,
  costingPricingMethodEnum,
  costingProcessCategoryEnum,
  costingRoundingModeEnum,
  costingStatusEnum,
} = schema;

const uuidSchema = z.string().uuid('Must be a valid UUID');

export const costingStatusSchema = z.enum(costingStatusEnum.enumValues);
export const pricingMethodSchema = z.enum(costingPricingMethodEnum.enumValues);
export const roundingModeSchema = z.enum(costingRoundingModeEnum.enumValues);
export const materialInputBasisSchema = z.enum(costingMaterialInputBasisEnum.enumValues);
export const processCategorySchema = z.enum(costingProcessCategoryEnum.enumValues);
export const labourBasisSchema = z.enum(costingLabourBasisEnum.enumValues);
export const chargeDomainSchema = z.enum(costingChargeDomainEnum.enumValues);
export const chargeAllocationTypeSchema = z.enum(costingChargeAllocationTypeEnum.enumValues);

const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;

function strictDecimalSchema(opts: {
  fieldName: string;
  precision: number;
  scale: number;
  allowZero: boolean;
  maxDecimal?: number;
  exclusiveMax?: boolean;
}) {
  return z.unknown().superRefine((val, ctx) => {
    const parsed = parseStrictFixedDecimal(val, {
      fieldName: opts.fieldName,
      precision: opts.precision,
      scale: opts.scale,
      allowZero: opts.allowZero,
    });
    if (!parsed.ok) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.message });
      return;
    }
    if (opts.maxDecimal !== undefined) {
      const numeric = Number(parsed.value);
      const invalid = opts.exclusiveMax ? numeric >= opts.maxDecimal : numeric > opts.maxDecimal;
      if (invalid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${opts.fieldName} must be ${opts.exclusiveMax ? 'strictly less than' : 'at most'} ${opts.maxDecimal}`,
        });
      }
    }
  }).transform((val) => {
    const parsed = parseStrictFixedDecimal(val, {
      fieldName: opts.fieldName,
      precision: opts.precision,
      scale: opts.scale,
      allowZero: opts.allowZero,
    });
    if (!parsed.ok) {
      throw new Error(parsed.message);
    }
    return parsed.value;
  });
}

function nullableStrictDecimalSchema(opts: {
  fieldName: string;
  precision: number;
  scale: number;
  allowZero: boolean;
  maxDecimal?: number;
  exclusiveMax?: boolean;
}) {
  return z.union([z.null(), strictDecimalSchema(opts)]);
}

const positiveQtySchema = strictDecimalSchema({
  fieldName: 'quantity',
  precision: 14,
  scale: 3,
  allowZero: false,
});

const nullablePositiveQtySchema = nullableStrictDecimalSchema({
  fieldName: 'quantity',
  precision: 14,
  scale: 3,
  allowZero: false,
});

const positiveWeightSchema = strictDecimalSchema({
  fieldName: 'netWeightKg',
  precision: 14,
  scale: 4,
  allowZero: false,
});

const nullableNonNegWeightSchema = nullableStrictDecimalSchema({
  fieldName: 'grossInputWeightKg',
  precision: 14,
  scale: 4,
  allowZero: true,
});

const nonNegWeightSchema = strictDecimalSchema({
  fieldName: 'recoverableScrapWeightKg',
  precision: 14,
  scale: 4,
  allowZero: true,
});

const fxRateSchema = strictDecimalSchema({
  fieldName: 'exchangeRateToInr',
  precision: 14,
  scale: 6,
  allowZero: false,
});

const roundingStepSchema = strictDecimalSchema({
  fieldName: 'roundingStep',
  precision: 10,
  scale: 4,
  allowZero: false,
});

const nonNegPctUnboundedSchema = strictDecimalSchema({
  fieldName: 'percentage',
  precision: 7,
  scale: 4,
  allowZero: true,
});

const nonNegPct100Schema = strictDecimalSchema({
  fieldName: 'percentage',
  precision: 7,
  scale: 4,
  allowZero: true,
  maxDecimal: 100,
});

const nullablePct100Schema = nullableStrictDecimalSchema({
  fieldName: 'percentage',
  precision: 7,
  scale: 4,
  allowZero: true,
  maxDecimal: 100,
});

const nullableNonNegPctUnboundedSchema = nullableStrictDecimalSchema({
  fieldName: 'percentage',
  precision: 7,
  scale: 4,
  allowZero: true,
});

const yieldLossPctSchema = strictDecimalSchema({
  fieldName: 'yieldLossPct',
  precision: 7,
  scale: 4,
  allowZero: true,
  maxDecimal: 100,
  exclusiveMax: true,
});

const rate14_4Schema = strictDecimalSchema({
  fieldName: 'rate',
  precision: 14,
  scale: 4,
  allowZero: true,
});

const nullableRate14_4Schema = nullableStrictDecimalSchema({
  fieldName: 'rate',
  precision: 14,
  scale: 4,
  allowZero: true,
});

const amount16_4Schema = strictDecimalSchema({
  fieldName: 'amount',
  precision: 16,
  scale: 4,
  allowZero: true,
});

const cycleTimeSecSchema = strictDecimalSchema({
  fieldName: 'cycleTimeSec',
  precision: 12,
  scale: 3,
  allowZero: true,
});

const setupTimeMinsSchema = strictDecimalSchema({
  fieldName: 'setupTimeMins',
  precision: 10,
  scale: 2,
  allowZero: true,
});

const operatorCountSchema = strictDecimalSchema({
  fieldName: 'operatorCount',
  precision: 6,
  scale: 2,
  allowZero: true,
});

const directHoursSchema = strictDecimalSchema({
  fieldName: 'directLabourHoursPerUnit',
  precision: 12,
  scale: 6,
  allowZero: true,
});

function parseOptionalBooleanQuery(val: unknown): unknown {
  if (val === undefined || val === '') return undefined;
  if (val === 'true' || val === true) return true;
  if (val === 'false' || val === false) return false;
  return val;
}

const currencyCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(CURRENCY_CODE_PATTERN, 'Currency code must be a 3-letter ISO code (e.g. INR, USD, EUR)');

const nonEmptyTrimmedText = (maxLen: number, label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .max(maxLen, `${label} must be at most ${maxLen} characters`);

const nullableTrimmedText = (maxLen: number, label: string) =>
  z
    .union([z.null(), z.string().trim().max(maxLen, `${label} must be at most ${maxLen} characters`)])
    .transform((v) => (v === null || v === '' ? null : v));

const sortFieldSchema = z.enum([
  'costingCreatedAt',
  'costingUpdatedAt',
  'costingNumber',
  'versionNumber',
  'status',
  'recommendedSellingPricePerUnit',
]);

export const listCostingSheetsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(120).optional(),
    rfqId: uuidSchema.optional(),
    rfqItemId: uuidSchema.optional(),
    customerId: uuidSchema.optional(),
    status: costingStatusSchema.optional(),
    assignedToUserId: uuidSchema.optional(),
    onlyValidApproved: z.preprocess(parseOptionalBooleanQuery, z.boolean().optional()),
    onlyInvalidated: z.preprocess(parseOptionalBooleanQuery, z.boolean().optional()),
    sortBy: sortFieldSchema.default('costingCreatedAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict();

export const createCostingSheetBodySchema = z
  .object({
    dfmReviewId: uuidSchema.optional(),
    currencyCode: currencyCodeSchema.default('INR'),
    exchangeRateToInr: fxRateSchema.default('1.000000'),
    baseQuantity: positiveQtySchema.optional(),
    unitOfMeasure: nonEmptyTrimmedText(30, 'Unit of measure').optional(),
    pricingMethod: pricingMethodSchema.default('MARKUP_ON_COST'),
    targetMarginOrMarkupPct: nonNegPctUnboundedSchema.default('0.0000'),
    contingencyPct: nonNegPct100Schema.default('0.0000'),
    roundingStep: roundingStepSchema.default('0.0100'),
    roundingMode: roundingModeSchema.default('HALF_UP'),
    validityDays: z.number().int().min(1).max(3650).default(30),
    paymentTerms: nullableTrimmedText(1000, 'Payment terms').optional(),
    deliveryTerms: nullableTrimmedText(1000, 'Delivery terms').optional(),
    leadTimeDays: z.union([z.null(), z.number().int().min(0).max(3650)]).optional(),
    assumptions: nullableTrimmedText(4000, 'Assumptions').optional(),
    internalNotes: nullableTrimmedText(4000, 'Internal notes').optional(),
    assignedToUserId: z.union([z.null(), uuidSchema]).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (
      val.pricingMethod === 'GROSS_MARGIN_ON_PRICE' &&
      Number(val.targetMarginOrMarkupPct) >= 100
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetMarginOrMarkupPct'],
        message: 'GROSS_MARGIN_ON_PRICE percentage must be strictly less than 100',
      });
    }
  });

export const reviseCostingSheetBodySchema = z
  .object({
    reason: nonEmptyTrimmedText(1000, 'Revision reason'),
    dfmReviewId: uuidSchema.optional(),
    copyChildren: z.boolean().default(true),
    assignedToUserId: z.union([z.null(), uuidSchema]).optional(),
  })
  .strict();

export const updateCostingSheetBodySchema = z
  .object({
    currencyCode: currencyCodeSchema.optional(),
    exchangeRateToInr: fxRateSchema.optional(),
    baseQuantity: positiveQtySchema.optional(),
    unitOfMeasure: nonEmptyTrimmedText(30, 'Unit of measure').optional(),
    pricingMethod: pricingMethodSchema.optional(),
    targetMarginOrMarkupPct: nonNegPctUnboundedSchema.optional(),
    contingencyPct: nonNegPct100Schema.optional(),
    roundingStep: roundingStepSchema.optional(),
    roundingMode: roundingModeSchema.optional(),
    validityDays: z.number().int().min(1).max(3650).optional(),
    paymentTerms: nullableTrimmedText(1000, 'Payment terms').optional(),
    deliveryTerms: nullableTrimmedText(1000, 'Delivery terms').optional(),
    leadTimeDays: z.union([z.null(), z.number().int().min(0).max(3650)]).optional(),
    assumptions: nullableTrimmedText(4000, 'Assumptions').optional(),
    internalNotes: nullableTrimmedText(4000, 'Internal notes').optional(),
  })
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const assignCostingSheetBodySchema = z
  .object({
    assignedToUserId: z.union([z.null(), uuidSchema]),
  })
  .strict();

export const optionalNoteBodySchema = z
  .object({
    notes: z.union([z.null(), z.string().trim().max(2000)]).optional(),
  })
  .strict();

export const reasonRequiredBodySchema = z
  .object({
    reason: nonEmptyTrimmedText(2000, 'Reason'),
  })
  .strict();

export const createMaterialItemBodySchema = z
  .object({
    lineOrder: z.number().int().min(1).max(999).optional(),
    materialName: nonEmptyTrimmedText(160, 'Material name'),
    materialGrade: nonEmptyTrimmedText(100, 'Material grade'),
    materialSpec: nullableTrimmedText(160, 'Material specification').optional(),
    materialForm: nonEmptyTrimmedText(80, 'Material form'),
    inputBasis: materialInputBasisSchema,
    netWeightKg: positiveWeightSchema,
    grossInputWeightKg: nullableNonNegWeightSchema.optional(),
    scrapAllowancePct: nullableNonNegPctUnboundedSchema.optional(),
    recoverableScrapWeightKg: nonNegWeightSchema.default('0.0000'),
    materialRatePerKg: rate14_4Schema,
    scrapRecoveryRatePerKg: rate14_4Schema.default('0.0000'),
    scrapRecoveryPct: nonNegPct100Schema.default('100.0000'),
    notes: nullableTrimmedText(2000, 'Notes').optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.inputBasis === 'GROSS_AND_NET_WEIGHT') {
      if (val.grossInputWeightKg === undefined || val.grossInputWeightKg === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['grossInputWeightKg'],
          message: 'grossInputWeightKg is required when inputBasis is GROSS_AND_NET_WEIGHT',
        });
      } else if (Number(val.grossInputWeightKg) < Number(val.netWeightKg)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['grossInputWeightKg'],
          message: 'grossInputWeightKg must be >= netWeightKg',
        });
      }
      if (
        val.scrapAllowancePct !== undefined &&
        val.scrapAllowancePct !== null &&
        Number(val.scrapAllowancePct) !== 0
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['scrapAllowancePct'],
          message:
            'scrapAllowancePct cannot be non-zero when inputBasis is GROSS_AND_NET_WEIGHT (prevents double-counting)',
        });
      }
    } else {
      if (val.grossInputWeightKg !== undefined && val.grossInputWeightKg !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['grossInputWeightKg'],
          message:
            'grossInputWeightKg must be null/omitted when inputBasis is NET_WEIGHT_AND_SCRAP_PCT',
        });
      }
      if (val.scrapAllowancePct === undefined || val.scrapAllowancePct === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['scrapAllowancePct'],
          message: 'scrapAllowancePct is required when inputBasis is NET_WEIGHT_AND_SCRAP_PCT',
        });
      }
    }
  });

export const updateMaterialItemBodySchema = z
  .object({
    lineOrder: z.number().int().min(1).max(999).optional(),
    materialName: nonEmptyTrimmedText(160, 'Material name').optional(),
    materialGrade: nonEmptyTrimmedText(100, 'Material grade').optional(),
    materialSpec: nullableTrimmedText(160, 'Material specification').optional(),
    materialForm: nonEmptyTrimmedText(80, 'Material form').optional(),
    inputBasis: materialInputBasisSchema.optional(),
    netWeightKg: positiveWeightSchema.optional(),
    grossInputWeightKg: nullableNonNegWeightSchema.optional(),
    scrapAllowancePct: nullableNonNegPctUnboundedSchema.optional(),
    recoverableScrapWeightKg: nonNegWeightSchema.optional(),
    materialRatePerKg: rate14_4Schema.optional(),
    scrapRecoveryRatePerKg: rate14_4Schema.optional(),
    scrapRecoveryPct: nonNegPct100Schema.optional(),
    notes: nullableTrimmedText(2000, 'Notes').optional(),
  })
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: 'At least one field must be provided for material item update',
  });

export const createProcessOpBodySchema = z
  .object({
    operationNumber: z.number().int().min(1).max(9999).optional(),
    operationName: nonEmptyTrimmedText(160, 'Operation name'),
    processCategory: processCategorySchema,
    machineClass: nullableTrimmedText(120, 'Machine class').optional(),
    isSubcontracted: z.boolean().default(false),
    subcontractVendorHint: nullableTrimmedText(160, 'Subcontract vendor hint').optional(),
    subcontractUnitRate: nullableRate14_4Schema.optional(),
    cycleTimeSec: cycleTimeSecSchema.default('0.000'),
    cavitiesPerCycle: z.number().int().min(1).max(1000).default(1),
    machineRatePerHr: rate14_4Schema.default('0.0000'),
    setupTimeMins: setupTimeMinsSchema.default('0.00'),
    setupLabourRatePerHr: rate14_4Schema.default('0.0000'),
    batchCapacity: nullablePositiveQtySchema.optional(),
    yieldLossPct: yieldLossPctSchema.default('0.0000'),
    labourBasis: labourBasisSchema.default('CYCLE_BASED'),
    operatorCount: operatorCountSchema.default('0.00'),
    directLabourHoursPerUnit: directHoursSchema.default('0.000000'),
    labourRatePerHr: rate14_4Schema.default('0.0000'),
    notes: nullableTrimmedText(2000, 'Notes').optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.isSubcontracted) {
      if (val.subcontractUnitRate === undefined || val.subcontractUnitRate === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['subcontractUnitRate'],
          message: 'subcontractUnitRate is required for subcontracted operations',
        });
      }
      if (
        Number(val.machineRatePerHr) !== 0 ||
        Number(val.cycleTimeSec) !== 0 ||
        Number(val.setupTimeMins) !== 0 ||
        Number(val.setupLabourRatePerHr) !== 0 ||
        Number(val.operatorCount) !== 0 ||
        Number(val.directLabourHoursPerUnit) !== 0
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['isSubcontracted'],
          message:
            'Subcontracted operations must leave internal cycle, machine, setup, and labour values at zero',
        });
      }
    } else if (val.subcontractUnitRate !== undefined && val.subcontractUnitRate !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['subcontractUnitRate'],
        message: 'subcontractUnitRate must be null/omitted for in-house operations',
      });
    }

    if (val.labourBasis === 'CYCLE_BASED' && Number(val.directLabourHoursPerUnit) !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['directLabourHoursPerUnit'],
        message: 'directLabourHoursPerUnit must be 0 when labourBasis is CYCLE_BASED',
      });
    }
    if (val.labourBasis === 'DIRECT_HOURS' && Number(val.operatorCount) !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['operatorCount'],
        message: 'operatorCount must be 0 when labourBasis is DIRECT_HOURS',
      });
    }
  });

export const updateProcessOpBodySchema = z
  .object({
    operationNumber: z.number().int().min(1).max(9999).optional(),
    operationName: nonEmptyTrimmedText(160, 'Operation name').optional(),
    processCategory: processCategorySchema.optional(),
    machineClass: nullableTrimmedText(120, 'Machine class').optional(),
    isSubcontracted: z.boolean().optional(),
    subcontractVendorHint: nullableTrimmedText(160, 'Subcontract vendor hint').optional(),
    subcontractUnitRate: nullableRate14_4Schema.optional(),
    cycleTimeSec: cycleTimeSecSchema.optional(),
    cavitiesPerCycle: z.number().int().min(1).max(1000).optional(),
    machineRatePerHr: rate14_4Schema.optional(),
    setupTimeMins: setupTimeMinsSchema.optional(),
    setupLabourRatePerHr: rate14_4Schema.optional(),
    batchCapacity: nullablePositiveQtySchema.optional(),
    yieldLossPct: yieldLossPctSchema.optional(),
    labourBasis: labourBasisSchema.optional(),
    operatorCount: operatorCountSchema.optional(),
    directLabourHoursPerUnit: directHoursSchema.optional(),
    labourRatePerHr: rate14_4Schema.optional(),
    notes: nullableTrimmedText(2000, 'Notes').optional(),
  })
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: 'At least one field must be provided for process operation update',
  });

export const createToolingChargeBodySchema = z
  .object({
    lineOrder: z.number().int().min(1).max(999).optional(),
    chargeDomain: chargeDomainSchema,
    description: nonEmptyTrimmedText(200, 'Description'),
    allocationType: chargeAllocationTypeSchema,
    amount: amount16_4Schema.default('0.0000'),
    percentageValue: nullablePct100Schema.optional(),
    amortizationQuantity: nullablePositiveQtySchema.optional(),
    expectedToolLifeQty: nullablePositiveQtySchema.optional(),
    batchSize: nullablePositiveQtySchema.optional(),
    notes: nullableTrimmedText(2000, 'Notes').optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (
      val.allocationType === 'PERCENT_OF_MFG_COST' ||
      val.allocationType === 'PERCENT_OF_CONVERSION'
    ) {
      if (
        val.chargeDomain === 'TOOLING' ||
        val.chargeDomain === 'DIE_MOULD' ||
        val.chargeDomain === 'FIXTURE' ||
        val.chargeDomain === 'JIG' ||
        val.chargeDomain === 'DEVELOPMENT_NRE'
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['allocationType'],
          message: `Percentage allocation (${val.allocationType}) cannot be used on tooling domain ${val.chargeDomain}`,
        });
      }
      if (val.percentageValue === undefined || val.percentageValue === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['percentageValue'],
          message: `percentageValue is required when allocationType is ${val.allocationType}`,
        });
      }
      if (Number(val.amount) !== 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['amount'],
          message: `amount must be 0.0000 when allocationType is ${val.allocationType}`,
        });
      }
    } else if (val.percentageValue !== undefined && val.percentageValue !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['percentageValue'],
        message: 'percentageValue is only permitted for percentage allocation types',
      });
    }

    if (val.allocationType === 'AMORTIZED') {
      if (val.amortizationQuantity === undefined || val.amortizationQuantity === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['amortizationQuantity'],
          message: 'amortizationQuantity is required when allocationType is AMORTIZED',
        });
      } else if (
        val.expectedToolLifeQty !== undefined &&
        val.expectedToolLifeQty !== null &&
        Number(val.expectedToolLifeQty) < Number(val.amortizationQuantity)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['expectedToolLifeQty'],
          message: 'expectedToolLifeQty must be >= amortizationQuantity',
        });
      }
    } else if (
      val.amortizationQuantity !== undefined &&
      val.amortizationQuantity !== null
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amortizationQuantity'],
        message: 'amortizationQuantity is only permitted when allocationType is AMORTIZED',
      });
    }

    if (val.allocationType === 'FIXED_PER_BATCH') {
      if (val.batchSize === undefined || val.batchSize === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['batchSize'],
          message: 'batchSize is required when allocationType is FIXED_PER_BATCH',
        });
      }
    } else if (val.batchSize !== undefined && val.batchSize !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['batchSize'],
        message: 'batchSize is only permitted when allocationType is FIXED_PER_BATCH',
      });
    }
  });

export const updateToolingChargeBodySchema = z
  .object({
    lineOrder: z.number().int().min(1).max(999).optional(),
    chargeDomain: chargeDomainSchema.optional(),
    description: nonEmptyTrimmedText(200, 'Description').optional(),
    allocationType: chargeAllocationTypeSchema.optional(),
    amount: amount16_4Schema.optional(),
    percentageValue: nullablePct100Schema.optional(),
    amortizationQuantity: nullablePositiveQtySchema.optional(),
    expectedToolLifeQty: nullablePositiveQtySchema.optional(),
    batchSize: nullablePositiveQtySchema.optional(),
    notes: nullableTrimmedText(2000, 'Notes').optional(),
  })
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: 'At least one field must be provided for tooling/charge update',
  });

export const createQuantityBreakBodySchema = z
  .object({
    tierOrder: z.number().int().min(1).max(100).optional(),
    minQty: positiveQtySchema,
    maxQty: nullablePositiveQtySchema.optional(),
    referenceQty: positiveQtySchema,
    isPrimaryRfqTier: z.boolean().default(false),
    pricingMethodOverride: z.union([z.null(), pricingMethodSchema]).optional(),
    targetMarginOrMarkupPctOverride: nullableNonNegPctUnboundedSchema.optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const min = Number(val.minQty);
    const ref = Number(val.referenceQty);
    const max = val.maxQty !== undefined && val.maxQty !== null ? Number(val.maxQty) : null;
    if (max !== null && max < min) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maxQty'],
        message: 'maxQty cannot be less than minQty',
      });
    }
    if (ref < min || (max !== null && ref > max)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['referenceQty'],
        message: 'referenceQty must fall within [minQty, maxQty]',
      });
    }
    if (
      val.pricingMethodOverride === 'GROSS_MARGIN_ON_PRICE' &&
      val.targetMarginOrMarkupPctOverride !== undefined &&
      val.targetMarginOrMarkupPctOverride !== null &&
      Number(val.targetMarginOrMarkupPctOverride) >= 100
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetMarginOrMarkupPctOverride'],
        message: 'GROSS_MARGIN_ON_PRICE override must be < 100',
      });
    }
  });

export const updateQuantityBreakBodySchema = z
  .object({
    tierOrder: z.number().int().min(1).max(100).optional(),
    minQty: positiveQtySchema.optional(),
    maxQty: nullablePositiveQtySchema.optional(),
    referenceQty: positiveQtySchema.optional(),
    isPrimaryRfqTier: z.boolean().optional(),
    pricingMethodOverride: z.union([z.null(), pricingMethodSchema]).optional(),
    targetMarginOrMarkupPctOverride: nullableNonNegPctUnboundedSchema.optional(),
  })
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: 'At least one field must be provided for quantity break update',
  });

// Route validation wrappers
const costingSheetParamSchema = z.object({ costingSheetId: uuidSchema }).strict();
const rfqParamSchema = z.object({ rfqId: uuidSchema }).strict();
const rfqItemParamSchema = z.object({ rfqItemId: uuidSchema }).strict();

export const listCostingSheetsValidation: RequestValidationSchemas = {
  query: listCostingSheetsQuerySchema,
};
export const costingSheetParamValidation: RequestValidationSchemas = {
  params: costingSheetParamSchema,
};
export const rfqSummaryParamValidation: RequestValidationSchemas = {
  params: rfqParamSchema,
};
export const rfqItemCostingListValidation: RequestValidationSchemas = {
  params: rfqItemParamSchema,
};
export const createCostingSheetValidation: RequestValidationSchemas = {
  params: rfqItemParamSchema,
  body: createCostingSheetBodySchema,
};
export const reviseCostingSheetValidation: RequestValidationSchemas = {
  params: costingSheetParamSchema,
  body: reviseCostingSheetBodySchema,
};
export const updateCostingSheetValidation: RequestValidationSchemas = {
  params: costingSheetParamSchema,
  body: updateCostingSheetBodySchema,
};
export const assignCostingSheetValidation: RequestValidationSchemas = {
  params: costingSheetParamSchema,
  body: assignCostingSheetBodySchema,
};
export const optionalNoteCostingValidation: RequestValidationSchemas = {
  params: costingSheetParamSchema,
  body: optionalNoteBodySchema,
};
export const reasonRequiredCostingValidation: RequestValidationSchemas = {
  params: costingSheetParamSchema,
  body: reasonRequiredBodySchema,
};
export const acknowledgeInvalidationValidation: RequestValidationSchemas = {
  params: z
    .object({
      costingSheetId: uuidSchema,
      invalidationId: uuidSchema,
    })
    .strict(),
};

export const createMaterialItemValidation: RequestValidationSchemas = {
  params: costingSheetParamSchema,
  body: createMaterialItemBodySchema,
};
export const updateMaterialItemValidation: RequestValidationSchemas = {
  params: z
    .object({
      costingSheetId: uuidSchema,
      materialItemId: uuidSchema,
    })
    .strict(),
  body: updateMaterialItemBodySchema,
};
export const deleteMaterialItemValidation: RequestValidationSchemas = {
  params: z
    .object({
      costingSheetId: uuidSchema,
      materialItemId: uuidSchema,
    })
    .strict(),
};

export const createProcessOpValidation: RequestValidationSchemas = {
  params: costingSheetParamSchema,
  body: createProcessOpBodySchema,
};
export const updateProcessOpValidation: RequestValidationSchemas = {
  params: z
    .object({
      costingSheetId: uuidSchema,
      operationId: uuidSchema,
    })
    .strict(),
  body: updateProcessOpBodySchema,
};
export const deleteProcessOpValidation: RequestValidationSchemas = {
  params: z
    .object({
      costingSheetId: uuidSchema,
      operationId: uuidSchema,
    })
    .strict(),
};

export const createToolingChargeValidation: RequestValidationSchemas = {
  params: costingSheetParamSchema,
  body: createToolingChargeBodySchema,
};
export const updateToolingChargeValidation: RequestValidationSchemas = {
  params: z
    .object({
      costingSheetId: uuidSchema,
      chargeId: uuidSchema,
    })
    .strict(),
  body: updateToolingChargeBodySchema,
};
export const deleteToolingChargeValidation: RequestValidationSchemas = {
  params: z
    .object({
      costingSheetId: uuidSchema,
      chargeId: uuidSchema,
    })
    .strict(),
};

export const createQuantityBreakValidation: RequestValidationSchemas = {
  params: costingSheetParamSchema,
  body: createQuantityBreakBodySchema,
};
export const updateQuantityBreakValidation: RequestValidationSchemas = {
  params: z
    .object({
      costingSheetId: uuidSchema,
      quantityBreakId: uuidSchema,
    })
    .strict(),
  body: updateQuantityBreakBodySchema,
};
export const deleteQuantityBreakValidation: RequestValidationSchemas = {
  params: z
    .object({
      costingSheetId: uuidSchema,
      quantityBreakId: uuidSchema,
    })
    .strict(),
};

export type ListCostingSheetsQuery = z.infer<typeof listCostingSheetsQuerySchema>;
export type CreateCostingSheetInput = z.infer<typeof createCostingSheetBodySchema>;
export type ReviseCostingSheetInput = z.infer<typeof reviseCostingSheetBodySchema>;
export type UpdateCostingSheetInput = z.infer<typeof updateCostingSheetBodySchema>;
export type AssignCostingSheetInput = z.infer<typeof assignCostingSheetBodySchema>;
export type OptionalNoteCostingInput = z.infer<typeof optionalNoteBodySchema>;
export type ReasonRequiredCostingInput = z.infer<typeof reasonRequiredBodySchema>;
export type CreateMaterialItemInput = z.infer<typeof createMaterialItemBodySchema>;
export type UpdateMaterialItemInput = z.infer<typeof updateMaterialItemBodySchema>;
export type CreateProcessOpInput = z.infer<typeof createProcessOpBodySchema>;
export type UpdateProcessOpInput = z.infer<typeof updateProcessOpBodySchema>;
export type CreateToolingChargeInput = z.infer<typeof createToolingChargeBodySchema>;
export type UpdateToolingChargeInput = z.infer<typeof updateToolingChargeBodySchema>;
export type CreateQuantityBreakInput = z.infer<typeof createQuantityBreakBodySchema>;
export type UpdateQuantityBreakInput = z.infer<typeof updateQuantityBreakBodySchema>;
