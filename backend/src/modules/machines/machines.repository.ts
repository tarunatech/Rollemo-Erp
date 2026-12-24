import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { getDb, schema, type DbExecutor } from '../../database/index.js';
import type { MachineTechnicalSpecifications } from '../../database/schema/machines.schema.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { escapeIlikePattern } from '../rfqs/rfq.repository.js';
import {
  DEFAULT_MACHINE_CATEGORIES,
  type MachineAvailabilitySummary,
  type MachineCategoryRecord,
  type MachineDetailRecord,
  type MachineListFilters,
  type MachineOperationalStatus,
  type MachineRecord,
  type MachineRowRecord,
  type MachineStatusHistoryRecord,
} from './machines.types.js';

const {
  machineCategories,
  machineDowntimeLogs,
  machineMaintenanceOrders,
  machines,
  machineStatusHistory,
  organizations,
  productionWorkOrders,
  workOrderOperations,
} = schema;

export interface CreateMachineRowInput {
  organizationId?: string | null;
  machineCode: string;
  machineName: string;
  categoryId: string;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  assetTag: string | null;
  commissioningDate: string | null;
  locationDescription: string | null;
  specificationsJson: MachineTechnicalSpecifications;
  status: MachineOperationalStatus;
  statusReason: string | null;
  statusUpdatedAt: Date;
  statusUpdatedBy: string | null;
  isActive: boolean;
  notes: string | null;
  createdBy: string | null;
  updatedBy: string | null;
}

export interface UpdateMachineRowInput {
  machineCode?: string;
  machineName?: string;
  categoryId?: string;
  manufacturer?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  assetTag?: string | null;
  commissioningDate?: string | null;
  locationDescription?: string | null;
  specificationsJson?: MachineTechnicalSpecifications;
  status?: MachineOperationalStatus;
  statusReason?: string | null;
  statusUpdatedAt?: Date;
  statusUpdatedBy?: string | null;
  isActive?: boolean;
  deactivatedAt?: Date | null;
  deactivatedBy?: string | null;
  deactivationReason?: string | null;
  notes?: string | null;
  updatedBy?: string | null;
  updatedAt: Date;
}

export interface AppendMachineStatusHistoryInput {
  machineId: string;
  fromStatus: MachineOperationalStatus | null;
  toStatus: MachineOperationalStatus;
  reason: string | null;
  changedBy: string | null;
  changedAt: Date;
}

export interface MachineRepositoryContract {
  resolveOptionalOrganizationScope?(
    requestedOrgId?: string | null,
    dbExecutor?: DbExecutor,
  ): Promise<{ id: string; name: string; timezone: string } | null>;
  listCategories(includeInactive?: boolean, dbExecutor?: DbExecutor): Promise<MachineCategoryRecord[]>;
  findCategoryById(id: string, dbExecutor?: DbExecutor): Promise<MachineCategoryRecord | null>;
  findCategoryByCode(code: string, dbExecutor?: DbExecutor): Promise<MachineCategoryRecord | null>;
  seedDefaultCategories(dbExecutor?: DbExecutor): Promise<void>;

  listMachines(
    filters: MachineListFilters,
    dbExecutor?: DbExecutor,
  ): Promise<{ items: MachineRecord[]; meta: PaginationMeta }>;
  findById(
    id: string,
    dbExecutor?: DbExecutor,
    organizationId?: string | null,
  ): Promise<MachineDetailRecord | null>;
  lockByIdForUpdate(
    id: string,
    dbExecutor: DbExecutor,
    organizationId?: string | null,
  ): Promise<MachineRowRecord | null>;
  findByCode(
    machineCode: string,
    dbExecutor?: DbExecutor,
    organizationId?: string | null,
  ): Promise<MachineRowRecord | null>;
  findBySerialNumber(
    serialNumber: string,
    dbExecutor?: DbExecutor,
    organizationId?: string | null,
  ): Promise<MachineRowRecord | null>;
  findByAssetTag(
    assetTag: string,
    dbExecutor?: DbExecutor,
    organizationId?: string | null,
  ): Promise<MachineRowRecord | null>;
  createMachine(input: CreateMachineRowInput, dbExecutor?: DbExecutor): Promise<MachineRowRecord>;
  updateMachineRow(
    id: string,
    patch: UpdateMachineRowInput,
    dbExecutor?: DbExecutor,
  ): Promise<MachineRowRecord>;
  appendStatusHistory(
    input: AppendMachineStatusHistoryInput,
    dbExecutor?: DbExecutor,
  ): Promise<MachineStatusHistoryRecord>;
  findStatusHistoryByMachineId(
    machineId: string,
    dbExecutor?: DbExecutor,
  ): Promise<MachineStatusHistoryRecord[]>;
  countStatusHistoryByMachineId(machineId: string, dbExecutor?: DbExecutor): Promise<number>;
  countActiveBlockingHolds?(machineId: string, dbExecutor?: DbExecutor): Promise<number>;
  countOpenMaintenanceOrders?(machineId: string, dbExecutor?: DbExecutor): Promise<number>;
  countOpenDowntimeLogs?(machineId: string, dbExecutor?: DbExecutor): Promise<number>;
  countActiveWorkOrderOperations?(machineId: string, dbExecutor?: DbExecutor): Promise<number>;
  getMachineAvailabilitySummary?(
    machine: MachineRowRecord,
    dbExecutor?: DbExecutor,
  ): Promise<MachineAvailabilitySummary>;
}

function mapMachineUniqueViolation(err: unknown): never {
  const candidate = err as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
  const pgCode = candidate?.code ?? candidate?.cause?.code;
  const constraint = candidate?.constraint ?? candidate?.cause?.constraint ?? '';

  if (pgCode === '23505') {
    if (constraint.includes('code')) {
      throw ApiError.conflict('Machine with this machineCode already exists');
    }
    if (constraint.includes('serial')) {
      throw ApiError.conflict('Machine with this serialNumber already exists');
    }
    if (constraint.includes('asset_tag')) {
      throw ApiError.conflict('Machine with this assetTag already exists');
    }
    throw ApiError.conflict('Machine violates a unique identifier constraint');
  }

  throw err;
}

function toMachineRecord(
  row: MachineRowRecord,
  cat: Pick<MachineCategoryRecord, 'id' | 'code' | 'name'>,
): MachineRecord {
  return {
    ...row,
    category: {
      id: cat.id,
      code: cat.code,
      name: cat.name,
    },
  };
}

export function createMachineRepository(): MachineRepositoryContract {
  const exec = (dbExecutor?: DbExecutor) => dbExecutor ?? getDb();

  return {
    async resolveOptionalOrganizationScope(
      requestedOrgId?: string | null,
      dbExecutor?: DbExecutor,
    ) {
      const db = exec(dbExecutor);
      if (requestedOrgId) {
        const [org] = await db
          .select({ id: organizations.id, name: organizations.name, timezone: organizations.timezone })
          .from(organizations)
          .where(eq(organizations.id, requestedOrgId))
          .limit(1);
        if (!org) throw ApiError.notFound('Organization not found');
        return { id: org.id, name: org.name, timezone: org.timezone || 'Asia/Kolkata' };
      }
      const [primary] = await db
        .select({ id: organizations.id, name: organizations.name, timezone: organizations.timezone })
        .from(organizations)
        .orderBy(asc(organizations.createdAt))
        .limit(1);
      if (!primary) return null;
      return { id: primary.id, name: primary.name, timezone: primary.timezone || 'Asia/Kolkata' };
    },

    async listCategories(includeInactive = false, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const condition = includeInactive ? undefined : eq(machineCategories.isActive, true);
      return db
        .select()
        .from(machineCategories)
        .where(condition)
        .orderBy(asc(machineCategories.sortOrder), asc(machineCategories.name));
    },

    async findCategoryById(id: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select()
        .from(machineCategories)
        .where(eq(machineCategories.id, id))
        .limit(1);
      return row ?? null;
    },

    async findCategoryByCode(code: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select()
        .from(machineCategories)
        .where(eq(machineCategories.code, code.trim().toUpperCase()))
        .limit(1);
      return row ?? null;
    },

    async seedDefaultCategories(dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      await db
        .insert(machineCategories)
        .values(
          DEFAULT_MACHINE_CATEGORIES.map((c) => ({
            code: c.code,
            name: c.name,
            sortOrder: c.sortOrder,
            isSystem: c.isSystem,
            isActive: true,
          })),
        )
        .onConflictDoNothing();
    },

    async listMachines(filters: MachineListFilters, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const conditions: SQL[] = [];

      if (filters.organizationId) {
        conditions.push(eq(machines.organizationId, filters.organizationId));
      }
      if (filters.categoryId) {
        conditions.push(eq(machines.categoryId, filters.categoryId));
      }
      if (filters.categoryCode) {
        conditions.push(eq(machineCategories.code, filters.categoryCode.trim().toUpperCase()));
      }
      if (filters.status) {
        conditions.push(eq(machines.status, filters.status));
      }
      if (typeof filters.isActive === 'boolean') {
        conditions.push(eq(machines.isActive, filters.isActive));
      }
      if (filters.search) {
        const pattern = `%${escapeIlikePattern(filters.search)}%`;
        conditions.push(
          or(
            ilike(machines.machineCode, pattern),
            ilike(machines.machineName, pattern),
            ilike(machines.manufacturer, pattern),
            ilike(machines.model, pattern),
            ilike(machines.serialNumber, pattern),
            ilike(machines.assetTag, pattern),
          )!,
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const orderDir = filters.sortOrder === 'desc' ? desc : asc;
      const sortColumn =
        filters.sortBy === 'machineName'
          ? machines.machineName
          : filters.sortBy === 'status'
            ? machines.status
            : filters.sortBy === 'createdAt'
              ? machines.createdAt
              : filters.sortBy === 'updatedAt'
                ? machines.updatedAt
                : machines.machineCode;

      const offset = (filters.page - 1) * filters.limit;

      const [countResult, rows] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(machines)
          .innerJoin(machineCategories, eq(machines.categoryId, machineCategories.id))
          .where(whereClause),
        db
          .select({
            machine: machines,
            category: {
              id: machineCategories.id,
              code: machineCategories.code,
              name: machineCategories.name,
            },
          })
          .from(machines)
          .innerJoin(machineCategories, eq(machines.categoryId, machineCategories.id))
          .where(whereClause)
          .orderBy(orderDir(sortColumn), asc(machines.id))
          .limit(filters.limit)
          .offset(offset),
      ]);

      const total = countResult[0]?.count ?? 0;
      const items = rows.map((r) => toMachineRecord(r.machine, r.category));

      return {
        items,
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async findById(
      id: string,
      dbExecutor?: DbExecutor,
      organizationId?: string | null,
    ): Promise<MachineDetailRecord | null> {
      const db = exec(dbExecutor);
      const conds: SQL[] = [eq(machines.id, id)];
      if (organizationId) {
        conds.push(eq(machines.organizationId, organizationId));
      }
      const [row] = await db
        .select({
          machine: machines,
          category: {
            id: machineCategories.id,
            code: machineCategories.code,
            name: machineCategories.name,
          },
        })
        .from(machines)
        .innerJoin(machineCategories, eq(machines.categoryId, machineCategories.id))
        .where(and(...conds))
        .limit(1);

      if (!row) {
        return null;
      }

      const [history, availability] = await Promise.all([
        this.findStatusHistoryByMachineId(id, dbExecutor),
        this.getMachineAvailabilitySummary!(row.machine, dbExecutor),
      ]);

      return {
        ...toMachineRecord(row.machine, row.category),
        statusHistory: history,
        availability,
      };
    },

    async lockByIdForUpdate(
      id: string,
      dbExecutor: DbExecutor,
      organizationId?: string | null,
    ): Promise<MachineRowRecord | null> {
      const conds: SQL[] = [eq(machines.id, id)];
      if (organizationId) {
        conds.push(eq(machines.organizationId, organizationId));
      }
      const [row] = await dbExecutor
        .select()
        .from(machines)
        .where(and(...conds))
        .for('update')
        .limit(1);
      return row ?? null;
    },

    async findByCode(
      machineCode: string,
      dbExecutor?: DbExecutor,
      organizationId?: string | null,
    ) {
      const db = exec(dbExecutor);
      const conds: SQL[] = [sql`lower(${machines.machineCode}) = lower(${machineCode.trim()})`];
      if (organizationId) {
        conds.push(eq(machines.organizationId, organizationId));
      }
      const [row] = await db
        .select()
        .from(machines)
        .where(and(...conds))
        .limit(1);
      return row ?? null;
    },

    async findBySerialNumber(
      serialNumber: string,
      dbExecutor?: DbExecutor,
      organizationId?: string | null,
    ) {
      const db = exec(dbExecutor);
      const conds: SQL[] = [sql`lower(${machines.serialNumber}) = lower(${serialNumber.trim()})`];
      if (organizationId) {
        conds.push(eq(machines.organizationId, organizationId));
      }
      const [row] = await db
        .select()
        .from(machines)
        .where(and(...conds))
        .limit(1);
      return row ?? null;
    },

    async findByAssetTag(
      assetTag: string,
      dbExecutor?: DbExecutor,
      organizationId?: string | null,
    ) {
      const db = exec(dbExecutor);
      const conds: SQL[] = [sql`lower(${machines.assetTag}) = lower(${assetTag.trim()})`];
      if (organizationId) {
        conds.push(eq(machines.organizationId, organizationId));
      }
      const [row] = await db
        .select()
        .from(machines)
        .where(and(...conds))
        .limit(1);
      return row ?? null;
    },

    async createMachine(input: CreateMachineRowInput, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      try {
        const [created] = await db.insert(machines).values(input).returning();
        return created!;
      } catch (err) {
        mapMachineUniqueViolation(err);
      }
    },

    async updateMachineRow(
      id: string,
      patch: UpdateMachineRowInput,
      dbExecutor?: DbExecutor,
    ) {
      const db = exec(dbExecutor);
      try {
        const [updated] = await db
          .update(machines)
          .set(patch)
          .where(eq(machines.id, id))
          .returning();
        return updated!;
      } catch (err) {
        mapMachineUniqueViolation(err);
      }
    },

    async appendStatusHistory(
      input: AppendMachineStatusHistoryInput,
      dbExecutor?: DbExecutor,
    ) {
      const db = exec(dbExecutor);
      const [created] = await db.insert(machineStatusHistory).values(input).returning();
      return created!;
    },

    async findStatusHistoryByMachineId(machineId: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      return db
        .select()
        .from(machineStatusHistory)
        .where(eq(machineStatusHistory.machineId, machineId))
        .orderBy(desc(machineStatusHistory.changedAt), desc(machineStatusHistory.id));
    },

    async countStatusHistoryByMachineId(machineId: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(machineStatusHistory)
        .where(eq(machineStatusHistory.machineId, machineId));
      return row?.count ?? 0;
    },

    async countActiveBlockingHolds(machineId: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(machineMaintenanceOrders)
        .where(
          and(
            eq(machineMaintenanceOrders.machineId, machineId),
            eq(machineMaintenanceOrders.blockingHoldActive, true),
          ),
        );
      return row?.count ?? 0;
    },

    async countOpenMaintenanceOrders(machineId: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(machineMaintenanceOrders)
        .where(
          and(
            eq(machineMaintenanceOrders.machineId, machineId),
            sql`${machineMaintenanceOrders.status} NOT IN ('CLOSED', 'CANCELLED')`,
          ),
        );
      return row?.count ?? 0;
    },

    async countOpenDowntimeLogs(machineId: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(machineDowntimeLogs)
        .where(
          and(
            eq(machineDowntimeLogs.machineId, machineId),
            eq(machineDowntimeLogs.status, 'OPEN'),
          ),
        );
      return row?.count ?? 0;
    },

    async countActiveWorkOrderOperations(machineId: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(workOrderOperations)
        .innerJoin(
          productionWorkOrders,
          eq(productionWorkOrders.id, workOrderOperations.workOrderId),
        )
        .where(
          and(
            eq(workOrderOperations.assignedMachineId, machineId),
            sql`${productionWorkOrders.status} NOT IN ('COMPLETED', 'CANCELLED')`,
            sql`${workOrderOperations.status} NOT IN ('QC_RELEASED', 'CANCELLED')`,
          ),
        );
      return row?.count ?? 0;
    },

    async getMachineAvailabilitySummary(
      machine: MachineRowRecord,
      dbExecutor?: DbExecutor,
    ): Promise<MachineAvailabilitySummary> {
      const db = exec(dbExecutor);
      const [holdRows, activeOpRows] = await Promise.all([
        db
          .select({ ticketNumber: machineMaintenanceOrders.ticketNumber })
          .from(machineMaintenanceOrders)
          .where(
            and(
              eq(machineMaintenanceOrders.machineId, machine.id),
              eq(machineMaintenanceOrders.blockingHoldActive, true),
            ),
          )
          .orderBy(asc(machineMaintenanceOrders.createdAt)),
        db
          .select({
            operationId: workOrderOperations.id,
            workOrderId: productionWorkOrders.id,
            workOrderNumber: productionWorkOrders.workOrderNumber,
            operationSequence: workOrderOperations.operationSequence,
            operationCode: workOrderOperations.operationCode,
            operationName: workOrderOperations.operationName,
            operationStatus: workOrderOperations.status,
            plannedQty: productionWorkOrders.plannedQty,
          })
          .from(workOrderOperations)
          .innerJoin(
            productionWorkOrders,
            eq(productionWorkOrders.id, workOrderOperations.workOrderId),
          )
          .where(
            and(
              eq(workOrderOperations.assignedMachineId, machine.id),
              inArray(workOrderOperations.status, ['IN_PROGRESS', 'PAUSED', 'READY']),
              inArray(productionWorkOrders.status, ['RELEASED', 'IN_PROGRESS', 'ON_HOLD']),
            ),
          )
          .orderBy(
            sql`CASE WHEN ${workOrderOperations.status} = 'IN_PROGRESS' THEN 0 ELSE 1 END`,
            asc(workOrderOperations.operationSequence),
          )
          .limit(1),
      ]);

      const blockingTicketNumbers = holdRows.map((h) => h.ticketNumber);
      const activeOp = activeOpRows[0] ?? null;

      let availabilityStatus: MachineAvailabilitySummary['availabilityStatus'] = 'AVAILABLE';
      let blockingReason: string | null = null;

      if (machine.status === 'RETIRED') {
        availabilityStatus = 'RETIRED';
        blockingReason = machine.deactivationReason || 'Machine is permanently retired.';
      } else if (!machine.isActive) {
        availabilityStatus = 'INACTIVE';
        blockingReason = machine.deactivationReason || 'Machine is deactivated.';
      } else if (machine.status === 'BREAKDOWN') {
        availabilityStatus = 'BREAKDOWN';
        blockingReason =
          blockingTicketNumbers.length > 0
            ? `Active breakdown hold(s): ${blockingTicketNumbers.join(', ')}`
            : machine.statusReason || 'Machine is in BREAKDOWN state.';
      } else if (machine.status === 'MAINTENANCE' || blockingTicketNumbers.length > 0) {
        availabilityStatus = 'MAINTENANCE';
        blockingReason =
          blockingTicketNumbers.length > 0
            ? `Active maintenance hold(s): ${blockingTicketNumbers.join(', ')}`
            : machine.statusReason || 'Machine is under MAINTENANCE.';
      } else if (
        machine.status === 'RUNNING' ||
        (activeOp && activeOp.operationStatus === 'IN_PROGRESS')
      ) {
        availabilityStatus = 'RUNNING';
        blockingReason = activeOp
          ? `Executing ${activeOp.workOrderNumber} Op #${activeOp.operationSequence} (${activeOp.operationCode})`
          : machine.statusReason || 'Machine is currently RUNNING.';
      }

      const isAvailableForAssignment =
        availabilityStatus === 'AVAILABLE' &&
        blockingTicketNumbers.length === 0 &&
        (!activeOp || activeOp.operationStatus !== 'IN_PROGRESS');

      return {
        availabilityStatus,
        isAvailableForAssignment,
        blockingReason,
        blockingHoldCount: blockingTicketNumbers.length,
        blockingTicketNumbers,
        activeOperation: activeOp
          ? {
              ...activeOp,
              operationStatus: activeOp.operationStatus,
              plannedQty: String(activeOp.plannedQty),
            }
          : null,
      };
    },
  };
}

export const machineRepository = createMachineRepository();
