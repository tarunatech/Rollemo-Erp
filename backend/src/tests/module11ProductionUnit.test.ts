import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import {
  createWorkOrderSchema,
  logProductionEntrySchema,
  reasonActionSchema,
  submitOperationQcSchema,
  updateWorkOrderSchema,
} from '../modules/production/production.validation.js';

describe('Module 11 — Work Orders & Shop Floor Unit Tests', () => {
  it('registers complete granular Module 11 permissions across roles cleanly', () => {
    const prodPerms = INITIAL_PERMISSIONS.filter((p) => p.module === 'production').map((p) => p.key);
    for (const expected of [
      'production.orders.read',
      'production.orders.create',
      'production.orders.update',
      'production.orders.release',
      'production.orders.hold',
      'production.orders.cancel',
      'production.orders.complete',
      'production.operations.execute',
      'production.entries.create',
      'production.qc.submit',
      'production.documents.read',
      'production.documents.manage',
    ]) {
      assert(prodPerms.includes(expected), `Missing permission ${expected}`);
    }

    const prodMgr = INITIAL_ROLES.find((r) => r.code === 'PRODUCTION_MANAGER')!;
    assert(Array.isArray(prodMgr.permissionKeys));
    assert(prodMgr.permissionKeys.includes('production.orders.release'));
    assert(prodMgr.permissionKeys.includes('production.orders.complete'));
    assert(prodMgr.permissionKeys.includes('production.documents.manage'));

    const opRole = INITIAL_ROLES.find((r) => r.code === 'OPERATOR')!;
    assert(Array.isArray(opRole.permissionKeys));
    assert(opRole.permissionKeys.includes('production.operations.execute'));
    assert(opRole.permissionKeys.includes('production.entries.create'));
    assert(opRole.permissionKeys.includes('production.qc.submit'));
    assert(!opRole.permissionKeys.includes('production.orders.create'));
    assert(!opRole.permissionKeys.includes('production.orders.release'));
    assert(!opRole.permissionKeys.includes('production.orders.cancel'));

    const qhRole = INITIAL_ROLES.find((r) => r.code === 'QUALITY_HEAD')!;
    assert(Array.isArray(qhRole.permissionKeys));
    assert(qhRole.permissionKeys.includes('production.orders.read'));
    assert(!qhRole.permissionKeys.includes('production.entries.create'));
  });

  it('enforces createWorkOrderSchema sales order & date consistency', () => {
    const missingSo = createWorkOrderSchema.safeParse({
      sourceType: 'SALES_ORDER',
      partId: '11111111-1111-4111-8111-111111111111',
      plannedQty: 50,
    });
    assert.equal(missingSo.success, false);

    const invertedDates = createWorkOrderSchema.safeParse({
      sourceType: 'STOCK_REPLENISHMENT',
      partId: '11111111-1111-4111-8111-111111111111',
      plannedQty: 50,
      plannedStartDate: '2026-12-20',
      plannedDueDate: '2026-12-10',
    });
    assert.equal(invertedDates.success, false);

    const valid = createWorkOrderSchema.safeParse({
      sourceType: 'STOCK_REPLENISHMENT',
      partId: '11111111-1111-4111-8111-111111111111',
      plannedQty: 50,
      plannedStartDate: '2026-12-10',
      plannedDueDate: '2026-12-20',
      releaseImmediately: true,
    });
    assert.equal(valid.success, true);
  });

  it('enforces logProductionEntrySchema quantity, scrap reason, and downtime reason rules', () => {
    const zeroAll = logProductionEntrySchema.safeParse({
      goodQty: 0,
      scrapQty: 0,
    });
    assert.equal(zeroAll.success, false);

    const missingScrapReason = logProductionEntrySchema.safeParse({
      goodQty: 10,
      scrapQty: 2,
    });
    assert.equal(missingScrapReason.success, false);

    const missingDowntimeReason = logProductionEntrySchema.safeParse({
      goodQty: 10,
      downtimeMinutes: 25,
    });
    assert.equal(missingDowntimeReason.success, false);

    const valid = logProductionEntrySchema.safeParse({
      idempotencyKey: 'key-op10-001',
      goodQty: 95,
      scrapQty: 5,
      scrapReason: 'Tool tip wear on final pass',
      runMinutes: 45,
      downtimeMinutes: 10,
      downtimeReason: 'Insert indexing',
    });
    assert.equal(valid.success, true);
  });

  it('enforces reason length on hold/cancel and batch positivity on submitQc', () => {
    assert.equal(reasonActionSchema.safeParse({ reason: 'ok' }).success, false);
    assert.equal(reasonActionSchema.safeParse({ reason: 'Raw material shortage hold' }).success, true);
    assert.equal(submitOperationQcSchema.safeParse({ batchQty: 0 }).success, false);
    assert.equal(submitOperationQcSchema.safeParse({ batchQty: 25 }).success, true);
    assert.equal(
      updateWorkOrderSchema.safeParse({
        plannedStartDate: '2026-12-15',
        plannedDueDate: '2026-12-01',
      }).success,
      false,
    );
  });
});
