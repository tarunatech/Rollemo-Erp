import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import {
  getDb,
  schema,
  type DbExecutor,
} from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import type { WorkOrderListFilters } from './production.types.js';

const {
  documents,
  employeeProfiles,
  employeeSkills,
  machineCategories,
  machines,
  organizations,
  parts,
  productionWorkOrders,
  qcPhaseHandovers,
  qcProductionWorkOrders,
  qualityInspections,
  qualityReworkOrders,
  routingHeaders,
  routingRevisions,
  salesOrderHeaders,
  salesOrderItems,
  skillDefinitions,
  skillProficiencyLevels,
  users,
  workOrderDocuments,
  workOrderOperations,
  workOrderProductionEntries,
  workOrderStatusHistory,
} = schema;

export function createProductionRepository() {
  return {
    async resolveOrganizationScope(
      organizationId?: string,
      tx?: DbExecutor,
    ): Promise<{ id: string; name: string; timezone: string }> {
      const exec = tx ?? getDb();
      const rows = organizationId
        ? await exec
            .select({ id: organizations.id, name: organizations.name, timezone: organizations.timezone })
            .from(organizations)
            .where(eq(organizations.id, organizationId))
            .limit(1)
        : await exec
            .select({ id: organizations.id, name: organizations.name, timezone: organizations.timezone })
            .from(organizations)
            .orderBy(asc(organizations.createdAt))
            .limit(1);

      if (rows.length === 0) {
        throw new ApiError(500, 'Organization context not configured', 'INTERNAL_ERROR');
      }

      return {
        id: rows[0].id,
        name: rows[0].name,
        timezone: rows[0].timezone || 'Asia/Kolkata',
      };
    },

    async getLookups(orgId: string, tx?: DbExecutor) {
      const exec = tx ?? getDb();

      const [
        soRows,
        partRows,
        routingRows,
        machineRows,
        empRows,
      ] = await Promise.all([
        exec
          .select({
            id: salesOrderHeaders.id,
            salesOrderNumber: salesOrderHeaders.salesOrderNumber,
            customerNameSnapshot: salesOrderHeaders.customerNameSnapshot,
            status: salesOrderHeaders.status,
            orderDate: salesOrderHeaders.orderDate,
          })
          .from(salesOrderHeaders)
          .where(
            and(
              eq(salesOrderHeaders.organizationId, orgId),
              inArray(salesOrderHeaders.status, ['CONFIRMED', 'PARTIALLY_COMPLETED', 'ON_HOLD']),
            ),
          )
          .orderBy(desc(salesOrderHeaders.createdAt))
          .limit(100),
        exec
          .select({
            id: parts.id,
            partNumber: parts.partNumber,
            partName: parts.partDescription,
            uom: parts.uom,
            isActive: parts.isActive,
          })
          .from(parts)
          .where(eq(parts.isActive, true))
          .orderBy(asc(parts.partNumber))
          .limit(200),
        exec
          .select({
            routingId: routingHeaders.id,
            routingCode: routingHeaders.routingCode,
            routingName: routingHeaders.routingName,
            partId: routingHeaders.partId,
            activeRevisionId: routingHeaders.activeRevisionId,
          })
          .from(routingHeaders)
          .where(
            and(
              eq(routingHeaders.organizationId, orgId),
              eq(routingHeaders.isActive, true),
            ),
          )
          .orderBy(asc(routingHeaders.routingCode)),
        exec
          .select({
            id: machines.id,
            machineCode: machines.machineCode,
            machineName: machines.machineName,
            categoryId: machines.categoryId,
            categoryName: machineCategories.name,
            status: machines.status,
            isActive: machines.isActive,
          })
          .from(machines)
          .leftJoin(machineCategories, eq(machineCategories.id, machines.categoryId))
          .where(eq(machines.isActive, true))
          .orderBy(asc(machines.machineCode)),
        exec
          .select({
            id: employeeProfiles.id,
            employeeCode: employeeProfiles.employeeCode,
            firstName: employeeProfiles.firstName,
            lastName: employeeProfiles.lastName,
            department: employeeProfiles.department,
            designation: employeeProfiles.designation,
            employmentStatus: employeeProfiles.employmentStatus,
            userId: employeeProfiles.userId,
          })
          .from(employeeProfiles)
          .where(
            and(
              eq(employeeProfiles.isActive, true),
              eq(employeeProfiles.employmentStatus, 'ACTIVE'),
            ),
          )
          .orderBy(asc(employeeProfiles.employeeCode)),
      ]);

      const soIds = soRows.map((s) => s.id);
      const soItems =
        soIds.length > 0
          ? await exec
              .select({
                id: salesOrderItems.id,
                salesOrderId: salesOrderItems.salesOrderId,
                lineNumber: salesOrderItems.lineNumber,
                customerPartNumber: salesOrderItems.customerPartNumber,
                partName: salesOrderItems.partName,
                orderedQuantity: salesOrderItems.orderedQuantity,
                uom: salesOrderItems.uom,
              })
              .from(salesOrderItems)
              .where(inArray(salesOrderItems.salesOrderId, soIds))
              .orderBy(asc(salesOrderItems.lineNumber))
          : [];

      const activeRevs = await exec
        .select({
          id: routingRevisions.id,
          routingId: routingRevisions.routingId,
          revisionNumber: routingRevisions.revisionNumber,
          status: routingRevisions.status,
          bomRevisionId: routingRevisions.bomRevisionId,
        })
        .from(routingRevisions)
        .where(
          and(
            eq(routingRevisions.organizationId, orgId),
            inArray(routingRevisions.status, ['ACTIVE', 'APPROVED']),
          ),
        )
        .orderBy(desc(routingRevisions.revisionNumber));

      const itemsBySo = new Map<string, typeof soItems>();
      for (const it of soItems) {
        const list = itemsBySo.get(it.salesOrderId) ?? [];
        list.push(it);
        itemsBySo.set(it.salesOrderId, list);
      }

      const revsByRouting = new Map<string, typeof activeRevs>();
      for (const rv of activeRevs) {
        const list = revsByRouting.get(rv.routingId) ?? [];
        list.push(rv);
        revsByRouting.set(rv.routingId, list);
      }

      return {
        salesOrders: soRows.map((so) => ({
          ...so,
          items: itemsBySo.get(so.id) ?? [],
        })),
        parts: partRows,
        routings: routingRows.map((r) => ({
          ...r,
          eligibleRevisions: revsByRouting.get(r.routingId) ?? [],
        })),
        machines: machineRows,
        employees: empRows.map((e) => ({
          id: e.id,
          employeeCode: e.employeeCode,
          fullName: `${e.firstName} ${e.lastName}`.trim(),
          department: e.department,
          designation: e.designation,
          userId: e.userId,
        })),
      };
    },

    async listWorkOrders(
      orgId: string,
      filters: WorkOrderListFilters,
      tx?: DbExecutor,
    ) {
      const exec = tx ?? getDb();
      const page = filters.page ?? 1;
      const limit = filters.limit ?? 25;
      const offset = (page - 1) * limit;

      const conds = [eq(productionWorkOrders.organizationId, orgId)];
      if (filters.status) conds.push(eq(productionWorkOrders.status, filters.status));
      if (filters.priority) conds.push(eq(productionWorkOrders.priority, filters.priority));
      if (filters.sourceType) conds.push(eq(productionWorkOrders.sourceType, filters.sourceType));
      if (filters.salesOrderId) conds.push(eq(productionWorkOrders.salesOrderId, filters.salesOrderId));
      if (filters.partId) conds.push(eq(productionWorkOrders.partId, filters.partId));
      if (filters.search) {
        const pat = `%${filters.search}%`;
        conds.push(
          or(
            ilike(productionWorkOrders.workOrderNumber, pat),
            ilike(productionWorkOrders.partNumberSnapshot, pat),
            ilike(productionWorkOrders.partNameSnapshot, pat),
            ilike(productionWorkOrders.salesOrderNumberSnapshot, pat),
            ilike(productionWorkOrders.customerNameSnapshot, pat),
            ilike(productionWorkOrders.lotNumber, pat),
          )!,
        );
      }

      const whereClause = and(...conds);

      const [countRows, rows, summaryRows] = await Promise.all([
        exec
          .select({ total: sql<string>`count(*)::text` })
          .from(productionWorkOrders)
          .where(whereClause),
        exec
          .select({
            workOrder: productionWorkOrders,
          })
          .from(productionWorkOrders)
          .where(whereClause)
          .orderBy(desc(productionWorkOrders.createdAt))
          .limit(limit)
          .offset(offset),
        exec
          .select({
            status: productionWorkOrders.status,
            cnt: sql<string>`count(*)::text`,
          })
          .from(productionWorkOrders)
          .where(eq(productionWorkOrders.organizationId, orgId))
          .groupBy(productionWorkOrders.status),
      ]);

      const total = Number(countRows[0]?.total ?? 0);
      const woIds = rows.map((r) => r.workOrder.id);

      const opStats =
        woIds.length > 0
          ? await exec
              .select({
                workOrderId: workOrderOperations.workOrderId,
                opCount: sql<string>`count(*)::text`,
                awaitingQcCount: sql<string>`count(*) FILTER (WHERE ${workOrderOperations.status} = 'AWAITING_QC')::text`,
                releasedOpsCount: sql<string>`count(*) FILTER (WHERE ${workOrderOperations.status} = 'QC_RELEASED')::text`,
                heldOpsCount: sql<string>`count(*) FILTER (WHERE ${workOrderOperations.qcHeldQty} > 0 OR ${workOrderOperations.status} = 'ON_HOLD')::text`,
              })
              .from(workOrderOperations)
              .where(inArray(workOrderOperations.workOrderId, woIds))
              .groupBy(workOrderOperations.workOrderId)
          : [];

      const opStatsMap = new Map(opStats.map((s) => [s.workOrderId, s]));
      const statusCounts: Record<string, number> = {};
      for (const sr of summaryRows) {
        statusCounts[sr.status] = Number(sr.cnt);
      }

      return {
        items: rows.map((r) => {
          const st = opStatsMap.get(r.workOrder.id);
          return {
            ...r.workOrder,
            operationCount: Number(st?.opCount ?? 0),
            awaitingQcOperations: Number(st?.awaitingQcCount ?? 0),
            releasedOperations: Number(st?.releasedOpsCount ?? 0),
            heldOperations: Number(st?.heldOpsCount ?? 0),
          };
        }),
        meta: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
        summary: statusCounts,
      };
    },

    async findWorkOrderById(
      orgId: string,
      workOrderId: string,
      forUpdate = false,
      tx?: DbExecutor,
    ) {
      const exec = tx ?? getDb();
      const baseQuery = exec
        .select()
        .from(productionWorkOrders)
        .where(
          and(
            eq(productionWorkOrders.id, workOrderId),
            eq(productionWorkOrders.organizationId, orgId),
          ),
        );
      const rows = await (forUpdate ? baseQuery.for('update') : baseQuery).limit(1);
      return rows[0] ?? null;
    },

    async listOperationsForWorkOrder(
      workOrderId: string,
      forUpdate = false,
      tx?: DbExecutor,
    ) {
      const exec = tx ?? getDb();
      const baseQuery = exec
        .select()
        .from(workOrderOperations)
        .where(eq(workOrderOperations.workOrderId, workOrderId))
        .orderBy(asc(workOrderOperations.operationSequence));
      return forUpdate ? baseQuery.for('update') : baseQuery;
    },

    async getWorkOrderDetail(orgId: string, workOrderId: string, tx?: DbExecutor) {
      const exec = tx ?? getDb();
      const wo = await this.findWorkOrderById(orgId, workOrderId, false, exec);
      if (!wo) return null;

      const ops = await this.listOperationsForWorkOrder(wo.id, false, exec);
      const [
        machineRows,
        empRows,
        entriesRows,
        historyRows,
        docRows,
        qcInspRows,
        qcHandoverRows,
        qcReworkRows,
      ] = await Promise.all([
        exec
          .select({
            id: machines.id,
            machineCode: machines.machineCode,
            machineName: machines.machineName,
            status: machines.status,
          })
          .from(machines),
        exec
          .select({
            id: employeeProfiles.id,
            employeeCode: employeeProfiles.employeeCode,
            firstName: employeeProfiles.firstName,
            lastName: employeeProfiles.lastName,
          })
          .from(employeeProfiles),
        exec
          .select({
            entry: workOrderProductionEntries,
            operatorEmail: users.email,
            machineCode: machines.machineCode,
            machineName: machines.machineName,
            employeeCode: employeeProfiles.employeeCode,
            empFirstName: employeeProfiles.firstName,
            empLastName: employeeProfiles.lastName,
          })
          .from(workOrderProductionEntries)
          .leftJoin(users, eq(users.id, workOrderProductionEntries.operatorUserId))
          .leftJoin(machines, eq(machines.id, workOrderProductionEntries.machineId))
          .leftJoin(employeeProfiles, eq(employeeProfiles.id, workOrderProductionEntries.employeeId))
          .where(
            and(
              eq(workOrderProductionEntries.workOrderId, wo.id),
              eq(workOrderProductionEntries.organizationId, orgId),
            ),
          )
          .orderBy(desc(workOrderProductionEntries.recordedAt)),
        exec
          .select({
            history: workOrderStatusHistory,
            changedByEmail: users.email,
          })
          .from(workOrderStatusHistory)
          .leftJoin(users, eq(users.id, workOrderStatusHistory.changedByUserId))
          .where(
            and(
              eq(workOrderStatusHistory.workOrderId, wo.id),
              eq(workOrderStatusHistory.organizationId, orgId),
            ),
          )
          .orderBy(desc(workOrderStatusHistory.changedAt)),
        exec
          .select({
            link: workOrderDocuments,
            doc: documents,
            uploadedByEmail: users.email,
          })
          .from(workOrderDocuments)
          .innerJoin(documents, eq(documents.id, workOrderDocuments.documentId))
          .leftJoin(users, eq(users.id, workOrderDocuments.attachedByUserId))
          .where(
            and(
              eq(workOrderDocuments.workOrderId, wo.id),
              eq(workOrderDocuments.organizationId, orgId),
              eq(documents.isActive, true),
            ),
          )
          .orderBy(desc(workOrderDocuments.attachedAt)),
        wo.qcWorkOrderId
          ? exec
              .select()
              .from(qualityInspections)
              .where(
                and(
                  eq(qualityInspections.workOrderId, wo.qcWorkOrderId),
                  eq(qualityInspections.organizationId, orgId),
                ),
              )
              .orderBy(desc(qualityInspections.createdAt))
          : Promise.resolve([]),
        wo.qcWorkOrderId
          ? exec
              .select()
              .from(qcPhaseHandovers)
              .where(
                and(
                  eq(qcPhaseHandovers.workOrderId, wo.qcWorkOrderId),
                  eq(qcPhaseHandovers.organizationId, orgId),
                ),
              )
              .orderBy(desc(qcPhaseHandovers.handedOverAt))
          : Promise.resolve([]),
        wo.qcWorkOrderId
          ? exec
              .select()
              .from(qualityReworkOrders)
              .where(
                and(
                  eq(qualityReworkOrders.workOrderId, wo.qcWorkOrderId),
                  eq(qualityReworkOrders.organizationId, orgId),
                ),
              )
              .orderBy(desc(qualityReworkOrders.createdAt))
          : Promise.resolve([]),
      ]);

      const machineMap = new Map(machineRows.map((m) => [m.id, m]));
      const empMap = new Map(
        empRows.map((e) => [
          e.id,
          { id: e.id, employeeCode: e.employeeCode, fullName: `${e.firstName} ${e.lastName}`.trim() },
        ]),
      );

      return {
        workOrder: wo,
        operations: ops.map((op) => ({
          ...op,
          assignedMachine: op.assignedMachineId ? (machineMap.get(op.assignedMachineId) ?? null) : null,
          assignedEmployee: op.assignedEmployeeId ? (empMap.get(op.assignedEmployeeId) ?? null) : null,
          eligibleMachines: (op.eligibleMachineIdsSnapshotJson ?? [])
            .map((mid) => machineMap.get(mid))
            .filter(Boolean),
          qcInspections: qcInspRows.filter((i) => i.phaseId === op.qcPhaseId),
          qcHandovers: qcHandoverRows.filter((h) => h.phaseId === op.qcPhaseId),
          qcReworkOrders: qcReworkRows.filter((rw) => rw.phaseId === op.qcPhaseId),
        })),
        entries: entriesRows.map((r) => ({
          ...r.entry,
          operatorName: r.operatorEmail ?? 'Operator',
          machineCode: r.machineCode,
          machineName: r.machineName,
          employeeCode: r.employeeCode,
          employeeName:
            r.empFirstName || r.empLastName
              ? `${r.empFirstName ?? ''} ${r.empLastName ?? ''}`.trim()
              : null,
        })),
        statusHistory: historyRows.map((r) => ({
          ...r.history,
          changedByName: r.changedByEmail ?? 'System',
        })),
        documents: docRows.map((d) => ({
          id: d.link.id,
          documentId: d.link.documentId,
          operationId: d.link.operationId,
          documentCategory: d.link.documentCategory,
          notes: d.link.notes,
          attachedAt: d.link.attachedAt,
          originalFilename: d.doc.originalFilename,
          mimeType: d.doc.mimeType,
          fileSizeBytes: d.doc.fileSizeBytes,
          uploadedByName: d.uploadedByEmail ?? 'User',
        })),
        qcSummary: {
          qcWorkOrderId: wo.qcWorkOrderId,
          inspections: qcInspRows,
          handovers: qcHandoverRows,
          reworkOrders: qcReworkRows,
        },
      };
    },

    async verifyEmployeeOperationSkills(
      _orgId: string,
      employeeId: string,
      requiredSkills: Array<{
        skillId: string;
        skillCode: string;
        skillName: string;
        minimumLevelId: string | null;
        minimumLevelRank: number | null;
        isMandatory: boolean;
      }>,
      todayIsoDate: string,
      tx: DbExecutor,
    ): Promise<void> {
      const mandatory = requiredSkills.filter((s) => s.isMandatory);
      if (mandatory.length === 0) return;

      const empSkills = await tx
        .select({
          skillId: employeeSkills.skillId,
          status: employeeSkills.status,
          expiryDate: employeeSkills.expiryDate,
          levelRank: skillProficiencyLevels.levelRank,
          levelName: skillProficiencyLevels.levelName,
        })
        .from(employeeSkills)
        .leftJoin(skillProficiencyLevels, eq(skillProficiencyLevels.id, employeeSkills.proficiencyLevelId))
        .where(
          and(
            eq(employeeSkills.employeeId, employeeId),
            eq(employeeSkills.status, 'VERIFIED'),
          ),
        );

      for (const req of mandatory) {
        let minRank = req.minimumLevelRank ?? null;
        if (minRank === null && req.minimumLevelId) {
          const [lvl] = await tx
            .select({ levelRank: skillProficiencyLevels.levelRank })
            .from(skillProficiencyLevels)
            .where(eq(skillProficiencyLevels.id, req.minimumLevelId))
            .limit(1);
          minRank = lvl?.levelRank ?? null;
        }

        const activeValid = empSkills.filter(
          (es) =>
            es.skillId === req.skillId &&
            (es.expiryDate === null || String(es.expiryDate) >= todayIsoDate),
        );

        if (activeValid.length === 0) {
          throw ApiError.conflict(
            `Employee does not hold active verified skill ${req.skillCode} (${req.skillName}) required for this operation`,
          );
        }

        if (minRank !== null) {
          const meetsRank = activeValid.some((es) => (es.levelRank ?? 0) >= minRank!);
          if (!meetsRank) {
            const [sk] = await tx
              .select({ code: skillDefinitions.skillCode })
              .from(skillDefinitions)
              .where(eq(skillDefinitions.id, req.skillId))
              .limit(1);
            throw ApiError.conflict(
              `Employee verified proficiency for skill ${sk?.code ?? req.skillCode} does not meet minimum required rank (${minRank})`,
            );
          }
        }
      }
    },
  };
}

export const productionRepository = createProductionRepository();
