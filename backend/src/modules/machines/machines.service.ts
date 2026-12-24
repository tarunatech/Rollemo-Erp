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
  reactivateMachineBodySchema,
  retireMachineBodySchema,
  updateMachineBodySchema,
  type ChangeMachineStatusInput,
  type CreateMachineInput,
  type DeactivateMachineInput,
  type ListMachinesQuery,
  type ReactivateMachineInput,
  type RetireMachineInput,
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
      organizationId?: string | null;
      machineCode?: string;
      serialNumber?: string | null;
      assetTag?: string | null;
      excludeMachineId?: string;
    },
    tx: DatabaseTransaction,
  ): Promise<void> {
    if (params.machineCode !== undefined) {
      const existingByCode = await repo.findByCode(
        params.machineCode,
        tx,
        params.organizationId ?? null,
      );
      if (existingByCode && existingByCode.id !== params.excludeMachineId) {
        throw ApiError.conflict(`Machine code "${params.machineCode}" already exists`);
      }
    }
    if (params.serialNumber) {
      const existingBySerial = await repo.findBySerialNumber(
        params.serialNumber,
        tx,
        params.organizationId ?? null,
      );
      if (existingBySerial && existingBySerial.id !== params.excludeMachineId) {
        throw ApiError.conflict(`Machine serialNumber "${params.serialNumber}" already exists`);
      }
    }
    if (params.assetTag) {
      const existingByAssetTag = await repo.findByAssetTag(
        params.assetTag,
        tx,
        params.organizationId ?? null,
      );
      if (existingByAssetTag && existingByAssetTag.id !== params.excludeMachineId) {
        throw ApiError.conflict(`Machine assetTag "${params.assetTag}" already exists`);
      }
    }
  }

  async function resolveOrgId(
    actorOrOrg?: MachineActorContext | string | null,
    tx?: DatabaseTransaction,
  ): Promise<string | null> {
    const requested =
      typeof actorOrOrg === 'string'
        ? actorOrOrg
        : actorOrOrg && typeof actorOrOrg === 'object'
          ? actorOrOrg.organizationId ?? null
          : null;
    if (repo.resolveOptionalOrganizationScope) {
      const org = await repo.resolveOptionalOrganizationScope(requested, tx);
      return org?.id ?? null;
    }
    return requested ?? null;
  }

  return {
    async listCategories(includeInactive = false): Promise<MachineCategoryRecord[]> {
      await ensureDefaultCategoriesSeeded();
      return repo.listCategories(includeInactive);
    },

    async listMachines(
      rawFilters: Partial<ListMachinesQuery> = {},
      actor?: MachineActorContext,
    ): Promise<{ items: MachineRecord[]; meta: PaginationMeta }> {
      const filters: MachineListFilters = parseServiceInput(listMachinesQuerySchema, rawFilters);
      const organizationId = await resolveOrgId(actor);
      return repo.listMachines({ ...filters, organizationId });
    },

    async getMachineById(
      machineId: string,
      actor?: MachineActorContext,
    ): Promise<MachineDetailRecord> {
      const organizationId = await resolveOrgId(actor);
      const machine = await repo.findById(machineId, undefined, organizationId);
      if (!machine) {
        throw ApiError.notFound('Machine not found');
      }
      return machine;
    },

    async getIntegrationSummary(
      machineId: string,
      actor?: MachineActorContext,
    ): Promise<MachineMasterIntegrationSummary> {
      const organizationId = await resolveOrgId(actor);
      const machine = await repo.findById(machineId, undefined, organizationId);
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
        const organizationId = await resolveOrgId(actor, tx);
        const category = await assertCategoryValid(input.categoryId, tx);
        await assertUniqueIdentifiers(
          {
            organizationId,
            machineCode: input.machineCode,
            serialNumber: input.serialNumber ?? null,
            assetTag: input.assetTag ?? null,
          },
          tx,
        );

        const created = await repo.createMachine(
          {
            ...(organizationId ? { organizationId } : {}),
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
              organizationId,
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

      return this.getMachineById(createdId, actor);
    },

    async updateMachine(
      machineId: string,
      rawInput: UpdateMachineInput,
      actor: MachineActorContext,
    ): Promise<MachineDetailRecord> {
      const input = parseServiceInput(updateMachineBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const organizationId = await resolveOrgId(actor, tx);
        const locked = await repo.lockByIdForUpdate(machineId, tx, organizationId);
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
            organizationId,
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

      return this.getMachineById(machineId, actor);
    },

    async changeMachineStatus(
      machineId: string,
      rawInput: ChangeMachineStatusInput,
      actor: MachineActorContext,
    ): Promise<MachineDetailRecord> {
      const input = parseServiceInput(changeMachineStatusBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const organizationId = await resolveOrgId(actor, tx);
        const locked = await repo.lockByIdForUpdate(machineId, tx, organizationId);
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
          const openDowntimeLogs = repo.countOpenDowntimeLogs
            ? await repo.countOpenDowntimeLogs(machineId, tx)
            : 0;
          const activeOps = repo.countActiveWorkOrderOperations
            ? await repo.countActiveWorkOrderOperations(machineId, tx)
            : 0;
          if (activeBlockingHolds > 0 || openMaintenanceOrders > 0) {
            throw ApiError.conflict(
              'Cannot retire machine with open maintenance orders or active blocking maintenance holds',
            );
          }
          if (openDowntimeLogs > 0 || activeOps > 0) {
            throw ApiError.conflict(
              'Cannot retire machine with open downtime logs or active work order operations',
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

      return this.getMachineById(machineId, actor);
    },

    async deactivateMachine(
      machineId: string,
      rawInput: DeactivateMachineInput,
      actor: MachineActorContext,
    ): Promise<MachineDetailRecord> {
      const input = parseServiceInput(deactivateMachineBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const organizationId = await resolveOrgId(actor, tx);
        const locked = await repo.lockByIdForUpdate(machineId, tx, organizationId);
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
        const activeOps = repo.countActiveWorkOrderOperations
          ? await repo.countActiveWorkOrderOperations(machineId, tx)
          : 0;
        if (openMaintenanceOrders > 0 || activeOps > 0) {
          throw ApiError.conflict(
            'Cannot deactivate machine with open maintenance orders or active work order operations',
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

      return this.getMachineById(machineId, actor);
    },

    async reactivateMachine(
      machineId: string,
      rawInput: ReactivateMachineInput,
      actor: MachineActorContext,
    ): Promise<MachineDetailRecord> {
      const input = parseServiceInput(reactivateMachineBodySchema, rawInput);
      const now = nowFn();

      await runTx(async (tx) => {
        const organizationId = await resolveOrgId(actor, tx);
        const locked = await repo.lockByIdForUpdate(machineId, tx, organizationId);
        if (!locked) {
          throw ApiError.notFound('Machine not found');
        }
        if (locked.status === 'RETIRED') {
          throw ApiError.conflict('Permanently RETIRED machines cannot be reactivated');
        }
        if (locked.isActive) {
          throw ApiError.conflict('Machine is already active');
        }

        const activeBlockingHolds = repo.countActiveBlockingHolds
          ? await repo.countActiveBlockingHolds(machineId, tx)
          : 0;
        const nextStatus: MachineOperationalStatus =
          activeBlockingHolds > 0 && (locked.status === 'MAINTENANCE' || locked.status === 'BREAKDOWN')
            ? locked.status
            : 'IDLE';

        await repo.updateMachineRow(
          machineId,
          {
            isActive: true,
            deactivatedAt: null,
            deactivatedBy: null,
            deactivationReason: null,
            status: nextStatus,
            statusReason:
              nextStatus !== locked.status
                ? `Reactivated (${input.reason})`
                : locked.statusReason,
            statusUpdatedAt: nextStatus !== locked.status ? now : locked.statusUpdatedAt,
            statusUpdatedBy: nextStatus !== locked.status ? actor.userId : locked.statusUpdatedBy,
            updatedBy: actor.userId,
            updatedAt: now,
          },
          tx,
        );

        if (nextStatus !== locked.status) {
          await repo.appendStatusHistory(
            {
              machineId,
              fromStatus: locked.status,
              toStatus: nextStatus,
              reason: `Machine reactivated: ${input.reason}`,
              changedBy: actor.userId,
              changedAt: now,
            },
            tx,
          );
        }

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'MACHINE_REACTIVATED',
            module: 'machines',
            entityType: 'machine',
            entityId: machineId,
            previousValues: { isActive: false, status: locked.status },
            updatedValues: { isActive: true, status: nextStatus, reason: input.reason },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
      });

      return this.getMachineById(machineId, actor);
    },

    async retireMachine(
      machineId: string,
      rawInput: RetireMachineInput,
      actor: MachineActorContext,
    ): Promise<MachineDetailRecord> {
      const input = parseServiceInput(retireMachineBodySchema, rawInput);
      return this.changeMachineStatus(
        machineId,
        { status: 'RETIRED', reason: input.reason },
        actor,
      );
    },

    async deleteMachine(machineId: string, actor?: MachineActorContext): Promise<never> {
      const organizationId = await resolveOrgId(actor);
      const existing = await repo.findById(machineId, undefined, organizationId);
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
