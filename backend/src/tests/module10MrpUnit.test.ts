import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import { DEFAULT_DOCUMENT_SEQUENCES } from '../modules/document-sequences/documentSequence.service.js';
import { compareMrpRuns, computeMrpRun } from '../modules/mrp/mrp.engine.js';
import type {
  MrpEngineBomRevision,
  MrpEngineDemandInput,
  MrpEngineInventoryItem,
  MrpEngineInventoryLot,
  MrpEngineManualSupplyInput,
} from '../modules/mrp/mrp.types.js';

const PART_A = '11111111-1111-4111-8111-111111111111';
const PART_SUB = '22222222-2222-4222-8222-222222222222';
const RM_STEEL = '33333333-3333-4333-8333-333333333333';
const RMS_STEEL_20 = '44444444-4444-4444-8444-444444444444';
const PART_BOLT = '55555555-5555-4555-8555-555555555555';
const BOM_A = 'aaaa1111-1111-4111-8111-111111111111';
const REV_A = 'aaaa2222-2222-4222-8222-222222222222';
const BOM_SUB = 'bbbb1111-1111-4111-8111-111111111111';
const REV_SUB = 'bbbb2222-2222-4222-8222-222222222222';

function makeBaseInventory(): Map<string, MrpEngineInventoryItem> {
  const map = new Map<string, MrpEngineInventoryItem>();
  map.set(`RMS:${RMS_STEEL_20}`, {
    itemConfigId: 'cfg-steel',
    itemKind: 'RAW_MATERIAL_SIZE',
    itemKey: `RMS:${RMS_STEEL_20}`,
    partId: null,
    rawMaterialId: RM_STEEL,
    rawMaterialSizeId: RMS_STEEL_20,
    baseUom: 'KG',
    safetyStockQty: '5.0000',
    isActive: true,
    uomConversions: [{ fromUom: 'BUNDLE', toBaseFactor: '10.000000', isActive: true }],
  });
  map.set(`PART:${PART_BOLT}`, {
    itemConfigId: 'cfg-bolt',
    itemKind: 'PART',
    itemKey: `PART:${PART_BOLT}`,
    partId: PART_BOLT,
    rawMaterialId: null,
    rawMaterialSizeId: null,
    baseUom: 'NOS',
    safetyStockQty: '10.0000',
    isActive: true,
    uomConversions: [],
  });
  return map;
}

function makeBaseBoms(): {
  byParent: Map<string, MrpEngineBomRevision>;
  byRev: Map<string, MrpEngineBomRevision>;
} {
  const revA: MrpEngineBomRevision = {
    bomId: BOM_A,
    bomNumber: 'BOM-A',
    revisionId: REV_A,
    revisionNumber: 1,
    parentPartId: PART_A,
    status: 'ACTIVE',
    effectiveFrom: '2026-01-01',
    lines: [
      {
        bomId: BOM_A,
        bomRevisionId: REV_A,
        bomLineId: 'line-a-sub',
        componentType: 'PART',
        componentPartId: PART_SUB,
        componentPartNumber: 'SUB-01',
        componentPartDescription: 'Sub Assembly 01',
        componentPartItemType: 'SUB_ASSEMBLY',
        rawMaterialId: null,
        rawMaterialSizeId: null,
        rawMaterialGrade: null,
        rawMaterialSizeLabel: null,
        quantityPerParent: '2.0000',
        uom: 'NOS',
        scrapPct: '0.00',
        makeBuy: 'MAKE',
      },
      {
        bomId: BOM_A,
        bomRevisionId: REV_A,
        bomLineId: 'line-a-bolt',
        componentType: 'PART',
        componentPartId: PART_BOLT,
        componentPartNumber: 'BOLT-M8',
        componentPartDescription: 'Hex Bolt M8',
        componentPartItemType: 'BOUGHT_OUT',
        rawMaterialId: null,
        rawMaterialSizeId: null,
        rawMaterialGrade: null,
        rawMaterialSizeLabel: null,
        quantityPerParent: '4.0000',
        uom: 'NOS',
        scrapPct: '10.00',
        makeBuy: 'BUY',
      },
    ],
  };

  const revSub: MrpEngineBomRevision = {
    bomId: BOM_SUB,
    bomNumber: 'BOM-SUB',
    revisionId: REV_SUB,
    revisionNumber: 1,
    parentPartId: PART_SUB,
    status: 'ACTIVE',
    effectiveFrom: '2026-01-01',
    lines: [
      {
        bomId: BOM_SUB,
        bomRevisionId: REV_SUB,
        bomLineId: 'line-sub-steel',
        componentType: 'RAW_MATERIAL_SIZE',
        componentPartId: null,
        componentPartNumber: null,
        componentPartDescription: null,
        componentPartItemType: null,
        rawMaterialId: RM_STEEL,
        rawMaterialSizeId: RMS_STEEL_20,
        rawMaterialGrade: 'EN8',
        rawMaterialSizeLabel: '20mm Round',
        quantityPerParent: '500.0000',
        uom: 'G',
        scrapPct: '5.00',
        makeBuy: 'BUY',
      },
    ],
  };

  return {
    byParent: new Map([
      [PART_A, revA],
      [PART_SUB, revSub],
    ]),
    byRev: new Map([
      [REV_A, revA],
      [REV_SUB, revSub],
    ]),
  };
}

test('MRP engine: multi-level BOM explosion, scrap %, UOM conversion, and inventory supply eligibility', () => {
  const boms = makeBaseBoms();
  const inv = makeBaseInventory();
  const lots = new Map<string, MrpEngineInventoryLot[]>([
    [
      `RMS:${RMS_STEEL_20}`,
      [
        {
          id: 'lot-ok',
          itemConfigId: 'cfg-steel',
          itemKey: `RMS:${RMS_STEEL_20}`,
          lotNumber: 'LOT-OK',
          qualityStatus: 'ACCEPTED',
          hasQcHold: false,
          hasExpiryHold: false,
          availableQty: '4.0000',
          reservedQty: '3.0000',
          quarantinedQty: '2.0000',
          rejectedQty: '1.0000',
          uom: 'KG',
          expiryDate: '2027-06-01',
        },
        {
          id: 'lot-expired',
          itemConfigId: 'cfg-steel',
          itemKey: `RMS:${RMS_STEEL_20}`,
          lotNumber: 'LOT-EXP',
          qualityStatus: 'ACCEPTED',
          hasQcHold: false,
          hasExpiryHold: false,
          availableQty: '10.0000',
          reservedQty: '0.0000',
          quarantinedQty: '0.0000',
          rejectedQty: '0.0000',
          uom: 'KG',
          expiryDate: '2026-01-01',
        },
        {
          id: 'lot-hold',
          itemConfigId: 'cfg-steel',
          itemKey: `RMS:${RMS_STEEL_20}`,
          lotNumber: 'LOT-HOLD',
          qualityStatus: 'ACCEPTED',
          hasQcHold: true,
          hasExpiryHold: false,
          availableQty: '7.0000',
          reservedQty: '0.0000',
          quarantinedQty: '0.0000',
          rejectedQty: '0.0000',
          uom: 'KG',
          expiryDate: null,
        },
      ],
    ],
  ]);

  const incoming: MrpEngineManualSupplyInput[] = [
    {
      sourceKey: 'PO-1',
      sourceReference: 'PO-2026-001',
      itemKey: `RMS:${RMS_STEEL_20}`,
      itemConfigId: 'cfg-steel',
      qty: '1.5000',
      uom: 'KG',
      expectedDate: '2026-12-28',
      status: 'CONFIRMED',
    },
    // Duplicate source key should be deduplicated
    {
      sourceKey: 'PO-1',
      sourceReference: 'PO-2026-001-DUP',
      itemKey: `RMS:${RMS_STEEL_20}`,
      itemConfigId: 'cfg-steel',
      qty: '9.0000',
      uom: 'KG',
      expectedDate: '2026-12-28',
      status: 'CONFIRMED',
    },
    // Draft incoming must NOT count as eligible
    {
      sourceKey: 'PO-DRAFT',
      sourceReference: 'DRAFT-1',
      itemKey: `RMS:${RMS_STEEL_20}`,
      itemConfigId: 'cfg-steel',
      qty: '100.0000',
      uom: 'KG',
      expectedDate: '2026-12-28',
      status: 'DRAFT',
    },
  ];

  const demands: MrpEngineDemandInput[] = [
    {
      key: 'SO:1',
      sourceType: 'SALES_ORDER',
      salesOrderId: 'so-1',
      salesOrderItemId: 'soi-1',
      workOrderId: null,
      partId: PART_A,
      bomRevisionId: null,
      sourceReference: 'SO-001 / L1',
      partNumber: 'PART-A',
      partName: 'Die Assembly A',
      originalQty: '10.0000',
      fulfilledOrCompletedQty: '0.0000',
      committedWoQty: '0.0000',
      netDemandQty: '10.0000',
      uom: 'NOS',
      requiredByDate: '2027-01-10',
      mappingStatus: 'RESOLVED',
    },
  ];

  const result = computeMrpRun({
    asOfDate: '2026-12-26',
    maxBomDepth: 20,
    includeSafetyStock: true,
    demands,
    bomByParentPartId: boms.byParent,
    bomByRevisionId: boms.byRev,
    inventoryByItemKey: inv,
    lotsByItemKey: lots,
    manualIncomingSupplies: incoming,
    workOrderIssuedByKey: new Map(),
  });

  // PART_A (10) -> SUB (20) -> STEEL: 20 * 500g * 1.05 scrap = 10,500g = 10.5000 KG
  const steelReq = result.requirements.find((r) => r.itemKey === `RMS:${RMS_STEEL_20}`);
  assert.ok(steelReq, 'steel requirement must exist');
  assert.equal(steelReq.grossRequirementQty, '10.5000');
  assert.equal(steelReq.eligibleAvailableQty, '4.0000');
  assert.equal(steelReq.reservedQty, '3.0000');
  assert.equal(steelReq.quarantinedQty, '9.0000'); // 2 quarantined + 7 qc hold
  assert.equal(steelReq.rejectedQty, '1.0000');
  assert.equal(steelReq.expiredQty, '10.0000');
  assert.equal(steelReq.eligibleIncomingQty, '1.5000'); // deduplicated & excludes DRAFT
  assert.equal(steelReq.netRequirementQty, '5.0000'); // 10.5 - (4 + 1.5)
  assert.equal(steelReq.shortageQty, '5.0000');
  assert.equal(steelReq.recommendedProcurementQty, '10.0000'); // +5 safety stock

  // PART_A (10) -> BOLT: 10 * 4 * 1.10 scrap = 44.0000 NOS
  const boltReq = result.requirements.find((r) => r.itemKey === `PART:${PART_BOLT}`);
  assert.ok(boltReq, 'bolt requirement must exist');
  assert.equal(boltReq.grossRequirementQty, '44.0000');
  assert.equal(boltReq.shortageQty, '44.0000');
  assert.equal(boltReq.recommendedProcurementQty, '54.0000'); // +10 safety stock
});

test('MRP engine: emits warning for missing BOM and unmapped demand, and rejects circular BOM', () => {
  const result = computeMrpRun({
    asOfDate: '2026-12-26',
    maxBomDepth: 20,
    includeSafetyStock: false,
    demands: [
      {
        key: 'SO:UNMAPPED',
        sourceType: 'SALES_ORDER',
        salesOrderId: 'so-u',
        salesOrderItemId: 'soi-u',
        workOrderId: null,
        partId: null,
        bomRevisionId: null,
        sourceReference: 'SO-U / L1',
        partNumber: 'CUST-X',
        partName: 'Unmapped Part',
        originalQty: '5.0000',
        fulfilledOrCompletedQty: '0.0000',
        committedWoQty: '0.0000',
        netDemandQty: '5.0000',
        uom: 'NOS',
        requiredByDate: '2027-01-15',
        mappingStatus: 'UNMAPPED_PART',
      },
      {
        key: 'SO:NOBOM',
        sourceType: 'SALES_ORDER',
        salesOrderId: 'so-nb',
        salesOrderItemId: 'soi-nb',
        workOrderId: null,
        partId: PART_A,
        bomRevisionId: null,
        sourceReference: 'SO-NB / L1',
        partNumber: 'PART-A',
        partName: 'No Active BOM',
        originalQty: '2.0000',
        fulfilledOrCompletedQty: '0.0000',
        committedWoQty: '0.0000',
        netDemandQty: '2.0000',
        uom: 'NOS',
        requiredByDate: '2027-01-20',
        mappingStatus: 'RESOLVED',
      },
    ],
    bomByParentPartId: new Map(),
    bomByRevisionId: new Map(),
    inventoryByItemKey: new Map(),
    lotsByItemKey: new Map(),
    manualIncomingSupplies: [],
    workOrderIssuedByKey: new Map(),
  });

  assert.equal(result.status, 'COMPLETED_WITH_WARNINGS');
  assert.ok(result.warnings.some((w) => w.code === 'UNMAPPED_DEMAND_PART'));
  assert.ok(result.warnings.some((w) => w.code === 'MISSING_ACTIVE_BOM'));

  // Circular BOM detection
  const cycA: MrpEngineBomRevision = {
    bomId: 'c1',
    bomNumber: 'C1',
    revisionId: 'r1',
    revisionNumber: 1,
    parentPartId: PART_A,
    status: 'ACTIVE',
    effectiveFrom: null,
    lines: [
      {
        bomId: 'c1',
        bomRevisionId: 'r1',
        bomLineId: 'l1',
        componentType: 'PART',
        componentPartId: PART_SUB,
        componentPartNumber: 'SUB',
        componentPartDescription: 'Sub',
        componentPartItemType: 'SUB_ASSEMBLY',
        rawMaterialId: null,
        rawMaterialSizeId: null,
        rawMaterialGrade: null,
        rawMaterialSizeLabel: null,
        quantityPerParent: '1',
        uom: 'NOS',
        scrapPct: '0',
        makeBuy: 'MAKE',
      },
    ],
  };
  const cycB: MrpEngineBomRevision = {
    bomId: 'c2',
    bomNumber: 'C2',
    revisionId: 'r2',
    revisionNumber: 1,
    parentPartId: PART_SUB,
    status: 'ACTIVE',
    effectiveFrom: null,
    lines: [
      {
        bomId: 'c2',
        bomRevisionId: 'r2',
        bomLineId: 'l2',
        componentType: 'PART',
        componentPartId: PART_A,
        componentPartNumber: 'A',
        componentPartDescription: 'A',
        componentPartItemType: 'FINISHED_GOOD',
        rawMaterialId: null,
        rawMaterialSizeId: null,
        rawMaterialGrade: null,
        rawMaterialSizeLabel: null,
        quantityPerParent: '1',
        uom: 'NOS',
        scrapPct: '0',
        makeBuy: 'MAKE',
      },
    ],
  };

  assert.throws(
    () =>
      computeMrpRun({
        asOfDate: '2026-12-26',
        maxBomDepth: 20,
        includeSafetyStock: false,
        demands: [
          {
            key: 'SO:CYC',
            sourceType: 'SALES_ORDER',
            salesOrderId: 'so-c',
            salesOrderItemId: 'soi-c',
            workOrderId: null,
            partId: PART_A,
            bomRevisionId: null,
            sourceReference: 'SO-C / L1',
            partNumber: 'A',
            partName: 'A',
            originalQty: '1.0000',
            fulfilledOrCompletedQty: '0.0000',
            committedWoQty: '0.0000',
            netDemandQty: '1.0000',
            uom: 'NOS',
            requiredByDate: '2027-01-01',
            mappingStatus: 'RESOLVED',
          },
        ],
        bomByParentPartId: new Map([
          [PART_A, cycA],
          [PART_SUB, cycB],
        ]),
        bomByRevisionId: new Map([
          ['r1', cycA],
          ['r2', cycB],
        ]),
        inventoryByItemKey: new Map(),
        lotsByItemKey: new Map(),
        manualIncomingSupplies: [],
        workOrderIssuedByKey: new Map(),
      }),
    /Circular BOM dependency detected/,
  );
});

test('MRP engine: compareMrpRuns detects new, resolved, quantity changed, and date changed items', () => {
  const diff = compareMrpRuns({
    planId: 'plan-1',
    fromRunId: 'run-1',
    fromRunNumber: 1,
    toRunId: 'run-2',
    toRunNumber: 2,
    fromRequirements: [
      {
        itemKey: 'PART:1',
        itemCodeSnapshot: 'P1',
        itemNameSnapshot: 'Part 1',
        baseUom: 'NOS',
        grossRequirementQty: '10.0000',
        shortageQty: '5.0000',
        earliestRequiredDate: '2027-01-10',
      },
      {
        itemKey: 'PART:2',
        itemCodeSnapshot: 'P2',
        itemNameSnapshot: 'Part 2',
        baseUom: 'NOS',
        grossRequirementQty: '8.0000',
        shortageQty: '2.0000',
        earliestRequiredDate: '2027-01-12',
      },
      {
        itemKey: 'PART:3',
        itemCodeSnapshot: 'P3',
        itemNameSnapshot: 'Part 3',
        baseUom: 'NOS',
        grossRequirementQty: '4.0000',
        shortageQty: '4.0000',
        earliestRequiredDate: '2027-01-15',
      },
    ],
    toRequirements: [
      {
        itemKey: 'PART:1',
        itemCodeSnapshot: 'P1',
        itemNameSnapshot: 'Part 1',
        baseUom: 'NOS',
        grossRequirementQty: '10.0000',
        shortageQty: '0.0000',
        earliestRequiredDate: '2027-01-10',
      },
      {
        itemKey: 'PART:2',
        itemCodeSnapshot: 'P2',
        itemNameSnapshot: 'Part 2',
        baseUom: 'NOS',
        grossRequirementQty: '12.0000',
        shortageQty: '6.0000',
        earliestRequiredDate: '2027-01-12',
      },
      {
        itemKey: 'PART:3',
        itemCodeSnapshot: 'P3',
        itemNameSnapshot: 'Part 3',
        baseUom: 'NOS',
        grossRequirementQty: '4.0000',
        shortageQty: '4.0000',
        earliestRequiredDate: '2027-01-20',
      },
      {
        itemKey: 'PART:4',
        itemCodeSnapshot: 'P4',
        itemNameSnapshot: 'Part 4',
        baseUom: 'KG',
        grossRequirementQty: '3.0000',
        shortageQty: '3.0000',
        earliestRequiredDate: '2027-01-25',
      },
    ],
  });

  assert.equal(diff.resolvedShortageCount, 1);
  assert.equal(diff.newShortageCount, 1);
  assert.equal(diff.changedQuantityCount, 1);
  assert.equal(diff.changedDateCount, 1);
  assert.equal(diff.items.find((i) => i.itemKey === 'PART:1')?.changeType, 'RESOLVED_SHORTAGE');
  assert.equal(diff.items.find((i) => i.itemKey === 'PART:2')?.changeType, 'QUANTITY_CHANGED');
  assert.equal(diff.items.find((i) => i.itemKey === 'PART:3')?.changeType, 'DATE_CHANGED');
  assert.equal(diff.items.find((i) => i.itemKey === 'PART:4')?.changeType, 'NEW_SHORTAGE');
});

test('MRP RBAC catalog and MRP_PLAN document sequence are registered', () => {
  const mrpPerms = INITIAL_PERMISSIONS.filter((p) => p.key.startsWith('mrp.')).map((p) => p.key);
  assert.deepEqual(
    mrpPerms.sort(),
    [
      'mrp.plans.read',
      'mrp.plans.recalculate',
      'mrp.plans.run',
      'mrp.shortages.acknowledge',
      'mrp.shortages.read',
    ],
  );
  const prodMgr = INITIAL_ROLES.find((r) => r.code === 'PRODUCTION_MANAGER');
  const purchMgr = INITIAL_ROLES.find((r) => r.code === 'PURCHASE_MANAGER');
  const storeMgr = INITIAL_ROLES.find((r) => r.code === 'STORE_MANAGER');
  assert.ok(prodMgr?.permissionKeys.includes('mrp.plans.run'));
  assert.ok(prodMgr?.permissionKeys.includes('mrp.plans.recalculate'));
  assert.ok(purchMgr?.permissionKeys.includes('mrp.shortages.acknowledge'));
  assert.ok(storeMgr?.permissionKeys.includes('mrp.shortages.read'));

  const seq = DEFAULT_DOCUMENT_SEQUENCES.find((s) => s.documentType === 'MRP_PLAN');
  assert.ok(seq);
  assert.equal(seq.prefix, 'MRP');
});

test('M10-03 regression: WO issued material is deducted exactly once across repeated BOM lines', () => {
  const bom: MrpEngineBomRevision = {
    bomId: 'bom-dup',
    bomNumber: 'BOM-DUP',
    revisionId: 'rev-dup',
    revisionNumber: 1,
    parentPartId: PART_A,
    status: 'ACTIVE',
    effectiveFrom: '2026-01-01',
    lines: [
      {
        bomId: 'bom-dup',
        bomRevisionId: 'rev-dup',
        bomLineId: 'l1',
        componentType: 'RAW_MATERIAL_SIZE',
        componentPartId: null,
        componentPartNumber: null,
        componentPartDescription: null,
        componentPartItemType: null,
        rawMaterialId: RM_STEEL,
        rawMaterialSizeId: RMS_STEEL_20,
        rawMaterialGrade: 'EN8',
        rawMaterialSizeLabel: '20mm Round',
        quantityPerParent: '5.0000',
        uom: 'KG',
        scrapPct: '0.00',
        makeBuy: 'BUY',
      },
      {
        bomId: 'bom-dup',
        bomRevisionId: 'rev-dup',
        bomLineId: 'l2',
        componentType: 'RAW_MATERIAL_SIZE',
        componentPartId: null,
        componentPartNumber: null,
        componentPartDescription: null,
        componentPartItemType: null,
        rawMaterialId: RM_STEEL,
        rawMaterialSizeId: RMS_STEEL_20,
        rawMaterialGrade: 'EN8',
        rawMaterialSizeLabel: '20mm Round',
        quantityPerParent: '5.0000',
        uom: 'KG',
        scrapPct: '0.00',
        makeBuy: 'BUY',
      },
    ],
  };

  const res = computeMrpRun({
    asOfDate: '2026-12-26',
    maxBomDepth: 20,
    includeSafetyStock: false,
    demands: [
      {
        key: 'WO:wo-1',
        sourceType: 'WORK_ORDER',
        salesOrderId: null,
        salesOrderItemId: null,
        workOrderId: 'wo-1',
        partId: PART_A,
        bomRevisionId: null,
        sourceReference: 'WO-1',
        partNumber: 'PART-A',
        partName: 'Part A',
        originalQty: '1.0000',
        fulfilledOrCompletedQty: '0.0000',
        committedWoQty: '0.0000',
        netDemandQty: '1.0000',
        uom: 'NOS',
        requiredByDate: '2027-01-10',
        mappingStatus: 'RESOLVED',
      },
    ],
    bomByParentPartId: new Map([[PART_A, bom]]),
    bomByRevisionId: new Map([['rev-dup', bom]]),
    inventoryByItemKey: new Map(),
    lotsByItemKey: new Map(),
    manualIncomingSupplies: [],
    workOrderIssuedByKey: new Map([[`wo-1:RMS:${RMS_STEEL_20}`, '2.0000']]),
  });

  const steelReq = res.requirements.find((r) => r.itemKey === `RMS:${RMS_STEEL_20}`);
  assert.ok(steelReq);
  assert.equal(steelReq.grossRequirementQty, '8.0000'); // 5 + 5 - 2 issued ONCE (never 6.0000)

  // M10-08 regression: INFO-only items do NOT inflate warningCount when status is COMPLETED
  assert.equal(res.status, 'COMPLETED');
  assert.equal(res.summary.warningCount, 0);
  // M10-10 regression: consistent integration status naming
  assert.equal(
    res.summary.materialRequestIntegrationStatus,
    'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
  );
  assert.equal(
    res.summary.procurementIntegrationStatus,
    'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
  );
});

test('M10-02 regression: pinned SUPERSEDED BOM revision explodes cleanly with WARNING status', () => {
  const supersededBom: MrpEngineBomRevision = {
    bomId: 'bom-sup',
    bomNumber: 'BOM-SUP',
    revisionId: 'rev-sup',
    revisionNumber: 1,
    parentPartId: PART_A,
    status: 'SUPERSEDED',
    effectiveFrom: '2025-01-01',
    lines: [
      {
        bomId: 'bom-sup',
        bomRevisionId: 'rev-sup',
        bomLineId: 'ls1',
        componentType: 'PART',
        componentPartId: PART_BOLT,
        componentPartNumber: 'BOLT-M8',
        componentPartDescription: 'Bolt M8',
        componentPartItemType: 'BOUGHT_OUT',
        rawMaterialId: null,
        rawMaterialSizeId: null,
        rawMaterialGrade: null,
        rawMaterialSizeLabel: null,
        quantityPerParent: '6.0000',
        uom: 'NOS',
        scrapPct: '0.00',
        makeBuy: 'BUY',
      },
    ],
  };

  const res = computeMrpRun({
    asOfDate: '2026-12-26',
    maxBomDepth: 20,
    includeSafetyStock: false,
    demands: [
      {
        key: 'WO:wo-sup',
        sourceType: 'WORK_ORDER',
        salesOrderId: null,
        salesOrderItemId: null,
        workOrderId: 'wo-sup',
        partId: PART_A,
        bomRevisionId: 'rev-sup',
        sourceReference: 'WO-SUP',
        partNumber: 'PART-A',
        partName: 'Part A',
        originalQty: '2.0000',
        fulfilledOrCompletedQty: '0.0000',
        committedWoQty: '0.0000',
        netDemandQty: '2.0000',
        uom: 'NOS',
        requiredByDate: '2027-01-10',
        mappingStatus: 'RESOLVED',
      },
    ],
    bomByParentPartId: new Map(),
    bomByRevisionId: new Map([['rev-sup', supersededBom]]),
    inventoryByItemKey: new Map(),
    lotsByItemKey: new Map(),
    manualIncomingSupplies: [],
    workOrderIssuedByKey: new Map(),
  });

  assert.equal(res.status, 'COMPLETED_WITH_WARNINGS');
  assert.equal(res.summary.warningCount, 1);
  assert.ok(res.warnings.some((w) => w.code === 'PINNED_SUPERSEDED_BOM_REVISION'));
  const boltReq = res.requirements.find((r) => r.itemKey === `PART:${PART_BOLT}`);
  assert.equal(boltReq?.grossRequirementQty, '12.0000');
});
