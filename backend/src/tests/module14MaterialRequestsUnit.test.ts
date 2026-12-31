import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import { DEFAULT_DOCUMENT_SEQUENCES } from '../modules/document-sequences/documentSequence.service.js';
import {
  createMaterialRequestValidation,
  fulfillMaterialRequestValidation,
  reviewMaterialRequestValidation,
} from '../modules/material-requests/materialRequests.validation.js';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';

test('Module 14 RBAC permissions and MATERIAL_REQUEST sequence are registered', () => {
  const mrPerms = INITIAL_PERMISSIONS.filter((p) =>
    p.key.startsWith('material_requests.'),
  ).map((p) => p.key);
  assert.deepEqual(mrPerms.sort(), [
    'material_requests.records.approve',
    'material_requests.records.cancel',
    'material_requests.records.create',
    'material_requests.records.fulfill',
    'material_requests.records.read',
    'material_requests.records.submit',
    'material_requests.records.update',
  ]);

  const prodMgr = INITIAL_ROLES.find((r) => r.code === 'PRODUCTION_MANAGER');
  assert.ok(prodMgr?.permissionKeys.includes('material_requests.records.approve'));
  assert.ok(prodMgr?.permissionKeys.includes('material_requests.records.fulfill'));

  const seq = DEFAULT_DOCUMENT_SEQUENCES.find((s) => s.documentType === 'MATERIAL_REQUEST');
  assert.ok(seq);
  assert.equal(seq.prefix, 'MR');
});

test('Material request validation enforces item XOR, positive qty, and inventory evidence', () => {
  const badPart = createMaterialRequestValidation.body.safeParse({
    requestingDepartment: 'Tool Room',
    requiredByDate: '2027-01-15',
    purpose: 'Restock bolts',
    lines: [{ itemKind: 'PART', requestedQty: '5', uom: 'NOS' }],
  });
  assert.equal(badPart.success, false);

  const badQty = createMaterialRequestValidation.body.safeParse({
    requestingDepartment: 'Tool Room',
    requiredByDate: '2027-01-15',
    purpose: 'Restock bolts',
    lines: [{ itemKind: 'PART', partId: UUID_1, requestedQty: '0', uom: 'NOS' }],
  });
  assert.equal(badQty.success, false);

  const badFulfill = fulfillMaterialRequestValidation.body.safeParse({
    lines: [{ lineId: UUID_1, fulfillQty: '2' }],
  });
  assert.equal(badFulfill.success, false);

  const okFulfill = fulfillMaterialRequestValidation.body.safeParse({
    lines: [{ lineId: UUID_1, fulfillQty: '2', inventoryIssueId: UUID_2 }],
  });
  assert.equal(okFulfill.success, true);

  const okReview = reviewMaterialRequestValidation.body.safeParse({
    notes: 'Partial approval',
    lineDecisions: [{ lineId: UUID_1, approvedQty: '3.5000', decision: 'APPROVE' }],
  });
  assert.equal(okReview.success, true);
});
