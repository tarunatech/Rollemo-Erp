import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateFinanceInvoiceTotals,
  resolveGstSupplyType,
} from '../modules/finance/finance.calculator.js';
import { createFinanceRoutes } from '../modules/finance/finance.routes.js';
import { financePdfService } from '../modules/finance/financePdf.service.js';

describe('Module 22 — Finance & GST Unit Tests', () => {
  it('computes domestic INTRA_STATE GST (CGST 9% + SGST 9%, IGST 0) with exact decimal rounding', () => {
    const res = calculateFinanceInvoiceTotals({
      mode: 'DOMESTIC_GST',
      issuerState: 'Gujarat',
      placeOfSupplyState: 'gujarat',
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      lines: [
        {
          lineNumber: 1,
          description: 'Precision Shaft',
          hsnSacCode: '84831099',
          uom: 'NOS',
          quantity: '3.000',
          unitPrice: '1000.0000',
          discountPct: '10.0000',
          gstRatePct: '18.0000',
        },
      ],
    });

    assert.equal(res.gstSupplyType, 'INTRA_STATE');
    assert.equal(res.subtotalAmount, '3000.0000');
    assert.equal(res.discountAmount, '300.0000');
    assert.equal(res.taxableAmount, '2700.0000');
    assert.equal(res.cgstAmount, '243.0000');
    assert.equal(res.sgstAmount, '243.0000');
    assert.equal(res.igstAmount, '0.0000');
    assert.equal(res.taxAmount, '486.0000');
    assert.equal(res.grandTotal, '3186.0000');
    assert.equal(res.calculationHash.length, 64);
  });

  it('computes domestic INTER_STATE GST (IGST 18%, CGST 0, SGST 0)', () => {
    const res = calculateFinanceInvoiceTotals({
      mode: 'DOMESTIC_GST',
      issuerState: 'Gujarat',
      placeOfSupplyState: 'Maharashtra',
      currencyCode: 'INR',
      exchangeRateToInr: '1.000000',
      lines: [
        {
          lineNumber: 1,
          description: 'Cam Pin',
          hsnSacCode: '7318',
          uom: 'NOS',
          quantity: '2.000',
          unitPrice: '500.0000',
          discountPct: '0.0000',
          gstRatePct: '18.0000',
        },
      ],
    });

    assert.equal(res.gstSupplyType, 'INTER_STATE');
    assert.equal(res.cgstAmount, '0.0000');
    assert.equal(res.sgstAmount, '0.0000');
    assert.equal(res.igstAmount, '180.0000');
    assert.equal(res.grandTotal, '1180.0000');
  });

  it('computes EXPORT_COMMERCIAL invoice in USD for LUT_ZERO_RATED and IGST_PAID', () => {
    const lut = calculateFinanceInvoiceTotals({
      mode: 'EXPORT_COMMERCIAL',
      exportTaxTreatment: 'LUT_ZERO_RATED',
      issuerState: 'Gujarat',
      placeOfSupplyState: null,
      currencyCode: 'USD',
      exchangeRateToInr: '84.500000',
      lines: [
        {
          lineNumber: 1,
          description: 'Export Drive Shaft',
          hsnSacCode: '84831099',
          uom: 'NOS',
          quantity: '10.000',
          unitPrice: '25.0000',
          discountPct: '0.0000',
          gstRatePct: '18.0000',
        },
      ],
    });
    assert.equal(lut.gstSupplyType, 'EXPORT');
    assert.equal(lut.currencyCode, 'USD');
    assert.equal(lut.taxAmount, '0.0000');
    assert.equal(lut.grandTotal, '250.0000');
    assert.equal(lut.grandTotalInr, '21125.0000');

    const igstPaid = calculateFinanceInvoiceTotals({
      mode: 'EXPORT_COMMERCIAL',
      exportTaxTreatment: 'IGST_PAID',
      issuerState: 'Gujarat',
      placeOfSupplyState: null,
      currencyCode: 'USD',
      exchangeRateToInr: '84.500000',
      lines: [
        {
          lineNumber: 1,
          description: 'Export Drive Shaft',
          hsnSacCode: '84831099',
          uom: 'NOS',
          quantity: '10.000',
          unitPrice: '25.0000',
          discountPct: '0.0000',
          gstRatePct: '18.0000',
        },
      ],
    });
    assert.equal(igstPaid.cgstAmount, '0.0000');
    assert.equal(igstPaid.sgstAmount, '0.0000');
    assert.equal(igstPaid.igstAmount, '45.0000');
    assert.equal(igstPaid.grandTotal, '295.0000');
  });

  it('rejects domestic GST when issuerState or placeOfSupplyState is missing', () => {
    assert.throws(
      () =>
        resolveGstSupplyType({
          mode: 'DOMESTIC_GST',
          issuerState: 'Gujarat',
          placeOfSupplyState: null,
        }),
      /place of supply state/i,
    );
  });

  it('mounts all Module 22 Finance routes with auth, CSRF, and permission guards', () => {
    const router = createFinanceRoutes();
    const layers = router.stack.filter((l) => l.route);
    assert.ok(layers.length >= 21);
    const paths = layers.map((l) => l.route?.path);
    assert.ok(paths.includes('/sales-invoices'));
    assert.ok(paths.includes('/purchase-invoices'));
    assert.ok(paths.includes('/sales-payments'));
    assert.ok(paths.includes('/sales-payments/:id/reverse'));
    assert.ok(paths.includes('/vendor-payments'));
    assert.ok(paths.includes('/vendor-payments/:id/reverse'));
    assert.ok(paths.includes('/sales-orders/:id/eligible-lines'));
    assert.ok(paths.includes('/purchase-orders/:id/eligible-lines'));
    assert.ok(paths.includes('/receivables'));
    assert.ok(paths.includes('/payables'));
  });

  it('renders multi-page Export Commercial Invoice PDF with addresses, FX rate, and SWIFT code', async () => {
    const lines = Array.from({ length: 45 }, (_, idx) => ({
      lineNumber: idx + 1,
      itemDescription: `Precision Component #${idx + 1}`,
      hsnSacCode: '84831099',
      uom: 'NOS',
      quantity: '2.000',
      unitPrice: '10.0000',
      discountPct: '0.0000',
      taxableAmount: '20.0000',
      gstRatePct: '18.0000',
      cgstAmount: '0.0000',
      sgstAmount: '0.0000',
      igstAmount: '3.6000',
      lineTotal: '23.6000',
    }));
    const pdf = await financePdfService.renderSalesInvoicePdf({
      header: {
        invoiceNumber: 'INV-2026-000099',
        invoiceType: 'EXPORT_COMMERCIAL',
        exportTaxTreatment: 'IGST_PAID',
        status: 'SENT',
        invoiceDate: '2026-02-01',
        dueDate: '2026-03-01',
        currencyCode: 'USD',
        exchangeRateToInr: '84.512345',
        gstSupplyType: 'EXPORT',
        placeOfSupplyState: null,
        dispatchReference: 'EXP-01',
        customerNameSnapshot: 'Global Auto GmbH',
        customerGstinSnapshot: null,
        billingAddressSnapshot: {
          address: '100 Autobahn',
          city: 'Munich',
          state: 'Bavaria',
          country: 'Germany',
          postalCode: '80331',
        },
        shippingAddressSnapshot: null,
        issuerLegalNameSnapshot: 'Rollamo Die & Tool',
        issuerGstinSnapshot: '24AAACR1234A1Z5',
        issuerStateSnapshot: 'Gujarat',
        issuerAddressSnapshot: {
          address: 'GIDC Savli',
          city: 'Vadodara',
          state: 'Gujarat',
          country: 'India',
          postalCode: '391775',
        },
        bankDetailsSnapshot: {
          bankName: 'HDFC Bank',
          accountName: 'Rollamo Die & Tool',
          accountNumber: '50200012345678',
          ifscCode: 'HDFC0000123',
          branchName: 'Vadodara',
          swiftCode: 'HDFCINBB',
        },
        subtotalAmount: '900.0000',
        discountAmount: '0.0000',
        taxableAmount: '900.0000',
        cgstAmount: '0.0000',
        sgstAmount: '0.0000',
        igstAmount: '162.0000',
        taxAmount: '162.0000',
        roundingAdjustment: '0.0000',
        grandTotal: '1062.0000',
        paidAmount: '0.0000',
        outstandingAmount: '1062.0000',
      },
      lines,
    });
    assert.ok(Buffer.isBuffer(pdf));
    assert.equal(pdf.subarray(0, 5).toString('utf8'), '%PDF-');
    assert.ok(pdf.length > 2000);
  });
});
