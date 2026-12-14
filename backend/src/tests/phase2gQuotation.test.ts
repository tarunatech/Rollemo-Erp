import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import type { DbExecutor } from '../database/index.js';
import * as schema from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import {
  CostingRepository,
  type CostingEngineeringInvalidationRecord,
  type CostingQuantityBreakRecord,
  type CostingSheetRecord,
  type QuotationItemCostingSelection,
} from '../modules/costing/index.js';
import type { DfmReviewRecord, DrawingRevisionRecord } from '../modules/engineering/engineering.repository.js';
import type { RfqItemRecord } from '../modules/rfqs/rfq.repository.js';
import { ApiError } from '../utils/ApiError.js';

const CUSTOMER_ID = '00000000-0000-4000-8000-000000000101';
const RFQ_ID = '00000000-0000-4000-8000-000000000201';
const ITEM_A_ID = '00000000-0000-4000-8000-000000000301';
const ITEM_B_ID = '00000000-0000-4000-8000-000000000302';
const REV_A_ID = '00000000-0000-4000-8000-000000000401';
const REV_B_ID = '00000000-0000-4000-8000-000000000402';
const DFM_A_ID = '00000000-0000-4000-8000-000000000501';
const DFM_B_ID = '00000000-0000-4000-8000-000000000502';
const SHEET_A_ID = '00000000-0000-4000-8000-000000000602'; // intentionally inverted UUID vs ITEM_A/B to verify independent sortedSheetIds ordering
const SHEET_B_ID = '00000000-0000-4000-8000-000000000601';
const QB_A_PRIMARY_ID = '00000000-0000-4000-8000-000000000701';
const QB_A_TIER2_ID = '00000000-0000-4000-8000-000000000702';
const QB_B_ALT_ID = '00000000-0000-4000-8000-000000000703';
const USER_ID = '00000000-0000-4000-8000-000000000901';

interface LockCallTrace {
  step:
    | 'readRfqItemsWithParentRfqs'
    | 'lockDfmReviewsByItemsForShare'
    | 'lockDrawingRevisionsByItemsForShare'
    | 'lockApprovedCostingsByItemsForShare'
    | 'lockInvalidationsBySheetsForShare'
    | 'lockQuantityBreaksBySheetsForShare';
  ids: string[];
  tx: DbExecutor;
}

function makeRfqItem(overrides: Partial<RfqItemRecord> & { id: string; lineNumber: number }): RfqItemRecord {
  const now = new Date('2026-01-10T10:00:00.000Z');
  return {
    rfqId: RFQ_ID,
    customerPartNumber: `PART-${overrides.lineNumber}`,
    partName: `Precision Component ${overrides.lineNumber}`,
    description: `Machined component line ${overrides.lineNumber}`,
    materialSpec: 'EN24 Steel',
    quantity: '100.000',
    uom: 'NOS',
    targetPrice: '450.0000',
    toolingType: 'Fixture',
    technicalNotes: null,
    status: 'COSTED',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeDrawingRevision(
  overrides: Partial<DrawingRevisionRecord> & { id: string; rfqItemId: string },
): DrawingRevisionRecord {
  const now = new Date('2026-01-10T10:00:00.000Z');
  return {
    documentId: '00000000-0000-4000-8000-000000000801',
    seriesKey: 'CUSTOMER_2D',
    drawingType: '2D_PDF',
    revisionCode: 'Rev-A',
    revisionNumber: 1,
    status: 'ACTIVE',
    supersededByRevisionId: null,
    changeSummary: 'Initial release',
    isCustomerSupplied: true,
    createdBy: USER_ID,
    updatedBy: USER_ID,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeDfmReview(
  overrides: Partial<DfmReviewRecord> & { id: string; rfqItemId: string; targetRevisionId: string | null },
): DfmReviewRecord {
  const now = new Date('2026-01-10T10:00:00.000Z');
  return {
    dfmNumber: 'DFM-2026-000001',
    rfqId: RFQ_ID,
    reviewCycleNumber: 1,
    noDrawingWaiverReason: null,
    supersedesReviewId: null,
    status: 'APPROVED',
    assignedEngineerId: USER_ID,
    feasibilityOutcome: 'FEASIBLE',
    recommendedMaterial: 'EN24 Steel',
    materialHardness: '28 HRC',
    materialThicknessMm: null,
    materialWidthMm: null,
    surfaceTreatment: 'Blackodising',
    recommendedProcess: 'CNC Turning',
    recommendedToolingType: 'Standard Carbide',
    estimatedPressTonnage: null,
    machineClass: 'CNC-200',
    machineCapacityNotes: null,
    bedSizeRequirementMm: null,
    shutHeightMm: null,
    edmRequired: false,
    wireCutRequired: false,
    vmcRequired: true,
    otherCapabilityNotes: null,
    cavityCount: 1,
    surfaceFinish: 'Ra 1.6',
    toleranceClass: 'ISO 2768-f',
    cycleTimeEstimateSec: '120.00',
    subcontractingRequired: false,
    riskLevel: 'LOW',
    engineeringSummary: 'Approved for costing',
    conditionsSummary: null,
    technicalNotes: null,
    supplementalAttributes: null,
    clarificationReason: null,
    rejectionReason: null,
    cancellationReason: null,
    submittedAt: now,
    submittedBy: USER_ID,
    reviewedAt: now,
    reviewedBy: USER_ID,
    approvedAt: now,
    approvedBy: USER_ID,
    createdBy: USER_ID,
    updatedBy: USER_ID,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeApprovedSheet(
  overrides: Partial<CostingSheetRecord> & {
    id: string;
    costingNumber: string;
    rfqItemId: string;
    dfmReviewId: string;
    drawingRevisionId: string | null;
  },
): CostingSheetRecord {
  const now = new Date('2026-01-10T12:00:00.000Z');
  return {
    rfqId: RFQ_ID,
    supersedesCostingId: null,
    versionNumber: 1,
    status: 'APPROVED',
    currencyCode: 'INR',
    exchangeRateToInr: '1.000000',
    baseQuantity: '100.000',
    unitOfMeasure: 'NOS',
    pricingMethod: 'GROSS_MARGIN_ON_PRICE',
    targetMarginOrMarkupPct: '25.0000',
    contingencyPct: '5.0000',
    roundingStep: '1.0000',
    roundingMode: 'HALF_UP',
    validityDays: 30,
    paymentTerms: '30 Days Net',
    deliveryTerms: 'Ex-Works Pune',
    leadTimeDays: 14,
    assumptions: 'Standard packing included',
    internalNotes: null,
    engineeringSnapshotJson: {
      dfmReviewId: overrides.dfmReviewId,
      dfmNumber: 'DFM-2026-000001',
      reviewCycleNumber: 1,
      feasibilityOutcome: 'FEASIBLE',
      riskLevel: 'LOW',
      recommendedMaterial: 'EN24 Steel',
      recommendedProcess: 'CNC Turning',
      recommendedToolingType: 'Standard Carbide',
      surfaceTreatment: 'Blackodising',
      machineClass: 'CNC-200',
      cavityCount: 1,
      cycleTimeEstimateSec: '120.00',
      subcontractingRequired: false,
      conditionsSummary: null,
      technicalNotes: null,
      noDrawingWaiverReason: null,
      targetRevisionId: overrides.drawingRevisionId,
      revisionCode: 'Rev-A',
      revisionNumber: 1,
      drawingType: '2D_PDF',
      documentId: '00000000-0000-4000-8000-000000000801',
      capturedAt: now.toISOString(),
    },
    formulaVersion: 'ROLLAMO-COSTING-V1',
    engineVersion: '2F.1.0',
    calculationHash: 'a'.repeat(64),
    calculatedAt: now,
    calculatedBy: USER_ID,
    grossMaterialCostPerUnit: '150.0000',
    scrapRecoveryPerUnit: '10.0000',
    netMaterialCostPerUnit: '140.0000',
    processCostPerUnit: '90.0000',
    setupCostPerUnit: '10.0000',
    subcontractCostPerUnit: '0.0000',
    directLabourCostPerUnit: '30.0000',
    amortizedToolingPerUnit: '20.0000',
    oneTimeToolingTotal: '15000.0000',
    oneTimeChargesTotal: '2500.0000',
    conversionCostPerUnit: '150.0000',
    overheadCostPerUnit: '40.0000',
    totalMfgCostPerUnit: '330.0000',
    contingencyPerUnit: '16.5000',
    costWithContingencyPerUnit: '346.5000',
    recommendedSellingPricePerUnit: '462.0000',
    effectiveMarginPct: '25.0000',
    totalBatchSellingValue: '46200.0000',
    assignedToUserId: USER_ID,
    submittedBy: USER_ID,
    submittedAt: now,
    approvedBy: USER_ID,
    approvedAt: now,
    approvalNotes: 'Approved',
    rejectedBy: null,
    rejectedAt: null,
    rejectionReason: null,
    cancelledBy: null,
    cancelledAt: null,
    cancellationReason: null,
    supersededAt: null,
    revisionReason: null,
    createdBy: USER_ID,
    updatedBy: USER_ID,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeQuantityBreak(
  overrides: Partial<CostingQuantityBreakRecord> & {
    id: string;
    costingSheetId: string;
    tierOrder: number;
    referenceQty: string;
  },
): CostingQuantityBreakRecord {
  const now = new Date('2026-01-10T12:00:00.000Z');
  return {
    minQty: overrides.referenceQty,
    maxQty: null,
    isPrimaryRfqTier: false,
    pricingMethodOverride: null,
    targetMarginOrMarkupPctOverride: null,
    netMaterialCostPerUnit: '140.0000',
    conversionCostPerUnit: '150.0000',
    setupCostPerUnit: '10.0000',
    overheadCostPerUnit: '40.0000',
    totalMfgCostPerUnit: '330.0000',
    costWithContingencyPerUnit: '346.5000',
    sellingPricePerUnit: '462.0000',
    effectiveMarginPct: '25.0000',
    totalTierReferenceValue: '46200.0000',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

class TestCostingRepository extends CostingRepository {
  readonly traces: LockCallTrace[] = [];

  rfqStatus = 'COSTING_IN_PROGRESS';
  rfqNumber = 'RFQ-2026-000001';
  rfqCustomerId = CUSTOMER_ID;
  items = new Map<string, RfqItemRecord>();
  dfms = new Map<string, DfmReviewRecord>();
  revisions = new Map<string, DrawingRevisionRecord>();
  sheets = new Map<string, CostingSheetRecord>();
  invalidations = new Map<string, CostingEngineeringInvalidationRecord>();
  quantityBreaks = new Map<string, CostingQuantityBreakRecord>();

  constructor() {
    super();
    const itemA = makeRfqItem({
      id: ITEM_A_ID,
      lineNumber: 1,
      customerPartNumber: 'ROL-A-101',
      partName: 'Shaft Coupling A',
    });
    const itemB = makeRfqItem({
      id: ITEM_B_ID,
      lineNumber: 2,
      customerPartNumber: 'ROL-B-202',
      partName: 'Bearing Housing B',
    });
    this.items.set(itemA.id, itemA);
    this.items.set(itemB.id, itemB);

    this.revisions.set(REV_A_ID, makeDrawingRevision({ id: REV_A_ID, rfqItemId: ITEM_A_ID }));
    this.revisions.set(
      REV_B_ID,
      makeDrawingRevision({ id: REV_B_ID, rfqItemId: ITEM_B_ID, revisionCode: 'Rev-B' }),
    );

    this.dfms.set(
      DFM_A_ID,
      makeDfmReview({
        id: DFM_A_ID,
        rfqItemId: ITEM_A_ID,
        dfmNumber: 'DFM-2026-000001',
        targetRevisionId: REV_A_ID,
      }),
    );
    this.dfms.set(
      DFM_B_ID,
      makeDfmReview({
        id: DFM_B_ID,
        rfqItemId: ITEM_B_ID,
        dfmNumber: 'DFM-2026-000002',
        targetRevisionId: REV_B_ID,
      }),
    );

    this.sheets.set(
      SHEET_A_ID,
      makeApprovedSheet({
        id: SHEET_A_ID,
        costingNumber: 'CST-2026-000001',
        rfqItemId: ITEM_A_ID,
        dfmReviewId: DFM_A_ID,
        drawingRevisionId: REV_A_ID,
        recommendedSellingPricePerUnit: '462.0000',
        totalBatchSellingValue: '46200.0000',
      }),
    );
    this.sheets.set(
      SHEET_B_ID,
      makeApprovedSheet({
        id: SHEET_B_ID,
        costingNumber: 'CST-2026-000002',
        rfqItemId: ITEM_B_ID,
        dfmReviewId: DFM_B_ID,
        drawingRevisionId: REV_B_ID,
        baseQuantity: '250.000',
        currencyCode: 'USD',
        exchangeRateToInr: '83.500000',
        recommendedSellingPricePerUnit: '12.5000',
        totalBatchSellingValue: '3125.0000',
      }),
    );

    this.quantityBreaks.set(
      QB_A_PRIMARY_ID,
      makeQuantityBreak({
        id: QB_A_PRIMARY_ID,
        costingSheetId: SHEET_A_ID,
        tierOrder: 1,
        minQty: '50.000',
        maxQty: '199.999',
        referenceQty: '100.000',
        isPrimaryRfqTier: true,
        sellingPricePerUnit: '462.0000',
        totalTierReferenceValue: '46200.0000',
      }),
    );
    this.quantityBreaks.set(
      QB_A_TIER2_ID,
      makeQuantityBreak({
        id: QB_A_TIER2_ID,
        costingSheetId: SHEET_A_ID,
        tierOrder: 2,
        minQty: '200.000',
        maxQty: null,
        referenceQty: '500.000',
        isPrimaryRfqTier: false,
        sellingPricePerUnit: '410.0000',
        effectiveMarginPct: '22.5000',
        totalTierReferenceValue: '205000.0000',
      }),
    );
    this.quantityBreaks.set(
      QB_B_ALT_ID,
      makeQuantityBreak({
        id: QB_B_ALT_ID,
        costingSheetId: SHEET_B_ID,
        tierOrder: 1,
        minQty: '250.000',
        maxQty: null,
        referenceQty: '250.000',
        isPrimaryRfqTier: false,
        sellingPricePerUnit: '12.5000',
        effectiveMarginPct: '24.0000',
        totalTierReferenceValue: '3125.0000',
      }),
    );
  }

  protected override async readRfqItemsWithParentRfqs(sortedItemIds: string[], tx: DbExecutor) {
    this.traces.push({ step: 'readRfqItemsWithParentRfqs', ids: [...sortedItemIds], tx });
    return sortedItemIds
      .map((id) => this.items.get(id))
      .filter((row): row is RfqItemRecord => Boolean(row))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((rfqItem) => ({
        rfqItem: structuredClone(rfqItem),
        rfqCustomerId: this.rfqCustomerId,
        rfqNumber: this.rfqNumber,
        rfqStatus: this.rfqStatus,
      }));
  }

  protected override async lockDfmReviewsByItemsForShare(sortedItemIds: string[], tx: DbExecutor) {
    this.traces.push({ step: 'lockDfmReviewsByItemsForShare', ids: [...sortedItemIds], tx });
    const idSet = new Set(sortedItemIds);
    return [...this.dfms.values()]
      .filter((r) => idSet.has(r.rfqItemId) && r.status === 'APPROVED')
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((r) => structuredClone(r));
  }

  protected override async lockDrawingRevisionsByItemsForShare(
    sortedItemIds: string[],
    tx: DbExecutor,
  ) {
    this.traces.push({ step: 'lockDrawingRevisionsByItemsForShare', ids: [...sortedItemIds], tx });
    const idSet = new Set(sortedItemIds);
    return [...this.revisions.values()]
      .filter((r) => idSet.has(r.rfqItemId))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((r) => structuredClone(r));
  }

  protected override async lockApprovedCostingsByItemsForShare(
    sortedItemIds: string[],
    tx: DbExecutor,
  ) {
    this.traces.push({ step: 'lockApprovedCostingsByItemsForShare', ids: [...sortedItemIds], tx });
    const idSet = new Set(sortedItemIds);
    return [...this.sheets.values()]
      .filter((s) => idSet.has(s.rfqItemId) && s.status === 'APPROVED')
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((s) => structuredClone(s));
  }

  protected override async lockInvalidationsBySheetsForShare(
    sortedSheetIds: string[],
    tx: DbExecutor,
  ) {
    this.traces.push({ step: 'lockInvalidationsBySheetsForShare', ids: [...sortedSheetIds], tx });
    const idSet = new Set(sortedSheetIds);
    return [...this.invalidations.values()]
      .filter((inv) => idSet.has(inv.costingSheetId))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((inv) => structuredClone(inv));
  }

  protected override async lockQuantityBreaksBySheetsForShare(
    sortedSheetIds: string[],
    tx: DbExecutor,
  ) {
    this.traces.push({ step: 'lockQuantityBreaksBySheetsForShare', ids: [...sortedSheetIds], tx });
    const idSet = new Set(sortedSheetIds);
    return [...this.quantityBreaks.values()]
      .filter((qb) => idSet.has(qb.costingSheetId))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((qb) => structuredClone(qb));
  }
}

function createReadOnlyTxProxy(): DbExecutor {
  const throwOnWrite = (op: string) => () => {
    throw new Error(`Unexpected DB write operation inside read-only snapshot lock helper: ${op}`);
  };
  return {
    insert: throwOnWrite('insert'),
    update: throwOnWrite('update'),
    delete: throwOnWrite('delete'),
    execute: throwOnWrite('execute'),
  } as unknown as DbExecutor;
}

describe('Phase 2G.1 — Quotation Schema, Migration & RBAC Foundation', () => {
  it('defines all 6 quotation enums and 5 quotation tables with Drizzle relations', () => {
    assert.deepEqual(schema.quotationStatusEnum.enumValues, [
      'DRAFT',
      'SUBMITTED_FOR_APPROVAL',
      'APPROVED',
      'REJECTED',
      'ISSUED',
      'SENT',
      'ACCEPTED',
      'EXPIRED',
      'CANCELLED',
      'SUPERSEDED',
    ]);
    assert.equal(
      (schema.quotationStatusEnum.enumValues as readonly string[]).includes('PARTIALLY_ACCEPTED'),
      false,
    );
    assert.deepEqual(schema.quotationTaxRegimeEnum.enumValues, ['GST', 'VAT', 'NONE']);
    assert.deepEqual(schema.quotationGstSupplyTypeEnum.enumValues, [
      'INTRA_STATE',
      'INTER_STATE',
      'EXPORT_ZERO_RATED',
      'EXEMPT',
    ]);
    assert.deepEqual(schema.quotationDiscountTypeEnum.enumValues, [
      'NONE',
      'PERCENTAGE',
      'FIXED_AMOUNT',
    ]);
    assert.deepEqual(schema.quotationTermCategoryEnum.enumValues, [
      'PAYMENT',
      'DELIVERY',
      'WARRANTY',
      'PACKING',
      'INSPECTION',
      'FREIGHT',
      'VALIDITY',
      'TAX_STATUTORY',
      'GENERAL',
    ]);
    assert.deepEqual(schema.quotationDocumentKindEnum.enumValues, [
      'QUOTATION_PDF',
      'COMMERCIAL_ANNEXURE',
    ]);

    const expectedTables = [
      ['quotation_headers', schema.quotationHeaders],
      ['quotation_items', schema.quotationItems],
      ['quotation_terms', schema.quotationTerms],
      ['quotation_status_history', schema.quotationStatusHistory],
      ['quotation_documents', schema.quotationDocuments],
    ] as const;

    for (const [name, table] of expectedTables) {
      const cfg = getTableConfig(table);
      assert.equal(cfg.name, name);
    }

    assert.ok(schema.quotationHeadersRelations);
    assert.ok(schema.quotationItemsRelations);
    assert.ok(schema.quotationTermsRelations);
    assert.ok(schema.quotationStatusHistoryRelations);
    assert.ok(schema.quotationDocumentsRelations);

    const qbCfg = getTableConfig(schema.costingQuantityBreaks);
    assert.ok(
      qbCfg.uniqueConstraints.some((u) => u.name === 'costing_qty_breaks_id_sheet_uq'),
      'costing_quantity_breaks must define composite unique target costing_qty_breaks_id_sheet_uq',
    );
  });

  it('verifies 0008 migration SQL DDL, constraint ordering, composite FKs, partial unique index, and zero Product/Inventory coupling', async () => {
    const migrationsDir = path.resolve('src/database/migrations');
    const journal = JSON.parse(
      await fs.readFile(path.join(migrationsDir, 'meta/_journal.json'), 'utf8'),
    ) as { entries: Array<{ idx: number; tag: string }> };

    assert.ok(journal.entries.length >= 9);
    assert.deepEqual(
      journal.entries.slice(0, 9).map((entry) => ({ idx: entry.idx, tag: entry.tag })),
      [
        { idx: 0, tag: '0000_slim_fallen_one' },
        { idx: 1, tag: '0001_phase1_erp_admin' },
        { idx: 2, tag: '0002_vendor_management' },
        { idx: 3, tag: '0003_phase2a_commercial_foundation' },
        { idx: 4, tag: '0004_phase2c_document_lifecycle' },
        { idx: 5, tag: '0005_phase2d_enquiry_rfq_conversion_guard' },
        { idx: 6, tag: '0006_phase2e_engineering_dfm' },
        { idx: 7, tag: '0007_phase2f_costing_management' },
        { idx: 8, tag: '0008_phase2g_quotation_management' },
      ],
    );

    const snapshot0008 = JSON.parse(
      await fs.readFile(path.join(migrationsDir, 'meta/0008_snapshot.json'), 'utf8'),
    ) as { prevId: string; tables: Record<string, unknown> };
    assert.ok(snapshot0008.tables['public.quotation_headers']);
    assert.ok(snapshot0008.tables['public.quotation_items']);
    assert.ok(snapshot0008.tables['public.quotation_terms']);
    assert.ok(snapshot0008.tables['public.quotation_status_history']);
    assert.ok(snapshot0008.tables['public.quotation_documents']);

    const sql0008 = await fs.readFile(
      path.join(migrationsDir, '0008_phase2g_quotation_management.sql'),
      'utf8',
    );

    for (const table of [
      'quotation_headers',
      'quotation_items',
      'quotation_terms',
      'quotation_status_history',
      'quotation_documents',
    ]) {
      assert.match(sql0008, new RegExp(`CREATE TABLE "${table}"`));
    }

    assert.match(sql0008, /"lines_subtotal" numeric\(18, 4\)/);
    assert.match(sql0008, /"grand_total" numeric\(18, 4\)/);
    assert.match(sql0008, /"unit_selling_price" numeric\(16, 4\)/);
    assert.match(sql0008, /"quoted_quantity" numeric\(14, 3\)/);
    assert.match(sql0008, /"exchange_rate_to_inr" numeric\(14, 6\)/);
    assert.match(
      sql0008,
      /CONSTRAINT "quotation_headers_supersedes_identity_fk" FOREIGN KEY \("supersedes_quotation_id","customer_id","quotation_number"\) REFERENCES "public"\."quotation_headers"\("id","customer_id","quotation_number"\)/,
    );
    assert.match(
      sql0008,
      /CONSTRAINT "quotation_items_costing_item_fk" FOREIGN KEY \("costing_sheet_id","rfq_item_id"\) REFERENCES "public"\."costing_sheets"\("id","rfq_item_id"\)/,
    );
    assert.match(
      sql0008,
      /CONSTRAINT "quotation_documents_document_id_documents_id_fk" FOREIGN KEY \("document_id"\) REFERENCES "public"\."documents"\("id"\) ON DELETE restrict/,
    );
    assert.match(
      sql0008,
      /CREATE UNIQUE INDEX "quotation_docs_official_pdf_uq" ON "quotation_documents" USING btree \("quotation_id","revision_number"\) WHERE "quotation_documents"\."document_kind" = 'QUOTATION_PDF' AND "quotation_documents"\."is_official_issued_copy" = true;/,
    );

    const uniqueBreakIdx = sql0008.indexOf(
      'ALTER TABLE "costing_quantity_breaks" ADD CONSTRAINT "costing_qty_breaks_id_sheet_uq" UNIQUE("id","costing_sheet_id");',
    );
    const fkBreakIdx = sql0008.indexOf(
      'CONSTRAINT "quotation_items_costing_break_fk" FOREIGN KEY ("costing_quantity_break_id","costing_sheet_id") REFERENCES "public"."costing_quantity_breaks"("id","costing_sheet_id")',
    );
    assert.ok(uniqueBreakIdx > 0, 'costing_qty_breaks_id_sheet_uq must exist in 0008 SQL');
    assert.ok(fkBreakIdx > uniqueBreakIdx, 'costing_qty_breaks_id_sheet_uq must execute BEFORE quotation_items_costing_break_fk');

    for (const forbidden of [
      'product_id',
      'products',
      'inventory_items',
      'warehouse',
      'stock_ledger',
      'materials_master',
      'machine_id',
      'sales_order',
    ]) {
      assert.equal(sql0008.toLowerCase().includes(forbidden), false, `0008 SQL must not reference ${forbidden}`);
    }
  });

  it('registers all granular quotation RBAC permissions and restricts lifecycle actions from broad role grants', () => {
    const quotationKeys = INITIAL_PERMISSIONS.filter((p) => p.module === 'quotations')
      .map((p) => p.key)
      .sort();

    assert.deepEqual(quotationKeys, [
      'quotations.records.accept',
      'quotations.records.approve',
      'quotations.records.cancel',
      'quotations.records.create',
      'quotations.records.issue',
      'quotations.records.read',
      'quotations.records.revise',
      'quotations.records.send',
      'quotations.records.submit',
      'quotations.records.update',
    ]);

    const salesDirector = INITIAL_ROLES.find((r) => r.code === 'SALES_DIRECTOR');
    assert.ok(salesDirector);
    for (const key of [
      'quotations.records.read',
      'quotations.records.create',
      'quotations.records.update',
      'quotations.records.approve',
    ]) {
      assert.ok(salesDirector.permissionKeys.includes(key));
    }

    const financeManager = INITIAL_ROLES.find((r) => r.code === 'FINANCE_MANAGER');
    assert.ok(financeManager);
    assert.ok(financeManager.permissionKeys.includes('quotations.records.read'));

    const sensitiveNewKeys = [
      'quotations.records.submit',
      'quotations.records.issue',
      'quotations.records.send',
      'quotations.records.accept',
      'quotations.records.revise',
      'quotations.records.cancel',
    ];
    for (const role of INITIAL_ROLES) {
      if (role.code === 'SUPER_ADMIN') continue;
      for (const sensitiveKey of sensitiveNewKeys) {
        assert.equal(
          role.permissionKeys.includes(sensitiveKey),
          false,
          `Role ${role.code} must not automatically receive ${sensitiveKey}`,
        );
      }
    }
  });
});

describe('Phase 2G.1 — Costing Snapshot Lock Contract (lockAndSnapshotApprovedCostingForItems)', () => {
  it('returns an empty array with zero lock calls when itemSelections is empty', async () => {
    const repo = new TestCostingRepository();
    const tx = createReadOnlyTxProxy();
    const result = await repo.lockAndSnapshotApprovedCostingForItems([], tx);
    assert.deepEqual(result, []);
    assert.equal(repo.traces.length, 0);
  });

  it('snapshots a single item with its primary quantity break tier when quantityBreakId is omitted', async () => {
    const repo = new TestCostingRepository();
    const tx = createReadOnlyTxProxy();

    const snapshots = await repo.lockAndSnapshotApprovedCostingForItems(
      [{ rfqItemId: ITEM_A_ID }],
      tx,
    );

    assert.equal(snapshots.length, 1);
    const snap = snapshots[0]!;
    assert.equal(snap.costingSheetId, SHEET_A_ID);
    assert.equal(snap.costingNumber, 'CST-2026-000001');
    assert.equal(snap.customerId, CUSTOMER_ID);
    assert.equal(snap.partName, 'Shaft Coupling A');
    assert.equal(snap.frozenDescription, 'Machined component line 1');
    assert.equal(snap.drawingRevisionCode, 'Rev-A');
    assert.equal(snap.isEngineeringValid, true);
    assert.equal(snap.selectedQuantityBreak?.id, QB_A_PRIMARY_ID);
    assert.equal(snap.selectedQuantityBreak?.sellingPricePerUnit, '462.0000');
    assert.equal(snap.referenceQuantity, '100.000');
    assert.equal(snap.formulaVersion, 'ROLLAMO-COSTING-V1');
    assert.equal(snap.engineVersion, '2F.1.0');
    assert.equal(snap.calculationHash, 'a'.repeat(64));
  });

  it('snapshots multi-item selection with explicit tier on one item and base fallback on another when no primary tier exists', async () => {
    const repo = new TestCostingRepository();
    const tx = createReadOnlyTxProxy();

    const snapshots = await repo.lockAndSnapshotApprovedCostingForItems(
      [
        { rfqItemId: ITEM_A_ID, quantityBreakId: QB_A_TIER2_ID },
        { rfqItemId: ITEM_B_ID },
      ],
      tx,
    );

    assert.equal(snapshots.length, 2);
    assert.equal(snapshots[0]!.rfqItemId, ITEM_A_ID);
    assert.equal(snapshots[0]!.selectedQuantityBreak?.id, QB_A_TIER2_ID);
    assert.equal(snapshots[0]!.selectedQuantityBreak?.sellingPricePerUnit, '410.0000');
    assert.equal(snapshots[0]!.referenceQuantity, '500.000');
    assert.equal(snapshots[0]!.unitSellingPrice, '410.0000');
    assert.equal(snapshots[0]!.effectiveMarginPct, '22.5000');

    assert.equal(snapshots[1]!.rfqItemId, ITEM_B_ID);
    assert.equal(snapshots[1]!.selectedQuantityBreak, null);
    assert.equal(snapshots[1]!.referenceQuantity, '250.000');
    assert.equal(snapshots[1]!.unitSellingPrice, '12.5000');
    assert.equal(snapshots[1]!.currencyCode, 'USD');
    assert.equal(snapshots[1]!.exchangeRateToInr, '83.500000');
  });

  it('locks downstream records in deterministic sorted UUID ascending order even on reversed caller input while preserving caller line order and forwarding tx', async () => {
    const repo = new TestCostingRepository();
    const tx = createReadOnlyTxProxy();

    // Reverse caller order: ITEM_B_ID first, ITEM_A_ID second
    const selections: QuotationItemCostingSelection[] = [
      { rfqItemId: ITEM_B_ID },
      { rfqItemId: ITEM_A_ID, quantityBreakId: QB_A_TIER2_ID },
    ];

    const snapshots = await repo.lockAndSnapshotApprovedCostingForItems(selections, tx);

    assert.deepEqual(
      repo.traces.map((t) => ({ step: t.step, ids: t.ids, sameTx: t.tx === tx })),
      [
        { step: 'readRfqItemsWithParentRfqs', ids: [ITEM_A_ID, ITEM_B_ID], sameTx: true },
        { step: 'lockDfmReviewsByItemsForShare', ids: [ITEM_A_ID, ITEM_B_ID], sameTx: true },
        { step: 'lockDrawingRevisionsByItemsForShare', ids: [ITEM_A_ID, ITEM_B_ID], sameTx: true },
        { step: 'lockApprovedCostingsByItemsForShare', ids: [ITEM_A_ID, ITEM_B_ID], sameTx: true },
        // Note: SHEET_B_ID (...601) < SHEET_A_ID (...602), proving independent lexicographic sheet sorting
        { step: 'lockInvalidationsBySheetsForShare', ids: [SHEET_B_ID, SHEET_A_ID], sameTx: true },
        { step: 'lockQuantityBreaksBySheetsForShare', ids: [SHEET_B_ID, SHEET_A_ID], sameTx: true },
      ],
    );

    assert.deepEqual(
      snapshots.map((s) => s.rfqItemId),
      [ITEM_B_ID, ITEM_A_ID],
      'Returned snapshot array must preserve caller input order',
    );
  });

  it('rejects duplicate rfqItemId selections before acquiring locks', async () => {
    const repo = new TestCostingRepository();
    const tx = createReadOnlyTxProxy();

    await assert.rejects(
      () =>
        repo.lockAndSnapshotApprovedCostingForItems(
          [{ rfqItemId: ITEM_A_ID }, { rfqItemId: ITEM_A_ID }],
          tx,
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /Duplicate/i.test(err.message),
    );
    assert.equal(repo.traces.length, 0);
  });

  it('rejects missing RFQ items and missing approved costing sheets', async () => {
    const repo = new TestCostingRepository();
    const tx = createReadOnlyTxProxy();

    repo.items.delete(ITEM_B_ID);
    await assert.rejects(
      () => repo.lockAndSnapshotApprovedCostingForItems([{ rfqItemId: ITEM_B_ID }], tx),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /does not exist/i.test(err.message),
    );

    const repo2 = new TestCostingRepository();
    repo2.sheets.delete(SHEET_A_ID);
    await assert.rejects(
      () => repo2.lockAndSnapshotApprovedCostingForItems([{ rfqItemId: ITEM_A_ID }], tx),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /no APPROVED costing sheet/i.test(err.message),
    );
  });

  it('rejects stale DFM, non-APPROVED DFM, and NOT_FEASIBLE DFM reviews', async () => {
    const repoStaleDfm = new TestCostingRepository();
    const newerDfmId = '00000000-0000-4000-8000-000000000599';
    repoStaleDfm.dfms.set(
      newerDfmId,
      makeDfmReview({
        id: newerDfmId,
        rfqItemId: ITEM_A_ID,
        reviewCycleNumber: 2,
        targetRevisionId: REV_A_ID,
      }),
    );
    await assert.rejects(
      () =>
        repoStaleDfm.lockAndSnapshotApprovedCostingForItems(
          [{ rfqItemId: ITEM_A_ID }],
          createReadOnlyTxProxy(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /stale DFM/i.test(err.message),
    );

    const repoNotFeasible = new TestCostingRepository();
    repoNotFeasible.dfms.get(DFM_A_ID)!.feasibilityOutcome = 'NOT_FEASIBLE';
    await assert.rejects(
      () =>
        repoNotFeasible.lockAndSnapshotApprovedCostingForItems(
          [{ rfqItemId: ITEM_A_ID }],
          createReadOnlyTxProxy(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /NOT_FEASIBLE/.test(err.message),
    );

    const repoNonApproved = new TestCostingRepository();
    repoNonApproved.dfms.get(DFM_A_ID)!.status = 'IN_REVIEW';
    await assert.rejects(
      () =>
        repoNonApproved.lockAndSnapshotApprovedCostingForItems(
          [{ rfqItemId: ITEM_A_ID }],
          createReadOnlyTxProxy(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /APPROVED DFM/.test(err.message),
    );
  });

  it('rejects approved costing sheets that have engineering invalidation records', async () => {
    const repo = new TestCostingRepository();
    repo.invalidations.set('00000000-0000-4000-8000-000000000999', {
      id: '00000000-0000-4000-8000-000000000999',
      costingSheetId: SHEET_A_ID,
      rfqItemId: ITEM_A_ID,
      supersededDfmReviewId: DFM_A_ID,
      reopenedDfmReviewId: '00000000-0000-4000-8000-000000000599',
      supersededDrawingRevisionId: REV_A_ID,
      newDrawingRevisionId: null,
      costingStatusAtInvalidation: 'APPROVED',
      reason: 'Tolerance change requested by customer',
      invalidatedBy: USER_ID,
      invalidatedAt: new Date('2026-01-12T10:00:00.000Z'),
      acknowledgedAt: null,
      acknowledgedBy: null,
    });

    await assert.rejects(
      () =>
        repo.lockAndSnapshotApprovedCostingForItems(
          [{ rfqItemId: ITEM_A_ID }],
          createReadOnlyTxProxy(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /invalidated/i.test(err.message),
    );
  });

  it('rejects inactive drawing revisions and mismatched drawing revision IDs', async () => {
    const repoInactive = new TestCostingRepository();
    repoInactive.revisions.get(REV_A_ID)!.status = 'SUPERSEDED';
    await assert.rejects(
      () =>
        repoInactive.lockAndSnapshotApprovedCostingForItems(
          [{ rfqItemId: ITEM_A_ID }],
          createReadOnlyTxProxy(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /not ACTIVE/.test(err.message),
    );

    const repoMismatch = new TestCostingRepository();
    repoMismatch.sheets.get(SHEET_A_ID)!.drawingRevisionId = null;
    await assert.rejects(
      () =>
        repoMismatch.lockAndSnapshotApprovedCostingForItems(
          [{ rfqItemId: ITEM_A_ID }],
          createReadOnlyTxProxy(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /drawing revision does not match/i.test(err.message),
    );
  });

  it('rejects quantityBreakId values that do not belong to the locked costing sheet', async () => {
    const repo = new TestCostingRepository();
    await assert.rejects(
      () =>
        repo.lockAndSnapshotApprovedCostingForItems(
          [{ rfqItemId: ITEM_A_ID, quantityBreakId: QB_B_ALT_ID }],
          createReadOnlyTxProxy(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /does not belong/.test(err.message),
    );
  });

  it('rejects CANCELLED or CLOSED parent RFQs and CANCELLED RFQ items', async () => {
    const repoCancelledRfq = new TestCostingRepository();
    repoCancelledRfq.rfqStatus = 'CANCELLED';
    await assert.rejects(
      () =>
        repoCancelledRfq.lockAndSnapshotApprovedCostingForItems(
          [{ rfqItemId: ITEM_A_ID }],
          createReadOnlyTxProxy(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /CANCELLED/.test(err.message),
    );

    const repoClosedRfq = new TestCostingRepository();
    repoClosedRfq.rfqStatus = 'CLOSED';
    await assert.rejects(
      () =>
        repoClosedRfq.lockAndSnapshotApprovedCostingForItems(
          [{ rfqItemId: ITEM_A_ID }],
          createReadOnlyTxProxy(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /CLOSED/.test(err.message),
    );

    const repoCancelledItem = new TestCostingRepository();
    repoCancelledItem.items.get(ITEM_A_ID)!.status = 'CANCELLED';
    await assert.rejects(
      () =>
        repoCancelledItem.lockAndSnapshotApprovedCostingForItems(
          [{ rfqItemId: ITEM_A_ID }],
          createReadOnlyTxProxy(),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 409 && /CANCELLED/.test(err.message),
    );
  });
});
