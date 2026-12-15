import PDFDocument from 'pdfkit';
import { ApiError } from '../../utils/ApiError.js';
import {
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
  sanitizePdfText,
} from '../quotations/quotationPdf.service.js';
import type { SalesOrderDetailRecord } from './salesOrder.repository.js';

export interface RenderedSalesOrderPdfResult {
  fileName: string;
  mimeType: 'application/pdf';
  buffer: Buffer;
  pageCount: number;
}

export function buildSafeSalesOrderPdfFilename(displayNumber: string, isPreview = false): string {
  const safeToken =
    displayNumber
      .trim()
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'SALES-ORDER';
  return isPreview
    ? `Sales-Order-${safeToken}-Preview.pdf`
    : `Sales-Order-Confirmation-${safeToken}.pdf`;
}

export class SalesOrderPdfService {
  async renderSalesOrderConfirmationPdf(
    detail: SalesOrderDetailRecord,
    options: { isPreview?: boolean; generatedAt?: Date } = {},
  ): Promise<RenderedSalesOrderPdfResult> {
    const isPreview = options.isPreview === true;
    const generatedAt = options.generatedAt ?? new Date();
    const { header, items, terms } = detail;
    const fileName = buildSafeSalesOrderPdfFilename(header.displayNumber, isPreview);

    const doc = new PDFDocument({
      size: 'A4',
      margin: 36,
      bufferPages: true,
      compress: false,
      info: {
        Title: `Sales Order ${sanitizePdfText(header.displayNumber, { allowNewlines: false })}`,
        Author: sanitizePdfText(header.issuerLegalNameSnapshot, { allowNewlines: false }),
        Subject: 'Sales Order Confirmation',
        Creator: 'Rollamo Engineering ERP',
        CreationDate: generatedAt,
      },
    });

    const chunks: Buffer[] = [];
    let totalBytes = 0;

    const bufferPromise = new Promise<Buffer>((resolve, reject) => {
      doc.on('data', (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > MAX_PDF_BYTES) {
          doc.destroy();
          reject(ApiError.badRequest('Rendered Sales Order PDF exceeded maximum allowed size'));
          return;
        }
        chunks.push(chunk);
      });
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));
    });

    try {
      doc
        .font('Helvetica-Bold')
        .fontSize(15)
        .fillColor('#1E1F22')
        .text(sanitizePdfText(header.issuerLegalNameSnapshot, { allowNewlines: false }));

      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#5C5F66')
        .text(
          `GSTIN: ${sanitizePdfText(header.issuerGstinSnapshot ?? 'N/A', { allowNewlines: false })} | State: ${sanitizePdfText(header.issuerStateSnapshot ?? 'N/A', { allowNewlines: false })}`,
        );

      doc.moveDown(0.75);
      doc
        .font('Helvetica-Bold')
        .fontSize(13)
        .fillColor('#1E1F22')
        .text(
          isPreview
            ? `SALES ORDER PREVIEW: ${sanitizePdfText(header.displayNumber, { allowNewlines: false })}`
            : `SALES ORDER CONFIRMATION: ${sanitizePdfText(header.displayNumber, { allowNewlines: false })}`,
        );

      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#1E1F22')
        .text(`Order Date: ${header.orderDate} | Status: ${header.status}`)
        .text(
          `Source Quotation: ${sanitizePdfText(header.quotationDisplayNumberSnapshot, { allowNewlines: false })} | Customer PO: ${sanitizePdfText(header.customerPoNumber ?? 'Pending', { allowNewlines: false })} (${header.customerPoDate ?? 'N/A'})`,
        )
        .text(
          `Customer: ${sanitizePdfText(header.customerNameSnapshot, { allowNewlines: false })} (GSTIN: ${sanitizePdfText(header.customerGstinSnapshot ?? 'N/A', { allowNewlines: false })})`,
        );

      if (header.customerInstructions) {
        doc.text(
          `Customer Instructions: ${sanitizePdfText(header.customerInstructions, { allowNewlines: false, maxLength: 300 })}`,
        );
      }

      doc.moveDown(0.75);
      doc.font('Helvetica-Bold').fontSize(10).text('Order Line Items');
      doc.moveDown(0.25);

      for (const item of items) {
        if (doc.y > 740) {
          doc.addPage();
        }
        doc
          .font('Helvetica-Bold')
          .fontSize(9)
          .text(
            `#${item.lineNumber} ${sanitizePdfText(item.customerPartNumber, { allowNewlines: false })} - ${sanitizePdfText(item.partName, { allowNewlines: false })}`,
          );
        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor('#333333')
          .text(
            `Qty: ${item.orderedQuantity} ${sanitizePdfText(item.uom, { allowNewlines: false })} | Unit Price: ${header.currencyCode} ${item.unitSellingPrice} | Disc: ${item.lineDiscountPct}% | HSN/SAC: ${sanitizePdfText(item.hsnSacCode ?? 'N/A', { allowNewlines: false })} | GST: ${item.gstRatePct}% | Line Total: ${header.currencyCode} ${item.lineTotal}`,
          );
        if (item.deliverySchedules.length > 0) {
          const schedSummary = item.deliverySchedules
            .map(
              (s) =>
                `Sch#${s.scheduleNumber}: ${s.scheduledQuantity} req ${s.requestedDeliveryDate}`,
            )
            .join('; ');
          doc.text(`Schedules: ${sanitizePdfText(schedSummary, { allowNewlines: false })}`);
        }
        doc.moveDown(0.35);
      }

      doc.moveDown(0.5);
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor('#1E1F22')
        .text('Financial Summary');
      doc
        .font('Helvetica')
        .fontSize(9)
        .text(`Lines Subtotal: ${header.currencyCode} ${header.linesSubtotal}`)
        .text(
          `One-Time Tooling / Charges: ${header.currencyCode} ${header.oneTimeToolingSubtotal} / ${header.oneTimeChargesSubtotal}`,
        )
        .text(`Header Discount: ${header.currencyCode} ${header.discountTotal}`)
        .text(`Taxable Subtotal: ${header.currencyCode} ${header.taxableSubtotal}`)
        .text(
          `GST Breakdown (CGST / SGST / IGST): ${header.cgstTotal} / ${header.sgstTotal} / ${header.igstTotal} (Total Tax: ${header.taxTotal})`,
        )
        .text(`Rounding Adjustment: ${header.currencyCode} ${header.roundingAdjustment}`);
      doc
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .text(`Grand Total: ${header.currencyCode} ${header.grandTotal}`);

      if (terms.length > 0) {
        doc.moveDown(0.6);
        doc.font('Helvetica-Bold').fontSize(10).text('Commercial Terms & Conditions');
        doc.font('Helvetica').fontSize(8.5);
        for (const t of terms) {
          if (doc.y > 760) doc.addPage();
          doc.text(
            `${t.clauseOrder}. [${t.category}] ${sanitizePdfText(t.title, { allowNewlines: false })}: ${sanitizePdfText(t.body, { allowNewlines: false, maxLength: 500 })}`,
          );
        }
      }

      const range = doc.bufferedPageRange();
      if (range.count > MAX_PDF_PAGES) {
        doc.destroy();
        throw ApiError.badRequest(
          `Rendered Sales Order PDF exceeds maximum page limit (${MAX_PDF_PAGES})`,
        );
      }

      doc.end();
      const buffer = await bufferPromise;
      return {
        fileName,
        mimeType: 'application/pdf',
        buffer,
        pageCount: range.count,
      };
    } catch (err) {
      if (!doc.closed) {
        doc.destroy();
      }
      throw err;
    }
  }
}

export const salesOrderPdfService = new SalesOrderPdfService();
