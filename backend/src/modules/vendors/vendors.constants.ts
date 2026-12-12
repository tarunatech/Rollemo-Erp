export const DEFAULT_VENDOR_CATEGORIES = [
  {
    code: 'RAW_MATERIAL_SUPPLIER',
    name: 'Raw Material Supplier',
    description: 'Suppliers of tool steel, alloy steel, and raw bar/plate stock.',
    isSystem: true,
  },
  {
    code: 'CASTING_SUPPLIER',
    name: 'Casting Supplier',
    description: 'Foundries and casting partners.',
    isSystem: true,
  },
  {
    code: 'PLATING_SUPPLIER',
    name: 'Plating Supplier',
    description: 'Electroplating and specialized plating vendors.',
    isSystem: true,
  },
  {
    code: 'HEAT_TREATMENT_SUPPLIER',
    name: 'Heat Treatment Supplier',
    description: 'Vacuum hardening, nitriding, and thermal processing partners.',
    isSystem: true,
  },
  {
    code: 'SURFACE_TREATMENT_SUPPLIER',
    name: 'Surface Treatment Supplier',
    description: 'Coating, blackening, anodizing, and surface finishing vendors.',
    isSystem: true,
  },
  {
    code: 'TOOLING_SUPPLIER',
    name: 'Tooling Supplier',
    description: 'Cutting tools, inserts, gauges, and standard die components.',
    isSystem: true,
  },
  {
    code: 'OUTSIDE_JOB_WORK_PARTNER',
    name: 'Outside Job Work Partner',
    description: 'Subcontract machining, grinding, and EDM job-work partners.',
    isSystem: true,
  },
  {
    code: 'GENERAL_SUPPLIER',
    name: 'General Supplier',
    description: 'Consumables, MRO, packaging, and general indirect suppliers.',
    isSystem: true,
  },
] as const;

export const VENDOR_DOCUMENT_CATEGORIES = [
  'GST_CERTIFICATE',
  'PAN_CARD',
  'MSME_CERTIFICATE',
  'COMPANY_REGISTRATION',
  'BANK_DETAILS',
  'OTHER',
] as const;

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
export const CIN_REGEX = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;
export const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export function maskAccountNumber(accountNumber: string): string {
  const trimmed = accountNumber.trim();
  if (trimmed.length <= 4) {
    return '****';
  }
  return `${'*'.repeat(Math.max(4, trimmed.length - 4))}${trimmed.slice(-4)}`;
}
