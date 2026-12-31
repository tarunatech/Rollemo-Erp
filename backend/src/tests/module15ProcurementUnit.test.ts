import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { INITIAL_PERMISSIONS } from '../database/seeds/rbac.catalog.js';
import { DEFAULT_DOCUMENT_SEQUENCES } from '../modules/document-sequences/documentSequence.service.js';
import {
  computePoLineCommercials,
  computePoTotals,
} from '../modules/procurement/procurement.decimal.js';
import {
  createGrnValidation,
  createPurchaseOrderValidation,
} from '../modules/procurement/procurement.validation.js';

describe('Module 15 Procurement & GRN — Unit & Catalog Suite', () => {
  it('registers PURCHASE_ORDER and GOODS_RECEIPT_NOTE sequences and granular RBAC keys', () => {
    const docTypes = new Set(DEFAULT_DOCUMENT_SEQUENCES.map((d) => d.documentType));
    assert.ok(docTypes.has('PURCHASE_ORDER'));
    assert.ok(docTypes.has('GOODS_RECEIPT_NOTE'));

    const permKeys = new Set(INITIAL_PERMISSIONS.map((p) => p.key));
    for (const key of [
      'purchase.orders.read',
      'purchase.orders.create',
      'purchase.orders.update',
      'purchase.orders.submit',
      'purchase.orders.approve',
      'purchase.orders.reject',
      'purchase.orders.receive',
      'purchase.orders.cancel',
      'purchase.orders.close',
      'purchase.grn.read',
      'purchase.grn.create',
      'purchase.grn.reverse',
    ]) {
      assert.ok(permKeys.has(key), `Missing RBAC key: ${key}`);
    }
  });

  it('computes exact BigInt commercial totals with HALF_UP rounding and zero float drift', () => {
    const l1 = computePoLineCommercials({
      orderedQty: '10',
      unitPrice: '125.5000',
      discountPct: '10',
      taxPct: '18',
    });
    assert.equal(l1.formatted.lineSubtotal, '1255.0000');
    assert.equal(l1.formatted.lineDiscount, '125.5000');
    assert.equal(l1.formatted.lineTaxable, '1129.5000');
    assert.equal(l1.formatted.lineTax, '203.3100');
    assert.equal(l1.formatted.lineTotal, '1332.8100');

    const l2 = computePoLineCommercials({
      orderedQty: '0.3333',
      unitPrice: '100',
      discountPct: '0',
      taxPct: '18',
    });
    assert.equal(l2.formatted.lineSubtotal, '33.3300');
    assert.equal(l2.formatted.lineTax, '5.9994');
    assert.equal(l2.formatted.lineTotal, '39.3294');

    const totals = computePoTotals([l1, l2], '50.0000');
    assert.equal(totals.subtotalAmount, '1288.3300');
    assert.equal(totals.discountAmount, '125.5000');
    assert.equal(totals.taxableAmount, '1162.8300');
    assert.equal(totals.taxAmount, '209.3094');
    assert.equal(totals.otherChargesAmount, '50.0000');
    assert.equal(totals.grandTotalAmount, '1422.1394');
  });

  it('validates PO item XOR and GRN positive received quantities', () => {
    const badPo = createPurchaseOrderValidation.body.safeParse({
      vendorId: '11111111-1111-4111-8111-111111111111',
      orderDate: '2026-12-26',
      lines: [
        {
          itemKind: 'PART',
          orderedQty: '5',
          uom: 'NOS',
          unitPrice: '10',
        },
      ],
    });
    assert.equal(badPo.success, false);

    const badGrn = createGrnValidation.body.safeParse({
      purchaseOrderId: '11111111-1111-4111-8111-111111111111',
      receivedDate: '2026-12-26',
      lines: [
        {
          purchaseOrderLineId: '22222222-2222-4222-8222-222222222222',
          receivedQty: '0',
        },
      ],
    });
    assert.equal(badGrn.success, false);
  });
});
