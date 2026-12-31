import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  cancelChallanBodySchema,
  confirmDeliveryBodySchema,
  createChallanBodySchema,
} from '../modules/dispatch/dispatch.validation.js';
import { dispatchPdfService } from '../modules/dispatch/dispatchPdf.service.js';

describe('Module 20 — Dispatch & Delivery Challan Unit Tests', () => {
  it('validates createChallanBodySchema and rejects non-positive quantities', () => {
    const valid = createChallanBodySchema.safeParse({
      salesOrderId: '11111111-1111-4111-8111-111111111111',
      challanDate: '2026-12-30',
      vehicleNumber: 'GJ-05-AB-1234',
      lines: [
        {
          salesOrderItemId: '22222222-2222-4222-8222-222222222222',
          itemConfigId: '33333333-3333-4333-8333-333333333333',
          quantity: '70',
        },
      ],
    });
    assert.equal(valid.success, true);

    const invalidZero = createChallanBodySchema.safeParse({
      salesOrderId: '11111111-1111-4111-8111-111111111111',
      challanDate: '2026-12-30',
      lines: [
        {
          salesOrderItemId: '22222222-2222-4222-8222-222222222222',
          itemConfigId: '33333333-3333-4333-8333-333333333333',
          quantity: '0',
        },
      ],
    });
    assert.equal(invalidZero.success, false);
  });

  it('validates confirmDeliveryBodySchema and cancelChallanBodySchema', () => {
    const okDeliver = confirmDeliveryBodySchema.safeParse({
      notes: 'Received at customer gate',
      lines: [
        {
          challanLineId: '44444444-4444-4444-8444-444444444444',
          deliveredQtyDelta: '50',
        },
      ],
    });
    assert.equal(okDeliver.success, true);

    const badCancel = cancelChallanBodySchema.safeParse({ reason: 'x' });
    assert.equal(badCancel.success, false);

    const okCancel = cancelChallanBodySchema.safeParse({ reason: 'Customer rescheduled delivery' });
    assert.equal(okCancel.success, true);
  });

  it('renders a valid PDF buffer for a delivery challan', async () => {
    const buf = await dispatchPdfService.renderDeliveryChallanPdf({
      header: {
        challanNumber: 'DC-2026-000001',
        status: 'DISPATCHED',
        challanDate: '2026-12-30',
        salesOrderNumber: 'SO-2026-000001',
        customerNameSnapshot: 'Acme Industries',
        vehicleNumber: 'GJ-05-AB-1234',
        transporterName: 'SafeExpress',
        lrNumber: 'LR-901',
        deliveryAddressSnapshot: {
          address: 'Plot 10',
          city: 'Surat',
          state: 'Gujarat',
          country: 'India',
          postalCode: '395001',
        },
        notes: 'Handle with care',
      },
      lines: [
        {
          id: 'line-1',
          lineNumber: 1,
          itemDescription: 'Precision Shaft EN19',
          uom: 'NOS',
          dispatchedQty: '70.000',
          deliveredQty: '50.000',
        },
      ],
      lotAllocations: [
        {
          deliveryChallanLineId: 'line-1',
          lotNumberSnapshot: 'LOT-FG-A',
          allocatedQty: '60.0000',
        },
        {
          deliveryChallanLineId: 'line-1',
          lotNumberSnapshot: 'LOT-FG-B',
          allocatedQty: '10.0000',
        },
      ],
    });

    assert.equal(Buffer.isBuffer(buf), true);
    assert.equal(buf.subarray(0, 4).toString('utf8'), '%PDF');
    assert.ok(buf.length > 500);
  });
});
