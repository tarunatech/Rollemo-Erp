import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getTableConfig, isPgEnum, type PgEnum } from 'drizzle-orm/pg-core';
import * as schema from '../database/schema/index.js';

describe('Module 13 Phase 1C.1 — Drizzle Inventory & FIFO Schema Registry', () => {
  it('registers exactly the 15 approved Module 13 PostgreSQL enums and values', () => {
    const expectedEnums: Record<string, readonly string[]> = {
      inv_item_kind: ['PART', 'RAW_MATERIAL_SIZE'],
      inv_stock_stage: [
        'RAW_MATERIAL',
        'BOUGHT_OUT',
        'WIP_COMPONENT',
        'FINISHED_GOOD',
        'TOOLING_SPARE',
      ],
      inv_receipt_type: [
        'OPENING_BALANCE',
        'MANUAL_RECEIPT',
        'PURCHASE_GRN_REF',
        'PRODUCTION_FG_RECEIPT',
        'SUBCONTRACT_RETURN_REF',
      ],
      inv_receipt_status: ['POSTED', 'PARTIALLY_REVERSED', 'REVERSED'],
      inv_lot_qc_status: [
        'PENDING_QC',
        'PARTIALLY_ACCEPTED',
        'ACCEPTED',
        'QUARANTINED',
        'REJECTED',
      ],
      inv_qc_app_action: [
        'INITIAL_INSPECTION_DISPOSITION',
        'REINSPECTION_HOLD',
        'REINSPECTION_RELEASE',
        'FG_ELIGIBILITY_RECEIPT',
      ],
      inv_reservation_source_type: ['WORK_ORDER', 'SALES_ORDER', 'MATERIAL_REQUEST', 'MANUAL'],
      inv_reservation_status: [
        'ACTIVE',
        'PARTIALLY_CONSUMED',
        'CONSUMED',
        'RELEASED',
        'CANCELLED',
      ],
      inv_issue_type: ['FIFO_GENERAL', 'RESERVATION_CONSUMPTION', 'WORK_ORDER_ISSUE'],
      inv_issue_status: ['POSTED', 'PARTIALLY_REVERSED', 'REVERSED'],
      inv_return_status: ['POSTED', 'PARTIALLY_REVERSED', 'REVERSED'],
      inv_adjustment_type: ['INCREASE', 'DECREASE', 'SCRAP_WRITE_OFF'],
      inv_adjustment_status: ['POSTED', 'REVERSED'],
      inv_ledger_movement_type: [
        'OPENING_RECEIPT',
        'MANUAL_RECEIPT',
        'PURCHASE_GRN_RECEIPT',
        'FG_RECEIPT',
        'SUBCONTRACT_RETURN_RECEIPT',
        'RECEIPT_REVERSAL',
        'QC_PARTIAL_ACCEPT',
        'QC_ACCEPT_RELEASE',
        'QC_QUARANTINE_HOLD',
        'QC_REJECT_SCRAP',
        'SUPPLIER_RETURN',
        'RESERVE',
        'RESERVATION_RELEASE',
        'RESERVATION_RELEASE_QUARANTINED',
        'FIFO_ISSUE',
        'WORK_ORDER_ISSUE',
        'RESERVATION_CONSUMPTION',
        'ISSUE_REVERSAL',
        'SHOP_FLOOR_RETURN',
        'SHOP_FLOOR_RETURN_REVERSAL',
        'ADJUSTMENT_IN',
        'ADJUSTMENT_OUT',
        'SCRAP_WRITE_OFF',
        'ADJUSTMENT_REVERSAL',
      ],
      inv_stock_bucket: [
        'AVAILABLE',
        'RESERVED',
        'QUARANTINED',
        'CONSUMED',
        'REJECTED',
        'SUPPLIER_RETURNED',
        'RECEIPT_REVERSED',
        'RETURN_REVERSED',
      ],
    };

    const exportedInvEnums = (Object.values(schema) as unknown[])
      .filter((v): v is PgEnum<[string, ...string[]]> => isPgEnum(v))
      .filter((e) => e.enumName.startsWith('inv_'));

    assert.equal(exportedInvEnums.length, 15);
    const byName = new Map(exportedInvEnums.map((e) => [e.enumName, e.enumValues]));
    assert.deepEqual([...byName.keys()].sort(), Object.keys(expectedEnums).sort());

    for (const [name, vals] of Object.entries(expectedEnums)) {
      assert.deepEqual(byName.get(name), vals, `Enum values mismatch for ${name}`);
    }
  });

  it('registers all 22 approved Module 13 tables without circular imports or duplicate identity columns', () => {
    const expectedTableNames = [
      'inventory_item_configs',
      'inventory_uom_conversions',
      'inventory_receipts',
      'inventory_lots',
      'inventory_receipt_lines',
      'inventory_receipt_reversals',
      'inventory_receipt_reversal_lines',
      'inventory_lot_qc_applications',
      'inventory_reservations',
      'inventory_reservation_allocations',
      'inventory_issues',
      'inventory_issue_allocations',
      'inventory_issue_reversals',
      'inventory_issue_reversal_allocations',
      'inventory_returns',
      'inventory_return_allocations',
      'inventory_return_reversals',
      'inventory_return_reversal_allocations',
      'inventory_supplier_returns',
      'inventory_supplier_return_lines',
      'inventory_adjustments',
      'inventory_stock_ledger',
    ];

    const invTables = [
      schema.inventoryItemConfigs,
      schema.inventoryUomConversions,
      schema.inventoryReceipts,
      schema.inventoryLots,
      schema.inventoryReceiptLines,
      schema.inventoryReceiptReversals,
      schema.inventoryReceiptReversalLines,
      schema.inventoryLotQcApplications,
      schema.inventoryReservations,
      schema.inventoryReservationAllocations,
      schema.inventoryIssues,
      schema.inventoryIssueAllocations,
      schema.inventoryIssueReversals,
      schema.inventoryIssueReversalAllocations,
      schema.inventoryReturns,
      schema.inventoryReturnAllocations,
      schema.inventoryReturnReversals,
      schema.inventoryReturnReversalAllocations,
      schema.inventorySupplierReturns,
      schema.inventorySupplierReturnLines,
      schema.inventoryAdjustments,
      schema.inventoryStockLedger,
    ];

    const configs = invTables.map((t) => getTableConfig(t));
    assert.equal(configs.length, 22);
    assert.deepEqual(configs.map((c) => c.name), expectedTableNames);

    // Every Module 13 table exposes UNIQUE(organization_id, id)
    for (const cfg of configs) {
      const hasOrgIdUq = cfg.uniqueConstraints.some(
        (u) =>
          u.columns.length === 2 &&
          u.columns[0]?.name === 'organization_id' &&
          u.columns[1]?.name === 'id',
      );
      assert.equal(hasOrgIdUq, true, `Missing UNIQUE(organization_id, id) on ${cfg.name}`);
    }

    // No redundant part_id / raw_material_* identity columns on lots or stock ledger
    const lotsCfg = getTableConfig(schema.inventoryLots);
    const ledgerCfg = getTableConfig(schema.inventoryStockLedger);
    for (const badCol of ['part_id', 'raw_material_id', 'raw_material_size_id']) {
      assert.equal(
        lotsCfg.columns.some((c) => c.name === badCol),
        false,
        `Redundant column ${badCol} must not exist on inventory_lots`,
      );
      assert.equal(
        ledgerCfg.columns.some((c) => c.name === badCol),
        false,
        `Redundant column ${badCol} must not exist on inventory_stock_ledger`,
      );
    }

    // Separate has_qc_hold & has_expiry_hold on inventory_lots + scale-4/6/4/4 precisions
    assert.ok(lotsCfg.columns.some((c) => c.name === 'has_qc_hold'));
    assert.ok(lotsCfg.columns.some((c) => c.name === 'has_expiry_hold'));
    assert.equal(lotsCfg.columns.find((c) => c.name === 'available_qty')?.getSQLType(), 'numeric(14, 4)');
    assert.equal(lotsCfg.columns.find((c) => c.name === 'unit_cost_inr')?.getSQLType(), 'numeric(16, 4)');
    assert.equal(lotsCfg.columns.find((c) => c.name === 'uom')?.getSQLType(), 'varchar(30)');
    const convCfg = getTableConfig(schema.inventoryUomConversions);
    assert.equal(convCfg.columns.find((c) => c.name === 'to_base_factor')?.getSQLType(), 'numeric(16, 6)');
    const issCfg = getTableConfig(schema.inventoryIssues);
    assert.equal(issCfg.columns.find((c) => c.name === 'total_cost_inr')?.getSQLType(), 'numeric(18, 4)');

    // Key check constraints & non-unique reversal ledger index
    assert.ok(lotsCfg.checks.some((c) => c.name === 'inv_lots_conservation_chk'));
    assert.ok(lotsCfg.checks.some((c) => c.name === 'inv_lots_hold_no_avail_chk'));
    assert.ok(lotsCfg.checks.some((c) => c.name === 'inv_lots_qc_status_chk'));
    assert.ok(issCfg.checks.some((c) => c.name === 'inv_iss_qty_bounds_chk'));
    assert.ok(ledgerCfg.indexes.some((i) => i.config.name === 'inv_ledger_reverses_idx' && i.config.unique === false));

    // Parent composite unique constraints for org-scoped FKs
    const prodWoCfg = getTableConfig(schema.productionWorkOrders);
    assert.ok(prodWoCfg.uniqueConstraints.some((u) => u.name === 'prod_wo_org_id_uq'));
    const qInspCfg = getTableConfig(schema.qualityInspections);
    assert.ok(qInspCfg.uniqueConstraints.some((u) => u.name === 'quality_inspections_org_id_uq'));
    const qRejCfg = getTableConfig(schema.qualityRejections);
    assert.ok(qRejCfg.uniqueConstraints.some((u) => u.name === 'quality_rejections_org_id_uq'));
    const qFgCfg = getTableConfig(schema.qcFinishedGoodsEligibility);
    assert.ok(qFgCfg.uniqueConstraints.some((u) => u.name === 'qc_fg_elig_org_id_uq'));
    const soHdrCfg = getTableConfig(schema.salesOrderHeaders);
    assert.ok(soHdrCfg.uniqueConstraints.some((u) => u.name === 'sales_order_headers_id_org_uq'));

    // Verify zero duplicate table definitions inside schema exports & every org-scoped FK resolves cleanly
    const exportedInvTableConfigs = (Object.values(schema) as unknown[])
      .filter((v): v is typeof schema.inventoryLots => typeof v === 'object' && v !== null && Symbol.for('drizzle:Name') in v)
      .map((t) => getTableConfig(t))
      .filter((c) => c.name.startsWith('inventory_'));
    assert.equal(exportedInvTableConfigs.length, 22);

    const fkCounts = configs.reduce((sum, c) => sum + c.foreignKeys.length, 0);
    assert.ok(fkCounts >= 60, `Expected comprehensive org-scoped/global FKs across 22 tables, got ${fkCounts}`);

    // Verify composite org-scoped FKs across critical child tables
    const resCfg = getTableConfig(schema.inventoryReservations);
    assert.ok(resCfg.foreignKeys.some((fk) => fk.getName() === 'inv_res_org_cfg_fk'));
    assert.ok(resCfg.foreignKeys.some((fk) => fk.getName() === 'inv_res_org_wo_fk'));
    assert.ok(resCfg.foreignKeys.some((fk) => fk.getName() === 'inv_res_org_so_fk'));

    const qcAppsCfg = getTableConfig(schema.inventoryLotQcApplications);
    assert.ok(qcAppsCfg.foreignKeys.some((fk) => fk.getName() === 'inv_lot_qc_apps_org_lot_fk'));
    assert.ok(qcAppsCfg.foreignKeys.some((fk) => fk.getName() === 'inv_lot_qc_apps_org_insp_fk'));
    assert.ok(qcAppsCfg.foreignKeys.some((fk) => fk.getName() === 'inv_lot_qc_apps_org_fg_elig_fk'));
    assert.ok(qcAppsCfg.indexes.some((i) => i.config.name === 'inv_lot_qc_apps_initial_insp_uq' && i.config.unique === true));
  });
});
