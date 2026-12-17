import { withTransaction, type DatabaseTransaction } from '../../../database/index.js';
import { ApiError } from '../../../utils/ApiError.js';
import { auditLogService } from '../../audit/auditLog.service.js';
import type { ActorContext } from '../../organization/organization.service.js';
import {
  rawMaterialsRepository,
  type RawMaterialsRepositoryContract,
} from '../raw-materials/rawMaterials.repository.js';
import {
  rawMaterialSizesRepository,
  type RawMaterialSizesRepositoryContract,
} from '../raw-materials/rawMaterialSizes.repository.js';
import {
  partsRepository,
  type PartListFilters,
  type PartRecord,
  type PartsRepositoryContract,
  type PartWithMaterialSummary,
} from './parts.repository.js';

export interface CreatePartInput {
  serialNumber?: string | null;
  partNumber: string;
  drawingRevision?: string | null;
  drawingRevisionDate?: string | null;
  codeNumber?: string | null;
  partDescription: string;
  rawMaterialId: string;
  rawMaterialSizeId: string;
  weightPerPieceKg: string;
}

export interface UpdatePartInput {
  serialNumber?: string | null;
  partNumber?: string;
  drawingRevision?: string | null;
  drawingRevisionDate?: string | null;
  codeNumber?: string | null;
  partDescription?: string;
  rawMaterialId?: string;
  rawMaterialSizeId?: string;
  weightPerPieceKg?: string;
  isActive?: boolean;
}

export interface PartsServiceDependencies {
  partRepo?: PartsRepositoryContract;
  materialRepo?: Pick<RawMaterialsRepositoryContract, 'findById' | 'findByIdForUpdate'>;
  sizeRepo?: Pick<
    RawMaterialSizesRepositoryContract,
    'findByIdAndMaterialId' | 'findByIdAndMaterialIdForUpdate'
  >;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

function isPgUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === '23505'
  );
}

function isPgIntegrityError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null || !('code' in err)) return false;
  const code = (err as { code?: string }).code;
  return code === '23503' || code === '23514';
}

export function createPartsService(deps: PartsServiceDependencies = {}) {
  const partRepo = deps.partRepo ?? partsRepository;
  const materialRepo = deps.materialRepo ?? rawMaterialsRepository;
  const sizeRepo = deps.sizeRepo ?? rawMaterialSizesRepository;
  const audit = deps.auditService ?? auditLogService;
  const runTx = deps.runInTransaction ?? withTransaction;

  async function validateMaterialAndSizePair(
    rawMaterialId: string,
    rawMaterialSizeId: string,
    tx: DatabaseTransaction,
  ): Promise<void> {
    const material = materialRepo.findByIdForUpdate
      ? await materialRepo.findByIdForUpdate(rawMaterialId, tx)
      : await materialRepo.findById(rawMaterialId, tx);
    if (!material) {
      throw ApiError.notFound('Raw material not found');
    }
    if (!material.isActive) {
      throw ApiError.conflict('Selected raw material is inactive');
    }

    const size = sizeRepo.findByIdAndMaterialIdForUpdate
      ? await sizeRepo.findByIdAndMaterialIdForUpdate(rawMaterialSizeId, rawMaterialId, tx)
      : await sizeRepo.findByIdAndMaterialId(rawMaterialSizeId, rawMaterialId, tx);
    if (!size) {
      throw ApiError.badRequest(
        'Selected raw material size does not belong to the selected raw material',
      );
    }
    if (!size.isActive) {
      throw ApiError.conflict('Selected raw material size is inactive');
    }
  }

  return {
    async listParts(filters: PartListFilters) {
      return partRepo.list(filters);
    },

    async getPartById(id: string): Promise<PartWithMaterialSummary> {
      const part = await partRepo.findDetailsById(id);
      if (!part) {
        throw ApiError.notFound('Part not found');
      }
      return part;
    },

    async createPart(input: CreatePartInput, actor: ActorContext): Promise<PartRecord> {
      const partNumber = input.partNumber.trim();
      const partDescription = input.partDescription.trim();
      const serialNumber = input.serialNumber?.trim() || null;
      const drawingRevision = input.drawingRevision?.trim() || null;
      const drawingRevisionDate = input.drawingRevisionDate ?? null;
      const codeNumber = input.codeNumber?.trim() || null;

      try {
        return await runTx(async (tx) => {
          await validateMaterialAndSizePair(input.rawMaterialId, input.rawMaterialSizeId, tx);

          const duplicate = await partRepo.findByNormalizedPartNumber(partNumber, undefined, tx);
          if (duplicate) {
            throw ApiError.conflict(`Part number "${partNumber}" already exists`);
          }

          const created = await partRepo.create(
            {
              serialNumber,
              partNumber,
              drawingRevision,
              drawingRevisionDate,
              codeNumber,
              partDescription,
              rawMaterialId: input.rawMaterialId,
              rawMaterialSizeId: input.rawMaterialSizeId,
              weightPerPieceKg: input.weightPerPieceKg,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              module: 'item_master',
              entityType: 'part',
              entityId: created.id,
              action: 'CREATE',
              updatedValues: {
                partNumber: created.partNumber,
                drawingRevision: created.drawingRevision,
                drawingRevisionDate: created.drawingRevisionDate,
                codeNumber: created.codeNumber,
                partDescription: created.partDescription,
                rawMaterialId: created.rawMaterialId,
                rawMaterialSizeId: created.rawMaterialSizeId,
                weightPerPieceKg: created.weightPerPieceKg,
                isActive: created.isActive,
              },
              ipAddress: actor.ipAddress,
              userAgent: actor.userAgent,
            },
            tx,
          );

          return created;
        });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw ApiError.conflict(`Part number "${partNumber}" already exists`);
        }
        if (isPgIntegrityError(err)) {
          throw ApiError.badRequest('Part violates material-size or field integrity constraints');
        }
        throw err;
      }
    },

    async updatePart(id: string, input: UpdatePartInput, actor: ActorContext): Promise<PartRecord> {
      const nextPartNumber =
        input.partNumber !== undefined ? input.partNumber.trim() : undefined;
      const nextPartDescription =
        input.partDescription !== undefined ? input.partDescription.trim() : undefined;

      try {
        return await runTx(async (tx) => {
          const existing = await partRepo.findById(id, tx);
          if (!existing) {
            throw ApiError.notFound('Part not found');
          }

          if (nextPartNumber !== undefined) {
            const duplicate = await partRepo.findByNormalizedPartNumber(nextPartNumber, id, tx);
            if (duplicate) {
              throw ApiError.conflict(`Part number "${nextPartNumber}" already exists`);
            }
          }

          const materialOrSizeChanged =
            input.rawMaterialId !== undefined || input.rawMaterialSizeId !== undefined;
          const effectiveMaterialId = input.rawMaterialId ?? existing.rawMaterialId;
          const effectiveSizeId = input.rawMaterialSizeId ?? existing.rawMaterialSizeId;

          if (materialOrSizeChanged) {
            if (!effectiveMaterialId || !effectiveSizeId) {
              throw ApiError.badRequest(
                'Both rawMaterialId and rawMaterialSizeId must be provided together',
              );
            }
            await validateMaterialAndSizePair(effectiveMaterialId, effectiveSizeId, tx);
          }

          if (input.isActive === false && existing.isActive) {
            await partRepo.acquireBomDependencyGraphLock?.(tx);
            const activeBomRefs = (await partRepo.countActiveBomReferences?.(id, tx)) ?? 0;
            if (activeBomRefs > 0) {
              throw ApiError.conflict(
                'Cannot deactivate part because it is referenced by an ACTIVE BOM',
              );
            }
          }

          const updated = await partRepo.update(
            id,
            {
              ...(input.serialNumber !== undefined
                ? { serialNumber: input.serialNumber?.trim() || null }
                : {}),
              ...(nextPartNumber !== undefined ? { partNumber: nextPartNumber } : {}),
              ...(input.drawingRevision !== undefined
                ? { drawingRevision: input.drawingRevision?.trim() || null }
                : {}),
              ...(input.drawingRevisionDate !== undefined
                ? { drawingRevisionDate: input.drawingRevisionDate }
                : {}),
              ...(input.codeNumber !== undefined
                ? { codeNumber: input.codeNumber?.trim() || null }
                : {}),
              ...(nextPartDescription !== undefined
                ? { partDescription: nextPartDescription }
                : {}),
              ...(input.rawMaterialId !== undefined
                ? { rawMaterialId: input.rawMaterialId }
                : {}),
              ...(input.rawMaterialSizeId !== undefined
                ? { rawMaterialSizeId: input.rawMaterialSizeId }
                : {}),
              ...(input.weightPerPieceKg !== undefined
                ? { weightPerPieceKg: input.weightPerPieceKg }
                : {}),
              ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
              updatedBy: actor.userId,
            },
            tx,
          );

          if (!updated) {
            throw ApiError.notFound('Part not found');
          }

          const onlyStatusChanged =
            input.isActive !== undefined &&
            input.serialNumber === undefined &&
            input.partNumber === undefined &&
            input.drawingRevision === undefined &&
            input.drawingRevisionDate === undefined &&
            input.codeNumber === undefined &&
            input.partDescription === undefined &&
            input.rawMaterialId === undefined &&
            input.rawMaterialSizeId === undefined &&
            input.weightPerPieceKg === undefined;

          await audit.record(
            {
              actorUserId: actor.userId,
              module: 'item_master',
              entityType: 'part',
              entityId: updated.id,
              action: onlyStatusChanged ? 'STATUS_CHANGE' : 'UPDATE',
              previousValues: {
                partNumber: existing.partNumber,
                drawingRevision: existing.drawingRevision,
                drawingRevisionDate: existing.drawingRevisionDate,
                codeNumber: existing.codeNumber,
                partDescription: existing.partDescription,
                rawMaterialId: existing.rawMaterialId,
                rawMaterialSizeId: existing.rawMaterialSizeId,
                weightPerPieceKg: existing.weightPerPieceKg,
                isActive: existing.isActive,
              },
              updatedValues: {
                partNumber: updated.partNumber,
                drawingRevision: updated.drawingRevision,
                drawingRevisionDate: updated.drawingRevisionDate,
                codeNumber: updated.codeNumber,
                partDescription: updated.partDescription,
                rawMaterialId: updated.rawMaterialId,
                rawMaterialSizeId: updated.rawMaterialSizeId,
                weightPerPieceKg: updated.weightPerPieceKg,
                isActive: updated.isActive,
              },
              ipAddress: actor.ipAddress,
              userAgent: actor.userAgent,
            },
            tx,
          );

          return updated;
        });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw ApiError.conflict(`Part number "${nextPartNumber ?? ''}" already exists`);
        }
        if (isPgIntegrityError(err)) {
          throw ApiError.badRequest('Part violates material-size or field integrity constraints');
        }
        throw err;
      }
    },
  };
}

export const partsService = createPartsService();
