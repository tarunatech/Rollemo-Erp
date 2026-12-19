import PDFDocument from 'pdfkit';
import type { CocSummarySnapshot } from '../../database/schema/quality.schema.js';
import { ApiError } from '../../utils/ApiError.js';
import { MAX_PDF_BYTES, MAX_PDF_PAGES, sanitizePdfText } from '../quotations/quotationPdf.service.js';

const A4_WIDTH = 595.28;
const PAGE_MARGIN = 38;
const CONTENT_WIDTH = A4_WIDTH - PAGE_MARGIN * 2;

export function buildSafeQualityCocFilename(certificateNumber: string, revisionNumber: number): string {
  const safeNo = sanitizePdfText(certificateNumber, { allowNewlines: false, maxLength: 60 }).replace(
    /[^A-Za-z0-9._-]/g,
    '_',
  );
  return `${safeNo || 'COC'}_Rev${revisionNumber}.pdf`;
}

export async function renderCertificateOfConformancePdfBuffer(params: {
  organizationName: string;
  certificateNumber: string;
  revisionNumber: number;
  summary: CocSummarySnapshot;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: PAGE_MARGIN, bufferPages: true });
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    doc.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_PDF_BYTES) {
        doc.end();
        reject(ApiError.badRequest('Generated Certificate of Conformance PDF exceeded byte ceiling'));
        return;
      }
      chunks.push(chunk);
    });

    doc.on('end', () => {
      const pageCount = doc.bufferedPageRange().count;
      if (pageCount > MAX_PDF_PAGES) {
        reject(ApiError.badRequest('Generated Certificate of Conformance PDF exceeded page ceiling'));
        return;
      }
      resolve(Buffer.concat(chunks));
    });

    doc.on('error', (err) => reject(err));

    // Rollamo Charcoal & Gold Header Banner
    doc.rect(PAGE_MARGIN, 36, CONTENT_WIDTH, 58).fill('#1E1F22');
    doc.rect(PAGE_MARGIN, 94, CONTENT_WIDTH, 4).fill('#F5B800');

    doc
      .fillColor('#F5B800')
      .font('Helvetica-Bold')
      .fontSize(15)
      .text(sanitizePdfText(params.organizationName, { allowNewlines: false }), PAGE_MARGIN + 14, 48);

    doc
      .fillColor('#FFFFFF')
      .font('Helvetica')
      .fontSize(9.5)
      .text('ISO 9001:2015 • CERTIFICATE OF CONFORMANCE (COC)', PAGE_MARGIN + 14, 70);

    doc
      .fillColor('#F5B800')
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(
        `${sanitizePdfText(params.certificateNumber, { allowNewlines: false })} (Rev ${params.revisionNumber})`,
        PAGE_MARGIN + CONTENT_WIDTH - 210,
        56,
        { width: 196, align: 'right' },
      );

    let y = 114;
    doc.fillColor('#1E1F22').font('Helvetica-Bold').fontSize(11).text('LOT & TRACEABILITY SUMMARY', PAGE_MARGIN, y);
    y += 18;

    const metaRows: Array<[string, string, string, string]> = [
      [
        'Work Order #',
        params.summary.workOrderNumber,
        'Final Inspection #',
        params.summary.inspectionNumber,
      ],
      [
        'Part Number',
        params.summary.partNumber,
        'Lot / Batch #',
        params.summary.lotNumber ?? 'N/A',
      ],
      [
        'Part Description',
        params.summary.partDescription,
        'Certified Quantity',
        `${params.summary.certifiedQty} ${params.summary.uom}`,
      ],
      [
        'Sales Order #',
        params.summary.salesOrderNumber ?? 'Internal / Stock',
        'Customer',
        params.summary.customerName ?? 'Rollamo Internal',
      ],
    ];

    for (const [l1, v1, l2, v2] of metaRows) {
      doc.rect(PAGE_MARGIN, y, CONTENT_WIDTH, 22).strokeColor('#D9D6CE').lineWidth(0.75).stroke();
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#5C5F66').text(l1, PAGE_MARGIN + 6, y + 7, { width: 88 });
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#1E1F22')
        .text(sanitizePdfText(v1, { allowNewlines: false, maxLength: 100 }), PAGE_MARGIN + 96, y + 7, { width: 162 });
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#5C5F66')
        .text(l2, PAGE_MARGIN + 266, y + 7, { width: 96 });
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#1E1F22')
        .text(sanitizePdfText(v2, { allowNewlines: false, maxLength: 100 }), PAGE_MARGIN + 366, y + 7, { width: 146 });
      y += 22;
    }

    y += 18;
    doc
      .fillColor('#1E1F22')
      .font('Helvetica-Bold')
      .fontSize(11)
      .text('INSPECTION CHARACTERISTICS & METROLOGY CONFORMANCE', PAGE_MARGIN, y);
    y += 16;

    // Table Header
    doc.rect(PAGE_MARGIN, y, CONTENT_WIDTH, 20).fill('#1E1F22');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8);
    doc.text('Characteristic', PAGE_MARGIN + 6, y + 6, { width: 160 });
    doc.text('Specification / Tolerance', PAGE_MARGIN + 170, y + 6, { width: 140 });
    doc.text('Measured Summary', PAGE_MARGIN + 314, y + 6, { width: 130 });
    doc.text('Result', PAGE_MARGIN + 448, y + 6, { width: 64, align: 'right' });
    y += 20;

    if (params.summary.measurementSummary.length === 0) {
      doc.rect(PAGE_MARGIN, y, CONTENT_WIDTH, 24).strokeColor('#D9D6CE').stroke();
      doc
        .fillColor('#5C5F66')
        .font('Helvetica')
        .fontSize(8.5)
        .text('Approved under visual / attribute quality gate verification.', PAGE_MARGIN + 8, y + 8);
      y += 24;
    } else {
      for (const row of params.summary.measurementSummary) {
        if (y > 720) {
          doc.addPage();
          y = PAGE_MARGIN;
        }
        const specStr =
          row.lowerLimit !== null && row.upperLimit !== null
            ? `${row.lowerLimit} .. ${row.upperLimit} ${row.uom ?? ''}`.trim()
            : row.specificationText ?? 'PASS/FAIL';
        doc.rect(PAGE_MARGIN, y, CONTENT_WIDTH, 20).strokeColor('#D9D6CE').stroke();
        doc
          .fillColor('#1E1F22')
          .font('Helvetica')
          .fontSize(8.5)
          .text(sanitizePdfText(row.characteristicName, { allowNewlines: false, maxLength: 60 }), PAGE_MARGIN + 6, y + 6, {
            width: 160,
          });
        doc.text(sanitizePdfText(specStr, { allowNewlines: false, maxLength: 48 }), PAGE_MARGIN + 170, y + 6, {
          width: 140,
        });
        doc.text(sanitizePdfText(row.measuredSummary, { allowNewlines: false, maxLength: 48 }), PAGE_MARGIN + 314, y + 6, {
          width: 130,
        });
        doc
          .font('Helvetica-Bold')
          .fillColor(row.isWithinTolerance ? '#15803D' : '#B91C1C')
          .text(row.isWithinTolerance ? 'CONFORMING' : 'NON-CONFORMING', PAGE_MARGIN + 448, y + 6, {
            width: 64,
            align: 'right',
          });
        y += 20;
      }
    }

    y += 24;
    doc
      .fillColor('#1E1F22')
      .font('Helvetica')
      .fontSize(9)
      .text(
        'This certifies that the parts/lot described above were manufactured, inspected, and tested in accordance with applicable drawings, tolerances, and ISO 9001:2015 Quality Management controls.',
        PAGE_MARGIN,
        y,
        { width: CONTENT_WIDTH },
      );

    y += 42;
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#1E1F22').text('Authorized Quality Release:', PAGE_MARGIN, y);
    doc
      .font('Helvetica')
      .fontSize(9)
      .text(
        `${sanitizePdfText(params.summary.issuedByName, { allowNewlines: false })} • Issued: ${sanitizePdfText(params.summary.issuedAtIso, { allowNewlines: false })}`,
        PAGE_MARGIN,
        y + 14,
      );

    doc.end();
  });
}
