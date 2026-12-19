import { and, asc, desc, eq, ilike, ne, or, sql, type SQL } from 'drizzle-orm';
import { getDb, schema, type DbExecutor } from '../../database/index.js';
import type {
  MaintenanceChecklistExecutionItem,
  MaintenanceChecklistTemplateItem,
} from '../../database/schema/maintenance.schema.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { deriveObjectAdvisoryLockKeys } from '../documents/document.repository.js';
import { escapeIlikePattern } from '../rfqs/rfq.repository.js';
import type {
  EligibleEmployeeRecord,
  MaintenanceDocumentKind,
  MaintenanceDocumentRecord,
  MaintenanceOrderDetailRecord,
  MaintenanceOrderEventRecord,
  MaintenanceOrderRowRecord,
  MaintenanceOrderStatus,
  MaintenanceOrderSummaryRecord,
  MaintenancePlanDetailRecord,
  MaintenancePlanRecord,
  MaintenancePlanSummaryRecord,
  MaintenancePostponementRecord,
  MaintenanceSeverity,
  MaintenanceType,
  PmAnchorMode,
  PmRecurrenceUnit,
} from './maintenance.types.js';
import type { MachineOperationalStatus } from './machines.types.js';

const {
  documents,
  employeeProfiles,
  machineMaintenanceDocuments,
  machineMaintenanceOrderEvents,
  machineMaintenanceOrders,
  machineMaintenancePlans,
  machinePmPostponements,
  machines,
  organizations,
  permissions,
  rolePermissions,
  roles,
  userRoles,
  users,
} = schema;

function mapUniqueViolation(err: unknown): never {
  const candidate = err as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  const pgCode = candidate?.code ?? candidate?.cause?.code;
  const constraint = candidate?.constraint ?? candidate?.cause?.constraint ?? '';

  if (pgCode === '23505') {
    if (constraint.includes('machine_maint_plans_machine_code_lower_uq')) {
      throw ApiError.conflict('Maintenance plan code already exists for this machine');
    }
    if (constraint.includes('machine_maint_orders_active_occurrence_uq')) {
      throw ApiError.conflict('PM schedule occurrence already exists for this plan and date');
    }
    if (constraint.includes('machine_maint_orders_ticket_number_uq')) {
      throw ApiError.conflict('Duplicate maintenance ticket number');
    }
    throw ApiError.conflict('Maintenance record violates a unique constraint');
  }
  throw err;
}

export interface CreateMaintenancePlanRowInput {
  machineId: string;
  planCode: string;
  planName: string;
  maintenanceCategory: string;
  description: string | null;
  recurrenceUnit: PmRecurrenceUnit;
  intervalValue: number;
  recurrenceAnchorMode: PmAnchorMode;
  anchorDate: string;
  nextNominalDate: string;
  nextDueDate: string;
  leadTimeDays: number;
  checklistTemplateJson: MaintenanceChecklistTemplateItem[];
  requiresVerification: boolean;
  maxPostponementsPerCycle: number | null;
  maxPostponementExtensionDays: number | null;
  createdBy: string;
  updatedBy: string;
}

export interface CreateMaintenanceOrderRowInput {
  ticketNumber: string;
  machineId: string;
  planId: string | null;
  maintenanceType: MaintenanceType;
  severity: MaintenanceSeverity;
  status: MaintenanceOrderStatus;
  occurrenceKey: string | null;
  nominalScheduledDate: string | null;
  dueDate: string | null;
  title: string;
  problemDescription: string | null;
  requiresVerification: boolean;
  blockingHoldActive: boolean;
  reportedByUserId: string;
  reportedAt: Date;
  assignedEmployeeId: string | null;
  assignedByUserId: string | null;
  assignedAt: Date | null;
  checklistExecutionJson: MaintenanceChecklistExecutionItem[];
}

export interface AppendMaintenanceEventInput {
  maintenanceOrderId: string;
  eventType: string;
  fromStatus: MaintenanceOrderStatus | null;
  toStatus: MaintenanceOrderStatus;
  machineStatusFrom?: MachineOperationalStatus | null;
  machineStatusTo?: MachineOperationalStatus | null;
  summary: string | null;
  actorUserId: string | null;
  occurredAt: Date;
}

export interface MaintenanceRepositoryContract {
  getOrganizationTimezone(dbExecutor?: DbExecutor): Promise<string | null>;
  findUserPermissionsByUserId(userId: string, dbExecutor?: DbExecutor): Promise<string[]>;
  findEmployeeProfileById(
    employeeId: string,
    dbExecutor?: DbExecutor,
  ): Promise<EligibleEmployeeRecord | null>;
  findEmployeeProfileByUserId(
    userId: string,
    dbExecutor?: DbExecutor,
  ): Promise<EligibleEmployeeRecord | null>;
  findActiveUserIdsByPermission(
    permissionKey: string,
    dbExecutor?: DbExecutor,
  ): Promise<string[]>;

  countActiveBlockingHoldsByMachineId(
    machineId: string,
    dbExecutor?: DbExecutor,
  ): Promise<number>;
  countOpenOrdersByMachineId(machineId: string, dbExecutor?: DbExecutor): Promise<number>;
  lockOrdersByMachineIdForUpdate(
    machineId: string,
    dbExecutor: DbExecutor,
  ): Promise<MaintenanceOrderRowRecord[]>;

  createPlan(
    input: CreateMaintenancePlanRowInput,
    dbExecutor?: DbExecutor,
  ): Promise<MaintenancePlanRecord>;
  findPlanById(id: string, dbExecutor?: DbExecutor): Promise<MaintenancePlanDetailRecord | null>;
  lockPlanByIdForUpdate(
    id: string,
    dbExecutor: DbExecutor,
  ): Promise<MaintenancePlanRecord | null>;
  listPlans(
    filters: { page: number; limit: number; machineId?: string; isActive?: boolean; search?: string },
    dbExecutor?: DbExecutor,
  ): Promise<{ items: MaintenancePlanSummaryRecord[]; meta: PaginationMeta }>;
  listActivePlansForScheduleGeneration(
    planId: string | undefined,
    dbExecutor: DbExecutor,
  ): Promise<MaintenancePlanRecord[]>;
  updatePlanRow(
    id: string,
    patch: Partial<MaintenancePlanRecord> & { updatedAt: Date },
    dbExecutor?: DbExecutor,
  ): Promise<MaintenancePlanRecord>;

  countPostponementsForCycle(
    planId: string,
    nominalScheduledDate: string,
    dbExecutor?: DbExecutor,
  ): Promise<number>;
  insertPostponement(
    input: Omit<MaintenancePostponementRecord, 'id' | 'createdAt'>,
    dbExecutor?: DbExecutor,
  ): Promise<MaintenancePostponementRecord>;

  createOrder(
    input: CreateMaintenanceOrderRowInput,
    dbExecutor?: DbExecutor,
  ): Promise<MaintenanceOrderRowRecord>;
  findOrderById(id: string, dbExecutor?: DbExecutor): Promise<MaintenanceOrderDetailRecord | null>;
  lockOrderByIdForUpdate(
    id: string,
    dbExecutor: DbExecutor,
  ): Promise<MaintenanceOrderRowRecord | null>;
  findActiveOrderByPlanAndNominalDate(
    planId: string,
    nominalScheduledDate: string,
    dbExecutor?: DbExecutor,
  ): Promise<MaintenanceOrderRowRecord | null>;
  findCancelledOrderByPlanAndNominalDate(
    planId: string,
    nominalScheduledDate: string,
    dbExecutor?: DbExecutor,
  ): Promise<MaintenanceOrderRowRecord | null>;
  findOpenOrderByPlanId(
    planId: string,
    dbExecutor?: DbExecutor,
  ): Promise<MaintenanceOrderRowRecord | null>;
  listOrders(
    filters: {
      page: number;
      limit: number;
      machineId?: string;
      planId?: string;
      maintenanceType?: MaintenanceType;
      severity?: MaintenanceSeverity;
      status?: MaintenanceOrderStatus;
      blockingHoldActive?: boolean;
      assignedEmployeeId?: string;
      dueDate?: string;
      search?: string;
    },
    dbExecutor?: DbExecutor,
  ): Promise<{ items: MaintenanceOrderSummaryRecord[]; meta: PaginationMeta }>;
  updateOrderRow(
    id: string,
    patch: Partial<MaintenanceOrderRowRecord> & { updatedAt: Date },
    dbExecutor?: DbExecutor,
  ): Promise<MaintenanceOrderRowRecord>;

  appendOrderEvent(
    input: AppendMaintenanceEventInput,
    dbExecutor?: DbExecutor,
  ): Promise<MaintenanceOrderEventRecord>;
  listOrderEvents(
    maintenanceOrderId: string,
    dbExecutor?: DbExecutor,
  ): Promise<MaintenanceOrderEventRecord[]>;

  tryAcquireObjectAdvisoryLock(storageKey: string, tx: DbExecutor): Promise<boolean>;
  tryAcquireObjectSharedAdvisoryLock(storageKey: string, tx: DbExecutor): Promise<boolean>;
  createAndAttachDocument(
    input: {
      maintenanceOrderId: string;
      documentKind: MaintenanceDocumentKind;
      remarks: string | null;
      uploadedByUserId: string;
      uploadedAt: Date;
      originalFilename: string;
      storageProvider: string;
      storageKey: string;
      mimeType: string;
      fileSizeBytes: number;
      sha256Checksum: string;
    },
    tx: DbExecutor,
  ): Promise<MaintenanceDocumentRecord>;
  listDocumentsByOrderId(
    maintenanceOrderId: string,
    dbExecutor?: DbExecutor,
  ): Promise<MaintenanceDocumentRecord[]>;
  findDocumentWithStorage(
    maintenanceOrderId: string,
    documentId: string,
    dbExecutor?: DbExecutor,
  ): Promise<
    (MaintenanceDocumentRecord & { storageProvider: string; storageKey: string; deletedAt: Date | null }) | null
  >;
}

export function createMaintenanceRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): MaintenanceRepositoryContract {
  const exec = (dbExecutor?: DbExecutor) => dbExecutor ?? getExecutor();

  return {
    async getOrganizationTimezone(dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const rows = await db
        .select({ timezone: organizations.timezone })
        .from(organizations)
        .where(eq(organizations.isActive, true))
        .limit(10);
      if (rows.length === 0) {
        return null;
      }
      const distinctTimezones = new Set(
        rows.map((r) => (typeof r.timezone === 'string' ? r.timezone.trim() : '')).filter(Boolean),
      );
      if (distinctTimezones.size === 0) {
        return null;
      }
      if (distinctTimezones.size > 1) {
        throw ApiError.conflict(
          'Multiple active organizations have conflicting timezones; automated PM schedule evaluation aborted',
        );
      }
      return [...distinctTimezones][0]!;
    },

    async findUserPermissionsByUserId(userId: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const rows = await db
        .selectDistinct({ key: permissions.key })
        .from(users)
        .innerJoin(userRoles, eq(userRoles.userId, users.id))
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
        .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
        .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
        .where(
          and(
            eq(users.id, userId),
            eq(users.status, 'ACTIVE'),
            eq(roles.isActive, true),
            eq(permissions.isActive, true),
          ),
        );
      return rows.map((r) => r.key);
    },

    async findEmployeeProfileById(employeeId: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select({
          id: employeeProfiles.id,
          userId: employeeProfiles.userId,
          employeeCode: employeeProfiles.employeeCode,
          firstName: employeeProfiles.firstName,
          lastName: employeeProfiles.lastName,
          designation: employeeProfiles.designation,
          department: employeeProfiles.department,
          employmentStatus: employeeProfiles.employmentStatus,
          isActive: employeeProfiles.isActive,
        })
        .from(employeeProfiles)
        .where(eq(employeeProfiles.id, employeeId))
        .limit(1);
      return row ?? null;
    },

    async findEmployeeProfileByUserId(userId: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select({
          id: employeeProfiles.id,
          userId: employeeProfiles.userId,
          employeeCode: employeeProfiles.employeeCode,
          firstName: employeeProfiles.firstName,
          lastName: employeeProfiles.lastName,
          designation: employeeProfiles.designation,
          department: employeeProfiles.department,
          employmentStatus: employeeProfiles.employmentStatus,
          isActive: employeeProfiles.isActive,
        })
        .from(employeeProfiles)
        .where(eq(employeeProfiles.userId, userId))
        .limit(1);
      return row ?? null;
    },

    async findActiveUserIdsByPermission(permissionKey: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const rows = await db
        .selectDistinct({ userId: users.id })
        .from(users)
        .innerJoin(userRoles, eq(userRoles.userId, users.id))
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
        .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
        .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
        .where(
          and(
            eq(users.status, 'ACTIVE'),
            eq(roles.isActive, true),
            eq(permissions.isActive, true),
            eq(permissions.key, permissionKey),
          ),
        );
      return rows.map((r) => r.userId);
    },

    async countActiveBlockingHoldsByMachineId(machineId: string, dbExecutor?: DbExecutor) {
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

    async countOpenOrdersByMachineId(machineId: string, dbExecutor?: DbExecutor) {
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

    async lockOrdersByMachineIdForUpdate(machineId: string, dbExecutor: DbExecutor) {
      return dbExecutor
        .select()
        .from(machineMaintenanceOrders)
        .where(eq(machineMaintenanceOrders.machineId, machineId))
        .orderBy(asc(machineMaintenanceOrders.id))
        .for('update');
    },

    async createPlan(input: CreateMaintenancePlanRowInput, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      try {
        const [created] = await db.insert(machineMaintenancePlans).values(input).returning();
        return created!;
      } catch (err) {
        mapUniqueViolation(err);
      }
    },

    async findPlanById(id: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select({
          plan: machineMaintenancePlans,
          machine: {
            id: machines.id,
            machineCode: machines.machineCode,
            machineName: machines.machineName,
            status: machines.status,
            isActive: machines.isActive,
          },
        })
        .from(machineMaintenancePlans)
        .innerJoin(machines, eq(machineMaintenancePlans.machineId, machines.id))
        .where(eq(machineMaintenancePlans.id, id))
        .limit(1);

      if (!row) {
        return null;
      }

      const postponements = await db
        .select()
        .from(machinePmPostponements)
        .where(eq(machinePmPostponements.planId, id))
        .orderBy(desc(machinePmPostponements.createdAt), desc(machinePmPostponements.id));

      return {
        ...row.plan,
        machine: row.machine,
        postponements,
      };
    },

    async lockPlanByIdForUpdate(id: string, dbExecutor: DbExecutor) {
      const [row] = await dbExecutor
        .select()
        .from(machineMaintenancePlans)
        .where(eq(machineMaintenancePlans.id, id))
        .for('update')
        .limit(1);
      return row ?? null;
    },

    async listPlans(filters, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const conditions: SQL[] = [];
      if (filters.machineId) conditions.push(eq(machineMaintenancePlans.machineId, filters.machineId));
      if (typeof filters.isActive === 'boolean') {
        conditions.push(eq(machineMaintenancePlans.isActive, filters.isActive));
      }
      if (filters.search) {
        const pattern = `%${escapeIlikePattern(filters.search)}%`;
        conditions.push(
          or(
            ilike(machineMaintenancePlans.planCode, pattern),
            ilike(machineMaintenancePlans.planName, pattern),
            ilike(machines.machineCode, pattern),
            ilike(machines.machineName, pattern),
          )!,
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const [countRes, rows] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(machineMaintenancePlans)
          .innerJoin(machines, eq(machineMaintenancePlans.machineId, machines.id))
          .where(whereClause),
        db
          .select({
            plan: machineMaintenancePlans,
            machine: {
              id: machines.id,
              machineCode: machines.machineCode,
              machineName: machines.machineName,
              status: machines.status,
              isActive: machines.isActive,
            },
          })
          .from(machineMaintenancePlans)
          .innerJoin(machines, eq(machineMaintenancePlans.machineId, machines.id))
          .where(whereClause)
          .orderBy(asc(machineMaintenancePlans.nextDueDate), asc(machineMaintenancePlans.planCode))
          .limit(filters.limit)
          .offset(offset),
      ]);

      const total = countRes[0]?.count ?? 0;
      return {
        items: rows.map((r) => ({ ...r.plan, machine: r.machine })),
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async listActivePlansForScheduleGeneration(planId: string | undefined, dbExecutor: DbExecutor) {
      const conditions: SQL[] = [eq(machineMaintenancePlans.isActive, true)];
      if (planId) {
        conditions.push(eq(machineMaintenancePlans.id, planId));
      }
      return dbExecutor
        .select()
        .from(machineMaintenancePlans)
        .where(and(...conditions))
        .orderBy(asc(machineMaintenancePlans.machineId), asc(machineMaintenancePlans.id));
    },

    async updatePlanRow(id: string, patch, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [updated] = await db
        .update(machineMaintenancePlans)
        .set(patch)
        .where(eq(machineMaintenancePlans.id, id))
        .returning();
      return updated!;
    },

    async countPostponementsForCycle(
      planId: string,
      nominalScheduledDate: string,
      dbExecutor?: DbExecutor,
    ) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(machinePmPostponements)
        .where(
          and(
            eq(machinePmPostponements.planId, planId),
            eq(machinePmPostponements.nominalScheduledDate, nominalScheduledDate),
          ),
        );
      return row?.count ?? 0;
    },

    async insertPostponement(input, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [created] = await db.insert(machinePmPostponements).values(input).returning();
      return created!;
    },

    async createOrder(input: CreateMaintenanceOrderRowInput, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      try {
        const [created] = await db.insert(machineMaintenanceOrders).values(input).returning();
        return created!;
      } catch (err) {
        mapUniqueViolation(err);
      }
    },

    async findOrderById(id: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select({
          order: machineMaintenanceOrders,
          machine: {
            id: machines.id,
            machineCode: machines.machineCode,
            machineName: machines.machineName,
            status: machines.status,
            isActive: machines.isActive,
          },
          plan: {
            id: machineMaintenancePlans.id,
            planCode: machineMaintenancePlans.planCode,
            planName: machineMaintenancePlans.planName,
          },
          assignedEmployee: {
            id: employeeProfiles.id,
            employeeCode: employeeProfiles.employeeCode,
            firstName: employeeProfiles.firstName,
            lastName: employeeProfiles.lastName,
            designation: employeeProfiles.designation,
          },
        })
        .from(machineMaintenanceOrders)
        .innerJoin(machines, eq(machineMaintenanceOrders.machineId, machines.id))
        .leftJoin(machineMaintenancePlans, eq(machineMaintenanceOrders.planId, machineMaintenancePlans.id))
        .leftJoin(employeeProfiles, eq(machineMaintenanceOrders.assignedEmployeeId, employeeProfiles.id))
        .where(eq(machineMaintenanceOrders.id, id))
        .limit(1);

      if (!row) {
        return null;
      }

      const [docs, events] = await Promise.all([
        this.listDocumentsByOrderId(id, dbExecutor),
        this.listOrderEvents(id, dbExecutor),
      ]);

      return {
        ...row.order,
        machine: row.machine,
        plan: row.plan?.id ? row.plan : null,
        assignedEmployee: row.assignedEmployee?.id ? row.assignedEmployee : null,
        documents: docs,
        events,
      };
    },

    async lockOrderByIdForUpdate(id: string, dbExecutor: DbExecutor) {
      const [row] = await dbExecutor
        .select()
        .from(machineMaintenanceOrders)
        .where(eq(machineMaintenanceOrders.id, id))
        .for('update')
        .limit(1);
      return row ?? null;
    },

    async findActiveOrderByPlanAndNominalDate(
      planId: string,
      nominalScheduledDate: string,
      dbExecutor?: DbExecutor,
    ) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select()
        .from(machineMaintenanceOrders)
        .where(
          and(
            eq(machineMaintenanceOrders.planId, planId),
            eq(machineMaintenanceOrders.nominalScheduledDate, nominalScheduledDate),
            ne(machineMaintenanceOrders.status, 'CANCELLED'),
          ),
        )
        .limit(1);
      return row ?? null;
    },

    async findCancelledOrderByPlanAndNominalDate(
      planId: string,
      nominalScheduledDate: string,
      dbExecutor?: DbExecutor,
    ) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select()
        .from(machineMaintenanceOrders)
        .where(
          and(
            eq(machineMaintenanceOrders.planId, planId),
            eq(machineMaintenanceOrders.nominalScheduledDate, nominalScheduledDate),
            eq(machineMaintenanceOrders.status, 'CANCELLED'),
          ),
        )
        .orderBy(desc(machineMaintenanceOrders.createdAt))
        .limit(1);
      return row ?? null;
    },

    async findOpenOrderByPlanId(planId: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select()
        .from(machineMaintenanceOrders)
        .where(
          and(
            eq(machineMaintenanceOrders.planId, planId),
            sql`${machineMaintenanceOrders.status} NOT IN ('RELEASED', 'CLOSED', 'CANCELLED')`,
          ),
        )
        .orderBy(desc(machineMaintenanceOrders.createdAt))
        .limit(1);
      return row ?? null;
    },

    async listOrders(filters, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const conditions: SQL[] = [];
      if (filters.machineId) conditions.push(eq(machineMaintenanceOrders.machineId, filters.machineId));
      if (filters.planId) conditions.push(eq(machineMaintenanceOrders.planId, filters.planId));
      if (filters.maintenanceType) {
        conditions.push(eq(machineMaintenanceOrders.maintenanceType, filters.maintenanceType));
      }
      if (filters.severity) conditions.push(eq(machineMaintenanceOrders.severity, filters.severity));
      if (filters.status) conditions.push(eq(machineMaintenanceOrders.status, filters.status));
      if (typeof filters.blockingHoldActive === 'boolean') {
        conditions.push(eq(machineMaintenanceOrders.blockingHoldActive, filters.blockingHoldActive));
      }
      if (filters.assignedEmployeeId) {
        conditions.push(eq(machineMaintenanceOrders.assignedEmployeeId, filters.assignedEmployeeId));
      }
      if (filters.dueDate) {
        conditions.push(
          or(
            eq(machineMaintenanceOrders.dueDate, filters.dueDate),
            eq(machineMaintenanceOrders.nominalScheduledDate, filters.dueDate),
          )!,
        );
      }
      if (filters.search) {
        const pattern = `%${escapeIlikePattern(filters.search)}%`;
        conditions.push(
          or(
            ilike(machineMaintenanceOrders.ticketNumber, pattern),
            ilike(machineMaintenanceOrders.title, pattern),
            ilike(machines.machineCode, pattern),
            ilike(machines.machineName, pattern),
          )!,
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const [countRes, rows] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(machineMaintenanceOrders)
          .innerJoin(machines, eq(machineMaintenanceOrders.machineId, machines.id))
          .where(whereClause),
        db
          .select({
            order: machineMaintenanceOrders,
            machine: {
              id: machines.id,
              machineCode: machines.machineCode,
              machineName: machines.machineName,
              status: machines.status,
              isActive: machines.isActive,
            },
            assignedEmployee: {
              id: employeeProfiles.id,
              employeeCode: employeeProfiles.employeeCode,
              firstName: employeeProfiles.firstName,
              lastName: employeeProfiles.lastName,
              designation: employeeProfiles.designation,
            },
          })
          .from(machineMaintenanceOrders)
          .innerJoin(machines, eq(machineMaintenanceOrders.machineId, machines.id))
          .leftJoin(employeeProfiles, eq(machineMaintenanceOrders.assignedEmployeeId, employeeProfiles.id))
          .where(whereClause)
          .orderBy(desc(machineMaintenanceOrders.reportedAt), asc(machineMaintenanceOrders.id))
          .limit(filters.limit)
          .offset(offset),
      ]);

      const total = countRes[0]?.count ?? 0;
      return {
        items: rows.map((r) => ({
          ...r.order,
          machine: r.machine,
          assignedEmployee: r.assignedEmployee?.id ? r.assignedEmployee : null,
        })),
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async updateOrderRow(id: string, patch, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [updated] = await db
        .update(machineMaintenanceOrders)
        .set(patch)
        .where(eq(machineMaintenanceOrders.id, id))
        .returning();
      return updated!;
    },

    async appendOrderEvent(input: AppendMaintenanceEventInput, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const [created] = await db.insert(machineMaintenanceOrderEvents).values(input).returning();
      return created!;
    },

    async listOrderEvents(maintenanceOrderId: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      return db
        .select()
        .from(machineMaintenanceOrderEvents)
        .where(eq(machineMaintenanceOrderEvents.maintenanceOrderId, maintenanceOrderId))
        .orderBy(asc(machineMaintenanceOrderEvents.occurredAt), asc(machineMaintenanceOrderEvents.id));
    },

    async tryAcquireObjectAdvisoryLock(storageKey: string, tx: DbExecutor) {
      const [k1, k2] = deriveObjectAdvisoryLockKeys(storageKey);
      const result = await tx.execute(
        sql`SELECT pg_try_advisory_xact_lock(${k1}, ${k2}) AS acquired`,
      );
      const row = result.rows?.[0] as { acquired?: boolean } | undefined;
      return row?.acquired === true;
    },

    async tryAcquireObjectSharedAdvisoryLock(storageKey: string, tx: DbExecutor) {
      const [k1, k2] = deriveObjectAdvisoryLockKeys(storageKey);
      const result = await tx.execute(
        sql`SELECT pg_try_advisory_xact_lock_shared(${k1}, ${k2}) AS acquired`,
      );
      const row = result.rows?.[0] as { acquired?: boolean } | undefined;
      return row?.acquired === true;
    },

    async createAndAttachDocument(input, tx: DbExecutor) {
      const [docRow] = await tx
        .insert(documents)
        .values({
          originalFilename: input.originalFilename,
          storageProvider: input.storageProvider,
          storageKey: input.storageKey,
          mimeType: input.mimeType,
          fileSizeBytes: input.fileSizeBytes,
          sha256Checksum: input.sha256Checksum,
          uploadedBy: input.uploadedByUserId,
          uploadedAt: input.uploadedAt,
          isActive: true,
        })
        .returning();

      const [linkRow] = await tx
        .insert(machineMaintenanceDocuments)
        .values({
          maintenanceOrderId: input.maintenanceOrderId,
          documentId: docRow!.id,
          documentKind: input.documentKind,
          remarks: input.remarks,
          uploadedByUserId: input.uploadedByUserId,
          uploadedAt: input.uploadedAt,
        })
        .returning();

      return {
        id: linkRow!.id,
        maintenanceOrderId: linkRow!.maintenanceOrderId,
        documentId: linkRow!.documentId,
        documentKind: linkRow!.documentKind,
        remarks: linkRow!.remarks,
        uploadedByUserId: linkRow!.uploadedByUserId,
        uploadedAt: linkRow!.uploadedAt,
        fileName: docRow!.originalFilename,
        mimeType: docRow!.mimeType,
        fileSizeBytes: docRow!.fileSizeBytes,
        sha256Checksum: docRow!.sha256Checksum,
        isActive: docRow!.isActive,
      };
    },

    async listDocumentsByOrderId(maintenanceOrderId: string, dbExecutor?: DbExecutor) {
      const db = exec(dbExecutor);
      const rows = await db
        .select({
          id: machineMaintenanceDocuments.id,
          maintenanceOrderId: machineMaintenanceDocuments.maintenanceOrderId,
          documentId: machineMaintenanceDocuments.documentId,
          documentKind: machineMaintenanceDocuments.documentKind,
          remarks: machineMaintenanceDocuments.remarks,
          uploadedByUserId: machineMaintenanceDocuments.uploadedByUserId,
          uploadedAt: machineMaintenanceDocuments.uploadedAt,
          fileName: documents.originalFilename,
          mimeType: documents.mimeType,
          fileSizeBytes: documents.fileSizeBytes,
          sha256Checksum: documents.sha256Checksum,
          isActive: documents.isActive,
        })
        .from(machineMaintenanceDocuments)
        .innerJoin(documents, eq(machineMaintenanceDocuments.documentId, documents.id))
        .where(
          and(
            eq(machineMaintenanceDocuments.maintenanceOrderId, maintenanceOrderId),
            eq(documents.isActive, true),
          ),
        )
        .orderBy(desc(machineMaintenanceDocuments.uploadedAt));
      return rows;
    },

    async findDocumentWithStorage(
      maintenanceOrderId: string,
      documentId: string,
      dbExecutor?: DbExecutor,
    ) {
      const db = exec(dbExecutor);
      const [row] = await db
        .select({
          id: machineMaintenanceDocuments.id,
          maintenanceOrderId: machineMaintenanceDocuments.maintenanceOrderId,
          documentId: machineMaintenanceDocuments.documentId,
          documentKind: machineMaintenanceDocuments.documentKind,
          remarks: machineMaintenanceDocuments.remarks,
          uploadedByUserId: machineMaintenanceDocuments.uploadedByUserId,
          uploadedAt: machineMaintenanceDocuments.uploadedAt,
          fileName: documents.originalFilename,
          mimeType: documents.mimeType,
          fileSizeBytes: documents.fileSizeBytes,
          sha256Checksum: documents.sha256Checksum,
          isActive: documents.isActive,
          storageProvider: documents.storageProvider,
          storageKey: documents.storageKey,
          deletedAt: documents.deletedAt,
        })
        .from(machineMaintenanceDocuments)
        .innerJoin(documents, eq(machineMaintenanceDocuments.documentId, documents.id))
        .where(
          and(
            eq(machineMaintenanceDocuments.maintenanceOrderId, maintenanceOrderId),
            eq(machineMaintenanceDocuments.documentId, documentId),
          ),
        )
        .limit(1);
      return row ?? null;
    },
  };
}

export const maintenanceRepository = createMaintenanceRepository();
