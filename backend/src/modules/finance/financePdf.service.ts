import PDFDocument from 'pdfkit';
import type {
  FinanceAddressSnapshot,
  FinanceBankDetailsSnapshot,
} from '../../database/schema/finance.schema.js';
import { divHalfUp, formatScaled, parseDecimalScaled } from '../costing/costing.calculator.js';

export interface PrintableSalesInvoiceInput {
  header: {
    invoiceNumber: string;
    invoiceType: 'DOMESTIC_GST' | 'EXPORT_COMMERCIAL';
    exportTaxTreatment: 'LUT_ZERO_RATED' | 'IGST_PAID' | null;
    status: string;
    invoiceDate: string;
    dueDate: string | null;
    currencyCode: string;
    exchangeRateToInr: string;
    gstSupplyType: string;
    placeOfSupplyState: string | null;
    dispatchReference: string | null;
    customerNameSnapshot: string;
    customerGstinSnapshot: string | null;
    billingAddressSnapshot?: FinanceAddressSnapshot | null;
    shippingAddressSnapshot?: FinanceAddressSnapshot | null;
    issuerLegalNameSnapshot: string;
    issuerGstinSnapshot: string | null;
    issuerStateSnapshot: string | null;
    issuerAddressSnapshot?: FinanceAddressSnapshot | null;
    bankDetailsSnapshot: FinanceBankDetailsSnapshot | null;
    subtotalAmount: string;
    discountAmount: string;
    taxableAmount: string;
    cgstAmount: string;
    sgstAmount: string;
    igstAmount: string;
    taxAmount: string;
    roundingAdjustment: string;
    grandTotal: string;
    paidAmount: string;
    outstandingAmount: string;
  };
  lines: ReadonlyArray<{
    lineNumber: number;
    itemDescription: string;
    hsnSacCode: string | null;
    uom: string;
    quantity: string;
    unitPrice: string;
    discountPct?: string;
    taxableAmount: string;
    gstRatePct?: string;
    cgstAmount: string;
    sgstAmount: string;
    igstAmount: string;
    lineTotal: string;
  }>;
}

export interface PrintablePurchaseInvoiceInput {
  header: {
    internalInvoiceNumber: string;
    vendorInvoiceNumber: string;
    vendorInvoiceDate: string;
    dueDate: string | null;
    status: string;
    matchStatus: string;
    currencyCode: string;
    exchangeRateToInr?: string;
    gstSupplyType: string;
    vendorCodeSnapshot: string;
    vendorNameSnapshot: string;
    vendorGstinSnapshot: string | null;
    subtotalAmount?: string;
    discountAmount?: string;
    taxableAmount: string;
    cgstAmount: string;
    sgstAmount: string;
    igstAmount: string;
    taxAmount: string;
    roundingAdjustment?: string;
    grandTotal: string;
    paidAmount: string;
    outstandingAmount: string;
  };
  lines: ReadonlyArray<{
    lineNumber: number;
    itemDescription: string;
    hsnSacCode: string | null;
    uom: string;
    quantity: string;
    unitRate: string;
    gstRatePct?: string;
    taxableAmount: string;
    cgstAmount?: string;
    sgstAmount?: string;
    igstAmount?: string;
    taxAmount: string;
    lineTotal: string;
  }>;
}

function formatAddress(addr?: FinanceAddressSnapshot | null): string | null {
  if (!addr) return null;
  const parts = [addr.address, addr.city, addr.state, addr.postalCode, addr.country]
    .map((v) => v?.trim())
    .filter((v): v is string => Boolean(v));
  return parts.length > 0 ? parts.join(', ') : null;
}

function computeInrEquivalent(amountStr: string, fxStr: string): string {
  const amt4 = parseDecimalScaled(amountStr, 4, 'amount');
  const fx6 = parseDecimalScaled(fxStr, 6, 'exchangeRateToInr');
  const inr4 = divHalfUp(amt4 * fx6, 1_000_000n);
  return formatScaled(inr4, 4, 4);
}

function ensurePageSpace(doc: PDFKit.PDFDocument, minRemainingPts = 70) {
  if (doc.y > doc.page.height - minRemainingPts) {
    doc.addPage();
  }
}

function renderPdfBuffer(build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    build(doc);
    doc.end();
  });
}

export const financePdfService = {
  async renderSalesInvoicePdf(data: PrintableSalesInvoiceInput): Promise<Buffer> {
    return renderPdfBuffer((doc) => {
      const h = data.header;
      const title =
        h.invoiceType === 'EXPORT_COMMERCIAL'
          ? 'EXPORT COMMERCIAL INVOICE'
          : 'GST TAX INVOICE';

      doc.fontSize(16).text(h.issuerLegalNameSnapshot, { align: 'left' });
      doc.fontSize(9).text(`GSTIN: ${h.issuerGstinSnapshot ?? 'N/A'} | State: ${h.issuerStateSnapshot ?? 'N/A'}`);
      const sellerAddr = formatAddress(h.issuerAddressSnapshot);
      if (sellerAddr) {
        doc.text(`Seller Address: ${sellerAddr}`);
      }
      doc.moveDown(0.5);
      doc.fontSize(13).text(title, { align: 'right' });
      doc.fontSize(9).text(`Invoice #: ${h.invoiceNumber} (${h.status})`, { align: 'right' });
      doc.text(`Date: ${h.invoiceDate}${h.dueDate ? ` | Due: ${h.dueDate}` : ''}`, { align: 'right' });
      if (h.dispatchReference) {
        doc.text(`Dispatch Ref: ${h.dispatchReference}`, { align: 'right' });
      }
      doc.moveDown();

      doc.fontSize(10).text(`Bill To: ${h.customerNameSnapshot}`);
      doc.fontSize(9).text(`Customer GSTIN: ${h.customerGstinSnapshot ?? 'Unregistered / Export'}`);
      const billingAddr = formatAddress(h.billingAddressSnapshot);
      if (billingAddr) {
        doc.text(`Billing Address: ${billingAddr}`);
      }
      const shippingAddr = formatAddress(h.shippingAddressSnapshot);
      if (shippingAddr) {
        doc.text(`Shipping Address: ${shippingAddr}`);
      }
      doc.text(
        `Supply Type: ${h.gstSupplyType} | Place of Supply: ${h.placeOfSupplyState ?? 'Export'} | Currency: ${h.currencyCode}`,
      );
      if (h.currencyCode !== 'INR') {
        doc.text(`Exchange Rate: 1 ${h.currencyCode} = INR ${h.exchangeRateToInr}`);
      }
      if (h.invoiceType === 'EXPORT_COMMERCIAL') {
        doc.text(`Export Tax Treatment: ${h.exportTaxTreatment ?? 'LUT_ZERO_RATED'}`);
      }
      doc.moveDown();

      doc.fontSize(9).text('Invoice Lines:', { underline: true });
      for (const l of data.lines) {
        ensurePageSpace(doc, 60);
        const taxBreakdown =
          h.gstSupplyType === 'INTRA_STATE'
            ? `CGST: ${l.cgstAmount} | SGST: ${l.sgstAmount}`
            : `IGST: ${l.igstAmount}`;
        doc.text(
          `${l.lineNumber}. ${l.itemDescription} | HSN: ${l.hsnSacCode ?? '-'} | Qty: ${l.quantity} ${l.uom} @ ${l.unitPrice}${l.discountPct && l.discountPct !== '0.0000' ? ` (Disc ${l.discountPct}%)` : ''} | Taxable: ${l.taxableAmount} | GST ${l.gstRatePct ?? '0.0000'}% (${taxBreakdown}) | Total: ${l.lineTotal}`,
        );
      }
      doc.moveDown();
      ensurePageSpace(doc, 120);

      doc.text(`Subtotal: ${h.currencyCode} ${h.subtotalAmount} | Discount: ${h.currencyCode} ${h.discountAmount}`);
      doc.text(`Taxable Value: ${h.currencyCode} ${h.taxableAmount}`);
      if (h.gstSupplyType === 'INTRA_STATE') {
        doc.text(`CGST: ${h.currencyCode} ${h.cgstAmount} | SGST: ${h.currencyCode} ${h.sgstAmount}`);
      } else {
        doc.text(`IGST: ${h.currencyCode} ${h.igstAmount}`);
      }
      doc.text(`Total Tax: ${h.currencyCode} ${h.taxAmount} | Rounding: ${h.currencyCode} ${h.roundingAdjustment}`);
      doc.fontSize(11).text(`Grand Total: ${h.currencyCode} ${h.grandTotal}`);
      if (h.currencyCode !== 'INR') {
        doc.fontSize(9).text(
          `INR Equivalent (@ ${h.exchangeRateToInr}): INR ${computeInrEquivalent(h.grandTotal, h.exchangeRateToInr)}`,
        );
      }
      doc.fontSize(9).text(`Paid: ${h.currencyCode} ${h.paidAmount} | Outstanding: ${h.currencyCode} ${h.outstandingAmount}`);
      doc.moveDown();

      if (h.bankDetailsSnapshot && (h.bankDetailsSnapshot.bankName || h.bankDetailsSnapshot.accountNumber || h.bankDetailsSnapshot.swiftCode)) {
        const b = h.bankDetailsSnapshot;
        doc.fontSize(9).text('Bank RTGS / Wire Details:', { underline: true });
        doc.text(
          `${b.bankName ?? ''} | A/C Name: ${b.accountName ?? ''} | A/C: ${b.accountNumber ?? ''} | IFSC: ${b.ifscCode ?? ''} | Branch: ${b.branchName ?? ''}${b.swiftCode ? ` | SWIFT: ${b.swiftCode}` : ''}`,
        );
        doc.moveDown();
      }

      doc.text('Authorized Signatory', { align: 'right' });
    });
  },

  async renderPurchaseInvoiceRecordPdf(data: PrintablePurchaseInvoiceInput): Promise<Buffer> {
    return renderPdfBuffer((doc) => {
      const h = data.header;
      doc.fontSize(13).text('INTERNAL VENDOR BILL RECORD');
      doc.fontSize(8).text('Internal accounting & PO/GRN matching record — not a statutory supplier-issued tax invoice.');
      doc.moveDown();
      doc.fontSize(9).text(`Internal Invoice #: ${h.internalInvoiceNumber} | Status: ${h.status} | Match: ${h.matchStatus}`);
      doc.text(`Vendor: ${h.vendorCodeSnapshot} — ${h.vendorNameSnapshot} (GSTIN: ${h.vendorGstinSnapshot ?? 'N/A'})`);
      doc.text(`Vendor Bill #: ${h.vendorInvoiceNumber} | Bill Date: ${h.vendorInvoiceDate}${h.dueDate ? ` | Due: ${h.dueDate}` : ''}`);
      doc.text(`Supply Type: ${h.gstSupplyType} | Currency: ${h.currencyCode}`);
      doc.moveDown();
      for (const l of data.lines) {
        ensurePageSpace(doc, 60);
        doc.text(
          `${l.lineNumber}. ${l.itemDescription} | HSN: ${l.hsnSacCode ?? '-'} | Qty: ${l.quantity} ${l.uom} @ ${l.unitRate} | Taxable: ${l.taxableAmount} | GST ${l.gstRatePct ?? '0.0000'}%: ${l.taxAmount} | Total: ${l.lineTotal}`,
        );
      }
      doc.moveDown();
      ensurePageSpace(doc, 100);
      if (h.subtotalAmount !== undefined && h.discountAmount !== undefined) {
        doc.text(`Subtotal: ${h.currencyCode} ${h.subtotalAmount} | Discount: ${h.currencyCode} ${h.discountAmount}`);
      }
      doc.text(`Taxable: ${h.currencyCode} ${h.taxableAmount}`);
      doc.text(`CGST: ${h.currencyCode} ${h.cgstAmount} | SGST: ${h.currencyCode} ${h.sgstAmount} | IGST: ${h.currencyCode} ${h.igstAmount} | Tax: ${h.currencyCode} ${h.taxAmount}`);
      if (h.roundingAdjustment !== undefined) {
        doc.text(`Rounding: ${h.currencyCode} ${h.roundingAdjustment}`);
      }
      doc.fontSize(11).text(`Grand Total: ${h.currencyCode} ${h.grandTotal}`);
      doc.fontSize(9).text(`Paid: ${h.currencyCode} ${h.paidAmount} | Outstanding: ${h.currencyCode} ${h.outstandingAmount}`);
    });
  },
};
