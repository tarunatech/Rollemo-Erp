import { withTransaction, type DatabaseTransaction } from '../../../database/index.js';
import { ApiError } from '../../../utils/ApiError.js';
import { auditLogService } from '../../audit/auditLog.service.js';
import type { ActorContext } from '../../organization/organization.service.js';
import {
  rawMaterialsRepository,
  type RawMaterialDetails,
  type RawMaterialListFilters,
  type RawMaterialRecord,
  type RawMaterialsRepositoryContract,
} from './rawMaterials.repository.js';

export interface CreateRawMaterialInput {
  materialGrade: string;
  materialNumber?: string | null;
  description?: string | null;
}

export interface UpdateRawMaterialInput {
  materialGrade?: string;
  materialNumber?: string | null;
  description?: string | null;
  isActive?: boolean;
}

export interface RawMaterialsServiceDependencies {
  repo?: RawMaterialsRepositoryContract;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function isPgUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === '23505';
}

export function createRawMaterialsService(deps: RawMaterialsServiceDependencies = {}) {
  const repo = deps.repo ?? rawMaterialsRepository;
  const audit = deps.auditService ?? auditLogService;
  const runTx = deps.runInTransaction ?? withTransaction;

  return {
    async listRawMaterials(filters: RawMaterialListFilters) {
      return repo.list(filters);
    },

    async getRawMaterialById(id: string): Promise<RawMaterialDetails> {
      const details = await repo.findDetailsById(id);
      if (!details) {
        throw ApiError.notFound('Raw material not found');
      }
      return details;
    },

    async createRawMaterial(
      input: CreateRawMaterialInput,
      actor: ActorContext,
    ): Promise<RawMaterialRecord> {
      const normalizedGrade = normalizeText(input.materialGrade);
      if (!normalizedGrade) {
        throw ApiError.badRequest('Material grade is required');
      }

      const normalizedNumber =
        input.materialNumber !== undefined && input.materialNumber !== null
          ? normalizeText(input.materialNumber) || null
          : null;
      const normalizedDescription =
        input.description !== undefined && input.description !== null
          ? input.description.trim() || null
          : null;

      try {
        return await runTx(async (tx) => {
          const existing = await repo.findByNormalizedGrade(normalizedGrade, undefined, tx);
          if (existing) {
            throw ApiError.conflict(`Raw material grade "${normalizedGrade}" already exists`);
          }

          const created = await repo.create(
            {
              materialGrade: normalizedGrade,
              materialNumber: normalizedNumber,
              description: normalizedDescription,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              module: 'item_master',
              entityType: 'raw_material',
              entityId: created.id,
              action: 'CREATE',
              updatedValues: {
                materialGrade: created.materialGrade,
                materialNumber: created.materialNumber,
                description: created.description,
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
          throw ApiError.conflict(`Raw material grade "${normalizedGrade}" already exists`);
        }
        throw err;
      }
    },

    async updateRawMaterial(
      id: string,
      input: UpdateRawMaterialInput,
      actor: ActorContext,
    ): Promise<RawMaterialRecord> {
      const nextGrade =
        input.materialGrade !== undefined ? normalizeText(input.materialGrade) : undefined;
      if (nextGrade !== undefined && !nextGrade) {
        throw ApiError.badRequest('Material grade cannot be empty');
      }

      const nextNumber =
        input.materialNumber !== undefined
          ? input.materialNumber !== null
            ? normalizeText(input.materialNumber) || null
            : null
          : undefined;
      const nextDescription =
        input.description !== undefined
          ? input.description !== null
            ? input.description.trim() || null
            : null
          : undefined;

      try {
        return await runTx(async (tx) => {
          const existing = repo.findByIdForUpdate
            ? await repo.findByIdForUpdate(id, tx)
            : await repo.findById(id, tx);
          if (!existing) {
            throw ApiError.notFound('Raw material not found');
          }

          if (nextGrade !== undefined) {
            const duplicate = await repo.findByNormalizedGrade(nextGrade, id, tx);
            if (duplicate) {
              throw ApiError.conflict(`Raw material grade "${nextGrade}" already exists`);
            }
          }

          if (input.isActive === false && existing.isActive && repo.countActivePartReferences) {
            const activePartRefs = await repo.countActivePartReferences(id, tx);
            if (activePartRefs > 0) {
              throw ApiError.conflict(
                'Cannot deactivate raw material because it is referenced by active parts',
              );
            }
          }

          const updated = await repo.update(
            id,
            {
              ...(nextGrade !== undefined ? { materialGrade: nextGrade } : {}),
              ...(nextNumber !== undefined ? { materialNumber: nextNumber } : {}),
              ...(nextDescription !== undefined ? { description: nextDescription } : {}),
              ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
              updatedBy: actor.userId,
            },
            tx,
          );

          if (!updated) {
            throw ApiError.notFound('Raw material not found');
          }

          const onlyStatusChanged =
            input.isActive !== undefined &&
            nextGrade === undefined &&
            nextNumber === undefined &&
            nextDescription === undefined;

          await audit.record(
            {
              actorUserId: actor.userId,
              module: 'item_master',
              entityType: 'raw_material',
              entityId: updated.id,
              action: onlyStatusChanged ? 'STATUS_CHANGE' : 'UPDATE',
              previousValues: {
                materialGrade: existing.materialGrade,
                materialNumber: existing.materialNumber,
                description: existing.description,
                isActive: existing.isActive,
              },
              updatedValues: {
                materialGrade: updated.materialGrade,
                materialNumber: updated.materialNumber,
                description: updated.description,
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
          throw ApiError.conflict(`Raw material grade "${nextGrade ?? ''}" already exists`);
        }
        throw err;
      }
    },
  };
}

export const rawMaterialsService = createRawMaterialsService();
