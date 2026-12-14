import crypto from 'node:crypto';
import { ApiError } from '../../utils/ApiError.js';

export const COSTING_FORMULA_VERSION = '1.0.0';
export const COSTING_ENGINE_VERSION = '2F.1.0';

export type CostingPricingMethod = 'MARKUP_ON_COST' | 'GROSS_MARGIN_ON_PRICE';
export type CostingRoundingMode = 'HALF_UP';
export type CostingMaterialInputBasis =
  | 'GROSS_AND_NET_WEIGHT'
  | 'NET_WEIGHT_AND_SCRAP_PCT';
export type CostingLabourBasis = 'CYCLE_BASED' | 'DIRECT_HOURS';
export type CostingChargeDomain =
  | 'TOOLING'
  | 'DIE_MOULD'
  | 'FIXTURE'
  | 'JIG'
  | 'DEVELOPMENT_NRE'
  | 'INDIRECT_LABOUR'
  | 'FACTORY_OVERHEAD'
  | 'UTILITIES'
  | 'PACKING'
  | 'INSPECTION_TESTING'
  | 'FREIGHT'
  | 'OTHER';
export type CostingChargeAllocationType =
  | 'ONE_TIME'
  | 'AMORTIZED'
  | 'FIXED_PER_UNIT'
  | 'FIXED_PER_BATCH'
  | 'PERCENT_OF_MFG_COST'
  | 'PERCENT_OF_CONVERSION';

const TOOLING_DOMAINS = new Set<CostingChargeDomain>([
  'TOOLING',
  'DIE_MOULD',
  'FIXTURE',
  'JIG',
  'DEVELOPMENT_NRE',
]);

const INTERNAL_SCALE = 12;
const INTERNAL_FACTOR = 10n ** BigInt(INTERNAL_SCALE);
const DISPLAY_SCALE = 4;
const ZERO = 0n;
const ONE_HUNDRED = 100n * INTERNAL_FACTOR;
const SECONDS_PER_HOUR = 3600n * INTERNAL_FACTOR;
const MINUTES_PER_HOUR = 60n * INTERNAL_FACTOR;

export interface CalculatorMaterialInput {
  id: string;
  lineOrder: number;
  materialName: string;
  materialGrade: string;
  materialSpec: string | null;
  materialForm: string;
  inputBasis: CostingMaterialInputBasis;
  netWeightKg: string;
  grossInputWeightKg: string | null;
  scrapAllowancePct: string | null;
  recoverableScrapWeightKg: string;
  materialRatePerKg: string;
  scrapRecoveryRatePerKg: string;
  scrapRecoveryPct: string;
}

export interface CalculatorProcessOpInput {
  id: string;
  operationNumber: number;
  operationName: string;
  processCategory: string;
  machineClass: string | null;
  isSubcontracted: boolean;
  subcontractUnitRate: string | null;
  cycleTimeSec: string;
  cavitiesPerCycle: number;
  machineRatePerHr: string;
  setupTimeMins: string;
  setupLabourRatePerHr: string;
  batchCapacity: string | null;
  yieldLossPct: string;
  labourBasis: CostingLabourBasis;
  operatorCount: string;
  directLabourHoursPerUnit: string;
  labourRatePerHr: string;
}

export interface CalculatorToolingChargeInput {
  id: string;
  lineOrder: number;
  chargeDomain: CostingChargeDomain;
  description: string;
  allocationType: CostingChargeAllocationType;
  amount: string;
  percentageValue: string | null;
  amortizationQuantity: string | null;
  expectedToolLifeQty: string | null;
  batchSize: string | null;
}

export interface CalculatorQuantityBreakInput {
  id: string;
  tierOrder: number;
  minQty: string;
  maxQty: string | null;
  referenceQty: string;
  isPrimaryRfqTier: boolean;
  pricingMethodOverride: CostingPricingMethod | null;
  targetMarginOrMarkupPctOverride: string | null;
}

export interface CostingCalculationInput {
  dfmReviewId: string;
  drawingRevisionId: string | null;
  currencyCode: string;
  exchangeRateToInr: string;
  baseQuantity: string;
  unitOfMeasure: string;
  pricingMethod: CostingPricingMethod;
  targetMarginOrMarkupPct: string;
  contingencyPct: string;
  roundingStep: string;
  roundingMode: CostingRoundingMode;
  materialItems: CalculatorMaterialInput[];
  processOperations: CalculatorProcessOpInput[];
  toolingAndCharges: CalculatorToolingChargeInput[];
  quantityBreaks: CalculatorQuantityBreakInput[];
}

export interface ComputedMaterialLine {
  id: string;
  effectiveGrossWeightKg: string;
  grossMaterialCost: string;
  scrapCredit: string;
  netMaterialCost: string;
}

export interface ComputedProcessLine {
  id: string;
  processCostPerUnit: string;
  setupCostPerUnit: string;
  subcontractCostPerUnit: string;
  directLabourCostPerUnit: string;
}

export interface ComputedToolingChargeLine {
  id: string;
  amortizedOrUnitAmount: string;
  oneTimeAmount: string;
}

export interface ComputedQuantityBreakLine {
  id: string;
  netMaterialCostPerUnit: string;
  conversionCostPerUnit: string;
  setupCostPerUnit: string;
  overheadCostPerUnit: string;
  totalMfgCostPerUnit: string;
  costWithContingencyPerUnit: string;
  sellingPricePerUnit: string;
  effectiveMarginPct: string;
  totalTierReferenceValue: string;
}

export interface CostingCalculationResult {
  formulaVersion: string;
  engineVersion: string;
  calculationHash: string;
  materialLines: ComputedMaterialLine[];
  processLines: ComputedProcessLine[];
  toolingChargeLines: ComputedToolingChargeLine[];
  quantityBreakLines: ComputedQuantityBreakLine[];
  header: {
    grossMaterialCostPerUnit: string;
    scrapRecoveryPerUnit: string;
    netMaterialCostPerUnit: string;
    processCostPerUnit: string;
    setupCostPerUnit: string;
    subcontractCostPerUnit: string;
    directLabourCostPerUnit: string;
    amortizedToolingPerUnit: string;
    oneTimeToolingTotal: string;
    oneTimeChargesTotal: string;
    conversionCostPerUnit: string;
    overheadCostPerUnit: string;
    totalMfgCostPerUnit: string;
    contingencyPerUnit: string;
    costWithContingencyPerUnit: string;
    recommendedSellingPricePerUnit: string;
    effectiveMarginPct: string;
    totalBatchSellingValue: string;
  };
}

/**
 * Parses a decimal string strictly into fixed-point BigInt at `targetScale` fractional digits.
 * Throws if syntax is invalid or fractional digits exceed `targetScale`.
 */
export function parseDecimalScaled(
  raw: string,
  targetScale: number = INTERNAL_SCALE,
  fieldName = 'decimal',
): bigint {
  const trimmed = raw.trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    throw ApiError.badRequest(`Invalid numeric string for ${fieldName}: ${raw}`);
  }
  const sign = match[1] === '-' ? -1n : 1n;
  const intPart = match[2];
  const fracPart = match[3] ?? '';
  if (fracPart.length > targetScale) {
    throw ApiError.badRequest(
      `${fieldName} exceeds supported calculation scale (${targetScale} decimals)`,
    );
  }
  const paddedFrac = fracPart.padEnd(targetScale, '0');
  const combined = BigInt(`${intPart}${paddedFrac}`);
  return sign * combined;
}

/**
 * Formats an integer scaled by `sourceScale` into a canonical fixed-point decimal string at `targetScale`
 * using commercial HALF_UP rounding.
 */
export function formatScaled(
  value: bigint,
  sourceScale: number = INTERNAL_SCALE,
  targetScale: number = DISPLAY_SCALE,
): string {
  const quantized = rescaleHalfUp(value, sourceScale, targetScale);
  const negative = quantized < 0n;
  const absVal = negative ? -quantized : quantized;
  const str = absVal.toString().padStart(targetScale + 1, '0');
  const intPart = str.slice(0, str.length - targetScale) || '0';
  const fracPart = targetScale > 0 ? `.${str.slice(str.length - targetScale)}` : '';
  return `${negative && absVal > 0n ? '-' : ''}${intPart}${fracPart}`;
}

export function divHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw ApiError.conflict('Division by zero or negative divisor during cost calculation');
  }
  if (numerator === 0n) {
    return 0n;
  }
  if (numerator > 0n) {
    return (numerator * 2n + denominator) / (2n * denominator);
  }
  return -((-numerator * 2n + denominator) / (2n * denominator));
}

export function rescaleHalfUp(
  value: bigint,
  fromScale: number,
  toScale: number,
): bigint {
  if (fromScale === toScale) {
    return value;
  }
  if (toScale > fromScale) {
    return value * 10n ** BigInt(toScale - fromScale);
  }
  const factor = 10n ** BigInt(fromScale - toScale);
  return divHalfUp(value, factor);
}

export function mulScaled(a: bigint, b: bigint): bigint {
  return divHalfUp(a * b, INTERNAL_FACTOR);
}

export function divScaled(numerator: bigint, denominator: bigint): bigint {
  return divHalfUp(numerator * INTERNAL_FACTOR, denominator);
}

export function ceilDivPositive(numerator: bigint, denominator: bigint): bigint {
  if (numerator <= 0n || denominator <= 0n) {
    throw ApiError.conflict('Batch ceiling calculation requires strictly positive values');
  }
  return (numerator + denominator - 1n) / denominator;
}

function quantizeDisplayScaled(value: bigint): bigint {
  // Snap scale-12 value to scale-4 (represented at scale-12) so line sums match stored scale-4 columns
  const step = 10n ** BigInt(INTERNAL_SCALE - DISPLAY_SCALE);
  return divHalfUp(value, step) * step;
}

function quantizeToRoundingStep(valueAtInternalScale: bigint, stepAtInternalScale: bigint): bigint {
  if (stepAtInternalScale <= 0n) {
    throw ApiError.conflict('Rounding step must be greater than zero');
  }
  const steps = divHalfUp(valueAtInternalScale, stepAtInternalScale);
  return steps * stepAtInternalScale;
}

function computeMaterialStage(materials: CalculatorMaterialInput[]): {
  lines: ComputedMaterialLine[];
  grossMaterialTotal: bigint;
  scrapRecoveryTotal: bigint;
  netMaterialTotal: bigint;
} {
  let grossTotal = ZERO;
  let scrapTotal = ZERO;
  let netTotal = ZERO;

  const sorted = [...materials].sort((a, b) => a.lineOrder - b.lineOrder);
  const lines: ComputedMaterialLine[] = [];

  for (const item of sorted) {
    const netWeight = parseDecimalScaled(item.netWeightKg, INTERNAL_SCALE, 'netWeightKg');
    if (netWeight <= ZERO) {
      throw ApiError.conflict(`Material line ${item.lineOrder} netWeightKg must be > 0`);
    }

    let effectiveGross: bigint;
    if (item.inputBasis === 'GROSS_AND_NET_WEIGHT') {
      if (!item.grossInputWeightKg) {
        throw ApiError.conflict(
          `Material line ${item.lineOrder} requires grossInputWeightKg for GROSS_AND_NET_WEIGHT`,
        );
      }
      effectiveGross = parseDecimalScaled(
        item.grossInputWeightKg,
        INTERNAL_SCALE,
        'grossInputWeightKg',
      );
      if (effectiveGross < netWeight) {
        throw ApiError.conflict(
          `Material line ${item.lineOrder} grossInputWeightKg cannot be less than netWeightKg`,
        );
      }
      if (
        item.scrapAllowancePct &&
        parseDecimalScaled(item.scrapAllowancePct, INTERNAL_SCALE, 'scrapAllowancePct') !== ZERO
      ) {
        throw ApiError.conflict(
          `Material line ${item.lineOrder} cannot supply non-zero scrapAllowancePct with GROSS_AND_NET_WEIGHT`,
        );
      }
    } else {
      if (item.grossInputWeightKg !== null) {
        throw ApiError.conflict(
          `Material line ${item.lineOrder} cannot combine grossInputWeightKg with NET_WEIGHT_AND_SCRAP_PCT`,
        );
      }
      if (item.scrapAllowancePct === null) {
        throw ApiError.conflict(
          `Material line ${item.lineOrder} requires scrapAllowancePct for NET_WEIGHT_AND_SCRAP_PCT`,
        );
      }
      const scrapPct = parseDecimalScaled(
        item.scrapAllowancePct,
        INTERNAL_SCALE,
        'scrapAllowancePct',
      );
      if (scrapPct < ZERO) {
        throw ApiError.conflict(`Material line ${item.lineOrder} scrapAllowancePct cannot be negative`);
      }
      effectiveGross = quantizeDisplayScaled(
        mulScaled(netWeight, INTERNAL_FACTOR + divScaled(scrapPct, ONE_HUNDRED)),
      );
    }

    const recoverableScrap = parseDecimalScaled(
      item.recoverableScrapWeightKg,
      INTERNAL_SCALE,
      'recoverableScrapWeightKg',
    );
    const maxScrap = effectiveGross - netWeight;
    if (recoverableScrap < ZERO || recoverableScrap > maxScrap) {
      throw ApiError.conflict(
        `Material line ${item.lineOrder} recoverableScrapWeightKg cannot exceed gross minus net weight`,
      );
    }

    const matRate = parseDecimalScaled(item.materialRatePerKg, INTERNAL_SCALE, 'materialRatePerKg');
    const scrapRate = parseDecimalScaled(
      item.scrapRecoveryRatePerKg,
      INTERNAL_SCALE,
      'scrapRecoveryRatePerKg',
    );
    const scrapRecPct = parseDecimalScaled(
      item.scrapRecoveryPct,
      INTERNAL_SCALE,
      'scrapRecoveryPct',
    );

    const grossCost = quantizeDisplayScaled(mulScaled(effectiveGross, matRate));
    const scrapCredit = quantizeDisplayScaled(
      mulScaled(mulScaled(recoverableScrap, scrapRate), divScaled(scrapRecPct, ONE_HUNDRED)),
    );
    const netCost = grossCost - scrapCredit;
    if (netCost < ZERO) {
      throw ApiError.conflict(
        `Material line ${item.lineOrder} scrap credit exceeds gross material cost`,
      );
    }

    grossTotal += grossCost;
    scrapTotal += scrapCredit;
    netTotal += netCost;

    lines.push({
      id: item.id,
      effectiveGrossWeightKg: formatScaled(effectiveGross, INTERNAL_SCALE, 4),
      grossMaterialCost: formatScaled(grossCost, INTERNAL_SCALE, 4),
      scrapCredit: formatScaled(scrapCredit, INTERNAL_SCALE, 4),
      netMaterialCost: formatScaled(netCost, INTERNAL_SCALE, 4),
    });
  }

  return {
    lines,
    grossMaterialTotal: grossTotal,
    scrapRecoveryTotal: scrapTotal,
    netMaterialTotal: netTotal,
  };
}

function evaluateQuantitySlice(params: {
  quantityScaled: bigint;
  materials: ReturnType<typeof computeMaterialStage>;
  processOperations: CalculatorProcessOpInput[];
  toolingAndCharges: CalculatorToolingChargeInput[];
  contingencyPctScaled: bigint;
  pricingMethod: CostingPricingMethod;
  targetPctScaled: bigint;
  roundingStepScaled: bigint;
}): {
  processLines: ComputedProcessLine[];
  toolingChargeLines: ComputedToolingChargeLine[];
  grossMaterialCostPerUnit: bigint;
  scrapRecoveryPerUnit: bigint;
  netMaterialCostPerUnit: bigint;
  processCostPerUnit: bigint;
  setupCostPerUnit: bigint;
  subcontractCostPerUnit: bigint;
  directLabourCostPerUnit: bigint;
  amortizedToolingPerUnit: bigint;
  oneTimeToolingTotal: bigint;
  oneTimeChargesTotal: bigint;
  conversionCostPerUnit: bigint;
  overheadCostPerUnit: bigint;
  totalMfgCostPerUnit: bigint;
  contingencyPerUnit: bigint;
  costWithContingencyPerUnit: bigint;
  sellingPricePerUnit: bigint;
  effectiveMarginPct: bigint;
  totalBatchSellingValue: bigint;
} {
  const {
    quantityScaled,
    materials,
    processOperations,
    toolingAndCharges,
    contingencyPctScaled,
    pricingMethod,
    targetPctScaled,
    roundingStepScaled,
  } = params;

  if (quantityScaled <= ZERO) {
    throw ApiError.conflict('Evaluation quantity must be greater than zero');
  }

  // 1. Process operations, setup amortization across ceil(Q / B), yield adjustment, direct labour
  let processTotal = ZERO;
  let setupTotal = ZERO;
  let subcontractTotal = ZERO;
  let directLabourTotal = ZERO;

  const sortedOps = [...processOperations].sort((a, b) => a.operationNumber - b.operationNumber);
  const processLines: ComputedProcessLine[] = [];

  for (const op of sortedOps) {
    const yieldPct = parseDecimalScaled(op.yieldLossPct, INTERNAL_SCALE, 'yieldLossPct');
    if (yieldPct < ZERO || yieldPct >= ONE_HUNDRED) {
      throw ApiError.conflict(`Operation ${op.operationNumber} yieldLossPct must be in [0, 100)`);
    }
    const goodFraction = INTERNAL_FACTOR - divScaled(yieldPct, ONE_HUNDRED);

    if (op.isSubcontracted) {
      if (!op.subcontractUnitRate) {
        throw ApiError.conflict(
          `Subcontracted operation ${op.operationNumber} requires subcontractUnitRate`,
        );
      }
      const subRate = parseDecimalScaled(
        op.subcontractUnitRate,
        INTERNAL_SCALE,
        'subcontractUnitRate',
      );
      const effectiveSub = quantizeDisplayScaled(divScaled(subRate, goodFraction));
      subcontractTotal += effectiveSub;
      processLines.push({
        id: op.id,
        processCostPerUnit: '0.0000',
        setupCostPerUnit: '0.0000',
        subcontractCostPerUnit: formatScaled(effectiveSub, INTERNAL_SCALE, 4),
        directLabourCostPerUnit: '0.0000',
      });
      continue;
    }

    const cycleSec = parseDecimalScaled(op.cycleTimeSec, INTERNAL_SCALE, 'cycleTimeSec');
    const cavities = BigInt(op.cavitiesPerCycle) * INTERNAL_FACTOR;
    if (cavities <= ZERO) {
      throw ApiError.conflict(`Operation ${op.operationNumber} cavitiesPerCycle must be >= 1`);
    }
    const machineRate = parseDecimalScaled(op.machineRatePerHr, INTERNAL_SCALE, 'machineRatePerHr');

    // Effective cycle hours per good unit = (cycleSec / (3600 * cavities)) / (1 - yieldLossPct/100)
    const hoursPerPiece = divScaled(cycleSec, mulScaled(SECONDS_PER_HOUR, cavities));
    const effectiveHoursPerUnit = divScaled(hoursPerPiece, goodFraction);
    const procCost = quantizeDisplayScaled(mulScaled(effectiveHoursPerUnit, machineRate));

    // Setup amortized over batches: ceil(Q / batchCapacity) setups per quantity Q
    const setupMins = parseDecimalScaled(op.setupTimeMins, INTERNAL_SCALE, 'setupTimeMins');
    const setupLabRate = parseDecimalScaled(
      op.setupLabourRatePerHr,
      INTERNAL_SCALE,
      'setupLabourRatePerHr',
    );
    const batchCap = op.batchCapacity
      ? parseDecimalScaled(op.batchCapacity, INTERNAL_SCALE, 'batchCapacity')
      : quantityScaled;
    const batchCount = ceilDivPositive(quantityScaled, batchCap);
    const setupHoursPerBatch = divScaled(setupMins, MINUTES_PER_HOUR);
    const setupCostPerBatch = mulScaled(setupHoursPerBatch, machineRate + setupLabRate);
    const setupCost = quantizeDisplayScaled(
      divScaled(setupCostPerBatch * batchCount, quantityScaled),
    );

    const labourRate = parseDecimalScaled(op.labourRatePerHr, INTERNAL_SCALE, 'labourRatePerHr');
    let directLabCost: bigint;
    if (op.labourBasis === 'CYCLE_BASED') {
      const opCount = parseDecimalScaled(op.operatorCount, INTERNAL_SCALE, 'operatorCount');
      directLabCost = quantizeDisplayScaled(
        mulScaled(mulScaled(effectiveHoursPerUnit, opCount), labourRate),
      );
    } else {
      const directHrs = parseDecimalScaled(
        op.directLabourHoursPerUnit,
        INTERNAL_SCALE,
        'directLabourHoursPerUnit',
      );
      const effectiveDirectHrs = divScaled(directHrs, goodFraction);
      directLabCost = quantizeDisplayScaled(mulScaled(effectiveDirectHrs, labourRate));
    }

    processTotal += procCost;
    setupTotal += setupCost;
    directLabourTotal += directLabCost;

    processLines.push({
      id: op.id,
      processCostPerUnit: formatScaled(procCost, INTERNAL_SCALE, 4),
      setupCostPerUnit: formatScaled(setupCost, INTERNAL_SCALE, 4),
      subcontractCostPerUnit: '0.0000',
      directLabourCostPerUnit: formatScaled(directLabCost, INTERNAL_SCALE, 4),
    });
  }

  // 2. Non-percentage tooling & charges first so PERCENT_OF_CONVERSION and PERCENT_OF_MFG_COST have clean bases
  const sortedCharges = [...toolingAndCharges].sort((a, b) => a.lineOrder - b.lineOrder);
  const chargeResults = new Map<string, { unitAmount: bigint; oneTimeAmount: bigint }>();

  let amortizedToolingTotal = ZERO;
  let oneTimeToolingTotal = ZERO;
  let oneTimeChargesTotal = ZERO;
  let nonPercentOverheadTotal = ZERO;

  for (const ch of sortedCharges) {
    if (
      ch.allocationType === 'PERCENT_OF_CONVERSION' ||
      ch.allocationType === 'PERCENT_OF_MFG_COST'
    ) {
      continue;
    }

    const amount = parseDecimalScaled(ch.amount, INTERNAL_SCALE, 'amount');
    const isTooling = TOOLING_DOMAINS.has(ch.chargeDomain);
    let unitAmt = ZERO;
    let oneTimeAmt = ZERO;

    switch (ch.allocationType) {
      case 'ONE_TIME':
        oneTimeAmt = quantizeDisplayScaled(amount);
        break;
      case 'AMORTIZED': {
        if (!ch.amortizationQuantity) {
          throw ApiError.conflict(`Line ${ch.lineOrder} AMORTIZED charge requires amortizationQuantity`);
        }
        const amortQty = parseDecimalScaled(
          ch.amortizationQuantity,
          INTERNAL_SCALE,
          'amortizationQuantity',
        );
        if (ch.expectedToolLifeQty) {
          const lifeQty = parseDecimalScaled(
            ch.expectedToolLifeQty,
            INTERNAL_SCALE,
            'expectedToolLifeQty',
          );
          if (lifeQty < amortQty) {
            throw ApiError.conflict(
              `Line ${ch.lineOrder} expectedToolLifeQty cannot be less than amortizationQuantity`,
            );
          }
        }
        unitAmt = quantizeDisplayScaled(divScaled(amount, amortQty));
        break;
      }
      case 'FIXED_PER_UNIT':
        unitAmt = quantizeDisplayScaled(amount);
        break;
      case 'FIXED_PER_BATCH': {
        if (!ch.batchSize) {
          throw ApiError.conflict(`Line ${ch.lineOrder} FIXED_PER_BATCH charge requires batchSize`);
        }
        const batchSz = parseDecimalScaled(ch.batchSize, INTERNAL_SCALE, 'batchSize');
        const batchCount = ceilDivPositive(quantityScaled, batchSz);
        unitAmt = quantizeDisplayScaled(divScaled(amount * batchCount, quantityScaled));
        break;
      }
    }

    chargeResults.set(ch.id, { unitAmount: unitAmt, oneTimeAmount: oneTimeAmt });
    if (isTooling) {
      amortizedToolingTotal += unitAmt;
      oneTimeToolingTotal += oneTimeAmt;
    } else {
      nonPercentOverheadTotal += unitAmt;
      oneTimeChargesTotal += oneTimeAmt;
    }
  }

  // Conversion cost = process + setup + subcontract + direct labour + amortized tooling
  const conversionBaseCost =
    processTotal + setupTotal + subcontractTotal + directLabourTotal + amortizedToolingTotal;

  // Apply PERCENT_OF_CONVERSION strictly as overhead (never feeds back into conversionCostPerUnit)
  let conversionPctOverhead = ZERO;
  for (const ch of sortedCharges) {
    if (ch.allocationType !== 'PERCENT_OF_CONVERSION') {
      continue;
    }
    if (TOOLING_DOMAINS.has(ch.chargeDomain)) {
      throw ApiError.conflict(
        `Line ${ch.lineOrder} percentage allocation is not allowed on tooling domain ${ch.chargeDomain}`,
      );
    }
    const pct = parseDecimalScaled(ch.percentageValue ?? '0', INTERNAL_SCALE, 'percentageValue');
    const unitAmt = quantizeDisplayScaled(mulScaled(conversionBaseCost, divScaled(pct, ONE_HUNDRED)));
    chargeResults.set(ch.id, { unitAmount: unitAmt, oneTimeAmount: ZERO });
    conversionPctOverhead += unitAmt;
  }

  const finalAmortizedTooling = amortizedToolingTotal;
  const conversionCostPerUnit =
    processTotal + setupTotal + subcontractTotal + directLabourTotal + finalAmortizedTooling;

  const preliminaryMfgSubtotal =
    materials.netMaterialTotal + conversionCostPerUnit + nonPercentOverheadTotal + conversionPctOverhead;

  // Apply PERCENT_OF_MFG_COST on preliminary manufacturing cost (no circular dependency)
  let mfgPctOverhead = ZERO;
  for (const ch of sortedCharges) {
    if (ch.allocationType !== 'PERCENT_OF_MFG_COST') {
      continue;
    }
    if (TOOLING_DOMAINS.has(ch.chargeDomain)) {
      throw ApiError.conflict(
        `Line ${ch.lineOrder} percentage allocation is not allowed on tooling domain ${ch.chargeDomain}`,
      );
    }
    const pct = parseDecimalScaled(ch.percentageValue ?? '0', INTERNAL_SCALE, 'percentageValue');
    const unitAmt = quantizeDisplayScaled(
      mulScaled(preliminaryMfgSubtotal, divScaled(pct, ONE_HUNDRED)),
    );
    chargeResults.set(ch.id, { unitAmount: unitAmt, oneTimeAmount: ZERO });
    mfgPctOverhead += unitAmt;
  }

  const overheadCostPerUnit = nonPercentOverheadTotal + conversionPctOverhead + mfgPctOverhead;
  const totalMfgCostPerUnit =
    materials.netMaterialTotal + conversionCostPerUnit + overheadCostPerUnit;

  // Contingency & Selling Price
  const contingencyPerUnit = quantizeDisplayScaled(
    mulScaled(totalMfgCostPerUnit, divScaled(contingencyPctScaled, ONE_HUNDRED)),
  );
  const costWithContingencyPerUnit = totalMfgCostPerUnit + contingencyPerUnit;

  let rawPrice: bigint;
  if (pricingMethod === 'MARKUP_ON_COST') {
    rawPrice = mulScaled(
      costWithContingencyPerUnit,
      INTERNAL_FACTOR + divScaled(targetPctScaled, ONE_HUNDRED),
    );
  } else {
    if (targetPctScaled >= ONE_HUNDRED) {
      throw ApiError.conflict('GROSS_MARGIN_ON_PRICE percentage must be strictly less than 100');
    }
    const marginDenom = INTERNAL_FACTOR - divScaled(targetPctScaled, ONE_HUNDRED);
    rawPrice = divScaled(costWithContingencyPerUnit, marginDenom);
  }

  const sellingPricePerUnit = quantizeDisplayScaled(
    quantizeToRoundingStep(rawPrice, roundingStepScaled),
  );
  const effectiveMarginPct =
    sellingPricePerUnit > ZERO
      ? quantizeDisplayScaled(
          mulScaled(
            divScaled(sellingPricePerUnit - costWithContingencyPerUnit, sellingPricePerUnit),
            ONE_HUNDRED,
          ),
        )
      : ZERO;
  const totalBatchSellingValue = quantizeDisplayScaled(
    mulScaled(sellingPricePerUnit, quantityScaled),
  );

  const toolingChargeLines: ComputedToolingChargeLine[] = sortedCharges.map((ch) => {
    const res = chargeResults.get(ch.id) ?? { unitAmount: ZERO, oneTimeAmount: ZERO };
    return {
      id: ch.id,
      amortizedOrUnitAmount: formatScaled(res.unitAmount, INTERNAL_SCALE, 4),
      oneTimeAmount: formatScaled(res.oneTimeAmount, INTERNAL_SCALE, 4),
    };
  });

  return {
    processLines,
    toolingChargeLines,
    grossMaterialCostPerUnit: materials.grossMaterialTotal,
    scrapRecoveryPerUnit: materials.scrapRecoveryTotal,
    netMaterialCostPerUnit: materials.netMaterialTotal,
    processCostPerUnit: processTotal,
    setupCostPerUnit: setupTotal,
    subcontractCostPerUnit: subcontractTotal,
    directLabourCostPerUnit: directLabourTotal,
    amortizedToolingPerUnit: finalAmortizedTooling,
    oneTimeToolingTotal,
    oneTimeChargesTotal,
    conversionCostPerUnit,
    overheadCostPerUnit,
    totalMfgCostPerUnit,
    contingencyPerUnit,
    costWithContingencyPerUnit,
    sellingPricePerUnit,
    effectiveMarginPct,
    totalBatchSellingValue,
  };
}

/**
 * Canonical SHA-256 fingerprint over formula version, engine version, engineering binding,
 * pricing parameters, material/process/charge lines, and quantity tiers.
 * Used both as calculation audit proof and input-freshness verification before submission/approval.
 */
export function computeCostingInputHash(input: CostingCalculationInput): string {
  const canonicalPayload = {
    formulaVersion: COSTING_FORMULA_VERSION,
    engineVersion: COSTING_ENGINE_VERSION,
    dfmReviewId: input.dfmReviewId,
    drawingRevisionId: input.drawingRevisionId,
    currencyCode: input.currencyCode,
    exchangeRateToInr: input.exchangeRateToInr,
    baseQuantity: input.baseQuantity,
    unitOfMeasure: input.unitOfMeasure,
    pricingMethod: input.pricingMethod,
    targetMarginOrMarkupPct: input.targetMarginOrMarkupPct,
    contingencyPct: input.contingencyPct,
    roundingStep: input.roundingStep,
    roundingMode: input.roundingMode,
    materialItems: [...input.materialItems]
      .sort((a, b) => a.lineOrder - b.lineOrder)
      .map((m) => ({
        lineOrder: m.lineOrder,
        materialName: m.materialName,
        materialGrade: m.materialGrade,
        materialSpec: m.materialSpec,
        materialForm: m.materialForm,
        inputBasis: m.inputBasis,
        netWeightKg: m.netWeightKg,
        grossInputWeightKg: m.grossInputWeightKg,
        scrapAllowancePct: m.scrapAllowancePct,
        recoverableScrapWeightKg: m.recoverableScrapWeightKg,
        materialRatePerKg: m.materialRatePerKg,
        scrapRecoveryRatePerKg: m.scrapRecoveryRatePerKg,
        scrapRecoveryPct: m.scrapRecoveryPct,
      })),
    processOperations: [...input.processOperations]
      .sort((a, b) => a.operationNumber - b.operationNumber)
      .map((op) => ({
        operationNumber: op.operationNumber,
        operationName: op.operationName,
        processCategory: op.processCategory,
        machineClass: op.machineClass,
        isSubcontracted: op.isSubcontracted,
        subcontractUnitRate: op.subcontractUnitRate,
        cycleTimeSec: op.cycleTimeSec,
        cavitiesPerCycle: op.cavitiesPerCycle,
        machineRatePerHr: op.machineRatePerHr,
        setupTimeMins: op.setupTimeMins,
        setupLabourRatePerHr: op.setupLabourRatePerHr,
        batchCapacity: op.batchCapacity,
        yieldLossPct: op.yieldLossPct,
        labourBasis: op.labourBasis,
        operatorCount: op.operatorCount,
        directLabourHoursPerUnit: op.directLabourHoursPerUnit,
        labourRatePerHr: op.labourRatePerHr,
      })),
    toolingAndCharges: [...input.toolingAndCharges]
      .sort((a, b) => a.lineOrder - b.lineOrder)
      .map((ch) => ({
        lineOrder: ch.lineOrder,
        chargeDomain: ch.chargeDomain,
        description: ch.description,
        allocationType: ch.allocationType,
        amount: ch.amount,
        percentageValue: ch.percentageValue,
        amortizationQuantity: ch.amortizationQuantity,
        expectedToolLifeQty: ch.expectedToolLifeQty,
        batchSize: ch.batchSize,
      })),
    quantityBreaks: [...input.quantityBreaks]
      .sort((a, b) => a.tierOrder - b.tierOrder)
      .map((tb) => ({
        tierOrder: tb.tierOrder,
        minQty: tb.minQty,
        maxQty: tb.maxQty,
        referenceQty: tb.referenceQty,
        isPrimaryRfqTier: tb.isPrimaryRfqTier,
        pricingMethodOverride: tb.pricingMethodOverride,
        targetMarginOrMarkupPctOverride: tb.targetMarginOrMarkupPctOverride,
      })),
  };

  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonicalPayload))
    .digest('hex');
}

/**
 * Validates interval ordering and disjointness across quantity break tiers.
 */
export function validateQuantityBreakIntervals(
  tiers: Array<{
    id?: string;
    tierOrder: number;
    minQty: string;
    maxQty: string | null;
    referenceQty: string;
    isPrimaryRfqTier: boolean;
  }>,
): void {
  const sorted = [...tiers].sort((a, b) => a.tierOrder - b.tierOrder);
  let primaryCount = 0;

  for (const tier of sorted) {
    if (tier.isPrimaryRfqTier) {
      primaryCount += 1;
    }
    const min = parseDecimalScaled(tier.minQty, INTERNAL_SCALE, 'minQty');
    const ref = parseDecimalScaled(tier.referenceQty, INTERNAL_SCALE, 'referenceQty');
    const max =
      tier.maxQty !== null ? parseDecimalScaled(tier.maxQty, INTERNAL_SCALE, 'maxQty') : null;

    if (min <= ZERO) {
      throw ApiError.conflict(`Quantity tier ${tier.tierOrder} minQty must be > 0`);
    }
    if (max !== null && max < min) {
      throw ApiError.conflict(`Quantity tier ${tier.tierOrder} maxQty cannot be < minQty`);
    }
    if (ref < min || (max !== null && ref > max)) {
      throw ApiError.conflict(
        `Quantity tier ${tier.tierOrder} referenceQty must fall inside [minQty, maxQty]`,
      );
    }
  }

  if (primaryCount > 1) {
    throw ApiError.conflict('At most one quantity break tier may be marked as primary RFQ tier');
  }

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]!;
    const aMin = parseDecimalScaled(a.minQty, INTERNAL_SCALE, 'minQty');
    const aMax = a.maxQty !== null ? parseDecimalScaled(a.maxQty, INTERNAL_SCALE, 'maxQty') : null;

    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j]!;
      const bMin = parseDecimalScaled(b.minQty, INTERNAL_SCALE, 'minQty');
      const bMax = b.maxQty !== null ? parseDecimalScaled(b.maxQty, INTERNAL_SCALE, 'maxQty') : null;

      const bStartsBeforeOrAtAEnds = aMax === null || bMin <= aMax;
      const aStartsBeforeOrAtBEnds = bMax === null || aMin <= bMax;
      if (bStartsBeforeOrAtAEnds && aStartsBeforeOrAtBEnds) {
        throw ApiError.conflict(
          `Quantity break tiers ${a.tierOrder} and ${b.tierOrder} overlap`,
        );
      }
    }
  }
}

/**
 * Pure, deterministic manufacturing costing calculation engine.
 */
export function calculateCostingSheet(input: CostingCalculationInput): CostingCalculationResult {
  if (input.materialItems.length === 0 && input.processOperations.length === 0) {
    throw ApiError.conflict(
      'At least one material item or process operation is required before calculating a costing sheet',
    );
  }

  validateQuantityBreakIntervals(input.quantityBreaks);

  const baseQtyScaled = parseDecimalScaled(input.baseQuantity, INTERNAL_SCALE, 'baseQuantity');
  const contingencyScaled = parseDecimalScaled(
    input.contingencyPct,
    INTERNAL_SCALE,
    'contingencyPct',
  );
  const targetPctScaled = parseDecimalScaled(
    input.targetMarginOrMarkupPct,
    INTERNAL_SCALE,
    'targetMarginOrMarkupPct',
  );
  const roundingStepScaled = parseDecimalScaled(input.roundingStep, INTERNAL_SCALE, 'roundingStep');

  if (roundingStepScaled <= ZERO) {
    throw ApiError.conflict('roundingStep must be > 0');
  }
  if (contingencyScaled < ZERO || contingencyScaled > ONE_HUNDRED) {
    throw ApiError.conflict('contingencyPct must be between 0 and 100');
  }
  if (targetPctScaled < ZERO) {
    throw ApiError.conflict('targetMarginOrMarkupPct cannot be negative');
  }

  const materials = computeMaterialStage(input.materialItems);
  const baseEval = evaluateQuantitySlice({
    quantityScaled: baseQtyScaled,
    materials,
    processOperations: input.processOperations,
    toolingAndCharges: input.toolingAndCharges,
    contingencyPctScaled: contingencyScaled,
    pricingMethod: input.pricingMethod,
    targetPctScaled,
    roundingStepScaled,
  });

  const sortedTiers = [...input.quantityBreaks].sort((a, b) => a.tierOrder - b.tierOrder);
  const quantityBreakLines: ComputedQuantityBreakLine[] = sortedTiers.map((tier) => {
    const refQtyScaled = parseDecimalScaled(tier.referenceQty, INTERNAL_SCALE, 'referenceQty');
    const tierPricingMethod = tier.pricingMethodOverride ?? input.pricingMethod;
    const tierTargetPct =
      tier.targetMarginOrMarkupPctOverride !== null
        ? parseDecimalScaled(
            tier.targetMarginOrMarkupPctOverride,
            INTERNAL_SCALE,
            'targetMarginOrMarkupPctOverride',
          )
        : targetPctScaled;

    const tierEval = evaluateQuantitySlice({
      quantityScaled: refQtyScaled,
      materials,
      processOperations: input.processOperations,
      toolingAndCharges: input.toolingAndCharges,
      contingencyPctScaled: contingencyScaled,
      pricingMethod: tierPricingMethod,
      targetPctScaled: tierTargetPct,
      roundingStepScaled,
    });

    return {
      id: tier.id,
      netMaterialCostPerUnit: formatScaled(tierEval.netMaterialCostPerUnit, INTERNAL_SCALE, 4),
      conversionCostPerUnit: formatScaled(tierEval.conversionCostPerUnit, INTERNAL_SCALE, 4),
      setupCostPerUnit: formatScaled(tierEval.setupCostPerUnit, INTERNAL_SCALE, 4),
      overheadCostPerUnit: formatScaled(tierEval.overheadCostPerUnit, INTERNAL_SCALE, 4),
      totalMfgCostPerUnit: formatScaled(tierEval.totalMfgCostPerUnit, INTERNAL_SCALE, 4),
      costWithContingencyPerUnit: formatScaled(
        tierEval.costWithContingencyPerUnit,
        INTERNAL_SCALE,
        4,
      ),
      sellingPricePerUnit: formatScaled(tierEval.sellingPricePerUnit, INTERNAL_SCALE, 4),
      effectiveMarginPct: formatScaled(tierEval.effectiveMarginPct, INTERNAL_SCALE, 4),
      totalTierReferenceValue: formatScaled(tierEval.totalBatchSellingValue, INTERNAL_SCALE, 4),
    };
  });

  return {
    formulaVersion: COSTING_FORMULA_VERSION,
    engineVersion: COSTING_ENGINE_VERSION,
    calculationHash: computeCostingInputHash(input),
    materialLines: materials.lines,
    processLines: baseEval.processLines,
    toolingChargeLines: baseEval.toolingChargeLines,
    quantityBreakLines,
    header: {
      grossMaterialCostPerUnit: formatScaled(baseEval.grossMaterialCostPerUnit, INTERNAL_SCALE, 4),
      scrapRecoveryPerUnit: formatScaled(baseEval.scrapRecoveryPerUnit, INTERNAL_SCALE, 4),
      netMaterialCostPerUnit: formatScaled(baseEval.netMaterialCostPerUnit, INTERNAL_SCALE, 4),
      processCostPerUnit: formatScaled(baseEval.processCostPerUnit, INTERNAL_SCALE, 4),
      setupCostPerUnit: formatScaled(baseEval.setupCostPerUnit, INTERNAL_SCALE, 4),
      subcontractCostPerUnit: formatScaled(baseEval.subcontractCostPerUnit, INTERNAL_SCALE, 4),
      directLabourCostPerUnit: formatScaled(baseEval.directLabourCostPerUnit, INTERNAL_SCALE, 4),
      amortizedToolingPerUnit: formatScaled(baseEval.amortizedToolingPerUnit, INTERNAL_SCALE, 4),
      oneTimeToolingTotal: formatScaled(baseEval.oneTimeToolingTotal, INTERNAL_SCALE, 4),
      oneTimeChargesTotal: formatScaled(baseEval.oneTimeChargesTotal, INTERNAL_SCALE, 4),
      conversionCostPerUnit: formatScaled(baseEval.conversionCostPerUnit, INTERNAL_SCALE, 4),
      overheadCostPerUnit: formatScaled(baseEval.overheadCostPerUnit, INTERNAL_SCALE, 4),
      totalMfgCostPerUnit: formatScaled(baseEval.totalMfgCostPerUnit, INTERNAL_SCALE, 4),
      contingencyPerUnit: formatScaled(baseEval.contingencyPerUnit, INTERNAL_SCALE, 4),
      costWithContingencyPerUnit: formatScaled(baseEval.costWithContingencyPerUnit, INTERNAL_SCALE, 4),
      recommendedSellingPricePerUnit: formatScaled(baseEval.sellingPricePerUnit, INTERNAL_SCALE, 4),
      effectiveMarginPct: formatScaled(baseEval.effectiveMarginPct, INTERNAL_SCALE, 4),
      totalBatchSellingValue: formatScaled(baseEval.totalBatchSellingValue, INTERNAL_SCALE, 4),
    },
  };
}
