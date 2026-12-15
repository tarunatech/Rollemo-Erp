import { z } from 'zod';
import type {
  CostingChargeAllocationType,
  CostingChargeDomain,
  CostingLabourBasis,
  CostingMaterialInputBasis,
  CostingMaterialItemRecord,
  CostingPricingMethod,
  CostingProcessCategory,
  CostingProcessOpRecord,
  CostingQuantityBreakRecord,
  CostingSheetDetailRecord,
  CostingStatus,
  CostingToolingChargeRecord,
  CreateCostingSheetPayload,
  CreateMaterialItemPayload,
  CreateProcessOpPayload,
  CreateQuantityBreakPayload,
  CreateToolingChargePayload,
  UpdateCostingSheetPayload,
} from '../types/costing.types';

export const COSTING_STATUSES: readonly CostingStatus[] = [
  'DRAFT',
  'SUBMITTED_FOR_APPROVAL',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'SUPERSEDED',
] as const;

export const COSTING_PRICING_METHODS: readonly CostingPricingMethod[] = [
  'MARKUP_ON_COST',
  'GROSS_MARGIN_ON_PRICE',
] as const;

export const COSTING_MATERIAL_INPUT_BASES: readonly CostingMaterialInputBasis[] = [
  'GROSS_AND_NET_WEIGHT',
  'NET_WEIGHT_AND_SCRAP_PCT',
] as const;

export const COSTING_PROCESS_CATEGORIES: readonly CostingProcessCategory[] = [
  'STAMPING',
  'MACHINING',
  'DIE_CASTING',
  'DRILLING',
  'GRINDING',
  'SURFACE_TREATMENT',
  'HEAT_TREATMENT',
  'EDM',
  'WIRE_CUT',
  'SUBCONTRACTING',
  'OTHER',
] as const;

export const COSTING_LABOUR_BASES: readonly CostingLabourBasis[] = [
  'CYCLE_BASED',
  'DIRECT_HOURS',
] as const;

export const COSTING_CHARGE_DOMAINS: readonly CostingChargeDomain[] = [
  'TOOLING',
  'DIE_MOULD',
  'FIXTURE',
  'JIG',
  'DEVELOPMENT_NRE',
  'INDIRECT_LABOUR',
  'FACTORY_OVERHEAD',
  'UTILITIES',
  'PACKING',
  'INSPECTION_TESTING',
  'FREIGHT',
  'OTHER',
] as const;

export const COSTING_CHARGE_ALLOCATION_TYPES: readonly CostingChargeAllocationType[] = [
  'ONE_TIME',
  'AMORTIZED',
  'FIXED_PER_UNIT',
  'FIXED_PER_BATCH',
  'PERCENT_OF_MFG_COST',
  'PERCENT_OF_CONVERSION',
] as const;

export const TOOLING_CHARGE_DOMAINS = new Set<CostingChargeDomain>([
  'TOOLING',
  'DIE_MOULD',
  'FIXTURE',
  'JIG',
  'DEVELOPMENT_NRE',
]);

export const REVISABLE_COSTING_STATUSES = new Set<CostingStatus>([
  'APPROVED',
  'REJECTED',
  'CANCELLED',
]);

function checkFixedDecimal(
  val: string,
  opts: {
    label: string;
    precision: number;
    scale: number;
    allowZero: boolean;
    maxDecimal?: number;
    exclusiveMax?: boolean;
  },
): string | null {
  const trimmed = val.trim();
  const maxIntDigits = opts.precision - opts.scale;
  const pattern = new RegExp(`^\\d{1,${maxIntDigits}}(\\.\\d{1,${opts.scale}})?$`);
  if (!pattern.test(trimmed)) {
    return `${opts.label} must be a non-negative decimal with up to ${maxIntDigits} integer digits and ${opts.scale} decimal places.`;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || (!opts.allowZero && num <= 0) || num < 0) {
    return `${opts.label} must be ${opts.allowZero ? 'zero or positive' : 'strictly greater than zero'}.`;
  }
  if (opts.maxDecimal !== undefined) {
    const failed = opts.exclusiveMax ? num >= opts.maxDecimal : num > opts.maxDecimal;
    if (failed) {
      return `${opts.label} must be ${opts.exclusiveMax ? 'strictly less than' : 'at most'} ${opts.maxDecimal}.`;
    }
  }
  return null;
}

function requiredDecimalString(opts: {
  label: string;
  precision: number;
  scale: number;
  allowZero: boolean;
  maxDecimal?: number;
  exclusiveMax?: boolean;
}) {
  return z.string().superRefine((val, ctx) => {
    if (!val.trim()) {
      ctx.addIssue({ code: 'custom', message: `${opts.label} is required.` });
      return;
    }
    const err = checkFixedDecimal(val, opts);
    if (err) ctx.addIssue({ code: 'custom', message: err });
  });
}

function optionalDecimalString(opts: {
  label: string;
  precision: number;
  scale: number;
  allowZero: boolean;
  maxDecimal?: number;
  exclusiveMax?: boolean;
}) {
  return z.string().superRefine((val, ctx) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    const err = checkFixedDecimal(trimmed, opts);
    if (err) ctx.addIssue({ code: 'custom', message: err });
  });
}

function emptyToNull(v: string): string | null {
  const t = v.trim();
  return t.length > 0 ? t : null;
}

// ---- Sheet Header Form ----

export const costingHeaderFormSchema = z
  .object({
    currencyCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Currency code must be 3 uppercase letters (e.g. INR, USD).'),
    exchangeRateToInr: requiredDecimalString({
      label: 'Exchange rate to INR',
      precision: 14,
      scale: 6,
      allowZero: false,
    }),
    baseQuantity: requiredDecimalString({
      label: 'Base quantity',
      precision: 14,
      scale: 3,
      allowZero: false,
    }),
    unitOfMeasure: z.string().trim().min(1, 'UOM is required.').max(30),
    pricingMethod: z.enum(['MARKUP_ON_COST', 'GROSS_MARGIN_ON_PRICE']),
    targetMarginOrMarkupPct: requiredDecimalString({
      label: 'Target margin / markup %',
      precision: 7,
      scale: 4,
      allowZero: true,
    }),
    contingencyPct: requiredDecimalString({
      label: 'Contingency %',
      precision: 7,
      scale: 4,
      allowZero: true,
      maxDecimal: 100,
    }),
    roundingStep: requiredDecimalString({
      label: 'Rounding step',
      precision: 10,
      scale: 4,
      allowZero: false,
    }),
    validityDays: z
      .string()
      .trim()
      .refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 3650, {
        message: 'Validity days must be an integer between 1 and 3650.',
      }),
    leadTimeDays: z
      .string()
      .trim()
      .refine((v) => !v || (/^\d+$/.test(v) && Number(v) <= 3650), {
        message: 'Lead time days must be an integer between 0 and 3650.',
      }),
    paymentTerms: z.string().max(1000),
    deliveryTerms: z.string().max(1000),
    assumptions: z.string().max(4000),
    internalNotes: z.string().max(4000),
  })
  .superRefine((vals, ctx) => {
    if (
      vals.pricingMethod === 'GROSS_MARGIN_ON_PRICE' &&
      Number(vals.targetMarginOrMarkupPct.trim()) >= 100
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['targetMarginOrMarkupPct'],
        message: 'GROSS_MARGIN_ON_PRICE percentage must be strictly less than 100.',
      });
    }
  });

export type CostingHeaderFormValues = z.infer<typeof costingHeaderFormSchema>;

export function getDefaultCreateSheetFormValues(defaultQty: string, defaultUom: string): CostingHeaderFormValues {
  return {
    currencyCode: 'INR',
    exchangeRateToInr: '1.000000',
    baseQuantity: defaultQty || '1.000',
    unitOfMeasure: defaultUom || 'NOS',
    pricingMethod: 'MARKUP_ON_COST',
    targetMarginOrMarkupPct: '15.0000',
    contingencyPct: '0.0000',
    roundingStep: '0.0100',
    validityDays: '30',
    leadTimeDays: '',
    paymentTerms: '',
    deliveryTerms: '',
    assumptions: '',
    internalNotes: '',
  };
}

export function mapSheetToHeaderFormValues(sheet: CostingSheetDetailRecord): CostingHeaderFormValues {
  return {
    currencyCode: sheet.currencyCode,
    exchangeRateToInr: sheet.exchangeRateToInr,
    baseQuantity: sheet.baseQuantity,
    unitOfMeasure: sheet.unitOfMeasure,
    pricingMethod: sheet.pricingMethod,
    targetMarginOrMarkupPct: sheet.targetMarginOrMarkupPct,
    contingencyPct: sheet.contingencyPct,
    roundingStep: sheet.roundingStep,
    validityDays: String(sheet.validityDays),
    leadTimeDays: sheet.leadTimeDays !== null ? String(sheet.leadTimeDays) : '',
    paymentTerms: sheet.paymentTerms ?? '',
    deliveryTerms: sheet.deliveryTerms ?? '',
    assumptions: sheet.assumptions ?? '',
    internalNotes: sheet.internalNotes ?? '',
  };
}

export function toCreateSheetPayload(
  values: CostingHeaderFormValues,
  assignedToUserId?: string | null,
): CreateCostingSheetPayload {
  return {
    currencyCode: values.currencyCode.trim().toUpperCase(),
    exchangeRateToInr: values.exchangeRateToInr.trim(),
    baseQuantity: values.baseQuantity.trim(),
    unitOfMeasure: values.unitOfMeasure.trim(),
    pricingMethod: values.pricingMethod,
    targetMarginOrMarkupPct: values.targetMarginOrMarkupPct.trim(),
    contingencyPct: values.contingencyPct.trim(),
    roundingStep: values.roundingStep.trim(),
    roundingMode: 'HALF_UP',
    validityDays: Number(values.validityDays.trim()),
    leadTimeDays: values.leadTimeDays.trim() ? Number(values.leadTimeDays.trim()) : null,
    paymentTerms: emptyToNull(values.paymentTerms),
    deliveryTerms: emptyToNull(values.deliveryTerms),
    assumptions: emptyToNull(values.assumptions),
    internalNotes: emptyToNull(values.internalNotes),
    assignedToUserId: assignedToUserId ?? null,
  };
}

export function toUpdateSheetPayload(values: CostingHeaderFormValues): UpdateCostingSheetPayload {
  return {
    currencyCode: values.currencyCode.trim().toUpperCase(),
    exchangeRateToInr: values.exchangeRateToInr.trim(),
    baseQuantity: values.baseQuantity.trim(),
    unitOfMeasure: values.unitOfMeasure.trim(),
    pricingMethod: values.pricingMethod,
    targetMarginOrMarkupPct: values.targetMarginOrMarkupPct.trim(),
    contingencyPct: values.contingencyPct.trim(),
    roundingStep: values.roundingStep.trim(),
    roundingMode: 'HALF_UP',
    validityDays: Number(values.validityDays.trim()),
    leadTimeDays: values.leadTimeDays.trim() ? Number(values.leadTimeDays.trim()) : null,
    paymentTerms: emptyToNull(values.paymentTerms),
    deliveryTerms: emptyToNull(values.deliveryTerms),
    assumptions: emptyToNull(values.assumptions),
    internalNotes: emptyToNull(values.internalNotes),
  };
}

// ---- Material Item Form ----

export const materialItemFormSchema = z
  .object({
    lineOrder: z
      .string()
      .trim()
      .refine((v) => !v || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 999), {
        message: 'Line order must be an integer between 1 and 999.',
      }),
    materialName: z.string().trim().min(1, 'Material name is required.').max(160),
    materialGrade: z.string().trim().min(1, 'Material grade is required.').max(100),
    materialSpec: z.string().max(160),
    materialForm: z.string().trim().min(1, 'Material form is required.').max(80),
    inputBasis: z.enum(['GROSS_AND_NET_WEIGHT', 'NET_WEIGHT_AND_SCRAP_PCT']),
    netWeightKg: requiredDecimalString({
      label: 'Net weight (kg)',
      precision: 14,
      scale: 4,
      allowZero: false,
    }),
    grossInputWeightKg: optionalDecimalString({
      label: 'Gross input weight (kg)',
      precision: 14,
      scale: 4,
      allowZero: true,
    }),
    scrapAllowancePct: optionalDecimalString({
      label: 'Scrap allowance %',
      precision: 7,
      scale: 4,
      allowZero: true,
    }),
    recoverableScrapWeightKg: requiredDecimalString({
      label: 'Recoverable scrap weight (kg)',
      precision: 14,
      scale: 4,
      allowZero: true,
    }),
    materialRatePerKg: requiredDecimalString({
      label: 'Material rate per kg',
      precision: 14,
      scale: 4,
      allowZero: true,
    }),
    scrapRecoveryRatePerKg: requiredDecimalString({
      label: 'Scrap recovery rate per kg',
      precision: 14,
      scale: 4,
      allowZero: true,
    }),
    scrapRecoveryPct: requiredDecimalString({
      label: 'Scrap recovery %',
      precision: 7,
      scale: 4,
      allowZero: true,
      maxDecimal: 100,
    }),
    notes: z.string().max(2000),
  })
  .superRefine((vals, ctx) => {
    if (vals.inputBasis === 'GROSS_AND_NET_WEIGHT') {
      if (!vals.grossInputWeightKg.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['grossInputWeightKg'],
          message: 'Gross input weight (kg) is required for GROSS_AND_NET_WEIGHT basis.',
        });
      } else if (Number(vals.grossInputWeightKg) < Number(vals.netWeightKg)) {
        ctx.addIssue({
          code: 'custom',
          path: ['grossInputWeightKg'],
          message: 'Gross input weight must be >= net weight.',
        });
      }
      if (vals.scrapAllowancePct.trim() && Number(vals.scrapAllowancePct) !== 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['scrapAllowancePct'],
          message: 'Leave scrap allowance % blank or 0 when supplying gross & net weight.',
        });
      }
    } else {
      if (!vals.scrapAllowancePct.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['scrapAllowancePct'],
          message: 'Scrap allowance % is required for NET_WEIGHT_AND_SCRAP_PCT basis.',
        });
      }
    }
  });

export type MaterialItemFormValues = z.infer<typeof materialItemFormSchema>;

export function getDefaultMaterialFormValues(): MaterialItemFormValues {
  return {
    lineOrder: '',
    materialName: '',
    materialGrade: '',
    materialSpec: '',
    materialForm: 'Strip / Coil',
    inputBasis: 'GROSS_AND_NET_WEIGHT',
    netWeightKg: '',
    grossInputWeightKg: '',
    scrapAllowancePct: '',
    recoverableScrapWeightKg: '0.0000',
    materialRatePerKg: '',
    scrapRecoveryRatePerKg: '0.0000',
    scrapRecoveryPct: '100.0000',
    notes: '',
  };
}

export function mapMaterialToFormValues(item: CostingMaterialItemRecord): MaterialItemFormValues {
  return {
    lineOrder: String(item.lineOrder),
    materialName: item.materialName,
    materialGrade: item.materialGrade,
    materialSpec: item.materialSpec ?? '',
    materialForm: item.materialForm,
    inputBasis: item.inputBasis,
    netWeightKg: item.netWeightKg,
    grossInputWeightKg: item.grossInputWeightKg ?? '',
    scrapAllowancePct: item.scrapAllowancePct ?? '',
    recoverableScrapWeightKg: item.recoverableScrapWeightKg,
    materialRatePerKg: item.materialRatePerKg,
    scrapRecoveryRatePerKg: item.scrapRecoveryRatePerKg,
    scrapRecoveryPct: item.scrapRecoveryPct,
    notes: item.notes ?? '',
  };
}

export function toMaterialPayload(values: MaterialItemFormValues): CreateMaterialItemPayload {
  const isGrossNet = values.inputBasis === 'GROSS_AND_NET_WEIGHT';
  return {
    ...(values.lineOrder.trim() ? { lineOrder: Number(values.lineOrder.trim()) } : {}),
    materialName: values.materialName.trim(),
    materialGrade: values.materialGrade.trim(),
    materialSpec: emptyToNull(values.materialSpec),
    materialForm: values.materialForm.trim(),
    inputBasis: values.inputBasis,
    netWeightKg: values.netWeightKg.trim(),
    grossInputWeightKg: isGrossNet ? values.grossInputWeightKg.trim() : null,
    scrapAllowancePct: isGrossNet ? null : values.scrapAllowancePct.trim(),
    recoverableScrapWeightKg: values.recoverableScrapWeightKg.trim() || '0.0000',
    materialRatePerKg: values.materialRatePerKg.trim(),
    scrapRecoveryRatePerKg: values.scrapRecoveryRatePerKg.trim() || '0.0000',
    scrapRecoveryPct: values.scrapRecoveryPct.trim() || '100.0000',
    notes: emptyToNull(values.notes),
  };
}

// ---- Process Operation Form ----

export const processOpFormSchema = z
  .object({
    operationNumber: z
      .string()
      .trim()
      .refine((v) => !v || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 9999), {
        message: 'Operation number must be between 1 and 9999.',
      }),
    operationName: z.string().trim().min(1, 'Operation name is required.').max(160),
    processCategory: z.enum(COSTING_PROCESS_CATEGORIES as [CostingProcessCategory, ...CostingProcessCategory[]]),
    machineClass: z.string().max(120),
    isSubcontracted: z.boolean(),
    subcontractVendorHint: z.string().max(160),
    subcontractUnitRate: optionalDecimalString({
      label: 'Subcontract unit rate',
      precision: 14,
      scale: 4,
      allowZero: true,
    }),
    cycleTimeSec: requiredDecimalString({
      label: 'Cycle time (sec)',
      precision: 12,
      scale: 3,
      allowZero: true,
    }),
    cavitiesPerCycle: z
      .string()
      .trim()
      .refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 1000, {
        message: 'Cavities per cycle must be an integer between 1 and 1000.',
      }),
    machineRatePerHr: requiredDecimalString({
      label: 'Machine rate per hr',
      precision: 14,
      scale: 4,
      allowZero: true,
    }),
    setupTimeMins: requiredDecimalString({
      label: 'Setup time (mins)',
      precision: 10,
      scale: 2,
      allowZero: true,
    }),
    setupLabourRatePerHr: requiredDecimalString({
      label: 'Setup labour rate per hr',
      precision: 14,
      scale: 4,
      allowZero: true,
    }),
    batchCapacity: optionalDecimalString({
      label: 'Batch capacity',
      precision: 14,
      scale: 3,
      allowZero: false,
    }),
    yieldLossPct: requiredDecimalString({
      label: 'Yield loss %',
      precision: 7,
      scale: 4,
      allowZero: true,
      maxDecimal: 100,
      exclusiveMax: true,
    }),
    labourBasis: z.enum(['CYCLE_BASED', 'DIRECT_HOURS']),
    operatorCount: requiredDecimalString({
      label: 'Operator count',
      precision: 6,
      scale: 2,
      allowZero: true,
    }),
    directLabourHoursPerUnit: requiredDecimalString({
      label: 'Direct labour hrs/unit',
      precision: 12,
      scale: 6,
      allowZero: true,
    }),
    labourRatePerHr: requiredDecimalString({
      label: 'Labour rate per hr',
      precision: 14,
      scale: 4,
      allowZero: true,
    }),
    notes: z.string().max(2000),
  })
  .superRefine((vals, ctx) => {
    if (vals.isSubcontracted && !vals.subcontractUnitRate.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['subcontractUnitRate'],
        message: 'Subcontract unit rate is required for subcontracted operations.',
      });
    }
    if (!vals.isSubcontracted) {
      if (vals.labourBasis === 'CYCLE_BASED' && Number(vals.directLabourHoursPerUnit) !== 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['directLabourHoursPerUnit'],
          message: 'Direct labour hours per unit must be 0.000000 for CYCLE_BASED labour.',
        });
      }
      if (vals.labourBasis === 'DIRECT_HOURS' && Number(vals.operatorCount) !== 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['operatorCount'],
          message: 'Operator count must be 0.00 for DIRECT_HOURS labour.',
        });
      }
    }
  });

export type ProcessOpFormValues = z.infer<typeof processOpFormSchema>;

export function getDefaultProcessOpFormValues(): ProcessOpFormValues {
  return {
    operationNumber: '',
    operationName: '',
    processCategory: 'STAMPING',
    machineClass: '',
    isSubcontracted: false,
    subcontractVendorHint: '',
    subcontractUnitRate: '',
    cycleTimeSec: '0.000',
    cavitiesPerCycle: '1',
    machineRatePerHr: '0.0000',
    setupTimeMins: '0.00',
    setupLabourRatePerHr: '0.0000',
    batchCapacity: '',
    yieldLossPct: '0.0000',
    labourBasis: 'CYCLE_BASED',
    operatorCount: '0.00',
    directLabourHoursPerUnit: '0.000000',
    labourRatePerHr: '0.0000',
    notes: '',
  };
}

export function mapProcessOpToFormValues(op: CostingProcessOpRecord): ProcessOpFormValues {
  return {
    operationNumber: String(op.operationNumber),
    operationName: op.operationName,
    processCategory: op.processCategory,
    machineClass: op.machineClass ?? '',
    isSubcontracted: op.isSubcontracted,
    subcontractVendorHint: op.subcontractVendorHint ?? '',
    subcontractUnitRate: op.subcontractUnitRate ?? '',
    cycleTimeSec: op.cycleTimeSec,
    cavitiesPerCycle: String(op.cavitiesPerCycle),
    machineRatePerHr: op.machineRatePerHr,
    setupTimeMins: op.setupTimeMins,
    setupLabourRatePerHr: op.setupLabourRatePerHr,
    batchCapacity: op.batchCapacity ?? '',
    yieldLossPct: op.yieldLossPct,
    labourBasis: op.labourBasis,
    operatorCount: op.operatorCount,
    directLabourHoursPerUnit: op.directLabourHoursPerUnit,
    labourRatePerHr: op.labourRatePerHr,
    notes: op.notes ?? '',
  };
}

export function toProcessOpPayload(values: ProcessOpFormValues): CreateProcessOpPayload {
  const isSub = values.isSubcontracted;
  return {
    ...(values.operationNumber.trim()
      ? { operationNumber: Number(values.operationNumber.trim()) }
      : {}),
    operationName: values.operationName.trim(),
    processCategory: values.processCategory,
    machineClass: emptyToNull(values.machineClass),
    isSubcontracted: isSub,
    subcontractVendorHint: isSub ? emptyToNull(values.subcontractVendorHint) : null,
    subcontractUnitRate: isSub ? values.subcontractUnitRate.trim() : null,
    // Backend strictly enforces zeros on internal rates/times when subcontracted.
    cycleTimeSec: isSub ? '0.000' : values.cycleTimeSec.trim(),
    cavitiesPerCycle: Number(values.cavitiesPerCycle.trim()),
    machineRatePerHr: isSub ? '0.0000' : values.machineRatePerHr.trim(),
    setupTimeMins: isSub ? '0.00' : values.setupTimeMins.trim(),
    setupLabourRatePerHr: isSub ? '0.0000' : values.setupLabourRatePerHr.trim(),
    batchCapacity: emptyToNull(values.batchCapacity),
    yieldLossPct: values.yieldLossPct.trim(),
    labourBasis: values.labourBasis,
    operatorCount:
      isSub || values.labourBasis === 'DIRECT_HOURS' ? '0.00' : values.operatorCount.trim(),
    directLabourHoursPerUnit:
      isSub || values.labourBasis === 'CYCLE_BASED'
        ? '0.000000'
        : values.directLabourHoursPerUnit.trim(),
    labourRatePerHr: isSub ? '0.0000' : values.labourRatePerHr.trim(),
    notes: emptyToNull(values.notes),
  };
}

// ---- Tooling / Charges Form ----

export const toolingChargeFormSchema = z
  .object({
    lineOrder: z
      .string()
      .trim()
      .refine((v) => !v || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 999), {
        message: 'Line order must be an integer between 1 and 999.',
      }),
    chargeDomain: z.enum(COSTING_CHARGE_DOMAINS as [CostingChargeDomain, ...CostingChargeDomain[]]),
    description: z.string().trim().min(1, 'Description is required.').max(200),
    allocationType: z.enum(
      COSTING_CHARGE_ALLOCATION_TYPES as [
        CostingChargeAllocationType,
        ...CostingChargeAllocationType[],
      ],
    ),
    amount: requiredDecimalString({
      label: 'Amount',
      precision: 16,
      scale: 4,
      allowZero: true,
    }),
    percentageValue: optionalDecimalString({
      label: 'Percentage value',
      precision: 7,
      scale: 4,
      allowZero: true,
      maxDecimal: 100,
    }),
    amortizationQuantity: optionalDecimalString({
      label: 'Amortization quantity',
      precision: 14,
      scale: 3,
      allowZero: false,
    }),
    expectedToolLifeQty: optionalDecimalString({
      label: 'Expected tool life qty',
      precision: 14,
      scale: 3,
      allowZero: false,
    }),
    batchSize: optionalDecimalString({
      label: 'Batch size',
      precision: 14,
      scale: 3,
      allowZero: false,
    }),
    notes: z.string().max(2000),
  })
  .superRefine((vals, ctx) => {
    const isPct =
      vals.allocationType === 'PERCENT_OF_MFG_COST' ||
      vals.allocationType === 'PERCENT_OF_CONVERSION';

    if (isPct) {
      if (TOOLING_CHARGE_DOMAINS.has(vals.chargeDomain)) {
        ctx.addIssue({
          code: 'custom',
          path: ['allocationType'],
          message: `Percentage allocation cannot be used on tooling domain ${vals.chargeDomain}.`,
        });
      }
      if (!vals.percentageValue.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['percentageValue'],
          message: 'Percentage value is required for percentage allocation.',
        });
      }
    }

    if (vals.allocationType === 'AMORTIZED') {
      if (!vals.amortizationQuantity.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['amortizationQuantity'],
          message: 'Amortization quantity is required for AMORTIZED allocation.',
        });
      } else if (
        vals.expectedToolLifeQty.trim() &&
        Number(vals.expectedToolLifeQty) < Number(vals.amortizationQuantity)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['expectedToolLifeQty'],
          message: 'Expected tool life quantity must be >= amortization quantity.',
        });
      }
    }

    if (vals.allocationType === 'FIXED_PER_BATCH' && !vals.batchSize.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['batchSize'],
        message: 'Batch size is required for FIXED_PER_BATCH allocation.',
      });
    }
  });

export type ToolingChargeFormValues = z.infer<typeof toolingChargeFormSchema>;

export function getDefaultToolingChargeFormValues(): ToolingChargeFormValues {
  return {
    lineOrder: '',
    chargeDomain: 'TOOLING',
    description: '',
    allocationType: 'ONE_TIME',
    amount: '0.0000',
    percentageValue: '',
    amortizationQuantity: '',
    expectedToolLifeQty: '',
    batchSize: '',
    notes: '',
  };
}

export function mapChargeToFormValues(charge: CostingToolingChargeRecord): ToolingChargeFormValues {
  return {
    lineOrder: String(charge.lineOrder),
    chargeDomain: charge.chargeDomain,
    description: charge.description,
    allocationType: charge.allocationType,
    amount: charge.amount,
    percentageValue: charge.percentageValue ?? '',
    amortizationQuantity: charge.amortizationQuantity ?? '',
    expectedToolLifeQty: charge.expectedToolLifeQty ?? '',
    batchSize: charge.batchSize ?? '',
    notes: charge.notes ?? '',
  };
}

export function toToolingChargePayload(values: ToolingChargeFormValues): CreateToolingChargePayload {
  const isPct =
    values.allocationType === 'PERCENT_OF_MFG_COST' ||
    values.allocationType === 'PERCENT_OF_CONVERSION';

  return {
    ...(values.lineOrder.trim() ? { lineOrder: Number(values.lineOrder.trim()) } : {}),
    chargeDomain: values.chargeDomain,
    description: values.description.trim(),
    allocationType: values.allocationType,
    amount: isPct ? '0.0000' : values.amount.trim(),
    percentageValue: isPct ? values.percentageValue.trim() : null,
    amortizationQuantity:
      values.allocationType === 'AMORTIZED' ? values.amortizationQuantity.trim() : null,
    expectedToolLifeQty:
      values.allocationType === 'AMORTIZED' ? emptyToNull(values.expectedToolLifeQty) : null,
    batchSize: values.allocationType === 'FIXED_PER_BATCH' ? values.batchSize.trim() : null,
    notes: emptyToNull(values.notes),
  };
}

// ---- Quantity Break Form ----

export const quantityBreakFormSchema = z
  .object({
    tierOrder: z
      .string()
      .trim()
      .refine((v) => !v || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 100), {
        message: 'Tier order must be between 1 and 100.',
      }),
    minQty: requiredDecimalString({
      label: 'Minimum quantity',
      precision: 14,
      scale: 3,
      allowZero: false,
    }),
    maxQty: optionalDecimalString({
      label: 'Maximum quantity',
      precision: 14,
      scale: 3,
      allowZero: false,
    }),
    referenceQty: requiredDecimalString({
      label: 'Reference quantity',
      precision: 14,
      scale: 3,
      allowZero: false,
    }),
    isPrimaryRfqTier: z.boolean(),
    pricingMethodOverride: z.enum(['', 'MARKUP_ON_COST', 'GROSS_MARGIN_ON_PRICE']),
    targetMarginOrMarkupPctOverride: optionalDecimalString({
      label: 'Override margin / markup %',
      precision: 7,
      scale: 4,
      allowZero: true,
    }),
  })
  .superRefine((vals, ctx) => {
    const min = Number(vals.minQty);
    const ref = Number(vals.referenceQty);
    const max = vals.maxQty.trim() ? Number(vals.maxQty) : null;
    if (max !== null && max < min) {
      ctx.addIssue({
        code: 'custom',
        path: ['maxQty'],
        message: 'Max quantity cannot be less than Min quantity.',
      });
    }
    if (ref < min || (max !== null && ref > max)) {
      ctx.addIssue({
        code: 'custom',
        path: ['referenceQty'],
        message: 'Reference quantity must fall within [Min Qty, Max Qty].',
      });
    }
    if (
      vals.pricingMethodOverride === 'GROSS_MARGIN_ON_PRICE' &&
      vals.targetMarginOrMarkupPctOverride.trim() &&
      Number(vals.targetMarginOrMarkupPctOverride) >= 100
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['targetMarginOrMarkupPctOverride'],
        message: 'GROSS_MARGIN_ON_PRICE override percentage must be strictly less than 100.',
      });
    }
  });

export type QuantityBreakFormValues = z.infer<typeof quantityBreakFormSchema>;

export function getDefaultQuantityBreakFormValues(): QuantityBreakFormValues {
  return {
    tierOrder: '',
    minQty: '',
    maxQty: '',
    referenceQty: '',
    isPrimaryRfqTier: false,
    pricingMethodOverride: '',
    targetMarginOrMarkupPctOverride: '',
  };
}

export function mapQuantityBreakToFormValues(
  tier: CostingQuantityBreakRecord,
): QuantityBreakFormValues {
  return {
    tierOrder: String(tier.tierOrder),
    minQty: tier.minQty,
    maxQty: tier.maxQty ?? '',
    referenceQty: tier.referenceQty,
    isPrimaryRfqTier: tier.isPrimaryRfqTier,
    pricingMethodOverride: tier.pricingMethodOverride ?? '',
    targetMarginOrMarkupPctOverride: tier.targetMarginOrMarkupPctOverride ?? '',
  };
}

export function toQuantityBreakPayload(values: QuantityBreakFormValues): CreateQuantityBreakPayload {
  return {
    ...(values.tierOrder.trim() ? { tierOrder: Number(values.tierOrder.trim()) } : {}),
    minQty: values.minQty.trim(),
    maxQty: emptyToNull(values.maxQty),
    referenceQty: values.referenceQty.trim(),
    isPrimaryRfqTier: values.isPrimaryRfqTier,
    pricingMethodOverride: values.pricingMethodOverride || null,
    targetMarginOrMarkupPctOverride: emptyToNull(values.targetMarginOrMarkupPctOverride),
  };
}
