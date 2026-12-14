import PDFDocument from 'pdfkit';
import type { QuotationAddressSnapshot } from '../../database/schema/quotation.schema.js';
import { ApiError } from '../../utils/ApiError.js';
import type {
  QuotationDetailRecord,
  QuotationDocumentKind,
  QuotationItemChargeRecord,
  QuotationItemRecord,
} from './quotation.repository.js';

export const MAX_PDF_PAGES = 100;
export const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MiB hard ceiling
const MAX_FIELD_CHARS = 4000;

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const PAGE_MARGIN = 36;
const CONTENT_WIDTH = A4_WIDTH - PAGE_MARGIN * 2;
const FOOTER_RESERVE = 44;
const USABLE_BOTTOM = A4_HEIGHT - PAGE_MARGIN - FOOTER_RESERVE;

export interface QuotationPdfRenderOptions {
  documentKind?: QuotationDocumentKind;
  isPreview?: boolean;
  watermarkText?: string | null;
  generatedAt?: Date;
}

export interface RenderedQuotationPdfResult {
  documentKind: QuotationDocumentKind;
  fileName: string;
  mimeType: 'application/pdf';
  buffer: Buffer;
  pageCount: number;
}

/**
 * Strips ASCII control characters (except newlines/tabs normalized to spaces) and caps length
 * so malformed or adversarial frozen strings cannot corrupt PDF text streams or exhaust memory.
 */
export function sanitizePdfText(
  value: string | null | undefined,
  options: { allowNewlines?: boolean; maxLength?: number } = {},
): string {
  if (typeof value !== 'string') return '';
  const maxLength = options.maxLength ?? MAX_FIELD_CHARS;
  const allowNewlines = options.allowNewlines ?? true;

  let normalized = value
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '  ')
    // Remove non-printable ASCII control chars except \n
    .replace(/[\x00-\x09\x0B-\x1F\x7F]/g, '');

  if (!allowNewlines) {
    normalized = normalized.replace(/\n+/g, ' ');
  }

  normalized = normalized.trim();
  if (normalized.length > maxLength) {
    return `${normalized.slice(0, Math.max(0, maxLength - 3))}...`;
  }
  return normalized;
}

export function buildSafeQuotationPdfFilename(
  displayNumber: string,
  documentKind: QuotationDocumentKind,
  isPreview = false,
): string {
  const safeToken =
    displayNumber
      .trim()
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'QUOTATION';
  if (documentKind === 'COMMERCIAL_ANNEXURE') {
    return `Commercial-Annexure-${safeToken}.pdf`;
  }
  if (isPreview) {
    return `Quotation-${safeToken}-Preview.pdf`;
  }
  return `Quotation-${safeToken}.pdf`;
}

function parseFixedBigInt(raw: string | null | undefined, scale: number): bigint {
  if (!raw) return 0n;
  const trimmed = raw.trim();
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return 0n;
  const sign = match[1] === '-' ? -1n : 1n;
  const intPart = match[2] ?? '0';
  const fracRaw = (match[3] ?? '').slice(0, scale).padEnd(scale, '0');
  return sign * BigInt(`${intPart}${fracRaw}`);
}

function formatScaledIntegerGroup(digits: string, indianGrouping: boolean): string {
  if (digits.length <= 3) return digits;
  if (!indianGrouping) {
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${groupedRest},${lastThree}`;
}

/**
 * Formats a PostgreSQL numeric string accurately using exact decimal parsing without JS float loss.
 */
export function formatFixedDecimalDisplay(
  raw: string | null | undefined,
  options: { scale?: number; minDecimals?: number; indianGrouping?: boolean } = {},
): string {
  const scale = options.scale ?? 2;
  const minDecimals = options.minDecimals ?? scale;
  const indianGrouping = options.indianGrouping ?? true;

  if (!raw) {
    return scale > 0 ? `0.${'0'.repeat(minDecimals)}` : '0';
  }
  const trimmed = raw.trim();
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return sanitizePdfText(trimmed, { allowNewlines: false, maxLength: 64 });

  const sign = match[1] === '-' ? '-' : '';
  const intDigits = (match[2] ?? '0').replace(/^0+(?=\d)/, '') || '0';
  const fracRaw = (match[3] ?? '').slice(0, scale);
  let frac = fracRaw.padEnd(scale, '0');

  if (minDecimals < scale) {
    let end = frac.length;
    while (end > minDecimals && frac[end - 1] === '0') {
      end--;
    }
    frac = frac.slice(0, end);
  }

  const groupedInt = formatScaledIntegerGroup(intDigits, indianGrouping);
  return frac.length > 0 ? `${sign}${groupedInt}.${frac}` : `${sign}${groupedInt}`;
}

function formatCurrency(
  raw: string | null | undefined,
  currencyCode: string,
  decimals = 2,
): string {
  const upper = currencyCode.trim().toUpperCase();
  const numStr = formatFixedDecimalDisplay(raw, {
    scale: 4,
    minDecimals: decimals,
    indianGrouping: upper === 'INR',
  });
  // Round/truncate display safely to 2 decimals only if extra trailing zeros were present; keep 4 if sub-paise non-zero
  if (raw) {
    const scaled4 = parseFixedBigInt(raw, 4);
    const subCent = (scaled4 < 0n ? -scaled4 : scaled4) % 100n;
    if (subCent === 0n && decimals === 2) {
      const [iPart, fPart = ''] = formatFixedDecimalDisplay(raw, {
        scale: 4,
        minDecimals: 2,
        indianGrouping: upper === 'INR',
      }).split('.');
      return `${upper} ${iPart}.${fPart.slice(0, 2).padEnd(2, '0')}`;
    }
  }
  return `${upper} ${numStr}`;
}

const WORDS_ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const WORDS_TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function threeDigitsToWords(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  if (hundreds > 0) {
    parts.push(`${WORDS_ONES[hundreds]} Hundred`);
  }
  if (rem > 0) {
    if (rem < 20) {
      parts.push(WORDS_ONES[rem]!);
    } else {
      const t = Math.floor(rem / 10);
      const o = rem % 10;
      parts.push(o > 0 ? `${WORDS_TENS[t]} ${WORDS_ONES[o]}` : WORDS_TENS[t]!);
    }
  }
  return parts.join(' ');
}

function twoDigitsToWords(n: number): string {
  if (n === 0) return '';
  if (n < 20) return WORDS_ONES[n]!;
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o > 0 ? `${WORDS_TENS[t]} ${WORDS_ONES[o]}` : WORDS_TENS[t]!;
}

function integerBigIntToWords(num: bigint, indianSystem: boolean): string {
  if (num === 0n) return 'Zero';
  if (!indianSystem) {
    const scales = ['', 'Thousand', 'Million', 'Billion', 'Trillion'];
    let cur = num;
    const chunks: string[] = [];
    let idx = 0;
    while (cur > 0n && idx < scales.length) {
      const chunk = Number(cur % 1000n);
      if (chunk > 0) {
        const w = threeDigitsToWords(chunk);
        chunks.unshift(scales[idx] ? `${w} ${scales[idx]}` : w);
      }
      cur /= 1000n;
      idx++;
    }
    return chunks.join(' ');
  }

  // Indian numbering system: Crore (10^7), Lakh (10^5), Thousand (10^3), Hundred (10^2)
  const parts: string[] = [];
  let rem = num;
  const crores = rem / 10_000_000n;
  if (crores > 0n) {
    parts.push(`${integerBigIntToWords(crores, true)} Crore`);
    rem %= 10_000_000n;
  }
  const lakhs = Number(rem / 100_000n);
  if (lakhs > 0) {
    parts.push(`${twoDigitsToWords(lakhs)} Lakh`);
    rem %= 100_000n;
  }
  const thousands = Number(rem / 1_000n);
  if (thousands > 0) {
    parts.push(`${twoDigitsToWords(thousands)} Thousand`);
    rem %= 1_000n;
  }
  const rest = Number(rem);
  if (rest > 0) {
    parts.push(threeDigitsToWords(rest));
  }
  return parts.join(' ');
}

export function formatAmountInWords(amountStr: string, currencyCode: string): string {
  const upper = currencyCode.trim().toUpperCase();
  const scaled2 = parseFixedBigInt(amountStr, 2);
  const absScaled2 = scaled2 < 0n ? -scaled2 : scaled2;
  const major = absScaled2 / 100n;
  const minor = Number(absScaled2 % 100n);
  const indian = upper === 'INR';

  const currencyLabels: Readonly<Record<string, [string, string]>> = {
    INR: ['Rupees', 'Paise'],
    USD: ['US Dollars', 'Cents'],
    EUR: ['Euros', 'Cents'],
    GBP: ['Pounds Sterling', 'Pence'],
    JPY: ['Japanese Yen', 'Sen'],
  };
  const [majorUnit, minorUnit] = currencyLabels[upper] ?? [upper, 'Subunits'];

  const majorWords = integerBigIntToWords(major, indian);
  if (minor === 0) {
    return `${upper === 'INR' ? 'INR ' : ''}${majorWords} ${majorUnit} Only`.trim();
  }
  const minorWords = twoDigitsToWords(minor);
  return `${upper === 'INR' ? 'INR ' : ''}${majorWords} ${majorUnit} and ${minorWords} ${minorUnit} Only`.trim();
}

function formatAddressLines(addr: QuotationAddressSnapshot | null | undefined): string[] {
  if (!addr) return [];
  const lines: string[] = [];
  const line1 = sanitizePdfText(addr.address, { allowNewlines: true, maxLength: 300 });
  if (line1) lines.push(line1);
  const cityState = [
    sanitizePdfText(addr.city, { allowNewlines: false, maxLength: 80 }),
    sanitizePdfText(addr.state, { allowNewlines: false, maxLength: 80 }),
    sanitizePdfText(addr.postalCode, { allowNewlines: false, maxLength: 30 }),
  ]
    .filter(Boolean)
    .join(', ');
  if (cityState) lines.push(cityState);
  const country = sanitizePdfText(addr.country, { allowNewlines: false, maxLength: 80 });
  if (country) lines.push(country);
  return lines;
}

function formatGstSupplyLabel(supplyType: string | null): string {
  switch (supplyType) {
    case 'INTRA_STATE':
      return 'Intra-State (CGST + SGST)';
    case 'INTER_STATE':
      return 'Inter-State (IGST)';
    case 'EXPORT_ZERO_RATED':
      return 'Export / Zero-Rated Supply';
    case 'EXEMPT':
      return 'Exempt Supply';
    default:
      return 'Not Applicable';
  }
}

function formatChargeCategoryLabel(category: string): string {
  switch (category) {
    case 'TOOLING':
      return 'Tooling';
    case 'NRE':
      return 'NRE / Setup';
    case 'TESTING':
      return 'Testing / Validation';
    case 'PACKAGING':
      return 'Packaging';
    case 'FREIGHT':
      return 'Freight';
    default:
      return 'Other Charge';
  }
}

interface TableColumnDef {
  key: string;
  label: string;
  width: number;
  align: 'left' | 'right' | 'center';
}

const QUOTATION_ITEM_COLUMNS: readonly TableColumnDef[] = [
  { key: 'line', label: '#', width: 22, align: 'center' },
  { key: 'part', label: 'Part No. / Description', width: 176, align: 'left' },
  { key: 'hsn', label: 'HSN/SAC', width: 48, align: 'center' },
  { key: 'qty', label: 'Qty / UOM', width: 58, align: 'right' },
  { key: 'rate', label: 'Unit Price', width: 62, align: 'right' },
  { key: 'disc', label: 'Disc %', width: 34, align: 'right' },
  { key: 'gst', label: 'Tax %', width: 35, align: 'right' },
  { key: 'taxable', label: 'Taxable', width: 44, align: 'right' },
  { key: 'total', label: 'Total', width: 44.28, align: 'right' },
];

const ANNEXURE_TAX_COLUMNS: readonly TableColumnDef[] = [
  { key: 'hsn', label: 'HSN / SAC', width: 72, align: 'left' },
  { key: 'treatment', label: 'Tax Treatment', width: 92, align: 'left' },
  { key: 'rate', label: 'Rate %', width: 48, align: 'right' },
  { key: 'taxable', label: 'Taxable Value', width: 82, align: 'right' },
  { key: 'cgst', label: 'CGST', width: 56, align: 'right' },
  { key: 'sgst', label: 'SGST', width: 56, align: 'right' },
  { key: 'igst', label: 'IGST', width: 56, align: 'right' },
  { key: 'totalTax', label: 'Total Tax', width: 61.28, align: 'right' },
];

function computePdfChecksumInputSafeNumber(raw: string): bigint {
  return parseFixedBigInt(raw, 4);
}

function formatScaled4AsFixed2Or4(scaled4: bigint, indianGrouping: boolean): string {
  const neg = scaled4 < 0n;
  const abs = neg ? -scaled4 : scaled4;
  const intPart = (abs / 10000n).toString();
  const frac4 = (abs % 10000n).toString().padStart(4, '0');
  const frac = frac4.endsWith('00') ? frac4.slice(0, 2) : frac4;
  return `${neg ? '-' : ''}${formatScaledIntegerGroup(intPart, indianGrouping)}.${frac}`;
}

export class QuotationPdfService {
  async renderQuotationDocument(
    detail: QuotationDetailRecord,
    options: QuotationPdfRenderOptions = {},
  ): Promise<RenderedQuotationPdfResult> {
    const documentKind: QuotationDocumentKind = options.documentKind ?? 'QUOTATION_PDF';
    const isPreview =
      options.isPreview ??
      (detail.header.status === 'DRAFT' ||
        detail.header.status === 'SUBMITTED_FOR_APPROVAL' ||
        detail.header.status === 'REJECTED');
    const watermarkText =
      options.watermarkText !== undefined
        ? options.watermarkText
        : isPreview
          ? `PREVIEW — ${detail.header.status}`
          : null;
    const generatedAt = options.generatedAt ?? new Date();
    const fileName = buildSafeQuotationPdfFilename(
      detail.header.displayNumber,
      documentKind,
      isPreview && documentKind === 'QUOTATION_PDF',
    );

    const doc = new PDFDocument({
      size: 'A4',
      margin: PAGE_MARGIN,
      bufferPages: true,
      compress: true,
      info: {
        Title: sanitizePdfText(
          `${documentKind === 'COMMERCIAL_ANNEXURE' ? 'Commercial Annexure' : 'Quotation'} ${detail.header.displayNumber}`,
          { allowNewlines: false, maxLength: 120 },
        ),
        Author: sanitizePdfText(detail.header.issuerLegalNameSnapshot, {
          allowNewlines: false,
          maxLength: 120,
        }),
        Subject: sanitizePdfText(
          `Customer: ${detail.header.customerNameSnapshot} | Snapshot Hash: ${detail.header.calculationHash ?? 'UNCOMPUTED'}`,
          { allowNewlines: false, maxLength: 200 },
        ),
        Creator: 'Rollamo Engineering ERP',
      },
    });

    const chunks: Buffer[] = [];
    let totalBytes = 0;

    const bufferPromise = new Promise<Buffer>((resolve, reject) => {
      doc.on('data', (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > MAX_PDF_BYTES) {
          doc.destroy();
          reject(
            ApiError.badRequest(
              `Generated PDF exceeded maximum permitted size (${MAX_PDF_BYTES} bytes)`,
            ),
          );
          return;
        }
        chunks.push(chunk);
      });
      doc.on('error', (err) => reject(err));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
    });

    const assertPageLimit = () => {
      const range = doc.bufferedPageRange();
      if (range.count > MAX_PDF_PAGES) {
        throw ApiError.badRequest(
          `Generated quotation PDF exceeded maximum permitted page limit (${MAX_PDF_PAGES} pages)`,
        );
      }
    };

    const startContinuationPage = (bannerTitle: string): number => {
      doc.addPage();
      assertPageLimit();
      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .fillColor('#1E293B')
        .text(
          sanitizePdfText(detail.header.issuerLegalNameSnapshot, {
            allowNewlines: false,
            maxLength: 90,
          }),
          PAGE_MARGIN,
          PAGE_MARGIN,
          { width: CONTENT_WIDTH * 0.65 },
        );
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#475569')
        .text(
          `${sanitizePdfText(detail.header.displayNumber, { allowNewlines: false })} — ${bannerTitle}`,
          PAGE_MARGIN + CONTENT_WIDTH * 0.5,
          PAGE_MARGIN,
          { width: CONTENT_WIDTH * 0.5, align: 'right' },
        );
      doc
        .moveTo(PAGE_MARGIN, PAGE_MARGIN + 14)
        .lineTo(PAGE_MARGIN + CONTENT_WIDTH, PAGE_MARGIN + 14)
        .strokeColor('#CBD5E1')
        .lineWidth(0.6)
        .stroke();
      return PAGE_MARGIN + 22;
    };

    const drawHeaderBanner = (): number => {
      const h = detail.header;
      let y = PAGE_MARGIN;

      // Top company band
      doc.rect(PAGE_MARGIN, y, CONTENT_WIDTH, 54).fill('#0F172A');
      doc
        .font('Helvetica-Bold')
        .fontSize(14)
        .fillColor('#FFFFFF')
        .text(
          sanitizePdfText(h.issuerLegalNameSnapshot, { allowNewlines: false, maxLength: 90 }),
          PAGE_MARGIN + 12,
          y + 10,
          { width: CONTENT_WIDTH * 0.6 },
        );

      const titleLabel =
        documentKind === 'COMMERCIAL_ANNEXURE'
          ? 'COMMERCIAL ANNEXURE'
          : isPreview
            ? 'QUOTATION PREVIEW'
            : 'COMMERCIAL QUOTATION';

      doc
        .font('Helvetica-Bold')
        .fontSize(12)
        .fillColor('#F8FAFC')
        .text(titleLabel, PAGE_MARGIN + CONTENT_WIDTH * 0.58, y + 10, {
          width: CONTENT_WIDTH * 0.42 - 12,
          align: 'right',
        });

      const issuerGstin = sanitizePdfText(h.issuerGstinSnapshot, {
        allowNewlines: false,
        maxLength: 32,
      });
      const issuerSubline = [
        issuerGstin ? `GSTIN: ${issuerGstin}` : null,
        sanitizePdfText(h.issuerStateSnapshot, { allowNewlines: false, maxLength: 60 }),
        sanitizePdfText(h.issuerCountrySnapshot, { allowNewlines: false, maxLength: 60 }),
      ]
        .filter(Boolean)
        .join('  |  ');

      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#CBD5E1')
        .text(issuerSubline, PAGE_MARGIN + 12, y + 30, {
          width: CONTENT_WIDTH * 0.62,
          ellipsis: true,
        });

      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor('#E2E8F0')
        .text(
          `${sanitizePdfText(h.displayNumber, { allowNewlines: false })} (${h.status})`,
          PAGE_MARGIN + CONTENT_WIDTH * 0.58,
          y + 30,
          { width: CONTENT_WIDTH * 0.42 - 12, align: 'right' },
        );

      y += 62;

      if (watermarkText) {
        doc.save();
        doc.rect(PAGE_MARGIN, y, CONTENT_WIDTH, 18).fill('#FEF3C7');
        doc
          .font('Helvetica-Bold')
          .fontSize(8)
          .fillColor('#92400E')
          .text(
            sanitizePdfText(
              `${watermarkText} — NON-OFFICIAL SNAPSHOT RENDERED FOR COMMERCIAL REVIEW`,
              { allowNewlines: false, maxLength: 140 },
            ),
            PAGE_MARGIN + 8,
            y + 5,
            { width: CONTENT_WIDTH - 16, align: 'center' },
          );
        doc.restore();
        y += 24;
      }

      // Issuer & Quote Metadata + Customer Box side-by-side
      const leftWidth = CONTENT_WIDTH * 0.49;
      const rightWidth = CONTENT_WIDTH * 0.49;
      const rightX = PAGE_MARGIN + CONTENT_WIDTH - rightWidth;

      const customerLines: string[] = [
        sanitizePdfText(h.customerNameSnapshot, { allowNewlines: false, maxLength: 160 }),
        ...formatAddressLines(h.billingAddressSnapshot),
      ];
      if (h.customerGstinSnapshot) {
        customerLines.push(
          `GSTIN: ${sanitizePdfText(h.customerGstinSnapshot, { allowNewlines: false })}`,
        );
      }
      if (h.contactNameSnapshot || h.contactEmailSnapshot || h.contactPhoneSnapshot) {
        const contactParts = [
          sanitizePdfText(h.contactNameSnapshot, { allowNewlines: false }),
          sanitizePdfText(h.contactEmailSnapshot, { allowNewlines: false }),
          sanitizePdfText(h.contactPhoneSnapshot, { allowNewlines: false }),
        ].filter(Boolean);
        if (contactParts.length > 0) {
          customerLines.push(`Attn: ${contactParts.join(' | ')}`);
        }
      }
      const shipLines = formatAddressLines(h.shippingAddressSnapshot);
      if (shipLines.length > 0) {
        customerLines.push(`Ship To: ${shipLines.join(', ')}`);
      }

      const metaLines: Array<[string, string]> = [
        ['Quotation Ref', sanitizePdfText(h.displayNumber, { allowNewlines: false })],
        ['Revision', `R${String(h.revisionNumber).padStart(2, '0')} (${h.status})`],
        ['Issue Date', h.issueDate ? h.issueDate : 'Pending Issuance'],
        ['Valid Until', h.validUntil ? `${h.validUntil} (${h.validityDays} days)` : `${h.validityDays} days from issue`],
        ['Currency', h.currencyCode.toUpperCase() === 'INR' ? 'INR' : `${h.currencyCode.toUpperCase()} (FX: ${h.exchangeRateToInr})`],
        ['Tax Regime', `${h.taxRegime}${h.gstSupplyType ? ` — ${formatGstSupplyLabel(h.gstSupplyType)}` : ''}`],
      ];
      if (h.placeOfSupplyState) {
        metaLines.push([
          'Place of Supply',
          sanitizePdfText(h.placeOfSupplyState, { allowNewlines: false, maxLength: 80 }),
        ]);
      }
      if (h.customerPoReference) {
        metaLines.push([
          'Customer PO',
          sanitizePdfText(h.customerPoReference, { allowNewlines: false, maxLength: 80 }),
        ]);
      }

      doc.font('Helvetica').fontSize(8);
      let leftContentHeight = 22;
      for (const line of customerLines) {
        leftContentHeight += doc.heightOfString(line, { width: leftWidth - 16 }) + 2;
      }
      const issuerAddr = formatAddressLines(h.issuerAddressSnapshot).join(', ');
      if (issuerAddr) {
        leftContentHeight += doc.heightOfString(`From: ${issuerAddr}`, { width: leftWidth - 16 }) + 4;
      }

      const rightContentHeight = 22 + metaLines.length * 13 + 6;
      const boxHeight = Math.max(leftContentHeight, rightContentHeight, 96);

      doc
        .rect(PAGE_MARGIN, y, leftWidth, boxHeight)
        .fillAndStroke('#F8FAFC', '#CBD5E1');
      doc
        .rect(rightX, y, rightWidth, boxHeight)
        .fillAndStroke('#F8FAFC', '#CBD5E1');

      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor('#334155')
        .text('PREPARED FOR (CUSTOMER)', PAGE_MARGIN + 8, y + 7);
      let cy = y + 20;
      customerLines.forEach((line, idx) => {
        doc
          .font(idx === 0 ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(idx === 0 ? 9 : 8)
          .fillColor('#0F172A')
          .text(line, PAGE_MARGIN + 8, cy, { width: leftWidth - 16 });
        cy += doc.heightOfString(line, { width: leftWidth - 16 }) + 2;
      });
      if (issuerAddr) {
        doc
          .font('Helvetica')
          .fontSize(7.2)
          .fillColor('#475569')
          .text(`Issued From: ${issuerAddr}`, PAGE_MARGIN + 8, cy + 2, { width: leftWidth - 16 });
      }

      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor('#334155')
        .text('QUOTATION DETAILS', rightX + 8, y + 7);
      let my = y + 20;
      for (const [k, v] of metaLines) {
        doc.font('Helvetica-Bold').fontSize(7.8).fillColor('#475569').text(`${k}:`, rightX + 8, my, { width: 82 });
        doc.font('Helvetica').fontSize(7.8).fillColor('#0F172A').text(v, rightX + 92, my, {
          width: rightWidth - 100,
          ellipsis: true,
        });
        my += 13;
      }

      return y + boxHeight + 12;
    };

    const drawTableHeaderRow = (
      columns: readonly TableColumnDef[],
      y: number,
      fillHex = '#1E293B',
    ): number => {
      const rowHeight = 20;
      doc.rect(PAGE_MARGIN, y, CONTENT_WIDTH, rowHeight).fill(fillHex);
      let x = PAGE_MARGIN;
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#FFFFFF');
      for (const col of columns) {
        doc.text(col.label, x + 3, y + 6, {
          width: col.width - 6,
          align: col.align,
        });
        x += col.width;
      }
      return y + rowHeight;
    };

    const renderQuotationLineItems = (startY: number): number => {
      const currency = detail.header.currencyCode;
      let y = drawTableHeaderRow(QUOTATION_ITEM_COLUMNS, startY);

      for (let i = 0; i < detail.items.length; i++) {
        const item = detail.items[i]!;
        const descParts: string[] = [
          `${sanitizePdfText(item.customerPartNumber, { allowNewlines: false, maxLength: 80 })} — ${sanitizePdfText(item.partName, { allowNewlines: false, maxLength: 140 })}`,
        ];
        if (item.drawingReference || item.drawingRevisionCode) {
          descParts.push(
            `Dwg: ${sanitizePdfText(item.drawingReference ?? '-', { allowNewlines: false, maxLength: 60 })}${item.drawingRevisionCode ? ` (Rev ${sanitizePdfText(item.drawingRevisionCode, { allowNewlines: false, maxLength: 20 })})` : ''}`,
          );
        }
        if (item.frozenDescription) {
          descParts.push(
            sanitizePdfText(item.frozenDescription, { allowNewlines: true, maxLength: 900 }),
          );
        }
        if (item.commercialNotes) {
          descParts.push(
            `Note: ${sanitizePdfText(item.commercialNotes, { allowNewlines: true, maxLength: 400 })}`,
          );
        }
        const descText = descParts.join('\n');

        doc.font('Helvetica').fontSize(7.5);
        const descHeight = doc.heightOfString(descText, {
          width: QUOTATION_ITEM_COLUMNS[1]!.width - 6,
        });
        const rowHeight = Math.max(20, descHeight + 8);

        if (y + rowHeight > USABLE_BOTTOM) {
          y = startContinuationPage('Commercial Quotation (Items Cont.)');
          y = drawTableHeaderRow(QUOTATION_ITEM_COLUMNS, y);
        }

        if (i % 2 === 1) {
          doc.rect(PAGE_MARGIN, y, CONTENT_WIDTH, rowHeight).fill('#F8FAFC');
        }
        doc
          .rect(PAGE_MARGIN, y, CONTENT_WIDTH, rowHeight)
          .strokeColor('#E2E8F0')
          .lineWidth(0.5)
          .stroke();

        const values: string[] = [
          String(item.lineNumber),
          descText,
          sanitizePdfText(item.hsnSacCode ?? '-', { allowNewlines: false, maxLength: 16 }),
          `${formatFixedDecimalDisplay(item.quotedQuantity, { scale: 3, minDecimals: 0, indianGrouping: currency === 'INR' })} ${sanitizePdfText(item.uom, { allowNewlines: false, maxLength: 16 })}`,
          formatFixedDecimalDisplay(item.unitSellingPrice, {
            scale: 4,
            minDecimals: 2,
            indianGrouping: currency === 'INR',
          }),
          formatFixedDecimalDisplay(item.lineDiscountPct, {
            scale: 4,
            minDecimals: 2,
            indianGrouping: false,
          }),
          formatFixedDecimalDisplay(item.gstRatePct, {
            scale: 4,
            minDecimals: 2,
            indianGrouping: false,
          }),
          formatFixedDecimalDisplay(item.taxableAmount, {
            scale: 4,
            minDecimals: 2,
            indianGrouping: currency === 'INR',
          }),
          formatFixedDecimalDisplay(item.lineTotal, {
            scale: 4,
            minDecimals: 2,
            indianGrouping: currency === 'INR',
          }),
        ];

        let x = PAGE_MARGIN;
        doc.fillColor('#0F172A');
        QUOTATION_ITEM_COLUMNS.forEach((col, colIdx) => {
          doc.font(colIdx === 8 ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5);
          doc.text(values[colIdx]!, x + 3, y + 4, {
            width: col.width - 6,
            align: col.align,
          });
          x += col.width;
        });

        y += rowHeight;

        // Render itemized charges attached to this quotation line cleanly underneath
        for (const charge of item.charges) {
          const chargeDesc = `+ ${formatChargeCategoryLabel(charge.chargeCategory)}: ${sanitizePdfText(charge.description, { allowNewlines: false, maxLength: 160 })} (${charge.taxTreatment}${charge.discountEligible ? ', Discount Eligible' : ''})`;
          doc.font('Helvetica').fontSize(7);
          const chDescHeight = doc.heightOfString(chargeDesc, {
            width: QUOTATION_ITEM_COLUMNS[1]!.width - 6,
          });
          const chHeight = Math.max(16, chDescHeight + 6);
          if (y + chHeight > USABLE_BOTTOM) {
            y = startContinuationPage('Commercial Quotation (Charges Cont.)');
            y = drawTableHeaderRow(QUOTATION_ITEM_COLUMNS, y);
          }

          doc.rect(PAGE_MARGIN, y, CONTENT_WIDTH, chHeight).fill('#F1F5F9');
          doc
            .rect(PAGE_MARGIN, y, CONTENT_WIDTH, chHeight)
            .strokeColor('#E2E8F0')
            .lineWidth(0.5)
            .stroke();

          const chValues: string[] = [
            '',
            chargeDesc,
            sanitizePdfText(charge.hsnSacCode ?? '-', { allowNewlines: false, maxLength: 16 }),
            '1 Lot',
            formatFixedDecimalDisplay(charge.amount, {
              scale: 4,
              minDecimals: 2,
              indianGrouping: currency === 'INR',
            }),
            charge.discountEligible ? 'Prorated' : '0.00',
            formatFixedDecimalDisplay(charge.gstRatePct, {
              scale: 4,
              minDecimals: 2,
              indianGrouping: false,
            }),
            formatFixedDecimalDisplay(charge.taxableAmount, {
              scale: 4,
              minDecimals: 2,
              indianGrouping: currency === 'INR',
            }),
            formatFixedDecimalDisplay(charge.chargeTotal, {
              scale: 4,
              minDecimals: 2,
              indianGrouping: currency === 'INR',
            }),
          ];

          let cx = PAGE_MARGIN;
          doc.fillColor('#334155').font('Helvetica').fontSize(7);
          QUOTATION_ITEM_COLUMNS.forEach((col, colIdx) => {
            doc.text(chValues[colIdx]!, cx + 3, y + 3, {
              width: col.width - 6,
              align: col.align,
            });
            cx += col.width;
          });
          y += chHeight;
        }
      }

      return y + 10;
    };

    const renderTotalsBlock = (startY: number): number => {
      const h = detail.header;
      const c = h.currencyCode;
      const rows: Array<[string, string, boolean?]> = [
        ['Lines Subtotal', formatCurrency(h.linesSubtotal, c)],
      ];
      if (parseFixedBigInt(h.oneTimeToolingSubtotal, 4) > 0n) {
        rows.push(['One-Time Tooling Subtotal', formatCurrency(h.oneTimeToolingSubtotal, c)]);
      }
      if (parseFixedBigInt(h.oneTimeChargesSubtotal, 4) > 0n) {
        rows.push(['One-Time Other Charges Subtotal', formatCurrency(h.oneTimeChargesSubtotal, c)]);
      }
      if (parseFixedBigInt(h.discountTotal, 4) > 0n || h.headerDiscountType !== 'NONE') {
        rows.push([
          `Header Discount (${h.headerDiscountType === 'PERCENTAGE' ? `${h.headerDiscountValue}%` : h.headerDiscountType})`,
          `- ${formatCurrency(h.discountTotal, c)}`,
        ]);
      }
      rows.push(['Taxable Subtotal', formatCurrency(h.taxableSubtotal, c)]);

      if (h.taxRegime === 'GST') {
        if (h.gstSupplyType === 'INTRA_STATE') {
          rows.push(['CGST Total', formatCurrency(h.cgstTotal, c)]);
          rows.push(['SGST Total', formatCurrency(h.sgstTotal, c)]);
        } else if (h.gstSupplyType === 'INTER_STATE') {
          rows.push(['IGST Total', formatCurrency(h.igstTotal, c)]);
        } else {
          rows.push([`Tax (${formatGstSupplyLabel(h.gstSupplyType)})`, formatCurrency(h.taxTotal, c)]);
        }
      } else if (parseFixedBigInt(h.taxTotal, 4) > 0n || h.taxRegime === 'VAT') {
        rows.push([`${h.taxRegime} Tax Total`, formatCurrency(h.taxTotal, c)]);
      }

      if (parseFixedBigInt(h.roundingAdjustment, 4) !== 0n) {
        rows.push(['Rounding Adjustment', formatCurrency(h.roundingAdjustment, c, 4)]);
      }
      rows.push(['GRAND TOTAL', formatCurrency(h.grandTotal, c), true]);

      const wordsText = `Amount in Words: ${formatAmountInWords(h.grandTotal, c)}`;
      const summaryWidth = 250;
      const leftNoteWidth = CONTENT_WIDTH - summaryWidth - 12;
      doc.font('Helvetica').fontSize(8);
      const wordsHeight = doc.heightOfString(wordsText, { width: leftNoteWidth - 14 });
      const blockHeight = Math.max(rows.length * 15 + 14, wordsHeight + 36);

      let y = startY;
      if (y + blockHeight > USABLE_BOTTOM) {
        y = startContinuationPage('Financial Summary');
      }

      // Left box: Amount in words + Calculation integrity fingerprint
      doc
        .rect(PAGE_MARGIN, y, leftNoteWidth, blockHeight)
        .fillAndStroke('#F8FAFC', '#CBD5E1');
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor('#0F172A')
        .text(wordsText, PAGE_MARGIN + 8, y + 8, { width: leftNoteWidth - 16 });
      if (h.calculationHash) {
        doc
          .font('Helvetica')
          .fontSize(7)
          .fillColor('#64748B')
          .text(
            `Integrity Digest (SHA-256):\n${h.calculationHash}`,
            PAGE_MARGIN + 8,
            y + 16 + wordsHeight,
            { width: leftNoteWidth - 16 },
          );
      }

      // Right box: Monetary totals
      const boxX = PAGE_MARGIN + CONTENT_WIDTH - summaryWidth;
      doc
        .rect(boxX, y, summaryWidth, blockHeight)
        .fillAndStroke('#FFFFFF', '#94A3B8');

      let ry = y + 8;
      for (const [label, value, isGrand] of rows) {
        if (isGrand) {
          doc.rect(boxX + 1, ry - 2, summaryWidth - 2, 18).fill('#0F172A');
          doc.font('Helvetica-Bold').fontSize(9).fillColor('#FFFFFF');
          doc.text(label, boxX + 8, ry + 2, { width: summaryWidth * 0.55 - 8 });
          doc.text(value, boxX + summaryWidth * 0.45, ry + 2, {
            width: summaryWidth * 0.55 - 8,
            align: 'right',
          });
          ry += 18;
        } else {
          doc.font('Helvetica').fontSize(8).fillColor('#334155');
          doc.text(label, boxX + 8, ry, { width: summaryWidth * 0.55 - 8 });
          doc.font('Helvetica-Bold').fontSize(8).fillColor('#0F172A');
          doc.text(value, boxX + summaryWidth * 0.45, ry, {
            width: summaryWidth * 0.55 - 8,
            align: 'right',
          });
          ry += 15;
        }
      }

      return y + blockHeight + 14;
    };

    const renderTermsSection = (startY: number): number => {
      let y = startY;
      const drawTermsHeader = (cont: boolean) => {
        doc
          .font('Helvetica-Bold')
          .fontSize(9.5)
          .fillColor('#0F172A')
          .text(
            cont ? 'COMMERCIAL TERMS & CONDITIONS (CONT.)' : 'COMMERCIAL TERMS & CONDITIONS',
            PAGE_MARGIN,
            y,
          );
        y += 14;
        doc
          .moveTo(PAGE_MARGIN, y)
          .lineTo(PAGE_MARGIN + CONTENT_WIDTH, y)
          .strokeColor('#CBD5E1')
          .lineWidth(0.75)
          .stroke();
        y += 6;
      };

      if (y + 38 > USABLE_BOTTOM) {
        y = startContinuationPage('Commercial Terms & Conditions');
      }
      drawTermsHeader(false);

      if (detail.terms.length === 0) {
        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor('#64748B')
          .text('No commercial terms specified on this draft quotation.', PAGE_MARGIN, y);
        return y + 16;
      }

      for (const term of detail.terms) {
        const heading = `${term.clauseOrder}. [${sanitizePdfText(term.category, { allowNewlines: false })}] ${sanitizePdfText(term.title, { allowNewlines: false, maxLength: 160 })}`;
        const body = sanitizePdfText(term.body, { allowNewlines: true, maxLength: 3000 });
        doc.font('Helvetica-Bold').fontSize(8);
        const hHeight = doc.heightOfString(heading, { width: CONTENT_WIDTH - 8 });
        doc.font('Helvetica').fontSize(7.8);
        const bHeight = doc.heightOfString(body, { width: CONTENT_WIDTH - 16 });
        const clauseHeight = hHeight + bHeight + 8;

        if (y + clauseHeight > USABLE_BOTTOM) {
          y = startContinuationPage('Commercial Terms & Conditions');
          drawTermsHeader(true);
        }

        doc
          .font('Helvetica-Bold')
          .fontSize(8)
          .fillColor('#1E293B')
          .text(heading, PAGE_MARGIN + 2, y, { width: CONTENT_WIDTH - 4 });
        y += hHeight + 2;
        doc
          .font('Helvetica')
          .fontSize(7.8)
          .fillColor('#334155')
          .text(body, PAGE_MARGIN + 10, y, { width: CONTENT_WIDTH - 14 });
        y += bHeight + 6;
      }

      return y + 8;
    };

    const renderAnnexureSchedules = (startY: number): number => {
      const currency = detail.header.currencyCode;
      const indian = currency.toUpperCase() === 'INR';
      let y = startY;

      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor('#0F172A')
        .text('SCHEDULE A — HSN / SAC & TAX BREAKDOWN', PAGE_MARGIN, y);
      y += 15;
      y = drawTableHeaderRow(ANNEXURE_TAX_COLUMNS, y);

      // Group deterministically by HSN/SAC + treatment + rate from frozen line items & charges
      interface TaxBucket {
        hsn: string;
        treatment: string;
        rate: string;
        taxableScaled4: bigint;
        taxScaled4: bigint;
      }
      const buckets = new Map<string, TaxBucket>();
      const addEntry = (
        hsn: string | null,
        treatment: string,
        ratePct: string,
        taxableAmt: string,
        taxAmt: string,
      ) => {
        const hsnKey = sanitizePdfText(hsn ?? 'UNCLASSIFIED', { allowNewlines: false, maxLength: 16 });
        const key = `${hsnKey}|${treatment}|${ratePct}`;
        const existing = buckets.get(key) ?? {
          hsn: hsnKey,
          treatment,
          rate: ratePct,
          taxableScaled4: 0n,
          taxScaled4: 0n,
        };
        existing.taxableScaled4 += computePdfChecksumInputSafeNumber(taxableAmt);
        existing.taxScaled4 += computePdfChecksumInputSafeNumber(taxAmt);
        buckets.set(key, existing);
      };

      const deriveItemTaxTreatment = (item: QuotationItemRecord): string => {
        if (detail.header.gstSupplyType === 'EXPORT_ZERO_RATED') {
          return 'EXPORT_ZERO_RATED';
        }
        if (
          detail.header.gstSupplyType === 'EXEMPT' ||
          detail.header.taxRegime === 'NONE' ||
          parseFixedBigInt(item.gstRatePct, 4) === 0n
        ) {
          return 'EXEMPT';
        }
        return 'TAXABLE';
      };

      for (const item of detail.items) {
        addEntry(
          item.hsnSacCode,
          deriveItemTaxTreatment(item),
          item.gstRatePct,
          item.taxableAmount,
          item.taxAmount,
        );
        for (const ch of item.charges) {
          addEntry(ch.hsnSacCode, ch.taxTreatment, ch.gstRatePct, ch.taxableAmount, ch.taxAmount);
        }
      }

      const sortedBuckets = [...buckets.values()].sort((a, b) =>
        `${a.hsn}|${a.rate}`.localeCompare(`${b.hsn}|${b.rate}`),
      );
      const isIntra = detail.header.gstSupplyType === 'INTRA_STATE';
      const isInter = detail.header.gstSupplyType === 'INTER_STATE';

      sortedBuckets.forEach((b, idx) => {
        const halfTax = b.taxScaled4 / 2n;
        const cgst = isIntra ? halfTax : 0n;
        const sgst = isIntra ? b.taxScaled4 - halfTax : 0n;
        const igst = isInter ? b.taxScaled4 : 0n;
        const rowHeight = 18;
        if (y + rowHeight > USABLE_BOTTOM) {
          y = startContinuationPage('Commercial Annexure (Tax Schedule Cont.)');
          y = drawTableHeaderRow(ANNEXURE_TAX_COLUMNS, y);
        }
        if (idx % 2 === 1) {
          doc.rect(PAGE_MARGIN, y, CONTENT_WIDTH, rowHeight).fill('#F8FAFC');
        }
        doc
          .rect(PAGE_MARGIN, y, CONTENT_WIDTH, rowHeight)
          .strokeColor('#E2E8F0')
          .lineWidth(0.5)
          .stroke();

        const vals = [
          b.hsn,
          b.treatment,
          formatFixedDecimalDisplay(b.rate, { scale: 4, minDecimals: 2, indianGrouping: false }),
          formatScaled4AsFixed2Or4(b.taxableScaled4, indian),
          formatScaled4AsFixed2Or4(cgst, indian),
          formatScaled4AsFixed2Or4(sgst, indian),
          formatScaled4AsFixed2Or4(igst, indian),
          formatScaled4AsFixed2Or4(b.taxScaled4, indian),
        ];

        let x = PAGE_MARGIN;
        doc.font('Helvetica').fontSize(7.5).fillColor('#0F172A');
        ANNEXURE_TAX_COLUMNS.forEach((col, cIdx) => {
          doc.text(vals[cIdx]!, x + 3, y + 5, { width: col.width - 6, align: col.align });
          x += col.width;
        });
        y += rowHeight;
      });

      y += 14;
      if (y + 42 > USABLE_BOTTOM) {
        y = startContinuationPage('Commercial Annexure (Line & Charge Schedule)');
      }
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor('#0F172A')
        .text('SCHEDULE B — ITEMIZED LINE PRICING & ONE-TIME COMMERCIAL CHARGES', PAGE_MARGIN, y);
      y += 14;
      y = renderQuotationLineItems(y);
      y = renderTotalsBlock(y);
      y = renderTermsSection(y);
      return y;
    };

    const renderSignatoryBlock = (startY: number): void => {
      let y = startY;
      if (y + 62 > USABLE_BOTTOM) {
        y = startContinuationPage('Signatory & Confirmation');
      }
      doc
        .rect(PAGE_MARGIN, y, CONTENT_WIDTH, 54)
        .fillAndStroke('#F8FAFC', '#CBD5E1');
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor('#0F172A')
        .text(
          `For ${sanitizePdfText(detail.header.issuerLegalNameSnapshot, { allowNewlines: false, maxLength: 90 })}`,
          PAGE_MARGIN + 10,
          y + 8,
        );
      doc
        .font('Helvetica')
        .fontSize(7.5)
        .fillColor('#475569')
        .text(
          'Authorized Commercial Signatory\nAll commercial prices, taxes, and terms reflect frozen ERP quotation records.',
          PAGE_MARGIN + 10,
          y + 24,
          { width: CONTENT_WIDTH - 20 },
        );
    };

    // Execute primary layout
    const afterBannerY = drawHeaderBanner();
    const afterBodyY =
      documentKind === 'COMMERCIAL_ANNEXURE'
        ? renderAnnexureSchedules(afterBannerY)
        : renderTermsSection(renderTotalsBlock(renderQuotationLineItems(afterBannerY)));
    renderSignatoryBlock(afterBodyY);

    assertPageLimit();

    // Stamp consistent page numbers and reference footer across all buffered pages
    const pageRange = doc.bufferedPageRange();
    const totalPages = pageRange.count;
    for (let i = 0; i < totalPages; i++) {
      doc.switchToPage(pageRange.start + i);
      const footerY = A4_HEIGHT - PAGE_MARGIN - 20;
      doc
        .moveTo(PAGE_MARGIN, footerY)
        .lineTo(PAGE_MARGIN + CONTENT_WIDTH, footerY)
        .strokeColor('#CBD5E1')
        .lineWidth(0.5)
        .stroke();

      doc
        .font('Helvetica')
        .fontSize(7.2)
        .fillColor('#64748B')
        .text(
          `${sanitizePdfText(detail.header.displayNumber, { allowNewlines: false })}  |  ${documentKind}  |  Generated: ${generatedAt.toISOString()}`,
          PAGE_MARGIN,
          footerY + 5,
          { width: CONTENT_WIDTH * 0.72 },
        );
      doc
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .fillColor('#334155')
        .text(`Page ${i + 1} of ${totalPages}`, PAGE_MARGIN + CONTENT_WIDTH * 0.72, footerY + 5, {
          width: CONTENT_WIDTH * 0.28,
          align: 'right',
        });
    }

    doc.end();
    const buffer = await bufferPromise;

    return {
      documentKind,
      fileName,
      mimeType: 'application/pdf',
      buffer,
      pageCount: totalPages,
    };
  }
}

export const quotationPdfService = new QuotationPdfService();
