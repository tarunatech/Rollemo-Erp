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
  type RawMaterialSizesRepositoryContract,
} from './rawMaterialSizes.repository.js';
import {
  rawMaterialSuppliersRepository,
  type RawMaterialSupplierListFilters,
  type RawMaterialSupplierRecord,
  type RawMaterialSuppliersRepositoryContract,
  type SupplierMatchStatus,
} from './rawMaterialSuppliers.repository.js';

export interface CreateRawMaterialSupplierInput {
  vendorId?: string | null;
  sizeId?: string | null;
  rawSupplierText?: string | null;
  matchStatus?: SupplierMatchStatus;
}

export interface UpdateRawMaterialSupplierInput {
  vendorId?: string | null;
  sizeId?: string | null;
  rawSupplierText?: string | null;
  matchStatus?: SupplierMatchStatus;
  isActive?: boolean;
}

export interface RawMaterialSuppliersServiceDependencies {
  supplierRepo?: RawMaterialSuppliersRepositoryContract;
  materialRepo?: Pick<RawMaterialsRepositoryContract, 'findById'>;
  sizeRepo?: Pick<RawMaterialSizesRepositoryContract, 'findByIdAndMaterialId'>;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

function normalizeSupplierText(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isPgIntegrityError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null || !('code' in err)) return false;
  const code = (err as { code?: string }).code;
  return code === '23503' || code === '23505' || code === '23514';
}

export function createRawMaterialSuppliersService(
  deps: RawMaterialSuppliersServiceDependencies = {},
) {
  const supplierRepo = deps.supplierRepo ?? rawMaterialSuppliersRepository;
  const materialRepo = deps.materialRepo ?? rawMaterialsRepository;
  const sizeRepo = deps.sizeRepo ?? rawMaterialSizesRepository;
  const audit = deps.auditService ?? auditLogService;
  const runTx = deps.runInTransaction ?? withTransaction;

  return {
    async listSuppliers(rawMaterialId: string, filters: RawMaterialSupplierListFilters) {
      const material = await materialRepo.findById(rawMaterialId);
      if (!material) {
        throw ApiError.notFound('Raw material not found');
      }
      return supplierRepo.listByMaterialId(rawMaterialId, filters);
    },

    async createSupplierAssociation(
      rawMaterialId: string,
      input: CreateRawMaterialSupplierInput,
      actor: ActorContext,
    ): Promise<RawMaterialSupplierRecord> {
      const vendorId = input.vendorId ?? null;
      const sizeId = input.sizeId ?? null;
      const rawSupplierText = normalizeSupplierText(input.rawSupplierText);

      if (!vendorId && !rawSupplierText) {
        throw ApiError.badRequest('Either vendorId or rawSupplierText must be provided');
      }

      const matchStatus: SupplierMatchStatus =
        input.matchStatus ?? (vendorId ? 'VERIFIED' : 'NEEDS_REVIEW');

      if (matchStatus === 'VERIFIED' && !vendorId) {
        throw ApiError.badRequest('VERIFIED status requires a valid vendorId');
      }

      try {
        return await runTx(async (tx) => {
          const material = await materialRepo.findById(rawMaterialId, tx);
          if (!material) {
            throw ApiError.notFound('Raw material not found');
          }
          if (!material.isActive) {
            throw ApiError.conflict('Cannot associate suppliers with an inactive raw material');
          }

          if (sizeId) {
            const size = await sizeRepo.findByIdAndMaterialId(sizeId, rawMaterialId, tx);
            if (!size) {
              throw ApiError.notFound('Raw material size not found for this material');
            }
            if (!size.isActive) {
              throw ApiError.conflict('Cannot associate suppliers with an inactive size');
            }
          }

          if (vendorId) {
            const vendor = await supplierRepo.findVendorSummaryById(vendorId, tx);
            if (!vendor) {
              throw ApiError.notFound('Vendor not found');
            }
            if (vendor.status !== 'ACTIVE') {
              throw ApiError.conflict('Cannot associate an inactive vendor');
            }
          }

          const duplicate = await supplierRepo.findActiveDuplicate(
            {
              rawMaterialId,
              rawMaterialSizeId: sizeId,
              vendorId,
              rawSupplierText,
            },
            tx,
          );
          if (duplicate) {
            throw ApiError.conflict(
              'An active supplier association with the same scope already exists',
            );
          }

          const created = await supplierRepo.create(
            {
              rawMaterialId,
              rawMaterialSizeId: sizeId,
              vendorId,
              rawSupplierText,
              matchStatus,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            },
            tx,
          );

          await audit.record(
            {
              actorUserId: actor.userId,
              module: 'item_master',
              entityType: 'raw_material_supplier',
              entityId: created.id,
              action: 'CREATE',
              updatedValues: {
                rawMaterialId: created.rawMaterialId,
                rawMaterialSizeId: created.rawMaterialSizeId,
                vendorId: created.vendorId,
                rawSupplierText: created.rawSupplierText,
                matchStatus: created.matchStatus,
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
        if (isPgIntegrityError(err)) {
          throw ApiError.conflict('Supplier association violates database integrity constraints');
        }
        throw err;
      }
    },

    async updateSupplierAssociation(
      rawMaterialId: string,
      supplierId: string,
      input: UpdateRawMaterialSupplierInput,
      actor: ActorContext,
    ): Promise<RawMaterialSupplierRecord> {
      try {
        return await runTx(async (tx) => {
          const material = await materialRepo.findById(rawMaterialId, tx);
          if (!material) {
            throw ApiError.notFound('Raw material not found');
          }

          const existing = await supplierRepo.findByIdAndMaterialId(supplierId, rawMaterialId, tx);
          if (!existing) {
            throw ApiError.notFound('Supplier association not found for this raw material');
          }

          const nextVendorId =
            input.vendorId !== undefined ? input.vendorId : existing.vendorId;
          const nextSizeId =
            input.sizeId !== undefined ? input.sizeId : existing.rawMaterialSizeId;
          const nextRawSupplierText =
            input.rawSupplierText !== undefined
              ? normalizeSupplierText(input.rawSupplierText)
              : existing.rawSupplierText;
          const nextMatchStatus = input.matchStatus ?? existing.matchStatus;
          const nextIsActive = input.isActive ?? existing.isActive;

          if (!nextVendorId && !nextRawSupplierText) {
            throw ApiError.badRequest('Either vendorId or rawSupplierText must remain present');
          }
          if (nextMatchStatus === 'VERIFIED' && !nextVendorId) {
            throw ApiError.badRequest('VERIFIED status requires a valid vendorId');
          }

          if (input.sizeId !== undefined && input.sizeId !== null) {
            const size = await sizeRepo.findByIdAndMaterialId(input.sizeId, rawMaterialId, tx);
            if (!size) {
              throw ApiError.notFound('Raw material size not found for this material');
            }
            if (!size.isActive) {
              throw ApiError.conflict('Cannot associate suppliers with an inactive size');
            }
          }

          if (input.vendorId !== undefined && input.vendorId !== null) {
            const vendor = await supplierRepo.findVendorSummaryById(input.vendorId, tx);
            if (!vendor) {
              throw ApiError.notFound('Vendor not found');
            }
            if (vendor.status !== 'ACTIVE') {
              throw ApiError.conflict('Cannot associate an inactive vendor');
            }
          }

          if (nextIsActive) {
            const duplicate = await supplierRepo.findActiveDuplicate(
              {
                rawMaterialId,
                rawMaterialSizeId: nextSizeId,
                vendorId: nextVendorId,
                rawSupplierText: nextRawSupplierText,
                excludeId: supplierId,
              },
              tx,
            );
            if (duplicate) {
              throw ApiError.conflict(
                'An active supplier association with the same scope already exists',
              );
            }
          }

          const updated = await supplierRepo.update(
            supplierId,
            rawMaterialId,
            {
              ...(input.sizeId !== undefined ? { rawMaterialSizeId: nextSizeId } : {}),
              ...(input.vendorId !== undefined ? { vendorId: nextVendorId } : {}),
              ...(input.rawSupplierText !== undefined
                ? { rawSupplierText: nextRawSupplierText }
                : {}),
              ...(input.matchStatus !== undefined ? { matchStatus: nextMatchStatus } : {}),
              ...(input.isActive !== undefined ? { isActive: nextIsActive } : {}),
              updatedBy: actor.userId,
            },
            tx,
          );

          if (!updated) {
            throw ApiError.notFound('Supplier association not found');
          }

          const onlyStatusChanged =
            input.isActive !== undefined &&
            input.vendorId === undefined &&
            input.sizeId === undefined &&
            input.rawSupplierText === undefined &&
            input.matchStatus === undefined;

          await audit.record(
            {
              actorUserId: actor.userId,
              module: 'item_master',
              entityType: 'raw_material_supplier',
              entityId: updated.id,
              action: onlyStatusChanged ? 'STATUS_CHANGE' : 'UPDATE',
              previousValues: {
                rawMaterialSizeId: existing.rawMaterialSizeId,
                vendorId: existing.vendorId,
                rawSupplierText: existing.rawSupplierText,
                matchStatus: existing.matchStatus,
                isActive: existing.isActive,
              },
              updatedValues: {
                rawMaterialSizeId: updated.rawMaterialSizeId,
                vendorId: updated.vendorId,
                rawSupplierText: updated.rawSupplierText,
                matchStatus: updated.matchStatus,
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
        if (isPgIntegrityError(err)) {
          throw ApiError.conflict('Supplier association violates database integrity constraints');
        }
        throw err;
      }
    },
  };
}

export const rawMaterialSuppliersService = createRawMaterialSuppliersService();
