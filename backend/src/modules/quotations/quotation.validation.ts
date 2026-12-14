import { z } from 'zod';
import { ApiError } from '../../utils/ApiError.js';
import { parseStrictFixedDecimal } from '../rfqs/rfq.validation.js';
import { GSTIN_REGEX } from '../vendors/vendors.constants.js';
import type {
  QuotationCalculationInput,
  QuotationChargeTaxClassification,
  QuotationDiscountType,
  QuotationGstSupplyType,
  QuotationLineCalculationInput,
  QuotationTaxRegime,
  QuotationTaxTreatment,
} from './quotation.types.js';

export interface ValidationIssueDetail {
  path: string;
  message: string;
}

const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;
const HSN_SAC_PATTERN = /^(?:\d{4}|\d{6}|\d{8})$/;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

/**
 * Official Indian GST State / Territory code mapping.
 * Used for deterministic upstream GSTIN vs. state consistency checks.
 */
export const INDIAN_GST_STATE_CODES: Readonly<Record<string, string>> = {
  '01': 'jammu and kashmir',
  '02': 'himachal pradesh',
  '03': 'punjab',
  '04': 'chandigarh',
  '05': 'uttarakhand',
  '06': 'haryana',
  '07': 'delhi',
  '08': 'rajasthan',
  '09': 'uttar pradesh',
  '10': 'bihar',
  '11': 'sikkim',
  '12': 'arunachal pradesh',
  '13': 'nagaland',
  '14': 'manipur',
  '15': 'mizoram',
  '16': 'tripura',
  '17': 'meghalaya',
  '18': 'assam',
  '19': 'west bengal',
  '20': 'jharkhand',
  '21': 'odisha',
  '22': 'chhattisgarh',
  '23': 'madhya pradesh',
  '24': 'gujarat',
  '25': 'daman and diu',
  '26': 'dadra and nagar haveli and daman and diu',
  '27': 'maharashtra',
  '28': 'andhra pradesh',
  '29': 'karnataka',
  '30': 'goa',
  '31': 'lakshadweep',
  '32': 'kerala',
  '33': 'tamil nadu',
  '34': 'puducherry',
  '35': 'andaman and nicobar islands',
  '36': 'telangana',
  '37': 'andhra pradesh',
  '38': 'ladakh',
  '97': 'other territory',
};

const STATE_NAME_ALIASES: Readonly<Record<string, string>> = {
  'nct of delhi': 'delhi',
  'new delhi': 'delhi',
  orissa: 'odisha',
  pondicherry: 'puducherry',
  uttaranchal: 'uttarakhand',
  'jammu & kashmir': 'jammu and kashmir',
  'andaman & nicobar': 'andaman and nicobar islands',
  'andaman and nicobar': 'andaman and nicobar islands',
  'dadra and nagar haveli': 'dadra and nagar haveli and daman and diu',
  'dadra & nagar haveli': 'dadra and nagar haveli and daman and diu',
  'daman & diu': 'daman and diu',
};

export const quotationTaxRegimeSchema = z.enum(['GST', 'VAT', 'NONE']);
export const quotationGstSupplyTypeSchema = z.enum([
  'INTRA_STATE',
  'INTER_STATE',
  'EXPORT_ZERO_RATED',
  'EXEMPT',
]);
export const quotationDiscountTypeSchema = z.enum(['NONE', 'PERCENTAGE', 'FIXED_AMOUNT']);
export const quotationTaxTreatmentSchema = z.enum(['TAXABLE', 'EXEMPT', 'EXPORT_ZERO_RATED']);

export function normalizeStateName(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value.trim().toLowerCase().replace(/\s+/g, ' ');
  if (cleaned.length === 0) return null;
  return STATE_NAME_ALIASES[cleaned] ?? cleaned;
}

export function normalizeCountryName(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value.trim().toLowerCase().replace(/\s+/g, ' ');
  return cleaned.length > 0 ? cleaned : null;
}

export function isIndiaCountry(value: string | null | undefined): boolean {
  const norm = normalizeCountryName(value);
  return norm === 'india' || norm === 'in' || norm === 'ind' || norm === 'republic of india';
}

export function parseAndValidateGstin(
  rawGstin: string | null | undefined,
  fieldPath: string,
  issues: ValidationIssueDetail[],
): { gstin: string | null; stateCode: string | null; stateName: string | null } {
  if (rawGstin === undefined || rawGstin === null) {
    return { gstin: null, stateCode: null, stateName: null };
  }
  const trimmed = rawGstin.trim().toUpperCase();
  if (trimmed.length === 0) {
    return { gstin: null, stateCode: null, stateName: null };
  }
  if (!GSTIN_REGEX.test(trimmed)) {
    issues.push({
      path: fieldPath,
      message: `Invalid 15-character GSTIN format: ${rawGstin}`,
    });
    return { gstin: trimmed, stateCode: null, stateName: null };
  }
  const stateCode = trimmed.slice(0, 2);
  const mappedState = INDIAN_GST_STATE_CODES[stateCode] ?? null;
  if (!mappedState) {
    issues.push({
      path: fieldPath,
      message: `Invalid Indian GSTIN state code "${stateCode}" in GSTIN ${trimmed}`,
    });
    return { gstin: trimmed, stateCode: null, stateName: null };
  }
  return { gstin: trimmed, stateCode, stateName: mappedState };
}

function resolveIndianStateCodeByName(stateName: string | null): string[] {
  if (!stateName) return [];
  const matches: string[] = [];
  for (const [code, name] of Object.entries(INDIAN_GST_STATE_CODES)) {
    if (name === stateName) {
      matches.push(code);
    }
  }
  return matches;
}

function validateStrictDecimalField(
  raw: unknown,
  opts: {
    path: string;
    fieldName: string;
    precision: number;
    scale: number;
    allowZero: boolean;
    maxStr?: string;
  },
  issues: ValidationIssueDetail[],
): string | null {
  const parsed = parseStrictFixedDecimal(raw, {
    fieldName: opts.fieldName,
    precision: opts.precision,
    scale: opts.scale,
    allowZero: opts.allowZero,
  });
  if (!parsed.ok) {
    issues.push({ path: opts.path, message: parsed.message });
    return null;
  }
  if (opts.maxStr !== undefined) {
    const valScaled = BigInt(parsed.value.replace('.', ''));
    const maxParsed = parseStrictFixedDecimal(opts.maxStr, {
      fieldName: opts.fieldName,
      precision: opts.precision + 1,
      scale: opts.scale,
      allowZero: true,
    });
    if (maxParsed.ok) {
      const maxScaled = BigInt(maxParsed.value.replace('.', ''));
      if (valScaled > maxScaled) {
        issues.push({
          path: opts.path,
          message: `${opts.fieldName} must not exceed ${opts.maxStr}`,
        });
        return null;
      }
    }
  }
  return parsed.value;
}

function validateHsnSac(
  rawCode: string | null | undefined,
  required: boolean,
  path: string,
  issues: ValidationIssueDetail[],
): string | null {
  const trimmed = rawCode?.trim() ?? '';
  if (trimmed.length === 0) {
    if (required) {
      issues.push({
        path,
        message: 'HSN/SAC code (4, 6, or 8 digits) is required for taxable GST items and charges',
      });
    }
    return null;
  }
  if (!HSN_SAC_PATTERN.test(trimmed)) {
    issues.push({
      path,
      message: `Invalid HSN/SAC code "${rawCode}": expected 4, 6, or 8 numeric digits`,
    });
    return null;
  }
  return trimmed;
}

function validateChargeClassification(params: {
  chargeAmountStr: string | null;
  rawTax: QuotationChargeTaxClassification | null | undefined;
  chargeLabel: string;
  chargePath: string;
  taxRegime: QuotationTaxRegime;
  gstSupplyType: QuotationGstSupplyType | null;
  issues: ValidationIssueDetail[];
}): QuotationChargeTaxClassification | null {
  const { chargeAmountStr, rawTax, chargeLabel, chargePath, taxRegime, gstSupplyType, issues } =
    params;

  const isPositiveCharge =
    chargeAmountStr !== null && BigInt(chargeAmountStr.replace('.', '')) > 0n;

  if (!rawTax) {
    if (isPositiveCharge) {
      issues.push({
        path: `${chargePath}Tax`,
        message: `${chargeLabel} > 0 requires an explicit tax classification (HSN/SAC, GST rate, and tax treatment) and must not silently inherit the product rate`,
      });
    }
    return null;
  }

  const treatmentParse = quotationTaxTreatmentSchema.safeParse(rawTax.taxTreatment);
  if (!treatmentParse.success) {
    issues.push({
      path: `${chargePath}Tax.taxTreatment`,
      message: `${chargeLabel} taxTreatment must be TAXABLE, EXEMPT, or EXPORT_ZERO_RATED`,
    });
    return null;
  }
  const taxTreatment: QuotationTaxTreatment = treatmentParse.data;

  const rateStr = validateStrictDecimalField(
    rawTax.gstRatePct,
    {
      path: `${chargePath}Tax.gstRatePct`,
      fieldName: `${chargeLabel} gstRatePct`,
      precision: 7,
      scale: 4,
      allowZero: true,
      maxStr: '100.0000',
    },
    issues,
  );

  validateRateCompatibility({
    taxRegime,
    gstSupplyType,
    taxTreatment,
    gstRatePct: rateStr,
    ratePath: `${chargePath}Tax.gstRatePct`,
    issues,
  });

  const requiresHsn = taxRegime === 'GST' && taxTreatment === 'TAXABLE' && isPositiveCharge;
  const hsnSacCode = validateHsnSac(
    rawTax.hsnSacCode,
    requiresHsn,
    `${chargePath}Tax.hsnSacCode`,
    issues,
  );

  return {
    taxTreatment,
    hsnSacCode,
    gstRatePct: rateStr ?? '0.0000',
    discountEligible: rawTax.discountEligible === true,
  };
}

function validateRateCompatibility(params: {
  taxRegime: QuotationTaxRegime;
  gstSupplyType: QuotationGstSupplyType | null;
  taxTreatment: QuotationTaxTreatment;
  gstRatePct: string | null;
  ratePath: string;
  issues: ValidationIssueDetail[];
}): void {
  const { taxRegime, gstSupplyType, taxTreatment, gstRatePct, ratePath, issues } = params;
  if (gstRatePct === null) return;
  const rateScaled = BigInt(gstRatePct.replace('.', ''));

  if (taxRegime === 'NONE') {
    if (rateScaled !== 0n) {
      issues.push({
        path: ratePath,
        message: 'GST rate must be 0.0000 when taxRegime is NONE',
      });
    }
    return;
  }

  if (taxTreatment === 'EXEMPT' || taxTreatment === 'EXPORT_ZERO_RATED') {
    if (rateScaled !== 0n) {
      issues.push({
        path: ratePath,
        message: `Tax rate must be 0.0000 when component taxTreatment is ${taxTreatment}`,
      });
    }
    return;
  }

  if (
    taxRegime === 'GST' &&
    (gstSupplyType === 'EXEMPT' || gstSupplyType === 'EXPORT_ZERO_RATED') &&
    rateScaled !== 0n
  ) {
    issues.push({
      path: ratePath,
      message: `GST rate must be 0.0000 when gstSupplyType is ${gstSupplyType}`,
    });
  }
}

/**
 * Validates and normalizes a complete quotation calculation input prior to deterministic BigInt
 * arithmetic. Throws `ApiError.badRequest` with structured `issues` on any invalid domain input.
 */
export function validateQuotationCalculationInput(
  raw: QuotationCalculationInput,
): QuotationCalculationInput {
  const issues: ValidationIssueDetail[] = [];

  if (!raw || typeof raw !== 'object') {
    throw ApiError.badRequest('Quotation calculation input must be an object');
  }

  if (!z.string().uuid().safeParse(raw.organizationId).success) {
    issues.push({ path: 'organizationId', message: 'organizationId must be a valid UUID' });
  }
  if (!z.string().uuid().safeParse(raw.customerId).success) {
    issues.push({ path: 'customerId', message: 'customerId must be a valid UUID' });
  }
  if (typeof raw.customerNameSnapshot !== 'string' || raw.customerNameSnapshot.trim().length === 0) {
    issues.push({
      path: 'customerNameSnapshot',
      message: 'customerNameSnapshot is required for quotation calculation',
    });
  }
  if (
    typeof raw.issuerLegalNameSnapshot !== 'string' ||
    raw.issuerLegalNameSnapshot.trim().length === 0
  ) {
    issues.push({
      path: 'issuerLegalNameSnapshot',
      message: 'issuerLegalNameSnapshot is required for quotation calculation',
    });
  }

  // Currency and FX validation
  const currencyCode =
    typeof raw.currencyCode === 'string' ? raw.currencyCode.trim().toUpperCase() : '';
  if (!CURRENCY_CODE_PATTERN.test(currencyCode)) {
    issues.push({
      path: 'currencyCode',
      message: 'currencyCode must be a 3-letter ISO-4217 code (e.g. INR, USD)',
    });
  }

  const configuredCurrencies = raw.supportedCurrencies
    ? raw.supportedCurrencies.map((c) => c.trim().toUpperCase())
    : ['INR'];
  if (configuredCurrencies.length === 0) {
    issues.push({
      path: 'supportedCurrencies',
      message: 'At least one supported currency must be configured',
    });
  } else {
    for (const c of configuredCurrencies) {
      if (!CURRENCY_CODE_PATTERN.test(c)) {
        issues.push({
          path: 'supportedCurrencies',
          message: `Configured supported currency "${c}" is not a valid 3-letter ISO code`,
        });
      }
    }
    if (CURRENCY_CODE_PATTERN.test(currencyCode) && !configuredCurrencies.includes(currencyCode)) {
      issues.push({
        path: 'currencyCode',
        message: `Currency "${currencyCode}" is not in organization supported currencies [${configuredCurrencies.join(', ')}]`,
      });
    }
  }

  const exchangeRateStr = validateStrictDecimalField(
    raw.exchangeRateToInr,
    {
      path: 'exchangeRateToInr',
      fieldName: 'exchangeRateToInr',
      precision: 14,
      scale: 6,
      allowZero: false,
    },
    issues,
  );
  if (currencyCode === 'INR' && exchangeRateStr !== null && exchangeRateStr !== '1.000000') {
    issues.push({
      path: 'exchangeRateToInr',
      message: 'exchangeRateToInr must equal 1.000000 when currencyCode is INR',
    });
  }

  // Rounding configuration
  const roundingStepStr = validateStrictDecimalField(
    raw.roundingStep,
    {
      path: 'roundingStep',
      fieldName: 'roundingStep',
      precision: 10,
      scale: 4,
      allowZero: false,
    },
    issues,
  );

  // Header discount validation
  const discountTypeParse = quotationDiscountTypeSchema.safeParse(raw.headerDiscountType);
  if (!discountTypeParse.success) {
    issues.push({
      path: 'headerDiscountType',
      message: 'headerDiscountType must be NONE, PERCENTAGE, or FIXED_AMOUNT',
    });
  }
  const headerDiscountType: QuotationDiscountType = discountTypeParse.success
    ? discountTypeParse.data
    : 'NONE';

  const headerDiscountValueStr = validateStrictDecimalField(
    raw.headerDiscountValue,
    {
      path: 'headerDiscountValue',
      fieldName: 'headerDiscountValue',
      precision: 16,
      scale: 4,
      allowZero: true,
      maxStr: headerDiscountType === 'PERCENTAGE' ? '100.0000' : undefined,
    },
    issues,
  );
  if (
    headerDiscountType === 'NONE' &&
    headerDiscountValueStr !== null &&
    BigInt(headerDiscountValueStr.replace('.', '')) !== 0n
  ) {
    issues.push({
      path: 'headerDiscountValue',
      message: 'headerDiscountValue must be 0.0000 when headerDiscountType is NONE',
    });
  }

  // Tax regime, GSTIN, and state classification validation
  const taxRegimeParse = quotationTaxRegimeSchema.safeParse(raw.taxRegime);
  if (!taxRegimeParse.success) {
    issues.push({
      path: 'taxRegime',
      message: 'taxRegime must be GST, VAT, or NONE',
    });
  }
  const taxRegime: QuotationTaxRegime = taxRegimeParse.success ? taxRegimeParse.data : 'NONE';

  if (taxRegime === 'VAT') {
    issues.push({
      path: 'taxRegime',
      message:
        'VAT tax regime is not supported because organization tax settings and quotation header totals do not yet configure jurisdiction VAT rates or tax buckets',
    });
  }

  let gstSupplyType: QuotationGstSupplyType | null = null;
  if (taxRegime === 'GST') {
    const supplyParse = quotationGstSupplyTypeSchema.safeParse(raw.gstSupplyType);
    if (!supplyParse.success) {
      issues.push({
        path: 'gstSupplyType',
        message:
          'gstSupplyType (INTRA_STATE, INTER_STATE, EXPORT_ZERO_RATED, or EXEMPT) is required when taxRegime is GST',
      });
    } else {
      gstSupplyType = supplyParse.data;
    }
  } else if (raw.gstSupplyType !== null && raw.gstSupplyType !== undefined) {
    issues.push({
      path: 'gstSupplyType',
      message: `gstSupplyType must be null when taxRegime is ${taxRegime}`,
    });
  }

  const parsedIssuerGstin = parseAndValidateGstin(
    raw.issuerGstinSnapshot,
    'issuerGstinSnapshot',
    issues,
  );
  const parsedCustomerGstin = parseAndValidateGstin(
    raw.customerGstinSnapshot,
    'customerGstinSnapshot',
    issues,
  );

  const normIssuerState = normalizeStateName(raw.issuerStateSnapshot);
  const normCustomerState = normalizeStateName(raw.customerStateSnapshot);
  const normPlaceOfSupply = normalizeStateName(raw.placeOfSupplyState);
  const overrideReason =
    typeof raw.supplyTypeOverrideReason === 'string' && raw.supplyTypeOverrideReason.trim().length > 0
      ? raw.supplyTypeOverrideReason.trim()
      : null;

  // Cross-validate GSTIN prefix state against declared state names
  if (parsedIssuerGstin.stateName && normIssuerState) {
    const matchedCodes = resolveIndianStateCodeByName(normIssuerState);
    if (matchedCodes.length > 0 && !matchedCodes.includes(parsedIssuerGstin.stateCode!)) {
      issues.push({
        path: 'issuerStateSnapshot',
        message: `Issuer GSTIN state code (${parsedIssuerGstin.stateCode} = ${parsedIssuerGstin.stateName}) contradicts issuerStateSnapshot ("${raw.issuerStateSnapshot}")`,
      });
    }
  }

  if (parsedCustomerGstin.stateName && normCustomerState) {
    const matchedCodes = resolveIndianStateCodeByName(normCustomerState);
    if (matchedCodes.length > 0 && !matchedCodes.includes(parsedCustomerGstin.stateCode!)) {
      issues.push({
        path: 'customerStateSnapshot',
        message: `Customer GSTIN state code (${parsedCustomerGstin.stateCode} = ${parsedCustomerGstin.stateName}) contradicts customerStateSnapshot ("${raw.customerStateSnapshot}")`,
      });
    }
  }

  // Precedence for effective GST state resolution:
  // 1. Explicit validated commercial override (when permitted)
  // 2. Validated GSTIN state code
  // 3. Normalized issuer / place-of-supply / customer state
  // 4. Reject ambiguous or contradictory state data
  const effectiveIssuerState = parsedIssuerGstin.stateName ?? normIssuerState;
  const effectiveSupplyState = normPlaceOfSupply ?? parsedCustomerGstin.stateName ?? normCustomerState;

  if (taxRegime === 'GST' && gstSupplyType) {
    if (raw.issuerCountrySnapshot && !isIndiaCountry(raw.issuerCountrySnapshot)) {
      issues.push({
        path: 'issuerCountrySnapshot',
        message: 'GST supply requires an Indian issuer country snapshot',
      });
    }

    if (gstSupplyType === 'INTRA_STATE' || gstSupplyType === 'INTER_STATE') {
      if (raw.customerCountrySnapshot && !isIndiaCountry(raw.customerCountrySnapshot)) {
        issues.push({
          path: 'customerCountrySnapshot',
          message: `Domestic GST supply (${gstSupplyType}) contradicts non-India customer country "${raw.customerCountrySnapshot}"`,
        });
      }
      if (!effectiveIssuerState) {
        issues.push({
          path: 'issuerStateSnapshot',
          message: `Issuer state or valid issuer GSTIN is required for ${gstSupplyType} classification`,
        });
      }
      if (!effectiveSupplyState) {
        issues.push({
          path: 'placeOfSupplyState',
          message: `placeOfSupplyState (or customer state/GSTIN) is required for ${gstSupplyType} classification`,
        });
      }

      if (effectiveIssuerState && effectiveSupplyState) {
        const sameState = effectiveIssuerState === effectiveSupplyState;
        if (gstSupplyType === 'INTRA_STATE' && !sameState) {
          issues.push({
            path: 'gstSupplyType',
            message: `INTRA_STATE GST contradicts different issuer state ("${effectiveIssuerState}") and place of supply ("${effectiveSupplyState}")`,
          });
        } else if (gstSupplyType === 'INTER_STATE' && sameState && !overrideReason) {
          issues.push({
            path: 'gstSupplyType',
            message: `INTER_STATE GST contradicts identical issuer and place-of-supply state ("${effectiveIssuerState}") without an explicit supplyTypeOverrideReason`,
          });
        }
      }
    } else if (gstSupplyType === 'EXPORT_ZERO_RATED') {
      if (
        raw.customerCountrySnapshot &&
        isIndiaCountry(raw.customerCountrySnapshot) &&
        !overrideReason
      ) {
        issues.push({
          path: 'customerCountrySnapshot',
          message:
            'EXPORT_ZERO_RATED with customerCountrySnapshot "India" requires an explicit commercial override reason (e.g. SEZ supply)',
        });
      }
    }
  }

  // Lines validation
  if (!Array.isArray(raw.lines) || raw.lines.length === 0) {
    issues.push({
      path: 'lines',
      message: 'At least one quotation line is required for calculation',
    });
  }

  const seenLineNumbers = new Set<number>();
  const seenRfqItemIds = new Set<string>();
  const normalizedLines: QuotationLineCalculationInput[] = [];

  if (Array.isArray(raw.lines)) {
    raw.lines.forEach((line, idx) => {
      const prefix = `lines[${idx}]`;

      if (!Number.isInteger(line.lineNumber) || line.lineNumber < 1) {
        issues.push({ path: `${prefix}.lineNumber`, message: 'lineNumber must be an integer >= 1' });
      } else if (seenLineNumbers.has(line.lineNumber)) {
        issues.push({
          path: `${prefix}.lineNumber`,
          message: `Duplicate quotation lineNumber: ${line.lineNumber}`,
        });
      } else {
        seenLineNumbers.add(line.lineNumber);
      }

      if (!z.string().uuid().safeParse(line.rfqId).success) {
        issues.push({ path: `${prefix}.rfqId`, message: 'rfqId must be a valid UUID' });
      }

      if (!z.string().uuid().safeParse(line.rfqItemId).success) {
        issues.push({ path: `${prefix}.rfqItemId`, message: 'rfqItemId must be a valid UUID' });
      } else if (seenRfqItemIds.has(line.rfqItemId)) {
        issues.push({
          path: `${prefix}.rfqItemId`,
          message: `Duplicate rfqItemId in quotation lines: ${line.rfqItemId}`,
        });
      } else {
        seenRfqItemIds.add(line.rfqItemId);
      }

      if (!z.string().uuid().safeParse(line.costingSheetId).success) {
        issues.push({
          path: `${prefix}.costingSheetId`,
          message: 'costingSheetId must be a valid UUID',
        });
      }
      if (
        line.costingQuantityBreakId !== null &&
        !z.string().uuid().safeParse(line.costingQuantityBreakId).success
      ) {
        issues.push({
          path: `${prefix}.costingQuantityBreakId`,
          message: 'costingQuantityBreakId must be null or a valid UUID',
        });
      }

      // Costing snapshot provenance & customer/currency checks
      const snap = line.costingSnapshot;
      if (!snap || typeof snap !== 'object') {
        issues.push({
          path: `${prefix}.costingSnapshot`,
          message: 'Authoritative Costing snapshot provenance is required on every quotation line',
        });
      } else {
        if (snap.isEngineeringValid !== true) {
          issues.push({
            path: `${prefix}.costingSnapshot.isEngineeringValid`,
            message: 'Costing snapshot is not engineering-valid',
          });
        }
        if (snap.rfqItemId !== line.rfqItemId) {
          issues.push({
            path: `${prefix}.costingSnapshot.rfqItemId`,
            message: 'Costing snapshot rfqItemId contradicts quotation line rfqItemId',
          });
        }
        if (snap.rfqId !== line.rfqId) {
          issues.push({
            path: `${prefix}.costingSnapshot.rfqId`,
            message: 'Costing snapshot rfqId contradicts quotation line rfqId',
          });
        }
        if (snap.costingSheetId !== line.costingSheetId) {
          issues.push({
            path: `${prefix}.costingSnapshot.costingSheetId`,
            message: 'Costing snapshot costingSheetId contradicts quotation line costingSheetId',
          });
        }
        if (
          line.costingQuantityBreakId !== null &&
          snap.selectedQuantityBreak?.id !== line.costingQuantityBreakId
        ) {
          issues.push({
            path: `${prefix}.costingQuantityBreakId`,
            message: 'Line costingQuantityBreakId does not match locked Costing snapshot tier',
          });
        }
        if (snap.customerId && snap.customerId !== raw.customerId) {
          issues.push({
            path: `${prefix}.costingSnapshot.customerId`,
            message: 'All quotation lines must belong to the same header customerId',
          });
        }
        if (CURRENCY_CODE_PATTERN.test(currencyCode) && snap.currencyCode !== currencyCode) {
          issues.push({
            path: `${prefix}.costingSnapshot.currencyCode`,
            message: `Costing snapshot currency (${snap.currencyCode}) contradicts quotation currency (${currencyCode}); cross-currency mixing is prohibited`,
          });
        }
        if (!SHA256_HEX_PATTERN.test(snap.calculationHash)) {
          issues.push({
            path: `${prefix}.costingSnapshot.calculationHash`,
            message: 'Costing snapshot must carry a valid 64-character SHA-256 calculationHash',
          });
        }
        if (!snap.formulaVersion || !snap.engineVersion || !(snap.approvedAt instanceof Date)) {
          issues.push({
            path: `${prefix}.costingSnapshot`,
            message: 'Costing snapshot is missing formulaVersion, engineVersion, or approvedAt',
          });
        }
      }

      const quotedQuantity = validateStrictDecimalField(
        line.quotedQuantity,
        {
          path: `${prefix}.quotedQuantity`,
          fieldName: 'quotedQuantity',
          precision: 14,
          scale: 3,
          allowZero: false,
        },
        issues,
      );

      const unitSellingPrice = validateStrictDecimalField(
        line.unitSellingPrice,
        {
          path: `${prefix}.unitSellingPrice`,
          fieldName: 'unitSellingPrice',
          precision: 16,
          scale: 4,
          allowZero: true,
        },
        issues,
      );

      const lineDiscountPct = validateStrictDecimalField(
        line.lineDiscountPct,
        {
          path: `${prefix}.lineDiscountPct`,
          fieldName: 'lineDiscountPct',
          precision: 7,
          scale: 4,
          allowZero: true,
          maxStr: '100.0000',
        },
        issues,
      );

      const defaultTreatment: QuotationTaxTreatment =
        taxRegime === 'NONE'
          ? 'EXEMPT'
          : gstSupplyType === 'EXPORT_ZERO_RATED'
            ? 'EXPORT_ZERO_RATED'
            : gstSupplyType === 'EXEMPT'
              ? 'EXEMPT'
              : 'TAXABLE';
      const lineTreatmentRaw = line.taxTreatment ?? defaultTreatment;
      const lineTreatmentParse = quotationTaxTreatmentSchema.safeParse(lineTreatmentRaw);
      if (!lineTreatmentParse.success) {
        issues.push({
          path: `${prefix}.taxTreatment`,
          message: 'line taxTreatment must be TAXABLE, EXEMPT, or EXPORT_ZERO_RATED',
        });
      }
      const lineTaxTreatment: QuotationTaxTreatment = lineTreatmentParse.success
        ? lineTreatmentParse.data
        : defaultTreatment;

      const gstRatePct = validateStrictDecimalField(
        line.gstRatePct,
        {
          path: `${prefix}.gstRatePct`,
          fieldName: 'gstRatePct',
          precision: 7,
          scale: 4,
          allowZero: true,
          maxStr: '100.0000',
        },
        issues,
      );

      validateRateCompatibility({
        taxRegime,
        gstSupplyType,
        taxTreatment: lineTaxTreatment,
        gstRatePct,
        ratePath: `${prefix}.gstRatePct`,
        issues,
      });

      const hsnRequired = taxRegime === 'GST' && lineTaxTreatment === 'TAXABLE';
      const hsnSacCode = validateHsnSac(
        line.hsnSacCode,
        hsnRequired,
        `${prefix}.hsnSacCode`,
        issues,
      );

      const oneTimeToolingAmount = validateStrictDecimalField(
        line.oneTimeToolingAmount,
        {
          path: `${prefix}.oneTimeToolingAmount`,
          fieldName: 'oneTimeToolingAmount',
          precision: 16,
          scale: 4,
          allowZero: true,
        },
        issues,
      );
      const oneTimeToolingTax = validateChargeClassification({
        chargeAmountStr: oneTimeToolingAmount,
        rawTax: line.oneTimeToolingTax,
        chargeLabel: 'oneTimeToolingAmount',
        chargePath: `${prefix}.oneTimeTooling`,
        taxRegime,
        gstSupplyType,
        issues,
      });

      const oneTimeChargesAmount = validateStrictDecimalField(
        line.oneTimeChargesAmount,
        {
          path: `${prefix}.oneTimeChargesAmount`,
          fieldName: 'oneTimeChargesAmount',
          precision: 16,
          scale: 4,
          allowZero: true,
        },
        issues,
      );
      const oneTimeChargesTax = validateChargeClassification({
        chargeAmountStr: oneTimeChargesAmount,
        rawTax: line.oneTimeChargesTax,
        chargeLabel: 'oneTimeChargesAmount',
        chargePath: `${prefix}.oneTimeCharges`,
        taxRegime,
        gstSupplyType,
        issues,
      });

      const oneTimeToolingDescription =
        typeof line.oneTimeToolingDescription === 'string'
          ? line.oneTimeToolingDescription.trim() || null
          : null;
      if (oneTimeToolingDescription && oneTimeToolingDescription.length > 240) {
        issues.push({
          path: `${prefix}.oneTimeToolingDescription`,
          message: 'oneTimeToolingDescription must not exceed 240 characters',
        });
      }

      const oneTimeChargesDescription =
        typeof line.oneTimeChargesDescription === 'string'
          ? line.oneTimeChargesDescription.trim() || null
          : null;
      if (oneTimeChargesDescription && oneTimeChargesDescription.length > 240) {
        issues.push({
          path: `${prefix}.oneTimeChargesDescription`,
          message: 'oneTimeChargesDescription must not exceed 240 characters',
        });
      }

      normalizedLines.push({
        lineNumber: line.lineNumber,
        rfqId: line.rfqId,
        rfqItemId: line.rfqItemId,
        costingSheetId: line.costingSheetId,
        costingQuantityBreakId: line.costingQuantityBreakId,
        quotedQuantity: quotedQuantity ?? line.quotedQuantity,
        unitSellingPrice: unitSellingPrice ?? line.unitSellingPrice,
        lineDiscountPct: lineDiscountPct ?? line.lineDiscountPct,
        hsnSacCode,
        gstRatePct: gstRatePct ?? line.gstRatePct,
        taxTreatment: lineTaxTreatment,
        oneTimeToolingAmount: oneTimeToolingAmount ?? line.oneTimeToolingAmount,
        oneTimeToolingDescription,
        oneTimeToolingTax,
        oneTimeChargesAmount: oneTimeChargesAmount ?? line.oneTimeChargesAmount,
        oneTimeChargesDescription,
        oneTimeChargesTax,
        costingSnapshot: line.costingSnapshot,
      });
    });
  }

  if (issues.length > 0) {
    throw ApiError.badRequest(issues[0]!.message, { issues });
  }

  return {
    ...raw,
    customerNameSnapshot: raw.customerNameSnapshot.trim(),
    customerGstinSnapshot: parsedCustomerGstin.gstin,
    customerStateSnapshot: raw.customerStateSnapshot?.trim() || null,
    customerCountrySnapshot: raw.customerCountrySnapshot?.trim() || null,
    issuerLegalNameSnapshot: raw.issuerLegalNameSnapshot.trim(),
    issuerGstinSnapshot: parsedIssuerGstin.gstin,
    issuerStateSnapshot: raw.issuerStateSnapshot?.trim() || null,
    issuerCountrySnapshot: raw.issuerCountrySnapshot?.trim() || null,
    currencyCode,
    exchangeRateToInr: exchangeRateStr!,
    supportedCurrencies: configuredCurrencies,
    taxRegime,
    gstSupplyType,
    placeOfSupplyState: raw.placeOfSupplyState?.trim() || null,
    supplyTypeOverrideReason: overrideReason,
    headerDiscountType,
    headerDiscountValue: headerDiscountValueStr!,
    roundingStep: roundingStepStr!,
    lines: normalizedLines,
  };
}

// ============================================================================
// Service-Layer Command & Query Validation Schemas (Phase 2G.3)
// ============================================================================

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const quotationTermCategorySchema = z.enum([
  'PAYMENT',
  'DELIVERY',
  'WARRANTY',
  'PACKING',
  'INSPECTION',
  'FREIGHT',
  'VALIDITY',
  'TAX_STATUTORY',
  'GENERAL',
]);

const isoDateStringSchema = z
  .string()
  .trim()
  .regex(ISO_DATE_PATTERN, 'Date must be formatted as YYYY-MM-DD')
  .refine((val) => {
    const d = new Date(`${val}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
  }, 'Invalid calendar date');

function createDecimalStringZodSchema(opts: {
  fieldName: string;
  precision: number;
  scale: number;
  allowZero: boolean;
  maxDecimal?: number;
}) {
  return z.unknown().transform((val, ctx) => {
    const parsed = parseStrictFixedDecimal(val, opts);
    if (!parsed.ok) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.message });
      return z.NEVER;
    }
    if (opts.maxDecimal !== undefined && Number(parsed.value) > opts.maxDecimal) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${opts.fieldName} must not exceed ${opts.maxDecimal}`,
      });
      return z.NEVER;
    }
    return parsed.value;
  });
}

const quotationChargeTaxSchema = z
  .object({
    taxTreatment: quotationTaxTreatmentSchema,
    hsnSacCode: z.string().trim().max(16).nullable(),
    gstRatePct: createDecimalStringZodSchema({
      fieldName: 'gstRatePct',
      precision: 7,
      scale: 4,
      allowZero: true,
      maxDecimal: 100,
    }),
    discountEligible: z.boolean().optional(),
  })
  .strict();

export const quotationTermInputSchema = z
  .object({
    clauseOrder: z.number().int().min(1).optional(),
    category: quotationTermCategorySchema,
    title: z.string().trim().min(1, 'Term title is required').max(160),
    body: z.string().trim().min(1, 'Term body is required').max(5000),
  })
  .strict();

export const quotationLineCommandSchema = z
  .object({
    lineNumber: z.number().int().min(1).optional(),
    rfqItemId: z.string().uuid('rfqItemId must be a valid UUID'),
    costingQuantityBreakId: z.string().uuid().nullable().optional(),
    quotedQuantity: createDecimalStringZodSchema({
      fieldName: 'quotedQuantity',
      precision: 14,
      scale: 3,
      allowZero: false,
    }).optional(),
    unitSellingPrice: createDecimalStringZodSchema({
      fieldName: 'unitSellingPrice',
      precision: 16,
      scale: 4,
      allowZero: true,
    }).optional(),
    lineDiscountPct: createDecimalStringZodSchema({
      fieldName: 'lineDiscountPct',
      precision: 7,
      scale: 4,
      allowZero: true,
      maxDecimal: 100,
    }).optional(),
    hsnSacCode: z.string().trim().max(16).nullable().optional(),
    gstRatePct: createDecimalStringZodSchema({
      fieldName: 'gstRatePct',
      precision: 7,
      scale: 4,
      allowZero: true,
      maxDecimal: 100,
    }).optional(),
    taxTreatment: quotationTaxTreatmentSchema.optional(),
    oneTimeToolingAmount: createDecimalStringZodSchema({
      fieldName: 'oneTimeToolingAmount',
      precision: 16,
      scale: 4,
      allowZero: true,
    }).optional(),
    oneTimeToolingDescription: z.string().trim().max(240).nullable().optional(),
    oneTimeToolingTax: quotationChargeTaxSchema.nullable().optional(),
    oneTimeChargesAmount: createDecimalStringZodSchema({
      fieldName: 'oneTimeChargesAmount',
      precision: 16,
      scale: 4,
      allowZero: true,
    }).optional(),
    oneTimeChargesDescription: z.string().trim().max(240).nullable().optional(),
    oneTimeChargesTax: quotationChargeTaxSchema.nullable().optional(),
    drawingReference: z.string().trim().max(160).nullable().optional(),
    commercialNotes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

export const createQuotationInputSchema = z
  .object({
    customerId: z.string().uuid('customerId must be a valid UUID'),
    contactId: z.string().uuid().nullable().optional(),
    primaryRfqId: z.string().uuid().nullable().optional(),
    currencyCode: z
      .string()
      .trim()
      .max(10)
      .transform((v) => v.toUpperCase())
      .optional(),
    exchangeRateToInr: createDecimalStringZodSchema({
      fieldName: 'exchangeRateToInr',
      precision: 14,
      scale: 6,
      allowZero: false,
    }).optional(),
    validityDays: z.number().int().min(1).max(3650).optional(),
    taxRegime: quotationTaxRegimeSchema.optional(),
    gstSupplyType: quotationGstSupplyTypeSchema.nullable().optional(),
    placeOfSupplyState: z.string().trim().max(100).nullable().optional(),
    supplyTypeOverrideReason: z.string().trim().max(500).nullable().optional(),
    headerDiscountType: quotationDiscountTypeSchema.optional(),
    headerDiscountValue: createDecimalStringZodSchema({
      fieldName: 'headerDiscountValue',
      precision: 16,
      scale: 4,
      allowZero: true,
    }).optional(),
    roundingStep: createDecimalStringZodSchema({
      fieldName: 'roundingStep',
      precision: 10,
      scale: 4,
      allowZero: false,
    }).optional(),
    internalNotes: z.string().trim().max(2000).nullable().optional(),
    items: z
      .array(quotationLineCommandSchema)
      .min(1, 'At least one quotation line item is required'),
    terms: z.array(quotationTermInputSchema).optional(),
  })
  .strict();

export const updateDraftQuotationInputSchema = z
  .object({
    contactId: z.string().uuid().nullable().optional(),
    primaryRfqId: z.string().uuid().nullable().optional(),
    currencyCode: z
      .string()
      .trim()
      .max(10)
      .transform((v) => v.toUpperCase())
      .optional(),
    exchangeRateToInr: createDecimalStringZodSchema({
      fieldName: 'exchangeRateToInr',
      precision: 14,
      scale: 6,
      allowZero: false,
    }).optional(),
    validityDays: z.number().int().min(1).max(3650).optional(),
    taxRegime: quotationTaxRegimeSchema.optional(),
    gstSupplyType: quotationGstSupplyTypeSchema.nullable().optional(),
    placeOfSupplyState: z.string().trim().max(100).nullable().optional(),
    supplyTypeOverrideReason: z.string().trim().max(500).nullable().optional(),
    headerDiscountType: quotationDiscountTypeSchema.optional(),
    headerDiscountValue: createDecimalStringZodSchema({
      fieldName: 'headerDiscountValue',
      precision: 16,
      scale: 4,
      allowZero: true,
    }).optional(),
    roundingStep: createDecimalStringZodSchema({
      fieldName: 'roundingStep',
      precision: 10,
      scale: 4,
      allowZero: false,
    }).optional(),
    internalNotes: z.string().trim().max(2000).nullable().optional(),
    items: z.array(quotationLineCommandSchema).min(1).optional(),
    terms: z.array(quotationTermInputSchema).optional(),
  })
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: 'At least one field must be provided for quotation draft update',
  });

export const reviseQuotationInputSchema = z
  .object({
    reason: z.string().trim().min(1, 'Revision reason is required').max(1000),
    contactId: z.string().uuid().nullable().optional(),
    primaryRfqId: z.string().uuid().nullable().optional(),
    currencyCode: z
      .string()
      .trim()
      .max(10)
      .transform((v) => v.toUpperCase())
      .optional(),
    exchangeRateToInr: createDecimalStringZodSchema({
      fieldName: 'exchangeRateToInr',
      precision: 14,
      scale: 6,
      allowZero: false,
    }).optional(),
    validityDays: z.number().int().min(1).max(3650).optional(),
    taxRegime: quotationTaxRegimeSchema.optional(),
    gstSupplyType: quotationGstSupplyTypeSchema.nullable().optional(),
    placeOfSupplyState: z.string().trim().max(100).nullable().optional(),
    supplyTypeOverrideReason: z.string().trim().max(500).nullable().optional(),
    headerDiscountType: quotationDiscountTypeSchema.optional(),
    headerDiscountValue: createDecimalStringZodSchema({
      fieldName: 'headerDiscountValue',
      precision: 16,
      scale: 4,
      allowZero: true,
    }).optional(),
    roundingStep: createDecimalStringZodSchema({
      fieldName: 'roundingStep',
      precision: 10,
      scale: 4,
      allowZero: false,
    }).optional(),
    internalNotes: z.string().trim().max(2000).nullable().optional(),
    items: z.array(quotationLineCommandSchema).min(1).optional(),
    terms: z.array(quotationTermInputSchema).optional(),
  })
  .strict();

export const submitQuotationInputSchema = z
  .object({
    remarks: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const approveQuotationInputSchema = z
  .object({
    approvalNotes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const rejectQuotationInputSchema = z
  .object({
    reason: z.string().trim().min(1, 'Rejection reason is required').max(1000),
    remarks: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const returnQuotationToDraftInputSchema = z
  .object({
    reason: z.string().trim().min(1, 'Reason is required when returning quotation to DRAFT').max(1000),
    remarks: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const issueQuotationInputSchema = z
  .object({
    issueDate: isoDateStringSchema.optional(),
    officialPdfDocumentId: z.string().uuid().optional(),
    remarks: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const recordQuotationSentInputSchema = z
  .object({
    recipientEmail: z.string().trim().email('Valid recipientEmail is required').max(255),
    remarks: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const acceptQuotationInputSchema = z
  .object({
    customerPoReference: z
      .string()
      .trim()
      .min(1, 'customerPoReference is required to accept quotation')
      .max(120),
    customerAcceptanceDate: isoDateStringSchema,
    acceptanceRemarks: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const expireQuotationInputSchema = z
  .object({
    asOfDate: isoDateStringSchema.optional(),
    reason: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const cancelQuotationInputSchema = z
  .object({
    reason: z.string().trim().min(1, 'Cancellation reason is required').max(1000),
    remarks: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const generateCommercialAnnexureInputSchema = z
  .object({
    remarks: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

const quotationStatusSchema = z.enum([
  'DRAFT',
  'SUBMITTED_FOR_APPROVAL',
  'APPROVED',
  'REJECTED',
  'ISSUED',
  'SENT',
  'ACCEPTED',
  'EXPIRED',
  'CANCELLED',
  'SUPERSEDED',
]);

const quotationSortBySchema = z.enum([
  'createdAt',
  'updatedAt',
  'quotationNumber',
  'status',
  'grandTotal',
  'issueDate',
  'validUntil',
]);

function parseOptionalQueryDate(val: unknown): unknown {
  if (val === undefined || val === null || val === '') return undefined;
  if (val instanceof Date) return val;
  if (typeof val === 'string') {
    const d = new Date(val.trim());
    return Number.isNaN(d.getTime()) ? val : d;
  }
  return val;
}

export const listQuotationsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(120).optional(),
    customerId: z.string().uuid('Invalid customerId UUID').optional(),
    primaryRfqId: z.string().uuid('Invalid primaryRfqId UUID').optional(),
    rfqItemId: z.string().uuid('Invalid rfqItemId UUID').optional(),
    status: quotationStatusSchema.optional(),
    quotationNumber: z.string().trim().max(40).optional(),
    currencyCode: z
      .string()
      .trim()
      .max(10)
      .transform((v) => v.toUpperCase())
      .refine((v) => CURRENCY_CODE_PATTERN.test(v), {
        message: 'currencyCode must be a 3-letter ISO code',
      })
      .optional(),
    createdFrom: z.preprocess(parseOptionalQueryDate, z.date().optional()),
    createdTo: z.preprocess(parseOptionalQueryDate, z.date().optional()),
    sortBy: quotationSortBySchema.optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
  })
  .strict();

export const quotationIdParamsSchema = z.object({
  quotationId: z.string().uuid('Invalid quotation ID format'),
});

export const quotationDocumentParamsSchema = z.object({
  quotationId: z.string().uuid('Invalid quotation ID format'),
  documentId: z.string().uuid('Invalid document ID format'),
});

export const listQuotationsValidation = {
  query: listQuotationsQuerySchema,
};

export const quotationIdParamValidation = {
  params: quotationIdParamsSchema,
};

export const quotationDocumentParamValidation = {
  params: quotationDocumentParamsSchema,
};

export const createQuotationValidation = {
  body: createQuotationInputSchema,
};

export const updateDraftQuotationValidation = {
  params: quotationIdParamsSchema,
  body: updateDraftQuotationInputSchema,
};

export const reviseQuotationValidation = {
  params: quotationIdParamsSchema,
  body: reviseQuotationInputSchema,
};

export const submitQuotationValidation = {
  params: quotationIdParamsSchema,
  body: submitQuotationInputSchema.default({}),
};

export const approveQuotationValidation = {
  params: quotationIdParamsSchema,
  body: approveQuotationInputSchema.default({}),
};

export const rejectQuotationValidation = {
  params: quotationIdParamsSchema,
  body: rejectQuotationInputSchema,
};

export const returnToDraftValidation = {
  params: quotationIdParamsSchema,
  body: returnQuotationToDraftInputSchema,
};

export const issueQuotationValidation = {
  params: quotationIdParamsSchema,
  body: issueQuotationInputSchema.default({}),
};

export const sendQuotationValidation = {
  params: quotationIdParamsSchema,
  body: recordQuotationSentInputSchema,
};

export const acceptQuotationValidation = {
  params: quotationIdParamsSchema,
  body: acceptQuotationInputSchema,
};

export const expireQuotationValidation = {
  params: quotationIdParamsSchema,
  body: expireQuotationInputSchema.default({}),
};

export const cancelQuotationValidation = {
  params: quotationIdParamsSchema,
  body: cancelQuotationInputSchema,
};

export const generateAnnexureValidation = {
  params: quotationIdParamsSchema,
  body: generateCommercialAnnexureInputSchema.default({}),
};

export type QuotationTermInput = z.infer<typeof quotationTermInputSchema>;
export type QuotationLineCommandInput = z.infer<typeof quotationLineCommandSchema>;
export type CreateQuotationServiceInput = z.infer<typeof createQuotationInputSchema>;
export type UpdateDraftQuotationServiceInput = z.infer<typeof updateDraftQuotationInputSchema>;
export type ReviseQuotationServiceInput = z.infer<typeof reviseQuotationInputSchema>;
export type SubmitQuotationServiceInput = z.infer<typeof submitQuotationInputSchema>;
export type ApproveQuotationServiceInput = z.infer<typeof approveQuotationInputSchema>;
export type RejectQuotationServiceInput = z.infer<typeof rejectQuotationInputSchema>;
export type ReturnQuotationToDraftServiceInput = z.infer<typeof returnQuotationToDraftInputSchema>;
export type IssueQuotationServiceInput = z.infer<typeof issueQuotationInputSchema>;
export type RecordQuotationSentServiceInput = z.infer<typeof recordQuotationSentInputSchema>;
export type AcceptQuotationServiceInput = z.infer<typeof acceptQuotationInputSchema>;
export type ExpireQuotationServiceInput = z.infer<typeof expireQuotationInputSchema>;
export type CancelQuotationServiceInput = z.infer<typeof cancelQuotationInputSchema>;
export type GenerateCommercialAnnexureInput = z.infer<
  typeof generateCommercialAnnexureInputSchema
>;
export type ListQuotationsQuery = z.infer<typeof listQuotationsQuerySchema>;

export function parseQuotationCommand<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues.map((iss) => ({
      path: iss.path.join('.'),
      message: iss.message,
    }));
    throw ApiError.badRequest(issues[0]?.message ?? 'Invalid quotation input', { issues });
  }
  return result.data;
}
