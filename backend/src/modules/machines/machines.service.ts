import { z } from 'zod';
import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import type { MachineTechnicalSpecifications } from '../../database/schema/machines.schema.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import {
  machineRepository,
  type MachineRepositoryContract,
} from './machines.repository.js';
import {
  ALLOWED_MACHINE_STATUS_TRANSITIONS,
  type MachineActorContext,
  type MachineCategoryRecord,
  type MachineDetailRecord,
  type MachineListFilters,
  type MachineMasterIntegrationSummary,
  type MachineOperationalStatus,
  type MachineRecord,
} from './machines.types.js';
import {
  changeMachineStatusBodySchema,
  createMachineBodySchema,
  deactivateMachineBodySchema,
  listMachinesQuerySchema,
  updateMachineBodySchema,
  type ChangeMachineStatusInput,
  type CreateMachineInput,
  type DeactivateMachineInput,
  type ListMachinesQuery,
  type UpdateMachineInput,
} from './machines.validation.js';

function parseServiceInput<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw ApiError.badRequest('Validation failed', parsed.error.flatten());
  }
  return parsed.data;
}

function normalizeSpecifications(
  specs: CreateMachineInput['specifications'],
): MachineTechnicalSpecifications {
  if (!specs) {
    return {};
  }
  const normalized: MachineTechnicalSpecifications = {};
  if (specs.summary !== undefined) normalized.summary = specs.summary;
  if (specs.controller !== undefined) normalized.controller = specs.controller;
  if (specs.powerRequirement !== undefined) normalized.powerRequirement = specs.powerRequirement;
  if (specs.axesCount !== undefined) normalized.axesCount = specs.axesCount;
  if (specs.capacityMetrics !== undefined) {
    normalized.capacityMetrics = specs.capacityMetrics.map((m) => ({
      key: m.key,
      label: m.label,
      value: m.value,
      ...(m.unit !== undefined ? { unit: m.unit } : {}),
    }));
  }
  if (specs.notes !== undefined) normalized.notes = specs.notes;
  return normalized;
}

export interface MachineServiceDependencies {
  machineRepo?: MachineRepositoryContract;
  auditService?: Pick<typeof auditLogService, 'record'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  now?: () => Date;
}

export function createMachineService(deps: MachineServiceDependencies = {}) {
  const repo = deps.machineRepo ?? machineRepository;
  const audit = deps.auditService ?? auditLogService;
  const runTx = deps.runInTransaction ?? withTransaction;
  const nowFn = deps.now ?? (() => new Date());

  async function ensureDefaultCategoriesSeeded(tx?: DatabaseTransaction): Promise<void> {
    const existing = await repo.listCategories(true, tx);
    if (existing.length === 0) {
      await repo.seedDefaultCategories(tx);
    }
  }

  async function assertCategoryValid(
    categoryId: string,
    tx: DatabaseTransaction,
  ): Promise<MachineCategoryRecord> {
    await ensureDefaultCategoriesSeeded(tx);
    const category = await repo.findCategoryById(categoryId, tx);
    if (!category) {
      throw ApiError.badRequest('Selected machine category does not exist');
    }
    if (!category.isActive) {
      throw ApiError.conflict(`Machine category "${category.name}" is inactive`);
    }
    return category;
  }

  async function assertUniqueIdentifiers(
    params: {
      machineCode?: string;
      serialNumber?: string | null;
      assetTag?: string | null;
      excludeMachineId?: string;
    },
    tx: DatabaseTransaction,
  ): Promise<void> {
    if (params.machineCode !== undefined) {
      const existingByCode = await repo.findByCode(params.machineCode, tx);
      if (existingByCode && existingByCode.id !== params.excludeMachineId) {
        throw ApiError.conflict(`Machine code "${params.machineCode}" already exists`);
      }
    }
    if (params.serialNumber) {
      const existingBySerial = await repo.findBySerialNumber(params.serialNumber, tx);
      if (existingBySerial && existingBySerial.id !== params.excludeMachineId) {
        throw ApiError.conflict(`Machine serialNumber "${params.serialNumber}" already exists`);
      }
    }
    if (params.assetTag) {
      const existingByAssetTag = await repo.findByAssetTag(params.assetTag, tx);
      if (existingByAssetTag && existingByAssetTag.id !== params.excludeMachineId) {
        throw ApiError.conflict(`Machine assetTag "${params.assetTag}" already exists`);
      }
    }
  }

  return {
    async listCategories(includeInactive = false): Promise<MachineCategoryRecord[]> {
      await ensureDefaultCategoriesSeeded();
      return repo.listCategories(includeInactive);
    },

    async listMachines(
      rawFilters: Partial<ListMachinesQuery> = {},
    ): Promise<{ items: MachineRecord[]; meta: PaginationMeta }> {
      const filters: MachineListFilters = parseServiceInput(listMachinesQuerySchema, rawFilters);
      return repo.listMachines(filters);
    },

    async getMachineById(machineId: string): Promise<MachineDetailRecord> {
      const machine = await repo.findById(machineId);
      if (!machine) {
        throw ApiError.notFound('Machine not found');
      }
      return machine;
    },

    async getIntegrationSummary(machineId: string): Promise<MachineMasterIntegrationSummary> {
      const machine = await repo.findById(machineId);
      if (!machine) {
        throw ApiError.notFound('Machine not found');
      }
      return {
        id: machine.id,
        machineCode: machine.machineCode,
        machineName: machine.machineName,
        categoryCode: machine.category.code,
        categoryName: machine.category.name,
        status: machine.status,
        isActive: machine.isActive,
      };
    },

    async createMachine(
      rawInput: CreateMachineInput,
      actor: MachineActorContext,
    ): Promise<MachineDetailRecord> {
      const input = parseServiceInput(createMachineBodySchema, rawInput);
      const initialStatus: MachineOperationalStatus = input.initialStatus ?? 'IDLE';
      const now = nowFn();

      const createdId = await runTx(async (tx) => {
        const category = await assertCategoryValid(input.categoryId, tx);
        await assertUniqueIdentifiers(
          {
            machineCode: input.machineCode,
            serialNumber: input.serialNumber ?? null,
            assetTag: input.assetTag ?? null,
          },
          tx,
        );

        const created = await repo.createMachine(
          {
            machineCode: input.machineCode,
            machineName: input.machineName,
            categoryId: category.id,
            manufacturer: input.manufacturer ?? null,
            model: input.model ?? null,
            serialNumber: input.serialNumber ?? null,
            assetTag: input.assetTag ?? null,
            commissioningDate: input.commissioningDate ?? null,
            locationDescription: input.locationDescription ?? null,
            specificationsJson: normalizeSpecifications(input.specifications),
            status: initialStatus,
            statusReason: input.statusReason ?? 'Initial machine registration',
            statusUpdatedAt: now,
            statusUpdatedBy: actor.userId,
            isActive: true,
            notes: input.notes ?? null,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          },
          tx,
        );

        await repo.appendStatusHistory(
          {
            machineId: created.id,
            fromStatus: null,
            toStatus: initialStatus,
            reason: input.statusReason ?? 'Initial machine registration',
            changedBy: actor.userId,
            changedAt: now,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MACHINE_CREATED',
            module: 'machines',
            entityType: 'machine',
            entityId: created.id,
            updatedValues: {
              machineCode: created.machineCode,
              machineName: created.machineName,
              categoryCode: category.code,
              status: created.status,
              isActive: created.isActive,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return created.id;
      });

      return this.getMachineById(createdId);
    },

    async updateMachine(
      machineId: string,
      rawInput: UpdateMachineInput,
      actor: MachineActorContext,
    ): Promise<MachineDetailRecord> {
      const input = parseServiceInput(updateMachineBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const locked = await repo.lockByIdForUpdate(machineId, tx);
        if (!locked) {
          throw ApiError.notFound('Machine not found');
        }
        if (locked.status === 'RETIRED') {
          throw ApiError.conflict('Retired machines cannot be edited');
        }

        if (input.categoryId !== undefined) {
          await assertCategoryValid(input.categoryId, tx);
        }

        await assertUniqueIdentifiers(
          {
            machineCode: input.machineCode,
            serialNumber: input.serialNumber !== undefined ? input.serialNumber : undefined,
            assetTag: input.assetTag !== undefined ? input.assetTag : undefined,
            excludeMachineId: machineId,
          },
          tx,
        );

        const patch: Parameters<MachineRepositoryContract['updateMachineRow']>[1] = {
          updatedBy: actor.userId,
          updatedAt: now,
        };
        if (input.machineCode !== undefined) patch.machineCode = input.machineCode;
        if (input.machineName !== undefined) patch.machineName = input.machineName;
        if (input.categoryId !== undefined) patch.categoryId = input.categoryId;
        if (input.manufacturer !== undefined) patch.manufacturer = input.manufacturer;
        if (input.model !== undefined) patch.model = input.model;
        if (input.serialNumber !== undefined) patch.serialNumber = input.serialNumber;
        if (input.assetTag !== undefined) patch.assetTag = input.assetTag;
        if (input.commissioningDate !== undefined) patch.commissioningDate = input.commissioningDate;
        if (input.locationDescription !== undefined) {
          patch.locationDescription = input.locationDescription;
        }
        if (input.specifications !== undefined) {
          patch.specificationsJson = normalizeSpecifications(input.specifications);
        }
        if (input.notes !== undefined) patch.notes = input.notes;

        const updated = await repo.updateMachineRow(machineId, patch, tx);

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MACHINE_UPDATED',
            module: 'machines',
            entityType: 'machine',
            entityId: machineId,
            previousValues: {
              machineCode: locked.machineCode,
              machineName: locked.machineName,
              categoryId: locked.categoryId,
              manufacturer: locked.manufacturer,
              model: locked.model,
              serialNumber: locked.serialNumber,
              assetTag: locked.assetTag,
              locationDescription: locked.locationDescription,
            },
            updatedValues: {
              machineCode: updated.machineCode,
              machineName: updated.machineName,
              categoryId: updated.categoryId,
              manufacturer: updated.manufacturer,
              model: updated.model,
              serialNumber: updated.serialNumber,
              assetTag: updated.assetTag,
              locationDescription: updated.locationDescription,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      return this.getMachineById(machineId);
    },

    async changeMachineStatus(
      machineId: string,
      rawInput: ChangeMachineStatusInput,
      actor: MachineActorContext,
    ): Promise<MachineDetailRecord> {
      const input = parseServiceInput(changeMachineStatusBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const locked = await repo.lockByIdForUpdate(machineId, tx);
        if (!locked) {
          throw ApiError.notFound('Machine not found');
        }

        if (
          input.expectedCurrentStatus !== undefined &&
          locked.status !== input.expectedCurrentStatus
        ) {
          throw ApiError.conflict(
            `Concurrent status conflict: expected status "${input.expectedCurrentStatus}" but machine is currently "${locked.status}"`,
          );
        }

        if (!locked.isActive && locked.status !== 'RETIRED') {
          throw ApiError.conflict(
            'Deactivated machines cannot change operational status',
          );
        }

        if (locked.status === input.status) {
          throw ApiError.conflict(`Machine is already in status "${input.status}"`);
        }

        const allowedTargets = ALLOWED_MACHINE_STATUS_TRANSITIONS[locked.status];
        if (!allowedTargets.has(input.status)) {
          throw ApiError.conflict(
            `Invalid machine status transition from "${locked.status}" to "${input.status}"`,
          );
        }

        const activeBlockingHolds = repo.countActiveBlockingHolds
          ? await repo.countActiveBlockingHolds(machineId, tx)
          : 0;
        if (activeBlockingHolds > 0) {
          if (
            input.status === 'RUNNING' ||
            (locked.status === 'MAINTENANCE' && input.status === 'IDLE') ||
            (locked.status === 'BREAKDOWN' && input.status === 'IDLE')
          ) {
            throw ApiError.conflict(
              `Machine has ${activeBlockingHolds} active blocking maintenance hold(s); complete and authorize return-to-service release before transitioning to "${input.status}"`,
            );
          }
        }

        if (input.status === 'RETIRED') {
          const openMaintenanceOrders = repo.countOpenMaintenanceOrders
            ? await repo.countOpenMaintenanceOrders(machineId, tx)
            : 0;
          if (activeBlockingHolds > 0 || openMaintenanceOrders > 0) {
            throw ApiError.conflict(
              'Cannot retire machine with open maintenance orders or active blocking maintenance holds; cancel or complete and release active maintenance orders first',
            );
          }
        }

        const isRetiring = input.status === 'RETIRED';
        await repo.updateMachineRow(
          machineId,
          {
            status: input.status,
            statusReason: input.reason,
            statusUpdatedAt: now,
            statusUpdatedBy: actor.userId,
            ...(isRetiring
              ? {
                  isActive: false,
                  deactivatedAt: locked.deactivatedAt ?? now,
                  deactivatedBy: locked.deactivatedBy ?? actor.userId,
                  deactivationReason: locked.deactivationReason ?? input.reason,
                }
              : {}),
            updatedBy: actor.userId,
            updatedAt: now,
          },
          tx,
        );

        await repo.appendStatusHistory(
          {
            machineId,
            fromStatus: locked.status,
            toStatus: input.status,
            reason: input.reason,
            changedBy: actor.userId,
            changedAt: now,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MACHINE_STATUS_CHANGED',
            module: 'machines',
            entityType: 'machine',
            entityId: machineId,
            previousValues: {
              status: locked.status,
              isActive: locked.isActive,
            },
            updatedValues: {
              status: input.status,
              isActive: isRetiring ? false : locked.isActive,
              reason: input.reason,
            },
            metadata: {
              transitionMode: 'ADMINISTRATIVE_MASTER_DATA',
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      return this.getMachineById(machineId);
    },

    async deactivateMachine(
      machineId: string,
      rawInput: DeactivateMachineInput,
      actor: MachineActorContext,
    ): Promise<MachineDetailRecord> {
      const input = parseServiceInput(deactivateMachineBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const locked = await repo.lockByIdForUpdate(machineId, tx);
        if (!locked) {
          throw ApiError.notFound('Machine not found');
        }
        if (!locked.isActive) {
          throw ApiError.conflict('Machine is already deactivated');
        }
        if (locked.status === 'RUNNING') {
          throw ApiError.conflict(
            'Running machine must transition off RUNNING before deactivation',
          );
        }

        const openMaintenanceOrders = repo.countOpenMaintenanceOrders
          ? await repo.countOpenMaintenanceOrders(machineId, tx)
          : 0;
        if (openMaintenanceOrders > 0) {
          throw ApiError.conflict(
            'Cannot deactivate machine with open maintenance orders; cancel or complete and release active maintenance orders first',
          );
        }

        await repo.updateMachineRow(
          machineId,
          {
            isActive: false,
            deactivatedAt: now,
            deactivatedBy: actor.userId,
            deactivationReason: input.reason,
            updatedBy: actor.userId,
            updatedAt: now,
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MACHINE_DEACTIVATED',
            module: 'machines',
            entityType: 'machine',
            entityId: machineId,
            previousValues: { isActive: true, status: locked.status },
            updatedValues: { isActive: false, status: locked.status, reason: input.reason },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      return this.getMachineById(machineId);
    },

    async deleteMachine(machineId: string): Promise<never> {
      const existing = await repo.findById(machineId);
      if (!existing) {
        throw ApiError.notFound('Machine not found');
      }
      const historyCount = await repo.countStatusHistoryByMachineId(machineId);
      if (historyCount > 0 || existing.statusHistory.length > 0) {
        throw ApiError.conflict(
          'Machines referenced by status history cannot be deleted; use deactivate instead',
        );
      }
      throw ApiError.conflict(
        'Physical deletion of Machine Master records is not permitted; use deactivate instead',
      );
    },
  };
}

export const machineService = createMachineService();
export type MachineService = ReturnType<typeof createMachineService>;
