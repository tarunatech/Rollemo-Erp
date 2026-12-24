import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import { DEFAULT_DOCUMENT_SEQUENCES } from '../modules/document-sequences/documentSequence.service.js';
import {
  assertFractionPolicy4,
  computeProportionalOrResidualCost4,
  convertEnteredQtyToBase4,
  deriveLotQualityStatus,
  deriveUnitCostFromExtended4,
  formatQty4,
  maskInventoryValuationDeep,
  maskLedgerSnapshot,
  multiplyQtyByUnitCost4,
  parseFactor6,
  parseQty4,
  resolveBuiltInUomFactor6,
} from '../modules/inventory/inventory.decimal.js';
import { REPORT_CATEGORY_MAP } from '../modules/reports/reports.catalog.js';

describe('Module 13 Inventory & FIFO — Unit & Catalog Suite', () => {
  it('computes exact BigInt UOM conversions and HALF_UP residual reversal costs without float drift', () => {
    const kgToG = resolveBuiltInUomFactor6('KG', 'G');
    assert.equal(kgToG, 1_000_000_000n);
    const barToKgFactor = parseFactor6('24.500000');
    const baseKg4 = convertEnteredQtyToBase4(parseQty4('3'), barToKgFactor);
    assert.equal(formatQty4(baseKg4), '73.5000');

    const totalCost4 = multiplyQtyByUnitCost4(parseQty4('3'), parseQty4('2940.0000'));
    assert.equal(formatQty4(totalCost4), '8820.0000');
    const unitKgCost4 = deriveUnitCostFromExtended4(totalCost4, baseKg4);
    assert.equal(formatQty4(unitKgCost4), '120.0000');

    // 3x partial reversal of total extended cost 100.0000 across qty 3 (unit 33.3333)
    const c1 = computeProportionalOrResidualCost4({
      actionQty4: parseQty4('1'),
      remainingQtyBeforeAction4: parseQty4('3'),
      totalExtendedCost4: parseQty4('100.0000'),
      alreadyReversedCost4: 0n,
      fallbackUnitCost4: parseQty4('33.3333'),
    });
    const c2 = computeProportionalOrResidualCost4({
      actionQty4: parseQty4('1'),
      remainingQtyBeforeAction4: parseQty4('2'),
      totalExtendedCost4: parseQty4('100.0000'),
      alreadyReversedCost4: c1,
      fallbackUnitCost4: parseQty4('33.3333'),
    });
    const c3 = computeProportionalOrResidualCost4({
      actionQty4: parseQty4('1'),
      remainingQtyBeforeAction4: parseQty4('1'),
      totalExtendedCost4: parseQty4('100.0000'),
      alreadyReversedCost4: c1 + c2,
      fallbackUnitCost4: parseQty4('33.3333'),
    });
    assert.equal(formatQty4(c1), '33.3333');
    assert.equal(formatQty4(c2), '33.3333');
    assert.equal(formatQty4(c3), '33.3334');
    assert.equal(formatQty4(c1 + c2 + c3), '100.0000');

    assert.throws(() => assertFractionPolicy4(parseQty4('1.5'), false));
    assert.doesNotThrow(() => assertFractionPolicy4(parseQty4('1.5'), true));
  });

  it('derives QC/expiry lot statuses preserving historical holds on depleted lots', () => {
    // 1. Initial pending QC
    assert.equal(
      deriveLotQualityStatus({
        availableQty4: 0n,
        reservedQty4: 0n,
        consumedQty4: 0n,
        quarantinedQty4: parseQty4('10'),
        rejectedQty4: 0n,
        supplierReturnedQty4: 0n,
        hasQcHold: false,
        hasExpiryHold: false,
      }),
      'PENDING_QC',
    );
    // 2. Partial QC acceptance
    assert.equal(
      deriveLotQualityStatus({
        availableQty4: parseQty4('7'),
        reservedQty4: 0n,
        consumedQty4: 0n,
        quarantinedQty4: parseQty4('3'),
        rejectedQty4: 0n,
        supplierReturnedQty4: 0n,
        hasQcHold: false,
        hasExpiryHold: false,
      }),
      'PARTIALLY_ACCEPTED',
    );
    // 3. Depleted expired lot retains hasExpiryHold=true under QUARANTINED
    assert.equal(
      deriveLotQualityStatus({
        availableQty4: 0n,
        reservedQty4: 0n,
        consumedQty4: parseQty4('10'),
        quarantinedQty4: 0n,
        rejectedQty4: 0n,
        supplierReturnedQty4: 0n,
        hasQcHold: false,
        hasExpiryHold: true,
      }),
      'QUARANTINED',
    );
    // 4. Fully rejected / supplier-returned held lot is REJECTED without clearing holds
    assert.equal(
      deriveLotQualityStatus({
        availableQty4: 0n,
        reservedQty4: 0n,
        consumedQty4: 0n,
        quarantinedQty4: 0n,
        rejectedQty4: parseQty4('10'),
        supplierReturnedQty4: 0n,
        hasQcHold: true,
        hasExpiryHold: true,
      }),
      'REJECTED',
    );
  });

  it('registers all 11 inventory document sequences and granular RBAC + valuation isolation', () => {
    const seqMap = new Map(DEFAULT_DOCUMENT_SEQUENCES.map((s) => [s.documentType, s.prefix]));
    const expected: Record<string, string> = {
      INVENTORY_LOT: 'LOT',
      INVENTORY_RECEIPT: 'IRN',
      INVENTORY_RECEIPT_REVERSAL: 'IRR',
      INVENTORY_RESERVATION: 'IRV',
      INVENTORY_ISSUE: 'ISS',
      INVENTORY_ISSUE_REVERSAL: 'IIR',
      INVENTORY_RETURN: 'IRT',
      INVENTORY_RETURN_REVERSAL: 'ITR',
      INVENTORY_SUPPLIER_RETURN: 'ISR',
      INVENTORY_ADJUSTMENT: 'IAD',
      INVENTORY_LEDGER: 'ITX',
    };
    for (const [docType, prefix] of Object.entries(expected)) {
      assert.equal(seqMap.get(docType), prefix);
    }

    assert.ok(INITIAL_PERMISSIONS.some((p) => p.key === 'inventory.valuation.read'));
    const roleMap = new Map(INITIAL_ROLES.map((r) => [r.code, r.permissionKeys]));
    const storePerms = roleMap.get('STORE_MANAGER');
    const prodPerms = roleMap.get('PRODUCTION_MANAGER');
    const qcPerms = roleMap.get('QUALITY_HEAD');
    const opPerms = roleMap.get('OPERATOR');
    assert.ok(Array.isArray(storePerms) && storePerms.includes('inventory.valuation.read'));
    assert.ok(Array.isArray(prodPerms) && !prodPerms.includes('inventory.valuation.read'));
    assert.ok(Array.isArray(qcPerms) && !qcPerms.includes('inventory.valuation.read'));
    assert.ok(Array.isArray(opPerms) && !opPerms.includes('inventory.valuation.read'));

    const invCat = REPORT_CATEGORY_MAP.get('inventory');
    assert.ok(invCat);
    assert.equal(invCat.availabilityStatus, 'ACTIVE');
    assert.equal(invCat.reports.length, 16);
  });

  it('masks unit/extended cost & nested balanceAfterLotJson valuation cleanly when unauthorized (M13-03/04)', () => {
    const sampleLedger = {
      id: 'tx-1',
      unitCostInr: '120.0000',
      extendedCostInr: '240.0000',
      balanceAfterLotJson: {
        lotNumber: 'LOT-1',
        qualityStatus: 'ACCEPTED',
        uom: 'KG',
        unitCostInr: '120.0000',
        receivedQty: '10.0000',
        availableQty: '8.0000',
        reservedQty: '0.0000',
        quarantinedQty: '0.0000',
        consumedQty: '2.0000',
        rejectedQty: '0.0000',
        supplierReturnedQty: '0.0000',
        receiptReversedQty: '0.0000',
        returnReversedQty: '0.0000',
        returnedQty: '0.0000',
        adjustedNetQty: '0.0000',
        onHandQty: '8.0000',
      },
    };
    const maskedSnapshot = maskLedgerSnapshot(sampleLedger.balanceAfterLotJson as never, false);
    assert.equal(maskedSnapshot.unitCostInr, null);
    assert.equal((maskLedgerSnapshot(sampleLedger.balanceAfterLotJson as never, true)).unitCostInr, '120.0000');

    const nestedPayload = {
      receipt: { totalCostInr: '500.0000' },
      lots: [{ id: 'lot-1', unitCostInr: '100.0000', availableValuationInr: '400.0000' }],
      ledgerEntries: [sampleLedger],
    };
    const deepMasked = maskInventoryValuationDeep(nestedPayload, false);
    assert.equal(deepMasked.receipt.totalCostInr, null);
    assert.equal(deepMasked.lots[0].unitCostInr, null);
    assert.equal(deepMasked.lots[0].availableValuationInr, null);
    assert.equal(deepMasked.ledgerEntries[0].unitCostInr, null);
    assert.equal(deepMasked.ledgerEntries[0].extendedCostInr, null);
    assert.equal(deepMasked.ledgerEntries[0].balanceAfterLotJson.unitCostInr, null);
    assert.equal(maskInventoryValuationDeep(nestedPayload, true).lots[0].unitCostInr, '100.0000');
  });
});
