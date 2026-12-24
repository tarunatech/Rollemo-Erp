import { and, asc, desc, eq, gte, ilike, inArray, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { getDb, schema, type DbExecutor } from '../../database/index.js';
import type {
  CocSummarySnapshot,
  QualityCharacteristicSnapshot,
} from '../../database/schema/quality.schema.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { escapeIlikePattern } from '../rfqs/rfq.repository.js';
import { getOrganizationTodayIsoDate } from './qualityToleranceEngine.js';
import type {
  PhasePlanSnapshot,
  QcAutoEvaluationResult,
  QcCalibrationImpactStatus,
  QcCalibrationResult,
  QcCapaStatus,
  QcCapaType,
  QcCertificateStatus,
  QcCharacteristicCriticality,
  QcCharacteristicDataType,
  QcCheckpointType,
  QcDispositionDecision,
  QcEquipmentCategory,
  QcEquipmentStatus,
  QcFishboneCategory,
  QcHandoverStatus,
  QcInspectionStatus,
  QcInspectionType,
  QcNcrSeverity,
  QcNcrStatus,
  QcPhaseStatus,
  QcRejectionDisposition,
  QcRejectionSource,
  QcReworkStatus,
  QcStageStatus,
  QcWorkOrderStatus,
  QualityOwnershipMode,
  VendorQualityScorecardRow,
} from './quality.types.js';

const {
  employeeProfiles,
  employeeShiftAssignments,
  machineMaintenanceOrders,
  machines,
  organizations,
  parts,
  permissions,
  qcFinishedGoodsEligibility,
  qcHeldQtyResolutions,
  qcPhaseHandovers,
  qcProductionPhases,
  qcProductionStageLogs,
  qcProductionWorkOrders,
  qualityCalibrationImpactReviews,
  qualityCalibrationRecords,
  qualityCapas,
  qualityCertificates,
  qualityGates,
  qualityInspectionDispositions,
  qualityInspectionMeasurements,
  qualityInspectionPlanCharacteristics,
  qualityInspectionPlans,
  qualityInspections,
  qualityMeasuringEquipment,
  qualityNcrFiveWhySteps,
  qualityNcrs,
  qualityRejections,
  qualityReworkOrders,
  rolePermissions,
  roles,
  salesOrderHeaders,
  shiftDefinitions,
  userRoles,
  users,
  vendors,
} = schema;

function mapPgQualityError(err: unknown): never {
  const candidate = err as {
    code?: string;
    constraint?: string;
    message?: string;
    cause?: { code?: string; constraint?: string; message?: string };
  };
  const pgCode = candidate?.code ?? candidate?.cause?.code;
  const constraint = candidate?.constraint ?? candidate?.cause?.constraint ?? '';
  const message = candidate?.message ?? candidate?.cause?.message ?? '';

  if (pgCode === '23505') {
    if (constraint.includes('quality_plans_org_code')) {
      throw ApiError.conflict('Inspection plan code or active revision already exists');
    }
    if (constraint.includes('quality_gates_org_code')) {
      throw ApiError.conflict('Quality gate code or active revision already exists');
    }
    if (constraint.includes('quality_equipment_org_code_uq')) {
      throw ApiError.conflict('Measuring equipment code already exists');
    }
    if (constraint.includes('qc_handovers_phase_uq')) {
      throw ApiError.conflict('A QC handover already exists for this production phase');
    }
    if (constraint.includes('quality_dispositions_inspection_uq')) {
      throw ApiError.conflict('This inspection has already been dispositioned');
    }
    if (constraint.includes('quality_inspections_rework_order_uq')) {
      throw ApiError.conflict('A reinspection has already been linked to this rework order');
    }
    if (constraint.includes('quality_certs_inspection_active_uq')) {
      throw ApiError.conflict('An active Certificate of Conformance is already issued for this inspection');
    }
    throw ApiError.conflict('Quality record violates a unique constraint');
  }

  if (pgCode === '23514') {
    if (constraint.includes('no_self_approval') || message.includes('cannot self-approve')) {
      throw ApiError.forbidden('Inspector cannot self-approve their own quality inspection');
    }
    throw ApiError.conflict(message || 'Quality record violates a database integrity rule');
  }

  if (pgCode === '23503') {
    throw ApiError.badRequest('Referenced master, machine, vendor, or employee record was not found');
  }

  throw err;
}

function paginateMeta(page: number, limit: number, total: number): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export interface OrganizationScope {
  id: string;
  name: string;
  timezone: string;
}

export interface ShiftUserSnapshot {
  employeeId: string | null;
  shiftId: string | null;
  shiftCode: string | null;
  shiftName: string | null;
  shiftProductionDate: string | null;
}

export function createQualityRepository() {
  return {
    async resolveOrganizationScope(
      requestedOrganizationId?: string | null,
      tx?: DbExecutor,
    ): Promise<OrganizationScope> {
      const db = tx ?? getDb();
      if (requestedOrganizationId) {
        const [row] = await db
          .select({
            id: organizations.id,
            name: organizations.name,
            timezone: organizations.timezone,
            isActive: organizations.isActive,
          })
          .from(organizations)
          .where(eq(organizations.id, requestedOrganizationId))
          .limit(1);
        if (!row || !row.isActive) {
          throw ApiError.notFound('Organization context not found or inactive');
        }
        return { id: row.id, name: row.name, timezone: row.timezone };
      }

      const [primary] = await db
        .select({
          id: organizations.id,
          name: organizations.name,
          timezone: organizations.timezone,
          isActive: organizations.isActive,
        })
        .from(organizations)
        .orderBy(asc(organizations.createdAt))
        .limit(1);

      if (!primary || !primary.isActive) {
        throw ApiError.badRequest('Organization profile must be configured');
      }
      return { id: primary.id, name: primary.name, timezone: primary.timezone };
    },

    async resolveUserShiftSnapshot(
      userId: string,
      timezone: string,
      tx?: DbExecutor,
    ): Promise<ShiftUserSnapshot> {
      const db = tx ?? getDb();
      const [emp] = await db
        .select({ id: employeeProfiles.id })
        .from(employeeProfiles)
        .where(eq(employeeProfiles.userId, userId))
        .limit(1);

      if (!emp) {
        return {
          employeeId: null,
          shiftId: null,
          shiftCode: null,
          shiftName: null,
          shiftProductionDate: null,
        };
      }

      const todayIso = getOrganizationTodayIsoDate(timezone);
      const [assignment] = await db
        .select({
          shiftId: shiftDefinitions.id,
          shiftCode: shiftDefinitions.shiftCode,
          shiftName: shiftDefinitions.shiftName,
        })
        .from(employeeShiftAssignments)
        .innerJoin(shiftDefinitions, eq(employeeShiftAssignments.shiftDefinitionId, shiftDefinitions.id))
        .where(
          and(
            eq(employeeShiftAssignments.employeeId, emp.id),
            eq(employeeShiftAssignments.status, 'ACTIVE'),
            lte(employeeShiftAssignments.effectiveFrom, todayIso),
            or(
              sql`${employeeShiftAssignments.effectiveTo} IS NULL`,
              gte(employeeShiftAssignments.effectiveTo, todayIso),
            ),
          ),
        )
        .orderBy(desc(employeeShiftAssignments.effectiveFrom))
        .limit(1);

      return {
        employeeId: emp.id,
        shiftId: assignment?.shiftId ?? null,
        shiftCode: assignment?.shiftCode ?? null,
        shiftName: assignment?.shiftName ?? null,
        shiftProductionDate: todayIso,
      };
    },

    async findMachineAvailability(machineId: string, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const [machine] = await db
        .select({
          id: machines.id,
          machineCode: machines.machineCode,
          machineName: machines.machineName,
          status: machines.status,
          isActive: machines.isActive,
        })
        .from(machines)
        .where(eq(machines.id, machineId))
        .limit(1);

      if (!machine) {
        throw ApiError.notFound('Allocated machine not found');
      }

      const [activeHold] = await db
        .select({ id: machineMaintenanceOrders.id, ticketNumber: machineMaintenanceOrders.ticketNumber })
        .from(machineMaintenanceOrders)
        .where(
          and(
            eq(machineMaintenanceOrders.machineId, machineId),
            eq(machineMaintenanceOrders.blockingHoldActive, true),
          ),
        )
        .limit(1);

      return { ...machine, blockingMaintenanceTicket: activeHold?.ticketNumber ?? null };
    },

    async findUserDisplayName(userId: string, tx?: DbExecutor): Promise<string> {
      const db = tx ?? getDb();
      const [row] = await db
        .select({
          firstName: employeeProfiles.firstName,
          lastName: employeeProfiles.lastName,
          email: users.email,
        })
        .from(users)
        .leftJoin(employeeProfiles, eq(employeeProfiles.userId, users.id))
        .where(eq(users.id, userId))
        .limit(1);
      const name = [row?.firstName, row?.lastName].filter(Boolean).join(' ').trim();
      return name || row?.email || userId;
    },

    async findQualityApproverUserIds(excludeUserId: string, tx?: DbExecutor): Promise<string[]> {
      const db = tx ?? getDb();
      const rows = await db
        .selectDistinct({ id: users.id })
        .from(users)
        .innerJoin(userRoles, eq(userRoles.userId, users.id))
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .leftJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
        .leftJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
        .where(
          and(
            eq(users.status, 'ACTIVE'),
            ne(users.id, excludeUserId),
            or(
              eq(roles.code, 'QUALITY_HEAD'),
              eq(permissions.key, 'quality.inspections.approve'),
            ),
          ),
        );
      return rows.map((r) => r.id);
    },

    // ---- Inspection Plans & Quality Gates ----

    async listInspectionPlans(
      orgId: string,
      filters: { page: number; limit: number; search?: string; checkpointType?: string; activeOnly?: boolean },
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(qualityInspectionPlans.organizationId, orgId)];
      if (filters.checkpointType) {
        conds.push(eq(qualityInspectionPlans.checkpointType, filters.checkpointType as QcCheckpointType));
      }
      if (filters.activeOnly) {
        conds.push(eq(qualityInspectionPlans.isActive, true));
      }
      if (filters.search) {
        const p = `%${escapeIlikePattern(filters.search)}%`;
        conds.push(or(ilike(qualityInspectionPlans.planCode, p), ilike(qualityInspectionPlans.title, p))!);
      }

      const [cnt] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(qualityInspectionPlans)
        .where(and(...conds));

      const rows = await db
        .select()
        .from(qualityInspectionPlans)
        .where(and(...conds))
        .orderBy(desc(qualityInspectionPlans.createdAt))
        .limit(filters.limit)
        .offset((filters.page - 1) * filters.limit);

      const planIds = rows.map((r) => r.id);
      const chars =
        planIds.length === 0
          ? []
          : await db
              .select()
              .from(qualityInspectionPlanCharacteristics)
              .where(inArray(qualityInspectionPlanCharacteristics.planId, planIds))
              .orderBy(asc(qualityInspectionPlanCharacteristics.sequenceNumber));

      const charMap = new Map<string, typeof chars>();
      for (const ch of chars) {
        const list = charMap.get(ch.planId) ?? [];
        list.push(ch);
        charMap.set(ch.planId, list);
      }

      return {
        items: rows.map((r) => ({ ...r, characteristics: charMap.get(r.id) ?? [] })),
        meta: paginateMeta(filters.page, filters.limit, cnt?.count ?? 0),
      };
    },

    async createInspectionPlanWithCharacteristics(
      input: {
        organizationId: string;
        planCode: string;
        title: string;
        checkpointType: QcCheckpointType;
        partId: string | null;
        description: string | null;
        activateImmediately: boolean;
        actorUserId: string;
        characteristics: Array<{
          sequenceNumber: number;
          characteristicName: string;
          specificationText: string | null;
          dataType: QcCharacteristicDataType;
          criticality: QcCharacteristicCriticality;
          nominalValue: string | null;
          lowerLimit: string | null;
          upperLimit: string | null;
          uom: string | null;
          requiredSampleCount: number;
          measurementMethod: string | null;
        }>;
      },
      tx: DbExecutor,
    ) {
      try {
        const existingRevs = await tx
          .select({ id: qualityInspectionPlans.id, revisionNumber: qualityInspectionPlans.revisionNumber })
          .from(qualityInspectionPlans)
          .where(
            and(
              eq(qualityInspectionPlans.organizationId, input.organizationId),
              sql`lower(${qualityInspectionPlans.planCode}) = lower(${input.planCode})`,
            ),
          )
          .orderBy(desc(qualityInspectionPlans.revisionNumber))
          .for('update');

        const nextRevision = (existingRevs[0]?.revisionNumber ?? 0) + 1;
        const now = new Date();

        if (input.activateImmediately && existingRevs.length > 0) {
          await tx
            .update(qualityInspectionPlans)
            .set({ isActive: false, supersededAt: now, updatedBy: input.actorUserId, updatedAt: now })
            .where(
              and(
                eq(qualityInspectionPlans.organizationId, input.organizationId),
                sql`lower(${qualityInspectionPlans.planCode}) = lower(${input.planCode})`,
                eq(qualityInspectionPlans.isActive, true),
              ),
            );
        }

        const [createdPlan] = await tx
          .insert(qualityInspectionPlans)
          .values({
            organizationId: input.organizationId,
            planCode: input.planCode,
            revisionNumber: nextRevision,
            title: input.title,
            checkpointType: input.checkpointType,
            partId: input.partId,
            description: input.description,
            isActive: input.activateImmediately,
            activatedAt: input.activateImmediately ? now : null,
            createdBy: input.actorUserId,
            updatedBy: input.actorUserId,
          })
          .returning();

        const insertedChars = await tx
          .insert(qualityInspectionPlanCharacteristics)
          .values(
            input.characteristics.map((c) => ({
              planId: createdPlan.id,
              sequenceNumber: c.sequenceNumber,
              characteristicName: c.characteristicName,
              specificationText: c.specificationText,
              dataType: c.dataType,
              criticality: c.criticality,
              nominalValue: c.nominalValue,
              lowerLimit: c.lowerLimit,
              upperLimit: c.upperLimit,
              uom: c.uom,
              requiredSampleCount: c.requiredSampleCount,
              measurementMethod: c.measurementMethod,
            })),
          )
          .returning();

        return { ...createdPlan, characteristics: insertedChars };
      } catch (err) {
        mapPgQualityError(err);
      }
    },

    async findInspectionPlanDetail(orgId: string, planId: string, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const [plan] = await db
        .select()
        .from(qualityInspectionPlans)
        .where(and(eq(qualityInspectionPlans.id, planId), eq(qualityInspectionPlans.organizationId, orgId)))
        .limit(1);
      if (!plan) return null;

      const characteristics = await db
        .select()
        .from(qualityInspectionPlanCharacteristics)
        .where(eq(qualityInspectionPlanCharacteristics.planId, plan.id))
        .orderBy(asc(qualityInspectionPlanCharacteristics.sequenceNumber));

      return { ...plan, characteristics };
    },

    async listQualityGates(
      orgId: string,
      filters: { page: number; limit: number; search?: string; checkpointType?: string },
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(qualityGates.organizationId, orgId)];
      if (filters.checkpointType) {
        conds.push(eq(qualityGates.checkpointType, filters.checkpointType as QcCheckpointType));
      }
      if (filters.search) {
        const p = `%${escapeIlikePattern(filters.search)}%`;
        conds.push(or(ilike(qualityGates.gateCode, p), ilike(qualityGates.gateName, p))!);
      }

      const [cnt] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(qualityGates)
        .where(and(...conds));

      const rows = await db
        .select({
          gate: qualityGates,
          planCode: qualityInspectionPlans.planCode,
          planTitle: qualityInspectionPlans.title,
          planRevision: qualityInspectionPlans.revisionNumber,
        })
        .from(qualityGates)
        .innerJoin(qualityInspectionPlans, eq(qualityGates.inspectionPlanId, qualityInspectionPlans.id))
        .where(and(...conds))
        .orderBy(desc(qualityGates.createdAt))
        .limit(filters.limit)
        .offset((filters.page - 1) * filters.limit);

      return {
        items: rows.map((r) => ({
          ...r.gate,
          planCode: r.planCode,
          planTitle: r.planTitle,
          planRevision: r.planRevision,
        })),
        meta: paginateMeta(filters.page, filters.limit, cnt?.count ?? 0),
      };
    },

    async createQualityGate(
      input: {
        organizationId: string;
        gateCode: string;
        gateName: string;
        checkpointType: QcCheckpointType;
        inspectionPlanId: string;
        blocksNextPhase: boolean;
        requiresCalibrationCheck: boolean;
        requiresCocOnPass: boolean;
        description: string | null;
        actorUserId: string;
      },
      tx: DbExecutor,
    ) {
      try {
        const existingRevs = await tx
          .select({ id: qualityGates.id, revisionNumber: qualityGates.revisionNumber })
          .from(qualityGates)
          .where(
            and(
              eq(qualityGates.organizationId, input.organizationId),
              sql`lower(${qualityGates.gateCode}) = lower(${input.gateCode})`,
            ),
          )
          .orderBy(desc(qualityGates.revisionNumber))
          .for('update');

        const nextRev = (existingRevs[0]?.revisionNumber ?? 0) + 1;
        if (existingRevs.length > 0) {
          await tx
            .update(qualityGates)
            .set({ isActive: false, updatedBy: input.actorUserId, updatedAt: new Date() })
            .where(
              and(
                eq(qualityGates.organizationId, input.organizationId),
                sql`lower(${qualityGates.gateCode}) = lower(${input.gateCode})`,
                eq(qualityGates.isActive, true),
              ),
            );
        }

        const [created] = await tx
          .insert(qualityGates)
          .values({
            organizationId: input.organizationId,
            gateCode: input.gateCode,
            revisionNumber: nextRev,
            gateName: input.gateName,
            checkpointType: input.checkpointType,
            inspectionPlanId: input.inspectionPlanId,
            blocksNextPhase: input.blocksNextPhase,
            requiresCalibrationCheck: input.requiresCalibrationCheck,
            requiresCocOnPass: input.requiresCocOnPass,
            isActive: true,
            description: input.description,
            createdBy: input.actorUserId,
            updatedBy: input.actorUserId,
          })
          .returning();

        return created;
      } catch (err) {
        mapPgQualityError(err);
      }
    },

    async buildPhasePlanSnapshotFromGate(
      orgId: string,
      qualityGateId: string | null | undefined,
      tx?: DbExecutor,
    ): Promise<PhasePlanSnapshot | null> {
      if (!qualityGateId) return null;
      const db = tx ?? getDb();
      const [gate] = await db
        .select()
        .from(qualityGates)
        .where(and(eq(qualityGates.id, qualityGateId), eq(qualityGates.organizationId, orgId)))
        .limit(1);
      if (!gate) {
        throw ApiError.notFound('Quality Gate not found in this organization');
      }
      const plan = await this.findInspectionPlanDetail(orgId, gate.inspectionPlanId, db);
      if (!plan) {
        throw ApiError.notFound('Linked inspection plan not found');
      }

      const characteristics: QualityCharacteristicSnapshot[] = plan.characteristics.map((c) => ({
        sequenceNumber: c.sequenceNumber,
        characteristicName: c.characteristicName,
        specificationText: c.specificationText,
        dataType: c.dataType,
        criticality: c.criticality,
        nominalValue: c.nominalValue,
        lowerLimit: c.lowerLimit,
        upperLimit: c.upperLimit,
        uom: c.uom,
        requiredSampleCount: c.requiredSampleCount,
        measurementMethod: c.measurementMethod,
      }));

      return {
        planId: plan.id,
        planCode: plan.planCode,
        revisionNumber: plan.revisionNumber,
        gateCode: gate.gateCode,
        gateRevision: gate.revisionNumber,
        requiresCalibrationCheck: gate.requiresCalibrationCheck,
        requiresCocOnPass: gate.requiresCocOnPass,
        characteristics,
      };
    },

    // ---- Calibration & Measuring Equipment ----

    async listMeasuringEquipment(
      orgId: string,
      filters: { page: number; limit: number; search?: string; status?: string; category?: string },
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(qualityMeasuringEquipment.organizationId, orgId)];
      if (filters.status) {
        conds.push(eq(qualityMeasuringEquipment.status, filters.status as QcEquipmentStatus));
      }
      if (filters.category) {
        conds.push(eq(qualityMeasuringEquipment.category, filters.category as QcEquipmentCategory));
      }
      if (filters.search) {
        const p = `%${escapeIlikePattern(filters.search)}%`;
        conds.push(
          or(
            ilike(qualityMeasuringEquipment.equipmentCode, p),
            ilike(qualityMeasuringEquipment.equipmentName, p),
            ilike(qualityMeasuringEquipment.serialNumber, p),
          )!,
        );
      }

      const [cnt] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(qualityMeasuringEquipment)
        .where(and(...conds));

      const items = await db
        .select()
        .from(qualityMeasuringEquipment)
        .where(and(...conds))
        .orderBy(asc(qualityMeasuringEquipment.equipmentCode))
        .limit(filters.limit)
        .offset((filters.page - 1) * filters.limit);

      return { items, meta: paginateMeta(filters.page, filters.limit, cnt?.count ?? 0) };
    },

    async createMeasuringEquipment(
      input: {
        organizationId: string;
        equipmentCode: string;
        equipmentName: string;
        category: QcEquipmentCategory;
        serialNumber: string | null;
        manufacturer: string | null;
        modelNumber: string | null;
        locationDescription: string | null;
        accuracySpecification: string | null;
        calibrationFrequencyDays: number | null;
        lastCalibrationDate: string | null;
        nextDueDate: string | null;
        calibrationAgency: string | null;
        certificateNumber: string | null;
        status: QcEquipmentStatus;
        actorUserId: string;
      },
      tx: DbExecutor,
    ) {
      try {
        const [created] = await tx
          .insert(qualityMeasuringEquipment)
          .values({
            organizationId: input.organizationId,
            equipmentCode: input.equipmentCode,
            equipmentName: input.equipmentName,
            category: input.category,
            serialNumber: input.serialNumber,
            manufacturer: input.manufacturer,
            modelNumber: input.modelNumber,
            locationDescription: input.locationDescription,
            accuracySpecification: input.accuracySpecification,
            calibrationFrequencyDays: input.calibrationFrequencyDays,
            lastCalibrationDate: input.lastCalibrationDate,
            nextDueDate: input.nextDueDate,
            calibrationAgency: input.calibrationAgency,
            certificateNumber: input.certificateNumber,
            status: input.status,
            isActive: true,
            createdBy: input.actorUserId,
            updatedBy: input.actorUserId,
          })
          .returning();
        return created;
      } catch (err) {
        mapPgQualityError(err);
      }
    },

    async findEquipmentById(orgId: string, equipmentId: string, forUpdate = false, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const q = db
        .select()
        .from(qualityMeasuringEquipment)
        .where(
          and(
            eq(qualityMeasuringEquipment.id, equipmentId),
            eq(qualityMeasuringEquipment.organizationId, orgId),
          ),
        )
        .limit(1);
      const [row] = forUpdate ? await q.for('update') : await q;
      return row ?? null;
    },

    async insertCalibrationRecord(
      input: {
        organizationId: string;
        equipmentId: string;
        calibrationDate: string;
        nextDueDate: string;
        calibrationResult: QcCalibrationResult;
        certificateNumber: string;
        performedByName: string | null;
        agencyName: string | null;
        asFoundDeviation: string | null;
        asLeftDeviation: string | null;
        remarks: string | null;
        recordedByUserId: string;
      },
      tx: DbExecutor,
    ) {
      try {
        const [rec] = await tx.insert(qualityCalibrationRecords).values(input).returning();
        return rec;
      } catch (err) {
        mapPgQualityError(err);
      }
    },

    async updateEquipmentStatusAndDates(
      equipmentId: string,
      patch: Partial<{
        lastCalibrationDate: string | null;
        nextDueDate: string | null;
        calibrationAgency: string | null;
        certificateNumber: string | null;
        status: QcEquipmentStatus;
        statusReason: string | null;
        isActive: boolean;
        updatedBy: string;
      }>,
      tx: DbExecutor,
    ) {
      const [updated] = await tx
        .update(qualityMeasuringEquipment)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(qualityMeasuringEquipment.id, equipmentId))
        .returning();
      return updated;
    },

    async listCalibrationHistory(orgId: string, equipmentId: string, tx?: DbExecutor) {
      const db = tx ?? getDb();
      return db
        .select()
        .from(qualityCalibrationRecords)
        .where(
          and(
            eq(qualityCalibrationRecords.organizationId, orgId),
            eq(qualityCalibrationRecords.equipmentId, equipmentId),
          ),
        )
        .orderBy(desc(qualityCalibrationRecords.calibrationDate), desc(qualityCalibrationRecords.createdAt));
    },

    async findRecentInspectionsUsingEquipment(
      orgId: string,
      equipmentId: string,
      sinceDate: Date,
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      return db
        .selectDistinct({
          inspectionId: qualityInspections.id,
          inspectionNumber: qualityInspections.inspectionNumber,
          status: qualityInspections.status,
          inspectedQty: qualityInspections.inspectedQty,
        })
        .from(qualityInspectionMeasurements)
        .innerJoin(qualityInspections, eq(qualityInspectionMeasurements.inspectionId, qualityInspections.id))
        .where(
          and(
            eq(qualityInspectionMeasurements.organizationId, orgId),
            eq(qualityInspectionMeasurements.equipmentId, equipmentId),
            gte(qualityInspectionMeasurements.measuredAt, sinceDate),
          ),
        );
    },

    async insertCalibrationImpactReviews(
      rows: Array<{
        organizationId: string;
        equipmentId: string;
        triggerCalibrationRecordId: string | null;
        inspectionId: string;
        impactSummary: string;
      }>,
      tx: DbExecutor,
    ) {
      if (rows.length === 0) return [];
      return tx.insert(qualityCalibrationImpactReviews).values(rows).returning();
    },

    async listCalibrationImpactReviews(orgId: string, equipmentId?: string, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(qualityCalibrationImpactReviews.organizationId, orgId)];
      if (equipmentId) conds.push(eq(qualityCalibrationImpactReviews.equipmentId, equipmentId));
      return db
        .select({
          review: qualityCalibrationImpactReviews,
          equipmentCode: qualityMeasuringEquipment.equipmentCode,
          equipmentName: qualityMeasuringEquipment.equipmentName,
          inspectionNumber: qualityInspections.inspectionNumber,
          inspectionStatus: qualityInspections.status,
        })
        .from(qualityCalibrationImpactReviews)
        .innerJoin(
          qualityMeasuringEquipment,
          eq(qualityCalibrationImpactReviews.equipmentId, qualityMeasuringEquipment.id),
        )
        .innerJoin(
          qualityInspections,
          eq(qualityCalibrationImpactReviews.inspectionId, qualityInspections.id),
        )
        .where(and(...conds))
        .orderBy(desc(qualityCalibrationImpactReviews.createdAt));
    },

    async updateCalibrationImpactReview(
      orgId: string,
      impactReviewId: string,
      input: {
        status: QcCalibrationImpactStatus;
        resolutionNotes: string;
        reviewedByUserId: string;
      },
      tx: DbExecutor,
    ) {
      const [updated] = await tx
        .update(qualityCalibrationImpactReviews)
        .set({
          status: input.status,
          resolutionNotes: input.resolutionNotes,
          reviewedByUserId: input.reviewedByUserId,
          reviewedAt: new Date(),
        })
        .where(
          and(
            eq(qualityCalibrationImpactReviews.id, impactReviewId),
            eq(qualityCalibrationImpactReviews.organizationId, orgId),
          ),
        )
        .returning();
      return updated ?? null;
    },

    // ---- Production Work Orders, Phases, Stages & Handovers ----

    async listWorkOrders(
      orgId: string,
      filters: { page: number; limit: number; search?: string; status?: string },
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(qcProductionWorkOrders.organizationId, orgId)];
      if (filters.status) conds.push(eq(qcProductionWorkOrders.status, filters.status as QcWorkOrderStatus));
      if (filters.search) {
        const p = `%${escapeIlikePattern(filters.search)}%`;
        conds.push(
          or(
            ilike(qcProductionWorkOrders.workOrderNumber, p),
            ilike(qcProductionWorkOrders.partNumberSnapshot, p),
            ilike(qcProductionWorkOrders.partDescriptionSnapshot, p),
          )!,
        );
      }

      const [cnt] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(qcProductionWorkOrders)
        .where(and(...conds));

      const items = await db
        .select()
        .from(qcProductionWorkOrders)
        .where(and(...conds))
        .orderBy(desc(qcProductionWorkOrders.createdAt))
        .limit(filters.limit)
        .offset((filters.page - 1) * filters.limit);

      return { items, meta: paginateMeta(filters.page, filters.limit, cnt?.count ?? 0) };
    },

    async findWorkOrderById(orgId: string, workOrderId: string, forUpdate = false, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const q = db
        .select()
        .from(qcProductionWorkOrders)
        .where(
          and(
            eq(qcProductionWorkOrders.id, workOrderId),
            eq(qcProductionWorkOrders.organizationId, orgId),
          ),
        )
        .limit(1);
      const [row] = forUpdate ? await q.for('update') : await q;
      return row ?? null;
    },

    async findWorkOrderDetail(orgId: string, workOrderId: string, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const wo = await this.findWorkOrderById(orgId, workOrderId, false, db);
      if (!wo) return null;

      const phases = await db
        .select()
        .from(qcProductionPhases)
        .where(eq(qcProductionPhases.workOrderId, wo.id))
        .orderBy(asc(qcProductionPhases.phaseNumber));

      const stages = await db
        .select()
        .from(qcProductionStageLogs)
        .where(eq(qcProductionStageLogs.workOrderId, wo.id))
        .orderBy(asc(qcProductionStageLogs.stageOrder));

      const handovers = await db
        .select()
        .from(qcPhaseHandovers)
        .where(eq(qcPhaseHandovers.workOrderId, wo.id))
        .orderBy(desc(qcPhaseHandovers.handedOverAt));

      const inspections = await db
        .select()
        .from(qualityInspections)
        .where(eq(qualityInspections.workOrderId, wo.id))
        .orderBy(desc(qualityInspections.createdAt));

      const finishedGoods = await db
        .select()
        .from(qcFinishedGoodsEligibility)
        .where(eq(qcFinishedGoodsEligibility.workOrderId, wo.id));

      const heldResolutions = await db
        .select()
        .from(qcHeldQtyResolutions)
        .where(eq(qcHeldQtyResolutions.workOrderId, wo.id))
        .orderBy(desc(qcHeldQtyResolutions.resolvedAt));

      return {
        workOrder: wo,
        phases: phases.map((p) => ({
          ...p,
          stages: stages.filter((s) => s.phaseId === p.id),
          handover: handovers.find((h) => h.phaseId === p.id) ?? null,
          heldResolutions: heldResolutions.filter((r) => r.sourcePhaseId === p.id),
        })),
        inspections,
        finishedGoodsEligibility: finishedGoods,
        heldResolutions,
      };
    },

    async findPhaseById(orgId: string, phaseId: string, forUpdate = false, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const q = db
        .select()
        .from(qcProductionPhases)
        .where(and(eq(qcProductionPhases.id, phaseId), eq(qcProductionPhases.organizationId, orgId)))
        .limit(1);
      const [row] = forUpdate ? await q.for('update') : await q;
      return row ?? null;
    },

    async listPhasesForWorkOrder(workOrderId: string, forUpdate = false, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const q = db
        .select()
        .from(qcProductionPhases)
        .where(eq(qcProductionPhases.workOrderId, workOrderId))
        .orderBy(asc(qcProductionPhases.phaseNumber));
      return forUpdate ? q.for('update') : q;
    },

    async listStagesForPhase(phaseId: string, forUpdate = false, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const q = db
        .select()
        .from(qcProductionStageLogs)
        .where(eq(qcProductionStageLogs.phaseId, phaseId))
        .orderBy(asc(qcProductionStageLogs.stageOrder));
      return forUpdate ? q.for('update') : q;
    },

    async listHandovers(
      orgId: string,
      filters: { page: number; limit: number; status?: string; workOrderId?: string; search?: string },
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(qcPhaseHandovers.organizationId, orgId)];
      if (filters.status) conds.push(eq(qcPhaseHandovers.status, filters.status as QcHandoverStatus));
      if (filters.workOrderId) conds.push(eq(qcPhaseHandovers.workOrderId, filters.workOrderId));
      if (filters.search) {
        const p = `%${escapeIlikePattern(filters.search)}%`;
        conds.push(
          or(
            ilike(qcPhaseHandovers.handoverNumber, p),
            ilike(qcProductionWorkOrders.workOrderNumber, p),
            ilike(qcProductionWorkOrders.partNumberSnapshot, p),
          )!,
        );
      }

      const [cnt] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(qcPhaseHandovers)
        .innerJoin(qcProductionWorkOrders, eq(qcPhaseHandovers.workOrderId, qcProductionWorkOrders.id))
        .where(and(...conds));

      const rows = await db
        .select({
          handover: qcPhaseHandovers,
          workOrderNumber: qcProductionWorkOrders.workOrderNumber,
          partNumber: qcProductionWorkOrders.partNumberSnapshot,
          partDescription: qcProductionWorkOrders.partDescriptionSnapshot,
          uom: qcProductionWorkOrders.uom,
          phaseNumber: qcProductionPhases.phaseNumber,
          phaseCode: qcProductionPhases.phaseCode,
          phaseName: qcProductionPhases.phaseName,
          phaseStatus: qcProductionPhases.status,
          isFinalPhase: qcProductionPhases.isFinalPhase,
          checkpointType: qcProductionPhases.checkpointType,
          inspectionId: qualityInspections.id,
          inspectionNumber: qualityInspections.inspectionNumber,
          inspectionStatus: qualityInspections.status,
        })
        .from(qcPhaseHandovers)
        .innerJoin(qcProductionWorkOrders, eq(qcPhaseHandovers.workOrderId, qcProductionWorkOrders.id))
        .innerJoin(qcProductionPhases, eq(qcPhaseHandovers.phaseId, qcProductionPhases.id))
        .leftJoin(qualityInspections, eq(qualityInspections.handoverId, qcPhaseHandovers.id))
        .where(and(...conds))
        .orderBy(desc(qcPhaseHandovers.handedOverAt))
        .limit(filters.limit)
        .offset((filters.page - 1) * filters.limit);

      return {
        items: rows.map((r) => ({
          ...r.handover,
          workOrderNumber: r.workOrderNumber,
          partNumber: r.partNumber,
          partDescription: r.partDescription,
          uom: r.uom,
          phaseNumber: r.phaseNumber,
          phaseCode: r.phaseCode,
          phaseName: r.phaseName,
          phaseStatus: r.phaseStatus,
          isFinalPhase: r.isFinalPhase,
          checkpointType: r.checkpointType,
          inspectionId: r.inspectionId,
          inspectionNumber: r.inspectionNumber,
          inspectionStatus: r.inspectionStatus,
        })),
        meta: paginateMeta(filters.page, filters.limit, cnt?.count ?? 0),
      };
    },

    // ---- Inspections, Measurements & Dispositions ----

    async listInspections(
      orgId: string,
      filters: { page: number; limit: number; status?: string; checkpointType?: string; workOrderId?: string; vendorId?: string; search?: string },
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(qualityInspections.organizationId, orgId)];
      if (filters.status) conds.push(eq(qualityInspections.status, filters.status as QcInspectionStatus));
      if (filters.checkpointType) {
        conds.push(eq(qualityInspections.checkpointType, filters.checkpointType as QcCheckpointType));
      }
      if (filters.workOrderId) conds.push(eq(qualityInspections.workOrderId, filters.workOrderId));
      if (filters.vendorId) conds.push(eq(qualityInspections.vendorId, filters.vendorId));
      if (filters.search) {
        const p = `%${escapeIlikePattern(filters.search)}%`;
        conds.push(
          or(
            ilike(qualityInspections.inspectionNumber, p),
            ilike(qualityInspections.lotNumber, p),
            ilike(qcProductionWorkOrders.workOrderNumber, p),
          )!,
        );
      }

      const [cnt] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(qualityInspections)
        .leftJoin(qcProductionWorkOrders, eq(qualityInspections.workOrderId, qcProductionWorkOrders.id))
        .where(and(...conds));

      const rows = await db
        .select({
          inspection: qualityInspections,
          workOrderNumber: qcProductionWorkOrders.workOrderNumber,
          partNumber: qcProductionWorkOrders.partNumberSnapshot,
          vendorName: vendors.displayName,
          phaseNumber: qcProductionPhases.phaseNumber,
          phaseName: qcProductionPhases.phaseName,
        })
        .from(qualityInspections)
        .leftJoin(qcProductionWorkOrders, eq(qualityInspections.workOrderId, qcProductionWorkOrders.id))
        .leftJoin(qcProductionPhases, eq(qualityInspections.phaseId, qcProductionPhases.id))
        .leftJoin(vendors, eq(qualityInspections.vendorId, vendors.id))
        .where(and(...conds))
        .orderBy(desc(qualityInspections.createdAt))
        .limit(filters.limit)
        .offset((filters.page - 1) * filters.limit);

      return {
        items: rows.map((r) => ({
          ...r.inspection,
          workOrderNumber: r.workOrderNumber,
          partNumber: r.partNumber,
          vendorName: r.vendorName,
          phaseNumber: r.phaseNumber,
          phaseName: r.phaseName,
        })),
        meta: paginateMeta(filters.page, filters.limit, cnt?.count ?? 0),
      };
    },

    async findInspectionById(orgId: string, inspectionId: string, forUpdate = false, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const q = db
        .select()
        .from(qualityInspections)
        .where(
          and(
            eq(qualityInspections.id, inspectionId),
            eq(qualityInspections.organizationId, orgId),
          ),
        )
        .limit(1);
      const [row] = forUpdate ? await q.for('update') : await q;
      return row ?? null;
    },

    async findInspectionDetail(orgId: string, inspectionId: string, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const inspection = await this.findInspectionById(orgId, inspectionId, false, db);
      if (!inspection) return null;

      const measurements = await db
        .select()
        .from(qualityInspectionMeasurements)
        .where(eq(qualityInspectionMeasurements.inspectionId, inspection.id))
        .orderBy(
          asc(qualityInspectionMeasurements.characteristicSequence),
          asc(qualityInspectionMeasurements.sampleIndex),
        );

      const [disposition] = await db
        .select()
        .from(qualityInspectionDispositions)
        .where(eq(qualityInspectionDispositions.inspectionId, inspection.id))
        .limit(1);

      const reworkOrders = await db
        .select()
        .from(qualityReworkOrders)
        .where(eq(qualityReworkOrders.sourceInspectionId, inspection.id));

      const ncrs = await db
        .select()
        .from(qualityNcrs)
        .where(eq(qualityNcrs.inspectionId, inspection.id));

      const certificates = await db
        .select()
        .from(qualityCertificates)
        .where(eq(qualityCertificates.inspectionId, inspection.id))
        .orderBy(desc(qualityCertificates.revisionNumber));

      const childReinspections = await db
        .select()
        .from(qualityInspections)
        .where(eq(qualityInspections.parentInspectionId, inspection.id));

      const workOrder = inspection.workOrderId
        ? await this.findWorkOrderById(orgId, inspection.workOrderId, false, db)
        : null;
      const phase = inspection.phaseId
        ? await this.findPhaseById(orgId, inspection.phaseId, false, db)
        : null;

      return {
        inspection,
        workOrder,
        phase,
        measurements,
        disposition: disposition ?? null,
        reworkOrders,
        ncrs,
        certificates,
        childReinspections,
      };
    },

    async listMeasurementsForInspection(inspectionId: string, tx?: DbExecutor) {
      const db = tx ?? getDb();
      return db
        .select()
        .from(qualityInspectionMeasurements)
        .where(eq(qualityInspectionMeasurements.inspectionId, inspectionId))
        .orderBy(
          asc(qualityInspectionMeasurements.characteristicSequence),
          asc(qualityInspectionMeasurements.sampleIndex),
        );
    },

    // ---- Rework, NCR, CAPA, Rejections, Certificates & Dispatch ----

    async listReworkOrders(
      orgId: string,
      filters: { page: number; limit: number; status?: string; workOrderId?: string },
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(qualityReworkOrders.organizationId, orgId)];
      if (filters.status) conds.push(eq(qualityReworkOrders.status, filters.status as QcReworkStatus));
      if (filters.workOrderId) conds.push(eq(qualityReworkOrders.workOrderId, filters.workOrderId));

      const [cnt] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(qualityReworkOrders)
        .where(and(...conds));

      const rows = await db
        .select({
          rework: qualityReworkOrders,
          workOrderNumber: qcProductionWorkOrders.workOrderNumber,
          sourceInspectionNumber: qualityInspections.inspectionNumber,
          phaseNumber: qcProductionPhases.phaseNumber,
          phaseName: qcProductionPhases.phaseName,
          assignedEmployeeCode: employeeProfiles.employeeCode,
          assignedFirstName: employeeProfiles.firstName,
          assignedLastName: employeeProfiles.lastName,
        })
        .from(qualityReworkOrders)
        .innerJoin(qcProductionWorkOrders, eq(qualityReworkOrders.workOrderId, qcProductionWorkOrders.id))
        .innerJoin(qualityInspections, eq(qualityReworkOrders.sourceInspectionId, qualityInspections.id))
        .leftJoin(qcProductionPhases, eq(qualityReworkOrders.phaseId, qcProductionPhases.id))
        .leftJoin(employeeProfiles, eq(qualityReworkOrders.assignedEmployeeId, employeeProfiles.id))
        .where(and(...conds))
        .orderBy(desc(qualityReworkOrders.createdAt))
        .limit(filters.limit)
        .offset((filters.page - 1) * filters.limit);

      // Attach reinspection ids if created (supports multiple batches for partial rework)
      const rwIds = rows.map((r) => r.rework.id);
      const reinspections =
        rwIds.length === 0
          ? []
          : await db
              .select({
                id: qualityInspections.id,
                reworkOrderId: qualityInspections.reworkOrderId,
                inspectionNumber: qualityInspections.inspectionNumber,
                status: qualityInspections.status,
                inspectedQty: qualityInspections.inspectedQty,
              })
              .from(qualityInspections)
              .where(inArray(qualityInspections.reworkOrderId, rwIds))
              .orderBy(desc(qualityInspections.createdAt));

      const reinspMap = new Map<string, typeof reinspections>();
      for (const r of reinspections) {
        if (!r.reworkOrderId) continue;
        const arr = reinspMap.get(r.reworkOrderId) ?? [];
        arr.push(r);
        reinspMap.set(r.reworkOrderId, arr);
      }

      return {
        items: rows.map((r) => {
          const list = reinspMap.get(r.rework.id) ?? [];
          const latest = list[0];
          const outstandingQty = Math.max(
            0,
            Number(r.rework.reworkQty) -
              Number(r.rework.completedReworkQty) -
              Number(r.rework.scrapDuringReworkQty),
          ).toFixed(3);
          return {
            ...r.rework,
            outstandingQty,
            workOrderNumber: r.workOrderNumber,
            sourceInspectionNumber: r.sourceInspectionNumber,
            phaseNumber: r.phaseNumber,
            phaseName: r.phaseName,
            assignedEmployeeCode: r.assignedEmployeeCode ?? null,
            assignedEmployeeName:
              r.assignedFirstName || r.assignedLastName
                ? [r.assignedFirstName, r.assignedLastName].filter(Boolean).join(' ')
                : null,
            reinspectionId: latest?.id ?? null,
            reinspectionNumber: latest?.inspectionNumber ?? null,
            reinspectionStatus: latest?.status ?? null,
            reinspections: list,
          };
        }),
        meta: paginateMeta(filters.page, filters.limit, cnt?.count ?? 0),
      };
    },

    async listRejections(
      orgId: string,
      filters: { page: number; limit: number; sourceType?: string; vendorId?: string },
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(qualityRejections.organizationId, orgId)];
      if (filters.sourceType) conds.push(eq(qualityRejections.sourceType, filters.sourceType as QcRejectionSource));
      if (filters.vendorId) conds.push(eq(qualityRejections.vendorId, filters.vendorId));

      const [cnt] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(qualityRejections)
        .where(and(...conds));

      const rows = await db
        .select({
          rejection: qualityRejections,
          vendorName: vendors.displayName,
          workOrderNumber: qcProductionWorkOrders.workOrderNumber,
          partNumber: parts.partNumber,
        })
        .from(qualityRejections)
        .leftJoin(vendors, eq(qualityRejections.vendorId, vendors.id))
        .leftJoin(qcProductionWorkOrders, eq(qualityRejections.workOrderId, qcProductionWorkOrders.id))
        .leftJoin(parts, eq(qualityRejections.partId, parts.id))
        .where(and(...conds))
        .orderBy(desc(qualityRejections.recordedAt))
        .limit(filters.limit)
        .offset((filters.page - 1) * filters.limit);

      return {
        items: rows.map((r) => ({
          ...r.rejection,
          vendorName: r.vendorName,
          workOrderNumber: r.workOrderNumber,
          partNumber: r.partNumber,
        })),
        meta: paginateMeta(filters.page, filters.limit, cnt?.count ?? 0),
      };
    },

    async getVendorQualityScorecard(orgId: string, vendorId?: string, tx?: DbExecutor): Promise<VendorQualityScorecardRow[]> {
      const db = tx ?? getDb();
      const vendorCond = vendorId ? sql`AND v.id = ${vendorId}` : sql``;
      const result = await db.execute(sql`
        SELECT
          v.id AS "vendorId",
          v.vendor_code AS "vendorCode",
          v.display_name AS "vendorName",
          COALESCE(insp.total_inspections, 0)::int AS "totalInspections",
          COALESCE(insp.passed_inspections, 0)::int AS "passedInspections",
          COALESCE(insp.failed_inspections, 0)::int AS "failedOrPartialInspections",
          COALESCE(insp.total_inspected_qty, 0)::text AS "totalInspectedQty",
          COALESCE(rej.total_rejected_qty, 0)::text AS "totalRejectedQty",
          CASE
            WHEN COALESCE(insp.total_inspected_qty, 0) > 0
              THEN ROUND((COALESCE(rej.total_rejected_qty, 0) / insp.total_inspected_qty) * 100.0, 2)::float
            ELSE NULL
          END AS "rejectionRatePct",
          COALESCE(ncr.open_ncrs, 0)::int AS "openNcrsCount",
          COALESCE(ncr.total_ncrs, 0)::int AS "totalNcrsCount",
          rej.last_rejection_at AS "lastRejectionAt"
        FROM vendors v
        LEFT JOIN (
          SELECT
            vendor_id,
            COUNT(*) AS total_inspections,
            COUNT(*) FILTER (WHERE status = 'PASSED') AS passed_inspections,
            COUNT(*) FILTER (WHERE status IN ('FAILED', 'PARTIALLY_ACCEPTED', 'REWORK_REQUIRED')) AS failed_inspections,
            COALESCE(SUM(inspected_qty), 0) AS total_inspected_qty
          FROM quality_inspections
          WHERE organization_id = ${orgId} AND vendor_id IS NOT NULL
          GROUP BY vendor_id
        ) insp ON insp.vendor_id = v.id
        LEFT JOIN (
          SELECT
            vendor_id,
            COALESCE(SUM(rejected_qty), 0) AS total_rejected_qty,
            MAX(recorded_at)::text AS last_rejection_at
          FROM quality_rejections
          WHERE organization_id = ${orgId} AND vendor_id IS NOT NULL
          GROUP BY vendor_id
        ) rej ON rej.vendor_id = v.id
        LEFT JOIN (
          SELECT
            vendor_id,
            COUNT(*) FILTER (WHERE status <> 'CLOSED') AS open_ncrs,
            COUNT(*) AS total_ncrs
          FROM quality_ncrs
          WHERE organization_id = ${orgId} AND vendor_id IS NOT NULL
          GROUP BY vendor_id
        ) ncr ON ncr.vendor_id = v.id
        WHERE (insp.total_inspections IS NOT NULL OR rej.total_rejected_qty IS NOT NULL OR ncr.total_ncrs IS NOT NULL)
        ${vendorCond}
        ORDER BY COALESCE(rej.total_rejected_qty, 0) DESC, v.display_name ASC
      `);
      return result.rows as unknown as VendorQualityScorecardRow[];
    },

    async listNcrs(
      orgId: string,
      filters: { page: number; limit: number; status?: string; search?: string; vendorId?: string },
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(qualityNcrs.organizationId, orgId)];
      if (filters.status) conds.push(eq(qualityNcrs.status, filters.status as QcNcrStatus));
      if (filters.vendorId) conds.push(eq(qualityNcrs.vendorId, filters.vendorId));
      if (filters.search) {
        const p = `%${escapeIlikePattern(filters.search)}%`;
        conds.push(or(ilike(qualityNcrs.ncrNumber, p), ilike(qualityNcrs.title, p))!);
      }

      const [cnt] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(qualityNcrs)
        .where(and(...conds));

      const items = await db
        .select()
        .from(qualityNcrs)
        .where(and(...conds))
        .orderBy(desc(qualityNcrs.raisedAt))
        .limit(filters.limit)
        .offset((filters.page - 1) * filters.limit);

      return { items, meta: paginateMeta(filters.page, filters.limit, cnt?.count ?? 0) };
    },

    async findNcrDetail(orgId: string, ncrId: string, forUpdate = false, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const q = db
        .select()
        .from(qualityNcrs)
        .where(and(eq(qualityNcrs.id, ncrId), eq(qualityNcrs.organizationId, orgId)))
        .limit(1);
      const [ncr] = forUpdate ? await q.for('update') : await q;
      if (!ncr) return null;

      const fiveWhySteps = await db
        .select()
        .from(qualityNcrFiveWhySteps)
        .where(eq(qualityNcrFiveWhySteps.ncrId, ncr.id))
        .orderBy(asc(qualityNcrFiveWhySteps.whyLevel));

      const capas = await db
        .select()
        .from(qualityCapas)
        .where(eq(qualityCapas.ncrId, ncr.id))
        .orderBy(desc(qualityCapas.createdAt));

      return { ncr, fiveWhySteps, capas };
    },

    async listCapas(
      orgId: string,
      filters: { page: number; limit: number; status?: string },
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(qualityCapas.organizationId, orgId)];
      if (filters.status) conds.push(eq(qualityCapas.status, filters.status as QcCapaStatus));

      const [cnt] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(qualityCapas)
        .where(and(...conds));

      const rows = await db
        .select({
          capa: qualityCapas,
          ncrNumber: qualityNcrs.ncrNumber,
          ncrTitle: qualityNcrs.title,
        })
        .from(qualityCapas)
        .innerJoin(qualityNcrs, eq(qualityCapas.ncrId, qualityNcrs.id))
        .where(and(...conds))
        .orderBy(asc(qualityCapas.targetDate))
        .limit(filters.limit)
        .offset((filters.page - 1) * filters.limit);

      return {
        items: rows.map((r) => ({ ...r.capa, ncrNumber: r.ncrNumber, ncrTitle: r.ncrTitle })),
        meta: paginateMeta(filters.page, filters.limit, cnt?.count ?? 0),
      };
    },

    async listCertificates(
      orgId: string,
      filters: { page: number; limit: number; workOrderId?: string; status?: string },
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(qualityCertificates.organizationId, orgId)];
      if (filters.workOrderId) conds.push(eq(qualityCertificates.workOrderId, filters.workOrderId));
      if (filters.status) conds.push(eq(qualityCertificates.status, filters.status as QcCertificateStatus));

      const [cnt] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(qualityCertificates)
        .where(and(...conds));

      const items = await db
        .select()
        .from(qualityCertificates)
        .where(and(...conds))
        .orderBy(desc(qualityCertificates.issuedAt))
        .limit(filters.limit)
        .offset((filters.page - 1) * filters.limit);

      return { items, meta: paginateMeta(filters.page, filters.limit, cnt?.count ?? 0) };
    },

    async findCertificateById(orgId: string, certificateId: string, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const [row] = await db
        .select()
        .from(qualityCertificates)
        .where(
          and(
            eq(qualityCertificates.id, certificateId),
            eq(qualityCertificates.organizationId, orgId),
          ),
        )
        .limit(1);
      return row ?? null;
    },

    async listFinishedGoodsEligibility(orgId: string, workOrderId?: string, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(qcFinishedGoodsEligibility.organizationId, orgId)];
      if (workOrderId) conds.push(eq(qcFinishedGoodsEligibility.workOrderId, workOrderId));

      return db
        .select({
          eligibility: qcFinishedGoodsEligibility,
          workOrderNumber: qcProductionWorkOrders.workOrderNumber,
          partNumber: qcProductionWorkOrders.partNumberSnapshot,
          partDescription: qcProductionWorkOrders.partDescriptionSnapshot,
          uom: qcProductionWorkOrders.uom,
          inspectionNumber: qualityInspections.inspectionNumber,
          certificateNumber: qualityCertificates.certificateNumber,
        })
        .from(qcFinishedGoodsEligibility)
        .innerJoin(qcProductionWorkOrders, eq(qcFinishedGoodsEligibility.workOrderId, qcProductionWorkOrders.id))
        .innerJoin(qualityInspections, eq(qcFinishedGoodsEligibility.finalInspectionId, qualityInspections.id))
        .leftJoin(qualityCertificates, eq(qcFinishedGoodsEligibility.certificateId, qualityCertificates.id))
        .where(and(...conds))
        .orderBy(desc(qcFinishedGoodsEligibility.verifiedAt));
    },

    async findInspectionCalibrationRequirement(
      orgId: string,
      qualityGateId: string | null | undefined,
      phaseId: string | null | undefined,
      tx?: DbExecutor,
    ): Promise<boolean> {
      const db = tx ?? getDb();
      if (qualityGateId) {
        const [gate] = await db
          .select({ requiresCalibrationCheck: qualityGates.requiresCalibrationCheck })
          .from(qualityGates)
          .where(and(eq(qualityGates.id, qualityGateId), eq(qualityGates.organizationId, orgId)))
          .limit(1);
        if (gate) return Boolean(gate.requiresCalibrationCheck);
      }
      if (phaseId) {
        const [phase] = await db
          .select({ inspectionPlanSnapshotJson: qcProductionPhases.inspectionPlanSnapshotJson })
          .from(qcProductionPhases)
          .where(and(eq(qcProductionPhases.id, phaseId), eq(qcProductionPhases.organizationId, orgId)))
          .limit(1);
        if (phase?.inspectionPlanSnapshotJson) {
          return Boolean(phase.inspectionPlanSnapshotJson.requiresCalibrationCheck);
        }
      }
      return false;
    },

    async findOperationalEmployeeForAssignment(employeeId: string, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const [row] = await db
        .select({
          id: employeeProfiles.id,
          employeeCode: employeeProfiles.employeeCode,
          firstName: employeeProfiles.firstName,
          lastName: employeeProfiles.lastName,
          isActive: employeeProfiles.isActive,
          employmentStatus: employeeProfiles.employmentStatus,
        })
        .from(employeeProfiles)
        .where(eq(employeeProfiles.id, employeeId))
        .limit(1);
      return row ?? null;
    },

    async findPhaseByAuthoritativeOperationRef(
      orgId: string,
      params: {
        workOrderId?: string | null;
        authoritativeWoOperationId?: string | null;
        authoritativeRoutingOperationId?: string | null;
      },
      tx?: DbExecutor,
    ): Promise<{
      phaseId: string;
      workOrderId: string;
      ownershipMode: QualityOwnershipMode;
      qcReleasedQty: string;
      qcHeldQty: string;
      status: QcPhaseStatus;
    } | null> {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(qcProductionPhases.organizationId, orgId)];
      if (params.workOrderId) {
        conds.push(eq(qcProductionPhases.workOrderId, params.workOrderId));
      }
      if (params.authoritativeWoOperationId) {
        conds.push(eq(qcProductionPhases.authoritativeWoOperationId, params.authoritativeWoOperationId));
      } else if (params.authoritativeRoutingOperationId) {
        conds.push(
          eq(qcProductionPhases.authoritativeRoutingOperationId, params.authoritativeRoutingOperationId),
        );
      } else {
        return null;
      }

      const [row] = await db
        .select({
          phaseId: qcProductionPhases.id,
          workOrderId: qcProductionPhases.workOrderId,
          ownershipMode: qcProductionWorkOrders.ownershipMode,
          qcReleasedQty: qcProductionPhases.qcReleasedQty,
          qcHeldQty: qcProductionPhases.qcHeldQty,
          status: qcProductionPhases.status,
        })
        .from(qcProductionPhases)
        .innerJoin(qcProductionWorkOrders, eq(qcProductionPhases.workOrderId, qcProductionWorkOrders.id))
        .where(and(...conds))
        .orderBy(desc(qcProductionPhases.createdAt))
        .limit(1);

      if (!row) return null;
      return {
        phaseId: row.phaseId,
        workOrderId: row.workOrderId,
        ownershipMode: row.ownershipMode as QualityOwnershipMode,
        qcReleasedQty: row.qcReleasedQty,
        qcHeldQty: row.qcHeldQty,
        status: row.status as QcPhaseStatus,
      };
    },

    mapPgQualityError,
  };
}

export const qualityRepository = createQualityRepository();
export type QualityRepositoryContract = ReturnType<typeof createQualityRepository>;
