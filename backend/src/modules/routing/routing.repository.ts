import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { getDb, schema, type DbExecutor } from '../../database/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { escapeIlikePattern } from '../rfqs/rfq.repository.js';
import type { RoutingRevisionStatus } from './routing.types.js';

const {
  bomHeaders,
  bomRevisions,
  documents,
  engineeringDrawingRevisions,
  machineCategories,
  machines,
  organizations,
  parts,
  qcProductionWorkOrders,
  qualityGates,
  qualityInspectionPlans,
  routingHeaders,
  routingOperationDocuments,
  routingOperationEligibleMachines,
  routingOperationSkills,
  routingOperations,
  routingProductionSnapshots,
  routingRevisions,
  skillDefinitions,
  skillProficiencyLevels,
} = schema;

function paginateMeta(page: number, limit: number, total: number): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export function mapPgRoutingError(err: unknown): never {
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
    if (constraint.includes('routing_headers_org_code_uq')) {
      throw ApiError.conflict('Routing code already exists in organization');
    }
    if (constraint.includes('routing_headers_one_active_default_uq')) {
      throw ApiError.conflict('Only one active default routing can be assigned per part');
    }
    if (constraint.includes('routing_revisions_one_active_uq')) {
      throw ApiError.conflict('Routing already has an active revision');
    }
    if (constraint.includes('routing_ops_rev_seq_uq')) {
      throw ApiError.conflict('Duplicate operationSequence within the same routing revision');
    }
    if (constraint.includes('routing_ops_rev_code_uq')) {
      throw ApiError.conflict('Duplicate operationCode within the same routing revision');
    }
    if (constraint.includes('routing_op_machines_uq')) {
      throw ApiError.conflict('Duplicate eligible machine on operation');
    }
    if (constraint.includes('routing_op_skills_uq')) {
      throw ApiError.conflict('Duplicate required skill on operation');
    }
    throw ApiError.conflict('Routing record violates a unique constraint');
  }

  if (pgCode === '23514') {
    throw ApiError.conflict(message || 'Routing record violates a database governance constraint');
  }

  if (pgCode === '23503') {
    throw ApiError.badRequest('Referenced part, BOM, machine, skill, quality gate, or document not found');
  }

  throw err;
}

export function createRoutingRepository() {
  return {
    async resolveOrganizationScope(organizationId?: string | null, tx?: DbExecutor) {
      const db = tx ?? getDb();
      if (organizationId) {
        const [org] = await db
          .select({ id: organizations.id, name: organizations.name, timezone: organizations.timezone })
          .from(organizations)
          .where(eq(organizations.id, organizationId))
          .limit(1);
        if (!org) throw ApiError.notFound('Organization not found');
        return org;
      }

      const [primary] = await db
        .select({ id: organizations.id, name: organizations.name, timezone: organizations.timezone })
        .from(organizations)
        .orderBy(asc(organizations.createdAt))
        .limit(1);
      if (!primary) throw ApiError.notFound('Primary organization not found');
      return primary;
    },

    async getLookupCatalog(orgId: string, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const [partRows, bomRows, categoryRows, machineRows, skillRows, levelRows, gateRows, planRows] =
        await Promise.all([
          db
            .select({
              id: parts.id,
              partNumber: parts.partNumber,
              partDescription: parts.partDescription,
              itemType: parts.itemType,
              uom: parts.uom,
              isActive: parts.isActive,
            })
            .from(parts)
            .where(eq(parts.isActive, true))
            .orderBy(asc(parts.partNumber))
            .limit(500),
          db
            .select({
              id: bomHeaders.id,
              bomNumber: bomHeaders.bomNumber,
              parentPartId: bomHeaders.parentPartId,
              activeRevisionId: bomHeaders.activeRevisionId,
              isActive: bomHeaders.isActive,
            })
            .from(bomHeaders)
            .where(eq(bomHeaders.isActive, true))
            .orderBy(asc(bomHeaders.bomNumber))
            .limit(500),
          db
            .select({
              id: machineCategories.id,
              code: machineCategories.code,
              name: machineCategories.name,
              sortOrder: machineCategories.sortOrder,
            })
            .from(machineCategories)
            .where(eq(machineCategories.isActive, true))
            .orderBy(asc(machineCategories.sortOrder), asc(machineCategories.name)),
          db
            .select({
              id: machines.id,
              machineCode: machines.machineCode,
              machineName: machines.machineName,
              categoryId: machines.categoryId,
              status: machines.status,
              isActive: machines.isActive,
            })
            .from(machines)
            .where(eq(machines.isActive, true))
            .orderBy(asc(machines.machineCode)),
          db
            .select({
              id: skillDefinitions.id,
              skillCode: skillDefinitions.skillCode,
              skillName: skillDefinitions.skillName,
              proficiencyScaleId: skillDefinitions.proficiencyScaleId,
              isActive: skillDefinitions.isActive,
            })
            .from(skillDefinitions)
            .where(eq(skillDefinitions.isActive, true))
            .orderBy(asc(skillDefinitions.skillCode)),
          db
            .select({
              id: skillProficiencyLevels.id,
              scaleId: skillProficiencyLevels.scaleId,
              levelRank: skillProficiencyLevels.levelRank,
              levelCode: skillProficiencyLevels.levelCode,
              levelName: skillProficiencyLevels.levelName,
            })
            .from(skillProficiencyLevels)
            .where(eq(skillProficiencyLevels.isActive, true))
            .orderBy(asc(skillProficiencyLevels.levelRank)),
          db
            .select({
              id: qualityGates.id,
              gateCode: qualityGates.gateCode,
              gateName: qualityGates.gateName,
              checkpointType: qualityGates.checkpointType,
              inspectionPlanId: qualityGates.inspectionPlanId,
              isActive: qualityGates.isActive,
            })
            .from(qualityGates)
            .where(and(eq(qualityGates.organizationId, orgId), eq(qualityGates.isActive, true)))
            .orderBy(asc(qualityGates.gateCode)),
          db
            .select({
              id: qualityInspectionPlans.id,
              planCode: qualityInspectionPlans.planCode,
              title: qualityInspectionPlans.title,
              checkpointType: qualityInspectionPlans.checkpointType,
              revisionNumber: qualityInspectionPlans.revisionNumber,
              isActive: qualityInspectionPlans.isActive,
            })
            .from(qualityInspectionPlans)
            .where(
              and(
                eq(qualityInspectionPlans.organizationId, orgId),
                eq(qualityInspectionPlans.isActive, true),
              ),
            )
            .orderBy(asc(qualityInspectionPlans.planCode)),
        ]);

      return {
        parts: partRows,
        boms: bomRows,
        machineCategories: categoryRows,
        machines: machineRows,
        skills: skillRows,
        proficiencyLevels: levelRows,
        qualityGates: gateRows,
        inspectionPlans: planRows,
      };
    },

    async listRoutings(
      orgId: string,
      filters: {
        page: number;
        limit: number;
        search?: string;
        partId?: string;
        status?: RoutingRevisionStatus;
        effectiveState?: 'ALL' | 'CURRENT' | 'FUTURE' | 'EXPIRED';
        isActive?: boolean;
      },
      todayIso: string,
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const conds: SQL[] = [eq(routingHeaders.organizationId, orgId)];
      if (filters.partId) conds.push(eq(routingHeaders.partId, filters.partId));
      if (typeof filters.isActive === 'boolean') {
        conds.push(eq(routingHeaders.isActive, filters.isActive));
      }
      if (filters.search) {
        const p = `%${escapeIlikePattern(filters.search)}%`;
        conds.push(
          or(
            ilike(routingHeaders.routingCode, p),
            ilike(routingHeaders.routingName, p),
            ilike(parts.partNumber, p),
            ilike(parts.partDescription, p),
          )!,
        );
      }

      const headers = await db
        .select({
          header: routingHeaders,
          partNumber: parts.partNumber,
          partDescription: parts.partDescription,
          partUom: parts.uom,
          partItemType: parts.itemType,
          bomNumber: bomHeaders.bomNumber,
        })
        .from(routingHeaders)
        .innerJoin(parts, eq(routingHeaders.partId, parts.id))
        .leftJoin(bomHeaders, eq(routingHeaders.bomId, bomHeaders.id))
        .where(and(...conds))
        .orderBy(desc(routingHeaders.updatedAt), asc(routingHeaders.routingCode));

      const routingIds = headers.map((h) => h.header.id);
      const revRows =
        routingIds.length > 0
          ? await db
              .select()
              .from(routingRevisions)
              .where(inArray(routingRevisions.routingId, routingIds))
              .orderBy(desc(routingRevisions.revisionNumber))
          : [];

      const opCounts =
        revRows.length > 0
          ? await db
              .select({
                routingRevisionId: routingOperations.routingRevisionId,
                opCount: sql<number>`count(*)::int`,
                qcOpCount: sql<number>`count(*) FILTER (WHERE ${routingOperations.isQcRequired} = true)::int`,
              })
              .from(routingOperations)
              .where(
                and(
                  inArray(
                    routingOperations.routingRevisionId,
                    revRows.map((r) => r.id),
                  ),
                  eq(routingOperations.isActive, true),
                ),
              )
              .groupBy(routingOperations.routingRevisionId)
          : [];

      const opCountMap = new Map(opCounts.map((c) => [c.routingRevisionId, c]));

      const enriched = headers
        .map((row) => {
          const allRevs = revRows.filter((r) => r.routingId === row.header.id);
          const displayRev =
            allRevs.find((r) => r.id === row.header.activeRevisionId) ??
            allRevs.find((r) => r.status === 'ACTIVE') ??
            allRevs[0] ??
            null;
          const counts = displayRev ? opCountMap.get(displayRev.id) : undefined;
          let effectiveStatus: 'CURRENT' | 'FUTURE' | 'EXPIRED' | 'UNSCHEDULED' = 'UNSCHEDULED';
          if (displayRev) {
            if (displayRev.effectiveFrom && displayRev.effectiveFrom > todayIso) {
              effectiveStatus = 'FUTURE';
            } else if (displayRev.effectiveTo && displayRev.effectiveTo < todayIso) {
              effectiveStatus = 'EXPIRED';
            } else if (displayRev.status === 'ACTIVE' || displayRev.status === 'APPROVED') {
              effectiveStatus = 'CURRENT';
            }
          }
          return {
            ...row.header,
            partNumber: row.partNumber,
            partDescription: row.partDescription,
            partUom: row.partUom,
            partItemType: row.partItemType,
            bomNumber: row.bomNumber,
            latestRevision: displayRev,
            revisionCount: allRevs.length,
            operationCount: counts?.opCount ?? 0,
            qcOperationCount: counts?.qcOpCount ?? 0,
            effectiveStatus,
          };
        })
        .filter((item) => {
          if (filters.status) {
            const matchesAny =
              item.latestRevision?.status === filters.status ||
              revRows.some(
                (r) => r.routingId === item.id && r.status === filters.status,
              );
            if (!matchesAny) return false;
          }
          if (filters.effectiveState && filters.effectiveState !== 'ALL') {
            if (item.effectiveStatus !== filters.effectiveState) return false;
          }
          return true;
        });

      const total = enriched.length;
      const offset = (filters.page - 1) * filters.limit;
      const items = enriched.slice(offset, offset + filters.limit);

      return { items, meta: paginateMeta(filters.page, filters.limit, total) };
    },

    async findRoutingHeaderById(
      orgId: string,
      routingId: string,
      forUpdate = false,
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const q = db
        .select()
        .from(routingHeaders)
        .where(and(eq(routingHeaders.id, routingId), eq(routingHeaders.organizationId, orgId)))
        .limit(1);
      const [row] = forUpdate ? await q.for('update') : await q;
      return row ?? null;
    },

    async findRoutingRevisionById(
      orgId: string,
      routingId: string,
      revisionId: string,
      forUpdate = false,
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const q = db
        .select()
        .from(routingRevisions)
        .where(
          and(
            eq(routingRevisions.id, revisionId),
            eq(routingRevisions.routingId, routingId),
            eq(routingRevisions.organizationId, orgId),
          ),
        )
        .limit(1);
      const [row] = forUpdate ? await q.for('update') : await q;
      return row ?? null;
    },

    async listOperationsForRevision(revisionId: string, tx?: DbExecutor) {
      const db = tx ?? getDb();
      const ops = await db
        .select({
          op: routingOperations,
          machineCategoryCode: machineCategories.code,
          machineCategoryName: machineCategories.name,
          qualityGateCode: qualityGates.gateCode,
          qualityGateName: qualityGates.gateName,
          inspectionPlanCode: qualityInspectionPlans.planCode,
          inspectionPlanTitle: qualityInspectionPlans.title,
        })
        .from(routingOperations)
        .leftJoin(machineCategories, eq(routingOperations.machineCategoryId, machineCategories.id))
        .leftJoin(qualityGates, eq(routingOperations.qualityGateId, qualityGates.id))
        .leftJoin(
          qualityInspectionPlans,
          eq(routingOperations.inspectionPlanId, qualityInspectionPlans.id),
        )
        .where(eq(routingOperations.routingRevisionId, revisionId))
        .orderBy(asc(routingOperations.operationSequence));

      if (ops.length === 0) return [];
      const opIds = ops.map((o) => o.op.id);

      const [opMachines, opSkills, opDocs] = await Promise.all([
        db
          .select({
            row: routingOperationEligibleMachines,
            machineCode: machines.machineCode,
            machineName: machines.machineName,
            machineStatus: machines.status,
            machineCategoryId: machines.categoryId,
            machineIsActive: machines.isActive,
          })
          .from(routingOperationEligibleMachines)
          .innerJoin(machines, eq(routingOperationEligibleMachines.machineId, machines.id))
          .where(inArray(routingOperationEligibleMachines.routingOperationId, opIds))
          .orderBy(desc(routingOperationEligibleMachines.isPreferred), asc(machines.machineCode)),
        db
          .select({
            row: routingOperationSkills,
            skillCode: skillDefinitions.skillCode,
            skillName: skillDefinitions.skillName,
            levelCode: skillProficiencyLevels.levelCode,
            levelName: skillProficiencyLevels.levelName,
          })
          .from(routingOperationSkills)
          .innerJoin(skillDefinitions, eq(routingOperationSkills.skillId, skillDefinitions.id))
          .leftJoin(
            skillProficiencyLevels,
            eq(routingOperationSkills.minimumLevelId, skillProficiencyLevels.id),
          )
          .where(inArray(routingOperationSkills.routingOperationId, opIds))
          .orderBy(asc(skillDefinitions.skillCode)),
        db
          .select({
            row: routingOperationDocuments,
            originalFilename: documents.originalFilename,
            mimeType: documents.mimeType,
            drawingRevisionCode: engineeringDrawingRevisions.revisionCode,
          })
          .from(routingOperationDocuments)
          .innerJoin(documents, eq(routingOperationDocuments.documentId, documents.id))
          .leftJoin(
            engineeringDrawingRevisions,
            eq(routingOperationDocuments.drawingRevisionId, engineeringDrawingRevisions.id),
          )
          .where(inArray(routingOperationDocuments.routingOperationId, opIds))
          .orderBy(desc(routingOperationDocuments.attachedAt)),
      ]);

      return ops.map((item) => ({
        ...item.op,
        machineCategoryCode: item.machineCategoryCode,
        machineCategoryName: item.machineCategoryName,
        qualityGateCode: item.qualityGateCode,
        qualityGateName: item.qualityGateName,
        inspectionPlanCode: item.inspectionPlanCode,
        inspectionPlanTitle: item.inspectionPlanTitle,
        eligibleMachines: opMachines
          .filter((m) => m.row.routingOperationId === item.op.id)
          .map((m) => ({
            ...m.row,
            machineCode: m.machineCode,
            machineName: m.machineName,
            machineStatus: m.machineStatus,
            machineCategoryId: m.machineCategoryId,
            machineIsActive: m.machineIsActive,
          })),
        requiredSkills: opSkills
          .filter((s) => s.row.routingOperationId === item.op.id)
          .map((s) => ({
            ...s.row,
            skillCode: s.skillCode,
            skillName: s.skillName,
            levelCode: s.levelCode,
            levelName: s.levelName,
          })),
        documents: opDocs
          .filter((d) => d.row.routingOperationId === item.op.id)
          .map((d) => ({
            ...d.row,
            originalFilename: d.originalFilename,
            mimeType: d.mimeType,
            drawingRevisionCode: d.drawingRevisionCode,
          })),
      }));
    },

    async findRoutingDetail(
      orgId: string,
      routingId: string,
      selectedRevisionId?: string,
      tx?: DbExecutor,
    ) {
      const db = tx ?? getDb();
      const [row] = await db
        .select({
          header: routingHeaders,
          partNumber: parts.partNumber,
          partDescription: parts.partDescription,
          partUom: parts.uom,
          partItemType: parts.itemType,
          bomNumber: bomHeaders.bomNumber,
        })
        .from(routingHeaders)
        .innerJoin(parts, eq(routingHeaders.partId, parts.id))
        .leftJoin(bomHeaders, eq(routingHeaders.bomId, bomHeaders.id))
        .where(and(eq(routingHeaders.id, routingId), eq(routingHeaders.organizationId, orgId)))
        .limit(1);
      if (!row) return null;

      const revisions = await db
        .select({
          revision: routingRevisions,
          bomRevisionNumber: bomRevisions.revisionNumber,
        })
        .from(routingRevisions)
        .leftJoin(bomRevisions, eq(routingRevisions.bomRevisionId, bomRevisions.id))
        .where(eq(routingRevisions.routingId, routingId))
        .orderBy(desc(routingRevisions.revisionNumber));

      const flatRevs = revisions.map((r) => ({
        ...r.revision,
        bomRevisionNumber: r.bomRevisionNumber,
      }));

      const activeRev =
        (selectedRevisionId ? flatRevs.find((r) => r.id === selectedRevisionId) : undefined) ??
        flatRevs.find((r) => r.id === row.header.activeRevisionId) ??
        flatRevs.find((r) => r.status === 'ACTIVE') ??
        flatRevs[0] ??
        null;

      const [operations, revisionDocuments, snapshots] = await Promise.all([
        activeRev ? this.listOperationsForRevision(activeRev.id, db) : Promise.resolve([]),
        activeRev
          ? db
              .select({
                row: routingOperationDocuments,
                originalFilename: documents.originalFilename,
                mimeType: documents.mimeType,
                drawingRevisionCode: engineeringDrawingRevisions.revisionCode,
              })
              .from(routingOperationDocuments)
              .innerJoin(documents, eq(routingOperationDocuments.documentId, documents.id))
              .leftJoin(
                engineeringDrawingRevisions,
                eq(routingOperationDocuments.drawingRevisionId, engineeringDrawingRevisions.id),
              )
              .where(eq(routingOperationDocuments.routingRevisionId, activeRev.id))
              .orderBy(desc(routingOperationDocuments.attachedAt))
          : Promise.resolve([]),
        db
          .select({
            snapshot: routingProductionSnapshots,
            workOrderNumber: qcProductionWorkOrders.workOrderNumber,
            workOrderStatus: qcProductionWorkOrders.status,
            plannedQty: qcProductionWorkOrders.plannedQty,
          })
          .from(routingProductionSnapshots)
          .innerJoin(
            qcProductionWorkOrders,
            eq(routingProductionSnapshots.workOrderId, qcProductionWorkOrders.id),
          )
          .where(eq(routingProductionSnapshots.routingId, routingId))
          .orderBy(desc(routingProductionSnapshots.capturedAt))
          .limit(25),
      ]);

      return {
        routing: {
          ...row.header,
          partNumber: row.partNumber,
          partDescription: row.partDescription,
          partUom: row.partUom,
          partItemType: row.partItemType,
          bomNumber: row.bomNumber,
        },
        revisions: flatRevs,
        selectedRevision: activeRev,
        operations,
        documents: revisionDocuments.map((d) => ({
          ...d.row,
          originalFilename: d.originalFilename,
          mimeType: d.mimeType,
          drawingRevisionCode: d.drawingRevisionCode,
        })),
        productionSnapshots: snapshots.map((s) => ({
          ...s.snapshot,
          workOrderNumber: s.workOrderNumber,
          workOrderStatus: s.workOrderStatus,
          plannedQty: s.plannedQty,
        })),
      };
    },

    mapPgRoutingError,
  };
}

export const routingRepository = createRoutingRepository();
