import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { DatabaseTransaction } from '../database/index.js';
import { createImportPreviewStore } from '../modules/item-master/import/importPreviewStore.js';
import { createItemMasterImportCommitService } from '../modules/item-master/import/itemMasterImportCommit.service.js';
import type { ItemMasterImportCommitRepositoryContract } from '../modules/item-master/import/itemMasterImportCommit.repository.js';
import {
  applyDecisionsToPreviewData,
  type FullImportPreviewData,
} from '../modules/item-master/import/itemMasterImportPreview.service.js';
import { commitImportValidation } from '../modules/item-master/import/itemMasterImport.validation.js';
import { ApiError } from '../utils/ApiError.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const ACTOR = { userId: USER_A, ipAddress: '127.0.0.1', userAgent: 'commit-test' };

function makePreviewData(): FullImportPreviewData {
  return {
    duplicatePolicy: {
      newValid: 'READY_TO_INSERT',
      identicalExisting: 'UNCHANGED',
      changedExisting: 'UPDATE_PENDING',
      ambiguous: 'REVIEW',
      invalid: 'ERROR',
    },
    summary: {
      totalMaterials: 2,
      totalSizes: 2,
      totalSuppliers: 1,
      totalParts: 3,
      readyToInsertCount: 3,
      unchangedCount: 1,
      updatePendingCount: 2,
      updateApprovedCount: 0,
      keepExistingCount: 0,
      reviewCount: 1,
      errorCount: 1,
    },
    materials: [
      {
        recordKey: 'mat:2',
        sourceSheet: 'RAW MATERIAL DATA',
        excelRow: 2,
        materialGrade: 'EN1A',
        materialNumber: '1.0715-NEW',
        description: 'Updated Bright Bar',
        status: 'UPDATE_PENDING',
        validationStatus: 'WARNING',
        existingMaterialId: 'mat-existing-1',
        existingValues: {
          materialGrade: 'EN1A',
          materialNumber: '1.0715',
          description: 'Old Bright Bar',
        },
        incomingValues: {
          materialGrade: 'EN1A',
          materialNumber: '1.0715-NEW',
          description: 'Updated Bright Bar',
        },
        changedFields: ['materialNumber', 'description'],
        warnings: ['Existing raw material has changed fields: materialNumber, description'],
        errors: [],
      },
      {
        recordKey: 'mat:22',
        sourceSheet: 'RAW MATERIAL DATA',
        excelRow: 22,
        materialGrade: 'SS431 ( X17CrNi16-2)',
        materialNumber: '1.4057',
        description: 'SS431 Bright Bar',
        status: 'READY_TO_INSERT',
        validationStatus: 'VALID',
        existingMaterialId: null,
        existingValues: null,
        incomingValues: {
          materialGrade: 'SS431 ( X17CrNi16-2)',
          materialNumber: '1.4057',
          description: 'SS431 Bright Bar',
        },
        changedFields: [],
        warnings: [],
        errors: [],
      },
    ],
    sizes: [
      {
        recordKey: 'size:2',
        sourceSheet: 'RAW MATERIAL DATA',
        excelRow: 2,
        materialGrade: 'EN1A',
        sizeLabel: 'Ø6.35',
        normalizedSize: 'Ø6.35',
        status: 'UNCHANGED',
        validationStatus: 'VALID',
        existingMaterialId: 'mat-existing-1',
        existingSizeId: 'sz-existing-1',
        existingValues: { sizeLabel: 'Ø6.35', normalizedSize: 'Ø6.35', isActive: true },
        incomingValues: { sizeLabel: 'Ø6.35', normalizedSize: 'Ø6.35', isActive: true },
        changedFields: [],
        warnings: [],
        errors: [],
      },
      {
        recordKey: 'size:22',
        sourceSheet: 'RAW MATERIAL DATA',
        excelRow: 22,
        materialGrade: 'SS431 ( X17CrNi16-2)',
        sizeLabel: 'Ø25.10',
        normalizedSize: 'Ø25.10',
        status: 'READY_TO_INSERT',
        validationStatus: 'VALID',
        existingMaterialId: null,
        existingSizeId: null,
        existingValues: null,
        incomingValues: { sizeLabel: 'Ø25.10', normalizedSize: 'Ø25.10', isActive: true },
        changedFields: [],
        warnings: [],
        errors: [],
      },
    ],
    suppliers: [
      {
        recordKey: 'sup:4',
        sourceSheet: 'RAW MATERIAL DATA',
        excelRow: 4,
        materialGrade: 'EN1A',
        rawMaterialSizeId: null,
        rawSupplierText: 'Chaand International',
        extractedGstin: '27AMYPS5707J1Z5',
        extractedName: 'Chaand International',
        proposedMatchStatus: 'VERIFIED',
        matchedVendor: {
          id: 'vendor-1',
          vendorCode: 'VND-00001',
          displayName: 'Chaand International',
          gstin: '27AMYPS5707J1Z5',
        },
        existingSupplierId: null,
        status: 'READY_TO_INSERT',
        validationStatus: 'VALID',
        existingValues: null,
        incomingValues: {
          vendorId: 'vendor-1',
          rawSupplierText: 'Chaand International',
          matchStatus: 'VERIFIED',
        },
        changedFields: [],
        warnings: [],
        errors: [],
      },
    ],
    parts: [
      {
        recordKey: 'part:2',
        sourceSheet: 'LIST OF PARTS',
        excelRow: 2,
        serialNumber: '1',
        partNumber: 'THM0043174',
        drawingRevision: '03',
        drawingRevisionDate: '2020-01-15',
        codeNumber: '229',
        partDescription: 'UPDATED SHAFT',
        materialGradeInput: 'EN1A',
        rawMaterialSizeInput: 'Ø6.35',
        weightPerPieceKg: '0.4500',
        matchedMaterial: { id: 'mat-existing-1', materialGrade: 'EN1A', matchType: 'EXACT' },
        matchedSize: { id: 'sz-existing-1', sizeLabel: 'Ø6.35' },
        existingPartId: 'part-existing-1',
        status: 'UPDATE_PENDING',
        validationStatus: 'WARNING',
        existingValues: {
          partNumber: 'THM0043174',
          drawingRevision: '02',
          partDescription: 'OLD SHAFT',
          weightPerPieceKg: '0.4390',
        },
        incomingValues: {
          partNumber: 'THM0043174',
          drawingRevision: '03',
          partDescription: 'UPDATED SHAFT',
          weightPerPieceKg: '0.4500',
        },
        changedFields: ['partDescription', 'drawingRevision', 'weightPerPieceKg'],
        warnings: ['Existing part has changed fields'],
        errors: [],
      },
      {
        recordKey: 'part:7',
        sourceSheet: 'LIST OF PARTS',
        excelRow: 7,
        serialNumber: '6',
        partNumber: '6201255000',
        drawingRevision: '06',
        drawingRevisionDate: '2017-07-17',
        codeNumber: '236',
        partDescription: 'L.H. SELECTOR',
        materialGradeInput: 'SS431',
        rawMaterialSizeInput: 'Ø25.10',
        weightPerPieceKg: '0.6070',
        matchedMaterial: {
          id: null,
          materialGrade: 'SS431 ( X17CrNi16-2)',
          matchType: 'ALIAS',
        },
        matchedSize: { id: null, sizeLabel: 'Ø25.10' },
        existingPartId: null,
        status: 'READY_TO_INSERT',
        validationStatus: 'VALID',
        existingValues: null,
        incomingValues: { partNumber: '6201255000' },
        changedFields: [],
        warnings: [],
        errors: [],
      },
      {
        recordKey: 'part:9',
        sourceSheet: 'LIST OF PARTS',
        excelRow: 9,
        serialNumber: '8',
        partNumber: 'BAD-PART',
        drawingRevision: '01',
        drawingRevisionDate: null,
        codeNumber: null,
        partDescription: 'BAD',
        materialGradeInput: 'MISSING',
        rawMaterialSizeInput: 'Ø10.00',
        weightPerPieceKg: '0',
        matchedMaterial: { id: null, materialGrade: 'MISSING', matchType: 'UNRESOLVED' },
        matchedSize: { id: null, sizeLabel: null },
        existingPartId: null,
        status: 'ERROR',
        validationStatus: 'ERROR',
        existingValues: null,
        incomingValues: {},
        changedFields: [],
        warnings: [],
        errors: ['Material grade "MISSING" not found'],
      },
    ],
  };
}

function createFakeCommitRepo() {
  const insertedMaterials: unknown[] = [];
  const updatedMaterials: unknown[] = [];
  const insertedSizes: unknown[] = [];
  const insertedSuppliers: unknown[] = [];
  const insertedParts: unknown[] = [];
  const updatedParts: unknown[] = [];

  const repo: ItemMasterImportCommitRepositoryContract = {
    async insertRawMaterial(input) {
      const rec = {
        id: 'mat-new-1',
        ...input,
        isActive: true,
        createdBy: input.actorUserId,
        updatedBy: input.actorUserId,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      insertedMaterials.push(rec);
      return rec;
    },
    async findRawMaterialByIdForUpdate(id) {
      return {
        id,
        materialGrade: 'EN1A',
        materialNumber: '1.0715',
        description: 'Old Bright Bar',
        isActive: true,
        createdBy: USER_A,
        updatedBy: USER_A,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    },
    async updateRawMaterial(id, input) {
      const rec = {
        id,
        materialGrade: 'EN1A',
        materialNumber: input.materialNumber ?? '1.0715',
        description: input.description ?? 'Old Bright Bar',
        isActive: true,
        createdBy: USER_A,
        updatedBy: input.actorUserId,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      updatedMaterials.push(rec);
      return rec;
    },
    async insertRawMaterialSize(input) {
      const rec = {
        id: 'sz-new-1',
        ...input,
        isActive: true,
        createdBy: input.actorUserId,
        updatedBy: input.actorUserId,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      insertedSizes.push(rec);
      return rec;
    },
    async findSizeByIdForUpdate() {
      return null;
    },
    async updateRawMaterialSize() {
      return null;
    },
    async insertRawMaterialSupplier(input) {
      const rec = {
        id: 'sup-new-1',
        ...input,
        isActive: true,
        createdBy: input.actorUserId,
        updatedBy: input.actorUserId,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      insertedSuppliers.push(rec);
      return rec;
    },
    async findSupplierByIdForUpdate() {
      return null;
    },
    async updateRawMaterialSupplier() {
      return null;
    },
    async insertPart(input) {
      const rec = {
        id: 'part-new-1',
        ...input,
        isActive: true,
        createdBy: input.actorUserId,
        updatedBy: input.actorUserId,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      insertedParts.push(rec);
      return rec;
    },
    async findPartByIdForUpdate(id) {
      return {
        id,
        serialNumber: '1',
        partNumber: 'THM0043174',
        drawingRevision: '02',
        drawingRevisionDate: '2016-09-19',
        codeNumber: '229',
        partDescription: 'OLD SHAFT',
        rawMaterialId: 'mat-existing-1',
        rawMaterialSizeId: 'sz-existing-1',
        weightPerPieceKg: '0.4390',
        isActive: true,
        createdBy: USER_A,
        updatedBy: USER_A,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    },
    async updatePart(id, input) {
      const rec = {
        id,
        serialNumber: '1',
        partNumber: 'THM0043174',
        drawingRevision: input.drawingRevision ?? '02',
        drawingRevisionDate: input.drawingRevisionDate ?? '2016-09-19',
        codeNumber: input.codeNumber ?? '229',
        partDescription: input.partDescription ?? 'OLD SHAFT',
        rawMaterialId: input.rawMaterialId ?? 'mat-existing-1',
        rawMaterialSizeId: input.rawMaterialSizeId ?? 'sz-existing-1',
        weightPerPieceKg: input.weightPerPieceKg ?? '0.4390',
        isActive: true,
        createdBy: USER_A,
        updatedBy: input.actorUserId,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      updatedParts.push(rec);
      return rec;
    },
  };

  return {
    repo,
    insertedMaterials,
    updatedMaterials,
    insertedSizes,
    insertedSuppliers,
    insertedParts,
    updatedParts,
  };
}

describe('Item Master Stage 3.3 — Import Decisions, Commit & Reconciliation', () => {
  it('commits new inserts, approved updates only, skips unchanged, keeps rejected updates, excludes errors, and blocks replay', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rollamo-commit-test-'));
    try {
      const store = createImportPreviewStore<FullImportPreviewData>({ storageDir: tempDir });
      const saved = store.save({
        userId: USER_A,
        workbookSha256: 'a'.repeat(64),
        originalFilename: 'ERP Data.xlsx',
        data: makePreviewData(),
      });

      const fake = createFakeCommitRepo();
      const auditEvents: Array<{ action: string; entityType: string }> = [];
      const commitSvc = createItemMasterImportCommitService({
        commitRepo: fake.repo,
        previewStore: store,
        auditService: {
          async record(entry) {
            auditEvents.push({ action: entry.action, entityType: entry.entityType });
            return {} as never;
          },
        },
        runInTransaction: async (fn) => fn({} as DatabaseTransaction),
      });

      // Cross-user commit rejected with 403 without consuming token
      await assert.rejects(
        () =>
          commitSvc.commitImport({
            previewToken: saved.token,
            actor: { userId: USER_B, ipAddress: '127.0.0.1', userAgent: 'x' },
          }),
        (err: unknown) => err instanceof ApiError && err.statusCode === 403,
      );

      // Approve part:2 update, keep existing mat:2
      const report = await commitSvc.commitImport({
        previewToken: saved.token,
        decisions: [
          { recordKey: 'mat:2', decision: 'KEEP_EXISTING' },
          { recordKey: 'part:2', decision: 'UPDATE' },
        ],
        actor: ACTOR,
      });

      assert.equal(report.inserted, 4); // mat:22, size:22, sup:4, part:7
      assert.equal(report.updated, 1); // part:2
      assert.equal(report.skipped, 1); // size:2
      assert.equal(report.keptExisting, 1); // mat:2
      assert.equal(report.failedCount, 1); // part:9
      assert.equal(report.totalProcessed, 8);

      // Supplier was inserted at material level (rawMaterialSizeId = null) even though mat:2 update was kept existing
      assert.equal(
        (fake.insertedSuppliers[0] as { rawMaterialSizeId: null }).rawMaterialSizeId,
        null,
      );
      assert.equal(fake.updatedMaterials.length, 0);
      assert.equal(fake.updatedParts.length, 1);
      assert.equal(auditEvents.at(-1)?.action, 'IMPORT_COMMIT');

      // Token replay rejected with 404
      await assert.rejects(
        () => commitSvc.commitImport({ previewToken: saved.token, actor: ACTOR }),
        (err: unknown) => err instanceof ApiError && err.statusCode === 404,
      );
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects decisions targeting non-pending records and client-injected commit fields', () => {
    const data = makePreviewData();
    assert.throws(
      () => applyDecisionsToPreviewData(data, [{ recordKey: 'size:2', decision: 'UPDATE' }]),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );
    assert.throws(() =>
      commitImportValidation.body.parse({
        previewToken: 'a'.repeat(64),
        existingMaterialId: 'forged',
      }),
    );
  });
});
