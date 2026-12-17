import { withTransaction, type DatabaseTransaction } from '../../../database/index.js';
import { ApiError } from '../../../utils/ApiError.js';
import { auditLogService } from '../../audit/auditLog.service.js';
import type { ActorContext } from '../../organization/organization.service.js';
import {
  rawMaterialsRepository,
  type RawMaterialsRepositoryContract,
} from './rawMaterials.repository.js';
import {
  rawMaterialSizesRepository,
  type RawMaterialSizeListFilters,
  type RawMaterialSizeRecord,
  type RawMaterialSizesRepositoryContract,
} from './rawMaterialSizes.repository.js';

export interface CreateRawMaterialSizeItemInput {
  sizeLabel: string;
}

export interface UpdateRawMaterialSizeInput {
  sizeLabel?: string;
  isActive?: boolean;
}

export interface RawMaterialSizesServiceDependencies {
  sizeRepo?: RawMaterialSizesRepositoryContract;
  materialRepo?: Pick<RawMaterialsRepositoryContract, 'findById'>;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

/**
 * Normalizes a size label while preserving meaningful formatting (such as the Ø symbol and trailing zeroes).
 */
export function normalizeSizeLabel(value: string): { sizeLabel: string; normalizedSize: string } {
  const collapsed = value.trim().replace(/\s+/g, ' ');
  return {
    sizeLabel: collapsed,
    normalizedSize: collapsed,
  };
}

function isPgUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === '23505'
  );
}

export function createRawMaterialSizesService(deps: RawMaterialSizesServiceDependencies = {}) {
  const sizeRepo = deps.sizeRepo ?? rawMaterialSizesRepository;
  const materialRepo = deps.materialRepo ?? rawMaterialsRepository;
  const audit = deps.auditService ?? auditLogService;
  const runTx = deps.runInTransaction ?? withTransaction;

  return {
    async listSizes(rawMaterialId: string, filters: RawMaterialSizeListFilters) {
      const material = await materialRepo.findById(rawMaterialId);
      if (!material) {
        throw ApiError.notFound('Raw material not found');
      }
      return sizeRepo.listByMaterialId(rawMaterialId, filters);
    },

    async addSizes(
      rawMaterialId: string,
      items: readonly CreateRawMaterialSizeItemInput[],
      actor: ActorContext,
    ): Promise<RawMaterialSizeRecord[]> {
      if (!Array.isArray(items) || items.length === 0) {
        throw ApiError.badRequest('At least one size is required');
      }

      const prepared = items.map((item, index) => {
        const { sizeLabel, normalizedSize } = normalizeSizeLabel(item.sizeLabel);
        if (!sizeLabel) {
          throw ApiError.badRequest('Size label cannot be empty', {
            rowErrors: [{ index, message: 'Size label cannot be empty' }],
          });
        }
        return {
          index,
          sizeLabel,
          normalizedSize,
          dedupKey: normalizedSize.toLowerCase(),
        };
      });

      const seenInRequest = new Map<string, number>();
      const requestDuplicates: Array<{ index: number; sizeLabel: string; firstIndex: number }> = [];
      for (const item of prepared) {
        const firstIdx = seenInRequest.get(item.dedupKey);
        if (firstIdx !== undefined) {
          requestDuplicates.push({
            index: item.index,
            sizeLabel: item.sizeLabel,
            firstIndex: firstIdx,
          });
        } else {
          seenInRequest.set(item.dedupKey, item.index);
        }
      }

      if (requestDuplicates.length > 0) {
        throw ApiError.badRequest('Duplicate sizes found within request', {
          duplicates: requestDuplicates,
        });
      }

      try {
        return await runTx(async (tx) => {
          const material = await materialRepo.findById(rawMaterialId, tx);
          if (!material) {
            throw ApiError.notFound('Raw material not found');
          }
          if (!material.isActive) {
            throw ApiError.conflict('Cannot add sizes to an inactive raw material');
          }

          const existing = await sizeRepo.findExistingNormalizedSizes(
            rawMaterialId,
            prepared.map((p) => p.normalizedSize),
            tx,
          );

          if (existing.length > 0) {
            const existingKeys = new Set(existing.map((e) => e.normalizedSize.trim().toLowerCase()));
            const conflicts = prepared
              .filter((p) => existingKeys.has(p.dedupKey))
              .map((p) => ({ index: p.index, sizeLabel: p.sizeLabel }));
            throw ApiError.conflict('One or more sizes already exist for this raw material', {
              duplicates: conflicts,
            });
          }

          const created = await sizeRepo.createMany(
            prepared.map((p) => ({
              rawMaterialId,
              sizeLabel: p.sizeLabel,
              normalizedSize: p.normalizedSize,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            })),
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              module: 'item_master',
              entityType: 'raw_material_size',
              entityId: created.length === 1 ? created[0]!.id : rawMaterialId,
              action: created.length === 1 ? 'CREATE' : 'BULK_CREATE',
              updatedValues: {
                rawMaterialId,
                sizes: created.map((s) => ({
                  id: s.id,
                  sizeLabel: s.sizeLabel,
                  normalizedSize: s.normalizedSize,
                })),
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
          throw ApiError.conflict('One or more sizes already exist for this raw material');
        }
        throw err;
      }
    },

    async updateSize(
      rawMaterialId: string,
      sizeId: string,
      input: UpdateRawMaterialSizeInput,
      actor: ActorContext,
    ): Promise<RawMaterialSizeRecord> {
      const normalized =
        input.sizeLabel !== undefined ? normalizeSizeLabel(input.sizeLabel) : undefined;
      if (normalized !== undefined && !normalized.sizeLabel) {
        throw ApiError.badRequest('Size label cannot be empty');
      }

      try {
        return await runTx(async (tx) => {
          const material = await materialRepo.findById(rawMaterialId, tx);
          if (!material) {
            throw ApiError.notFound('Raw material not found');
          }

          const existing = sizeRepo.findByIdAndMaterialIdForUpdate
            ? await sizeRepo.findByIdAndMaterialIdForUpdate(sizeId, rawMaterialId, tx)
            : await sizeRepo.findByIdAndMaterialId(sizeId, rawMaterialId, tx);
          if (!existing) {
            throw ApiError.notFound('Raw material size not found');
          }

          if (normalized !== undefined) {
            const duplicate = await sizeRepo.findByNormalizedSize(
              rawMaterialId,
              normalized.normalizedSize,
              sizeId,
              tx,
            );
            if (duplicate) {
              throw ApiError.conflict(
                `Size "${normalized.sizeLabel}" already exists for this raw material`,
              );
            }
          }

          if (input.isActive === false && existing.isActive) {
            await sizeRepo.acquireBomDependencyGraphLock?.(tx);
            const activePartRefs = await sizeRepo.countActivePartReferences(sizeId, tx);
            if (activePartRefs > 0) {
              throw ApiError.conflict(
                'Cannot deactivate size because it is referenced by active parts',
              );
            }
            const activeBomRefs = (await sizeRepo.countActiveBomReferences?.(sizeId, tx)) ?? 0;
            if (activeBomRefs > 0) {
              throw ApiError.conflict(
                'Cannot deactivate size because it is referenced by an ACTIVE BOM',
              );
            }
          }

          const updated = await sizeRepo.update(
            sizeId,
            rawMaterialId,
            {
              ...(normalized !== undefined
                ? { sizeLabel: normalized.sizeLabel, normalizedSize: normalized.normalizedSize }
                : {}),
              ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
              updatedBy: actor.userId,
            },
            tx,
          );

          if (!updated) {
            throw ApiError.notFound('Raw material size not found');
          }

          const action =
            input.isActive !== undefined && input.sizeLabel === undefined
              ? 'STATUS_CHANGE'
              : 'UPDATE';

          await audit.record(
            {
              actorUserId: actor.userId,
              module: 'item_master',
              entityType: 'raw_material_size',
              entityId: updated.id,
              action,
              previousValues: {
                sizeLabel: existing.sizeLabel,
                normalizedSize: existing.normalizedSize,
                isActive: existing.isActive,
              },
              updatedValues: {
                sizeLabel: updated.sizeLabel,
                normalizedSize: updated.normalizedSize,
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
          throw ApiError.conflict(
            `Size "${normalized?.sizeLabel ?? ''}" already exists for this raw material`,
          );
        }
        throw err;
      }
    },
  };
}

export const rawMaterialSizesService = createRawMaterialSizesService();
