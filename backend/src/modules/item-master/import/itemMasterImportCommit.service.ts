import { withTransaction, type DatabaseTransaction } from '../../../database/index.js';
import { ApiError } from '../../../utils/ApiError.js';
import { auditLogService } from '../../audit/auditLog.service.js';
import type { ActorContext } from '../../organization/organization.service.js';
import {
  importPreviewStore as defaultPreviewStore,
  type ImportPreviewStoreContract,
} from './importPreviewStore.js';
import {
  applyDecisionsToPreviewData,
  type FullImportPreviewData,
  type PreviewDecisionInput,
} from './itemMasterImportPreview.service.js';
import {
  itemMasterImportCommitRepository,
  type ItemMasterImportCommitRepositoryContract,
} from './itemMasterImportCommit.repository.js';

export interface ImportFailedRecord {
  recordKey: string;
  sourceSheet: string;
  excelRow: number;
  reason: string;
}

export interface ImportReconciliationReport {
  previewToken: string;
  originalFilename: string;
  totalProcessed: number;
  inserted: number;
  updated: number;
  skipped: number;
  keptExisting: number;
  reviewRequired: number;
  failedCount: number;
  failedRecords: ImportFailedRecord[];
}

export interface ItemMasterImportCommitDependencies {
  commitRepo?: ItemMasterImportCommitRepositoryContract;
  previewStore?: ImportPreviewStoreContract<FullImportPreviewData>;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

function normalizeKey(value: string): string {
  return value.replace(/\u00a0/g, ' ').trim().replace(/\s+/g, ' ').toLowerCase();
}

function isPgUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === '23505'
  );
}

export function createItemMasterImportCommitService(
  deps: ItemMasterImportCommitDependencies = {},
) {
  const commitRepo = deps.commitRepo ?? itemMasterImportCommitRepository;
  const previewStore =
    deps.previewStore ??
    (defaultPreviewStore as unknown as ImportPreviewStoreContract<FullImportPreviewData>);
  const audit = deps.auditService ?? auditLogService;
  const runTx = deps.runInTransaction ?? withTransaction;

  return {
    async commitImport(input: {
      previewToken: string;
      decisions?: readonly PreviewDecisionInput[];
      actor: ActorContext;
    }): Promise<ImportReconciliationReport> {
      // Validate decisions against the stored snapshot before consuming the token
      const peeked = previewStore.getForUser(input.previewToken, input.actor.userId);
      if (input.decisions && input.decisions.length > 0) {
        applyDecisionsToPreviewData(peeked.data, input.decisions);
        previewStore.updateForUser?.(input.previewToken, input.actor.userId, peeked.data);
      }

      // Single-use atomic token consumption prevents duplicate commits & replay
      const snapshot = previewStore.consumeForUser(input.previewToken, input.actor.userId);
      const data = snapshot.data;

      let inserted = 0;
      let updated = 0;
      let skipped = 0;
      let keptExisting = 0;
      let reviewRequired = 0;
      const failedRecords: ImportFailedRecord[] = [];

      const materialIdByGradeKey = new Map<string, string>();
      const sizeIdByMaterialAndSizeKey = new Map<string, string>();

      try {
        await runTx(async (tx) => {
          // 1. Raw Materials
          for (const mat of data.materials) {
            const gradeKey = normalizeKey(mat.materialGrade);
            if (mat.existingMaterialId) {
              materialIdByGradeKey.set(gradeKey, mat.existingMaterialId);
            }

            if (mat.status === 'ERROR') {
              failedRecords.push({
                recordKey: mat.recordKey,
                sourceSheet: mat.sourceSheet,
                excelRow: mat.excelRow,
                reason: mat.errors.join('; ') || 'Validation error',
              });
              continue;
            }
            if (mat.status === 'REVIEW') {
              reviewRequired++;
              continue;
            }
            if (mat.status === 'UNCHANGED') {
              skipped++;
              continue;
            }
            if (mat.status === 'KEEP_EXISTING' || mat.status === 'UPDATE_PENDING') {
              keptExisting++;
              continue;
            }

            if (mat.status === 'READY_TO_INSERT') {
              const created = await commitRepo.insertRawMaterial(
                {
                  materialGrade: mat.materialGrade,
                  materialNumber: mat.materialNumber,
                  description: mat.description,
                  actorUserId: input.actor.userId,
                },
                tx,
              );
              materialIdByGradeKey.set(gradeKey, created.id);
              inserted++;

              await audit.record(
                {
                  actorUserId: input.actor.userId,
                  module: 'item_master',
                  entityType: 'raw_material',
                  entityId: created.id,
                  action: 'CREATE',
                  updatedValues: {
                    materialGrade: created.materialGrade,
                    materialNumber: created.materialNumber,
                    description: created.description,
                    source: 'excel_import',
                  },
                  ipAddress: input.actor.ipAddress,
                  userAgent: input.actor.userAgent,
                },
                tx,
              );
            } else if (mat.status === 'UPDATE_APPROVED' && mat.existingMaterialId) {
              const existing = await commitRepo.findRawMaterialByIdForUpdate(
                mat.existingMaterialId,
                tx,
              );
              if (!existing) {
                throw ApiError.conflict(
                  `Raw material "${mat.materialGrade}" no longer exists for approved update`,
                );
              }

              const updatedRec = await commitRepo.updateRawMaterial(
                existing.id,
                {
                  ...(mat.changedFields.includes('materialNumber')
                    ? { materialNumber: mat.materialNumber }
                    : {}),
                  ...(mat.changedFields.includes('description')
                    ? { description: mat.description }
                    : {}),
                  actorUserId: input.actor.userId,
                },
                tx,
              );

              if (updatedRec) {
                updated++;
                await audit.record(
                  {
                    actorUserId: input.actor.userId,
                    module: 'item_master',
                    entityType: 'raw_material',
                    entityId: updatedRec.id,
                    action: 'UPDATE',
                    previousValues: {
                      materialNumber: existing.materialNumber,
                      description: existing.description,
                    },
                    updatedValues: {
                      materialNumber: updatedRec.materialNumber,
                      description: updatedRec.description,
                      source: 'excel_import',
                    },
                    ipAddress: input.actor.ipAddress,
                    userAgent: input.actor.userAgent,
                  },
                  tx,
                );
              }
            }
          }

          // 2. Raw Material Sizes
          for (const sz of data.sizes) {
            const gradeKey = normalizeKey(sz.materialGrade);
            const resolvedMatId = sz.existingMaterialId ?? materialIdByGradeKey.get(gradeKey) ?? null;
            const sizeKey = `${gradeKey}::${normalizeKey(sz.normalizedSize)}`;

            if (sz.existingSizeId) {
              sizeIdByMaterialAndSizeKey.set(sizeKey, sz.existingSizeId);
            }

            if (sz.status === 'ERROR') {
              failedRecords.push({
                recordKey: sz.recordKey,
                sourceSheet: sz.sourceSheet,
                excelRow: sz.excelRow,
                reason: sz.errors.join('; ') || 'Validation error',
              });
              continue;
            }
            if (sz.status === 'REVIEW') {
              reviewRequired++;
              continue;
            }
            if (sz.status === 'UNCHANGED') {
              skipped++;
              continue;
            }
            if (sz.status === 'KEEP_EXISTING' || sz.status === 'UPDATE_PENDING') {
              keptExisting++;
              continue;
            }

            if (!resolvedMatId) {
              failedRecords.push({
                recordKey: sz.recordKey,
                sourceSheet: sz.sourceSheet,
                excelRow: sz.excelRow,
                reason: `Parent raw material "${sz.materialGrade}" could not be resolved`,
              });
              continue;
            }

            if (sz.status === 'READY_TO_INSERT') {
              const created = await commitRepo.insertRawMaterialSize(
                {
                  rawMaterialId: resolvedMatId,
                  sizeLabel: sz.sizeLabel,
                  normalizedSize: sz.normalizedSize,
                  actorUserId: input.actor.userId,
                },
                tx,
              );
              sizeIdByMaterialAndSizeKey.set(sizeKey, created.id);
              inserted++;

              await audit.record(
                {
                  actorUserId: input.actor.userId,
                  module: 'item_master',
                  entityType: 'raw_material_size',
                  entityId: created.id,
                  action: 'CREATE',
                  updatedValues: {
                    rawMaterialId: created.rawMaterialId,
                    sizeLabel: created.sizeLabel,
                    normalizedSize: created.normalizedSize,
                    source: 'excel_import',
                  },
                  ipAddress: input.actor.ipAddress,
                  userAgent: input.actor.userAgent,
                },
                tx,
              );
            } else if (sz.status === 'UPDATE_APPROVED' && sz.existingSizeId) {
              const existing = await commitRepo.findSizeByIdForUpdate(sz.existingSizeId, tx);
              if (!existing) {
                throw ApiError.conflict(
                  `Size "${sz.sizeLabel}" no longer exists for approved update`,
                );
              }
              const updatedRec = await commitRepo.updateRawMaterialSize(
                existing.id,
                {
                  ...(sz.changedFields.includes('sizeLabel')
                    ? { sizeLabel: sz.sizeLabel, normalizedSize: sz.normalizedSize }
                    : {}),
                  ...(sz.changedFields.includes('isActive') ? { isActive: true } : {}),
                  actorUserId: input.actor.userId,
                },
                tx,
              );
              if (updatedRec) {
                updated++;
                await audit.record(
                  {
                    actorUserId: input.actor.userId,
                    module: 'item_master',
                    entityType: 'raw_material_size',
                    entityId: updatedRec.id,
                    action: 'UPDATE',
                    previousValues: {
                      sizeLabel: existing.sizeLabel,
                      isActive: existing.isActive,
                    },
                    updatedValues: {
                      sizeLabel: updatedRec.sizeLabel,
                      isActive: updatedRec.isActive,
                      source: 'excel_import',
                    },
                    ipAddress: input.actor.ipAddress,
                    userAgent: input.actor.userAgent,
                  },
                  tx,
                );
              }
            }
          }

          // 3. Supplier Associations (always material-level: rawMaterialSizeId = null)
          for (const sup of data.suppliers) {
            const gradeKey = normalizeKey(sup.materialGrade);
            const resolvedMatId = materialIdByGradeKey.get(gradeKey) ?? null;

            if (sup.status === 'ERROR') {
              failedRecords.push({
                recordKey: sup.recordKey,
                sourceSheet: sup.sourceSheet,
                excelRow: sup.excelRow,
                reason: sup.errors.join('; ') || 'Validation error',
              });
              continue;
            }
            if (sup.status === 'REVIEW') {
              reviewRequired++;
              continue;
            }
            if (sup.status === 'UNCHANGED') {
              skipped++;
              continue;
            }
            if (sup.status === 'KEEP_EXISTING' || sup.status === 'UPDATE_PENDING') {
              keptExisting++;
              continue;
            }

            if (!resolvedMatId) {
              failedRecords.push({
                recordKey: sup.recordKey,
                sourceSheet: sup.sourceSheet,
                excelRow: sup.excelRow,
                reason: `Parent raw material "${sup.materialGrade}" could not be resolved`,
              });
              continue;
            }

            if (sup.status === 'READY_TO_INSERT') {
              const created = await commitRepo.insertRawMaterialSupplier(
                {
                  rawMaterialId: resolvedMatId,
                  rawMaterialSizeId: null,
                  vendorId: sup.matchedVendor?.id ?? null,
                  rawSupplierText: sup.rawSupplierText,
                  matchStatus: sup.proposedMatchStatus,
                  actorUserId: input.actor.userId,
                },
                tx,
              );
              inserted++;

              await audit.record(
                {
                  actorUserId: input.actor.userId,
                  module: 'item_master',
                  entityType: 'raw_material_supplier',
                  entityId: created.id,
                  action: 'CREATE',
                  updatedValues: {
                    rawMaterialId: created.rawMaterialId,
                    rawMaterialSizeId: null,
                    vendorId: created.vendorId,
                    rawSupplierText: created.rawSupplierText,
                    matchStatus: created.matchStatus,
                    source: 'excel_import',
                  },
                  ipAddress: input.actor.ipAddress,
                  userAgent: input.actor.userAgent,
                },
                tx,
              );
            } else if (sup.status === 'UPDATE_APPROVED' && sup.existingSupplierId) {
              const existing = await commitRepo.findSupplierByIdForUpdate(
                sup.existingSupplierId,
                tx,
              );
              if (!existing) {
                throw ApiError.conflict(
                  `Supplier link for "${sup.materialGrade}" no longer exists for approved update`,
                );
              }
              const updatedRec = await commitRepo.updateRawMaterialSupplier(
                existing.id,
                {
                  vendorId: sup.matchedVendor?.id ?? null,
                  rawSupplierText: sup.rawSupplierText,
                  matchStatus: sup.proposedMatchStatus,
                  actorUserId: input.actor.userId,
                },
                tx,
              );
              if (updatedRec) {
                updated++;
                await audit.record(
                  {
                    actorUserId: input.actor.userId,
                    module: 'item_master',
                    entityType: 'raw_material_supplier',
                    entityId: updatedRec.id,
                    action: 'UPDATE',
                    previousValues: {
                      vendorId: existing.vendorId,
                      rawSupplierText: existing.rawSupplierText,
                      matchStatus: existing.matchStatus,
                    },
                    updatedValues: {
                      vendorId: updatedRec.vendorId,
                      rawSupplierText: updatedRec.rawSupplierText,
                      matchStatus: updatedRec.matchStatus,
                      source: 'excel_import',
                    },
                    ipAddress: input.actor.ipAddress,
                    userAgent: input.actor.userAgent,
                  },
                  tx,
                );
              }
            }
          }

          // 4. Parts
          for (const part of data.parts) {
            if (part.status === 'ERROR') {
              failedRecords.push({
                recordKey: part.recordKey,
                sourceSheet: part.sourceSheet,
                excelRow: part.excelRow,
                reason: part.errors.join('; ') || 'Validation error',
              });
              continue;
            }
            if (part.status === 'REVIEW') {
              reviewRequired++;
              continue;
            }
            if (part.status === 'UNCHANGED') {
              skipped++;
              continue;
            }
            if (part.status === 'KEEP_EXISTING' || part.status === 'UPDATE_PENDING') {
              keptExisting++;
              continue;
            }

            const canonicalGradeKey = normalizeKey(part.matchedMaterial.materialGrade);
            const resolvedMatId =
              part.matchedMaterial.id ?? materialIdByGradeKey.get(canonicalGradeKey) ?? null;
            const sizeLookupKey = `${canonicalGradeKey}::${normalizeKey(part.rawMaterialSizeInput)}`;
            const resolvedSizeId =
              part.matchedSize.id ?? sizeIdByMaterialAndSizeKey.get(sizeLookupKey) ?? null;

            if (!resolvedMatId || !resolvedSizeId) {
              failedRecords.push({
                recordKey: part.recordKey,
                sourceSheet: part.sourceSheet,
                excelRow: part.excelRow,
                reason: `Material/size reference could not be resolved for part "${part.partNumber}"`,
              });
              continue;
            }

            if (part.status === 'READY_TO_INSERT') {
              const created = await commitRepo.insertPart(
                {
                  serialNumber: part.serialNumber,
                  partNumber: part.partNumber,
                  drawingRevision: part.drawingRevision,
                  drawingRevisionDate: part.drawingRevisionDate,
                  codeNumber: part.codeNumber,
                  partDescription: part.partDescription,
                  rawMaterialId: resolvedMatId,
                  rawMaterialSizeId: resolvedSizeId,
                  weightPerPieceKg: part.weightPerPieceKg,
                  actorUserId: input.actor.userId,
                },
                tx,
              );
              inserted++;

              await audit.record(
                {
                  actorUserId: input.actor.userId,
                  module: 'item_master',
                  entityType: 'part',
                  entityId: created.id,
                  action: 'CREATE',
                  updatedValues: {
                    partNumber: created.partNumber,
                    drawingRevision: created.drawingRevision,
                    drawingRevisionDate: created.drawingRevisionDate,
                    partDescription: created.partDescription,
                    rawMaterialId: created.rawMaterialId,
                    rawMaterialSizeId: created.rawMaterialSizeId,
                    weightPerPieceKg: created.weightPerPieceKg,
                    source: 'excel_import',
                  },
                  ipAddress: input.actor.ipAddress,
                  userAgent: input.actor.userAgent,
                },
                tx,
              );
            } else if (part.status === 'UPDATE_APPROVED' && part.existingPartId) {
              const existing = await commitRepo.findPartByIdForUpdate(part.existingPartId, tx);
              if (!existing) {
                throw ApiError.conflict(
                  `Part "${part.partNumber}" no longer exists for approved update`,
                );
              }
              const updatedRec = await commitRepo.updatePart(
                existing.id,
                {
                  ...(part.changedFields.includes('partDescription')
                    ? { partDescription: part.partDescription }
                    : {}),
                  ...(part.changedFields.includes('drawingRevision')
                    ? { drawingRevision: part.drawingRevision }
                    : {}),
                  ...(part.changedFields.includes('drawingRevisionDate')
                    ? { drawingRevisionDate: part.drawingRevisionDate }
                    : {}),
                  ...(part.changedFields.includes('codeNumber')
                    ? { codeNumber: part.codeNumber }
                    : {}),
                  ...(part.changedFields.includes('weightPerPieceKg')
                    ? { weightPerPieceKg: part.weightPerPieceKg }
                    : {}),
                  ...(part.changedFields.includes('rawMaterialId') ||
                  part.changedFields.includes('rawMaterialSizeId')
                    ? { rawMaterialId: resolvedMatId, rawMaterialSizeId: resolvedSizeId }
                    : {}),
                  actorUserId: input.actor.userId,
                },
                tx,
              );
              if (updatedRec) {
                updated++;
                await audit.record(
                  {
                    actorUserId: input.actor.userId,
                    module: 'item_master',
                    entityType: 'part',
                    entityId: updatedRec.id,
                    action: 'UPDATE',
                    previousValues: {
                      drawingRevision: existing.drawingRevision,
                      drawingRevisionDate: existing.drawingRevisionDate,
                      codeNumber: existing.codeNumber,
                      partDescription: existing.partDescription,
                      rawMaterialId: existing.rawMaterialId,
                      rawMaterialSizeId: existing.rawMaterialSizeId,
                      weightPerPieceKg: existing.weightPerPieceKg,
                    },
                    updatedValues: {
                      drawingRevision: updatedRec.drawingRevision,
                      drawingRevisionDate: updatedRec.drawingRevisionDate,
                      codeNumber: updatedRec.codeNumber,
                      partDescription: updatedRec.partDescription,
                      rawMaterialId: updatedRec.rawMaterialId,
                      rawMaterialSizeId: updatedRec.rawMaterialSizeId,
                      weightPerPieceKg: updatedRec.weightPerPieceKg,
                      source: 'excel_import',
                    },
                    ipAddress: input.actor.ipAddress,
                    userAgent: input.actor.userAgent,
                  },
                  tx,
                );
              }
            }
          }

          const totalProcessed =
            inserted + updated + skipped + keptExisting + reviewRequired + failedRecords.length;

          await audit.record(
            {
              actorUserId: input.actor.userId,
              module: 'item_master',
              entityType: 'item_master_import',
              entityId: null,
              action: 'IMPORT_COMMIT',
              updatedValues: {
                originalFilename: snapshot.originalFilename,
                workbookSha256: snapshot.workbookSha256,
                totalProcessed,
                inserted,
                updated,
                skipped,
                keptExisting,
                reviewRequired,
                failedCount: failedRecords.length,
              },
              ipAddress: input.actor.ipAddress,
              userAgent: input.actor.userAgent,
            },
            tx,
          );
        });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw ApiError.conflict(
            'Import commit conflicted with concurrent master data changes; please re-run preview',
          );
        }
        throw err;
      }

      const totalProcessed =
        inserted + updated + skipped + keptExisting + reviewRequired + failedRecords.length;

      return {
        previewToken: input.previewToken,
        originalFilename: snapshot.originalFilename,
        totalProcessed,
        inserted,
        updated,
        skipped,
        keptExisting,
        reviewRequired,
        failedCount: failedRecords.length,
        failedRecords,
      };
    },
  };
}

export const itemMasterImportCommitService = createItemMasterImportCommitService();
