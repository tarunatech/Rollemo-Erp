import PDFDocument from 'pdfkit';
import type { SalesOrderAddressSnapshot } from '../../database/schema/salesOrders.schema.js';

export interface PrintableChallanInput {
  header: {
    challanNumber: string;
    status: string;
    challanDate: string;
    salesOrderNumber: string;
    customerNameSnapshot: string;
    vehicleNumber: string | null;
    transporterName: string | null;
    lrNumber: string | null;
    deliveryAddressSnapshot: SalesOrderAddressSnapshot | null;
    notes: string | null;
  };
  lines: ReadonlyArray<{
    id: string;
    lineNumber: number;
    itemDescription: string;
    uom: string;
    dispatchedQty: string;
    deliveredQty: string;
  }>;
  lotAllocations: ReadonlyArray<{
    deliveryChallanLineId: string;
    lotNumberSnapshot: string;
    allocatedQty: string;
  }>;
}

function formatAddr(addr: SalesOrderAddressSnapshot | null): string | null {
  if (!addr) return null;
  const parts = [addr.address, addr.city, addr.state, addr.postalCode, addr.country]
    .map((v) => v?.trim())
    .filter((v): v is string => Boolean(v));
  return parts.length > 0 ? parts.join(', ') : null;
}

export const dispatchPdfService = {
  renderDeliveryChallanPdf(data: PrintableChallanInput): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 40 });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const h = data.header;
      doc.fontSize(16).text('DELIVERY CHALLAN', { align: 'left' });
      doc.fontSize(9).text(`Challan #: ${h.challanNumber} | Status: ${h.status}`);
      doc.text(`Date: ${h.challanDate} | Sales Order: ${h.salesOrderNumber}`);
      doc.moveDown(0.5);

      doc.fontSize(10).text(`Consignee: ${h.customerNameSnapshot}`);
      const addr = formatAddr(h.deliveryAddressSnapshot);
      if (addr) doc.fontSize(9).text(`Delivery Address: ${addr}`);
      if (h.vehicleNumber || h.transporterName || h.lrNumber) {
        doc.fontSize(9).text(
          `Vehicle: ${h.vehicleNumber ?? '-'} | Transporter: ${h.transporterName ?? '-'} | LR #: ${h.lrNumber ?? '-'}`,
        );
      }
      doc.moveDown();

      doc.fontSize(9).text('Dispatched Items & FIFO Lot Traceability:', { underline: true });
      for (const l of data.lines) {
        if (doc.y > doc.page.height - 70) doc.addPage();
        const lots = data.lotAllocations
          .filter((a) => a.deliveryChallanLineId === l.id)
          .map((a) => `${a.lotNumberSnapshot} (${a.allocatedQty})`)
          .join(', ');
        doc.text(
          `${l.lineNumber}. ${l.itemDescription} | Dispatched: ${l.dispatchedQty} ${l.uom} | Delivered: ${l.deliveredQty} ${l.uom}${lots ? ` | Lots: ${lots}` : ''}`,
        );
      }
      if (h.notes) {
        doc.moveDown();
        doc.text(`Notes: ${h.notes}`);
      }
      doc.moveDown(2);
      doc.text('Authorized Dispatch Signatory', { align: 'right' });
      doc.end();
    });
  },
};
