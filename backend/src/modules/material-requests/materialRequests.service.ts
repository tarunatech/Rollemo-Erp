import { and, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import {
  inventoryIssues,
  inventoryReservations,
  materialRequestHistory,
  materialRequestLines,
  materialRequests,
  mrpPlanRuns,
  mrpShortages,
  parts,
  productionWorkOrders,
  rawMaterialSizes,
  rawMaterials,
} from '../../database/schema/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { formatQty4, parseQty4 } from '../inventory/inventory.decimal.js';
import {
  allocateMaterialRequestNumber,
  materialRequestsRepository,
} from './materialRequests.repository.js';
import type {
  CreateFromMrpInput,
  CreateMaterialRequestInput,
  FulfillMaterialRequestInput,
  ListMaterialRequestsParams,
  MaterialRequestActorContext,
  MaterialRequestLineInput,
  MaterialRequestLineStatus,
  MaterialRequestStatus,
  ReviewMaterialRequestInput,
  UpdateMaterialRequestInput,
} from './materialRequests.types.js';

function mapPgError(err: unknown): never {
  if (err instanceof ApiError) throw err;
  const pgErr =
    (err as { cause?: { code?: string; message?: string }; code?: string; message?: string })
      ?.cause ?? (err as { code?: string; message?: string });
  if (pgErr?.code === '23505') {
    throw ApiError.conflict('Duplicate material request number or idempotency key');
  }
  if (pgErr?.code === '23514') {
    throw ApiError.conflict(pgErr?.message || 'Material request constraint violation');
  }
  if (pgErr?.code === '23503') {
    throw ApiError.badRequest(pgErr?.message || 'Referenced record does not exist');
  }
  throw err;
}

function isSuperAdmin(actor: MaterialRequestActorContext): boolean {
  return actor.roleCodes.includes('SUPER_ADMIN') || actor.permissions.includes('*');
}

async function resolveLinePayloads(
  tx: DatabaseTransaction,
  orgId: string,
  lines: MaterialRequestLineInput[],
) {
  const partIds = lines
    .filter((l) => l.itemKind === 'PART' && l.partId)
    .map((l) => l.partId!);
  const sizeIds = lines
    .filter((l) => l.itemKind === 'RAW_MATERIAL_SIZE' && l.rawMaterialSizeId)
    .map((l) => l.rawMaterialSizeId!);

  const [partRows, rmRows] = await Promise.all([
    partIds.length > 0
      ? tx.select().from(parts).where(inArray(parts.id, partIds))
      : Promise.resolve([]),
    sizeIds.length > 0
      ? tx
          .select({
            sizeId: rawMaterialSizes.id,
            rawMaterialId: rawMaterials.id,
            materialGrade: rawMaterials.materialGrade,
            sizeLabel: rawMaterialSizes.sizeLabel,
          })
          .from(rawMaterialSizes)
          .innerJoin(rawMaterials, eq(rawMaterials.id, rawMaterialSizes.rawMaterialId))
          .where(inArray(rawMaterialSizes.id, sizeIds))
      : Promise.resolve([]),
  ]);

  const partMap = new Map(partRows.map((p) => [p.id, p]));
  const rmMap = new Map(rmRows.map((r) => [r.sizeId, r]));

  const itemKeys = lines.map((l) =>
    l.itemKind === 'PART' ? `PART:${l.partId}` : `RMS:${l.rawMaterialSizeId}`,
  );
  const availMap = await materialRequestsRepository.computeAvailableQtyByItemKey(orgId, itemKeys, tx);

  return lines.map((l, idx) => {
    const req4 = parseQty4(l.requestedQty, 'requestedQty');
    if (req4 <= 0n) {
      throw ApiError.badRequest(`Line ${idx + 1}: requestedQty must be greater than zero`);
    }
    if (l.itemKind === 'PART') {
      const p = partMap.get(l.partId!);
      if (!p || !p.isActive) {
        throw ApiError.badRequest(`Line ${idx + 1}: referenced part does not exist or is inactive`);
      }
      const key = `PART:${p.id}`;
      const inv = availMap.get(key);
      return {
        lineNumber: idx + 1,
        itemKind: 'PART' as const,
        itemConfigId: inv?.itemConfigId ?? null,
        partId: p.id,
        rawMaterialId: null,
        rawMaterialSizeId: null,
        itemKey: key,
        itemCodeSnapshot: p.partNumber,
        itemNameSnapshot: p.partDescription,
        uom: l.uom.trim().toUpperCase(),
        requestedQty: formatQty4(req4),
        availableQtySnapshot: inv?.availableQty ?? '0.0000',
        requiredByDate: l.requiredByDate ?? null,
        remarks: l.remarks?.trim() || null,
      };
    }

    const rm = rmMap.get(l.rawMaterialSizeId!);
    if (!rm || rm.rawMaterialId !== l.rawMaterialId) {
      throw ApiError.badRequest(
        `Line ${idx + 1}: rawMaterialSizeId does not belong to rawMaterialId`,
      );
    }
    const key = `RMS:${rm.sizeId}`;
    const inv = availMap.get(key);
    return {
      lineNumber: idx + 1,
      itemKind: 'RAW_MATERIAL_SIZE' as const,
      itemConfigId: inv?.itemConfigId ?? null,
      partId: null,
      rawMaterialId: rm.rawMaterialId,
      rawMaterialSizeId: rm.sizeId,
      itemKey: key,
      itemCodeSnapshot: rm.materialGrade,
      itemNameSnapshot: `${rm.materialGrade} ${rm.sizeLabel}`.trim(),
      uom: l.uom.trim().toUpperCase(),
      requestedQty: formatQty4(req4),
      availableQtySnapshot: inv?.availableQty ?? '0.0000',
      requiredByDate: l.requiredByDate ?? null,
      remarks: l.remarks?.trim() || null,
    };
  });
}

async function recordHistory(
  tx: DatabaseTransaction,
  params: {
    orgId: string;
    materialRequestId: string;
    action: string;
    fromStatus: MaterialRequestStatus | null;
    toStatus: MaterialRequestStatus;
    actorUserId: string;
    notes?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  await tx.insert(materialRequestHistory).values({
    organizationId: params.orgId,
    materialRequestId: params.materialRequestId,
    action: params.action,
    fromStatus: params.fromStatus,
    toStatus: params.toStatus,
    actorUserId: params.actorUserId,
    notes: params.notes?.trim() || null,
    metadataJson: params.metadata ?? {},
  });
}

export const materialRequestsService = {
  async getDashboard(actor: MaterialRequestActorContext) {
    const org = await materialRequestsRepository.resolveOrganizationScope(actor.organizationId);
    const counts = await withTransaction(async (tx) => {
      const rows = await tx
        .select({
          status: materialRequests.status,
          cnt: sql<string>`count(*)::text`,
        })
        .from(materialRequests)
        .where(eq(materialRequests.organizationId, org.id))
        .groupBy(materialRequests.status);
      return rows;
    });
    const byStatus = new Map(counts.map((r) => [r.status, Number(r.cnt)]));
    const totalRequests = counts.reduce((s, r) => s + Number(r.cnt), 0);
    const recent = await materialRequestsRepository.list(org.id, { page: 1, limit: 8 });
    return {
      totalRequests,
      draftCount: byStatus.get('DRAFT') ?? 0,
      submittedCount: byStatus.get('SUBMITTED') ?? 0,
      approvedCount:
        (byStatus.get('APPROVED') ?? 0) + (byStatus.get('PARTIALLY_APPROVED') ?? 0),
      partiallyFulfilledCount: byStatus.get('PARTIALLY_FULFILLED') ?? 0,
      fulfilledCount: byStatus.get('FULFILLED') ?? 0,
      rejectedCount: byStatus.get('REJECTED') ?? 0,
      cancelledCount: byStatus.get('CANCELLED') ?? 0,
      recentRequests: recent.items,
      procurementIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
    };
  },

  async getLookups(actor: MaterialRequestActorContext) {
    const org = await materialRequestsRepository.resolveOrganizationScope(actor.organizationId);
    return materialRequestsRepository.getLookups(org.id);
  },

  async list(actor: MaterialRequestActorContext, params: ListMaterialRequestsParams) {
    const org = await materialRequestsRepository.resolveOrganizationScope(actor.organizationId);
    return materialRequestsRepository.list(org.id, params);
  },

  async getDetail(actor: MaterialRequestActorContext, id: string) {
    const org = await materialRequestsRepository.resolveOrganizationScope(actor.organizationId);
    const detail = await materialRequestsRepository.getDetail(org.id, id);
    if (!detail) throw ApiError.notFound('Material request not found');
    return detail;
  },

  async create(actor: MaterialRequestActorContext, input: CreateMaterialRequestInput) {
    try {
      return await withTransaction(async (tx) => {
        const org = await materialRequestsRepository.resolveOrganizationScope(actor.organizationId, tx);
        if (input.idempotencyKey) {
          await materialRequestsRepository.acquireLock(tx, org.id, `idem:${input.idempotencyKey}`);
          const [existing] = await tx
            .select()
            .from(materialRequests)
            .where(
              and(
                eq(materialRequests.organizationId, org.id),
                eq(materialRequests.idempotencyKey, input.idempotencyKey),
              ),
            )
            .limit(1);
          if (existing) {
            const detail = await materialRequestsRepository.getDetail(org.id, existing.id, tx);
            return { ...detail!, idempotentHit: true };
          }
        }

        if (input.sourceType === 'WORK_ORDER' && !input.workOrderId) {
          throw ApiError.badRequest('workOrderId is required when sourceType is WORK_ORDER');
        }
        if (input.workOrderId) {
          const [wo] = await tx
            .select({ id: productionWorkOrders.id })
            .from(productionWorkOrders)
            .where(
              and(
                eq(productionWorkOrders.organizationId, org.id),
                eq(productionWorkOrders.id, input.workOrderId),
              ),
            )
            .limit(1);
          if (!wo) throw ApiError.badRequest('Referenced work order not found in this organization');
        }

        const resolvedLines = await resolveLinePayloads(tx, org.id, input.lines);
        const requestNumber = await allocateMaterialRequestNumber(tx);

        const [header] = await tx
          .insert(materialRequests)
          .values({
            organizationId: org.id,
            requestNumber,
            sourceType: input.sourceType ?? 'MANUAL',
            status: 'DRAFT',
            requestingDepartment: input.requestingDepartment.trim(),
            requestedByUserId: actor.userId,
            workOrderId: input.workOrderId ?? null,
            requiredByDate: input.requiredByDate,
            purpose: input.purpose.trim(),
            remarks: input.remarks?.trim() || null,
            procurementIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
            idempotencyKey: input.idempotencyKey ?? null,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        await tx.insert(materialRequestLines).values(
          resolvedLines.map((l) => ({
            organizationId: org.id,
            materialRequestId: header!.id,
            ...l,
          })),
        );

        await recordHistory(tx, {
          orgId: org.id,
          materialRequestId: header!.id,
          action: 'CREATED',
          fromStatus: null,
          toStatus: 'DRAFT',
          actorUserId: actor.userId,
          notes: input.remarks ?? null,
          metadata: { lineCount: resolvedLines.length, sourceType: header!.sourceType },
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'MATERIAL_REQUEST_CREATED',
            module: 'material_requests',
            entityType: 'material_request',
            entityId: header!.id,
            updatedValues: { requestNumber, lineCount: resolvedLines.length },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        const detail = await materialRequestsRepository.getDetail(org.id, header!.id, tx);
        return { ...detail!, idempotentHit: false };
      });
    } catch (err) {
      mapPgError(err);
    }
  },

  async createFromMrp(actor: MaterialRequestActorContext, input: CreateFromMrpInput) {
    try {
      return await withTransaction(async (tx) => {
        const org = await materialRequestsRepository.resolveOrganizationScope(actor.organizationId, tx);
        if (input.idempotencyKey) {
          await materialRequestsRepository.acquireLock(tx, org.id, `idem:${input.idempotencyKey}`);
          const [existing] = await tx
            .select()
            .from(materialRequests)
            .where(
              and(
                eq(materialRequests.organizationId, org.id),
                eq(materialRequests.idempotencyKey, input.idempotencyKey),
              ),
            )
            .limit(1);
          if (existing) {
            const detail = await materialRequestsRepository.getDetail(org.id, existing.id, tx);
            return { ...detail!, idempotentHit: true };
          }
        }

        await materialRequestsRepository.acquireLock(tx, org.id, `mrp:${input.mrpPlanRunId}`);
        // M14-05: Lock each shortage ID in sorted order to serialize overlapping conversions safely.
        const sortedShortageLocks = Array.from(
          new Set(input.shortageSelections.map((s) => s.mrpShortageId)),
        ).sort();
        for (const sid of sortedShortageLocks) {
          await materialRequestsRepository.acquireLock(tx, org.id, `mrp_shortage:${sid}`);
        }

        const [run] = await tx
          .select()
          .from(mrpPlanRuns)
          .where(
            and(eq(mrpPlanRuns.organizationId, org.id), eq(mrpPlanRuns.id, input.mrpPlanRunId)),
          )
          .limit(1);
        if (!run) throw ApiError.notFound('MRP plan run not found');

        const shortageIds = Array.from(new Set(input.shortageSelections.map((s) => s.mrpShortageId)));
        if (shortageIds.length !== input.shortageSelections.length) {
          throw ApiError.badRequest('Duplicate mrpShortageId in shortageSelections');
        }

        const shortages = await tx
          .select()
          .from(mrpShortages)
          .where(
            and(
              eq(mrpShortages.organizationId, org.id),
              eq(mrpShortages.planRunId, run.id),
              inArray(mrpShortages.id, shortageIds),
            ),
          )
          .for('update');
        if (shortages.length !== shortageIds.length) {
          throw ApiError.badRequest('One or more selected MRP shortages do not belong to this run');
        }

        // Prevent duplicate/over-requesting against active non-cancelled/non-rejected MR lines
        const activeMrLines = await tx
          .select({
            mrpShortageId: materialRequestLines.mrpShortageId,
            requestedQty: materialRequestLines.requestedQty,
            mrStatus: materialRequests.status,
          })
          .from(materialRequestLines)
          .innerJoin(
            materialRequests,
            eq(materialRequests.id, materialRequestLines.materialRequestId),
          )
          .where(
            and(
              eq(materialRequestLines.organizationId, org.id),
              inArray(materialRequestLines.mrpShortageId, shortageIds),
              notInArray(materialRequests.status, ['CANCELLED', 'REJECTED']),
            ),
          );

        const alreadyRequestedByShortage = new Map<string, bigint>();
        for (const al of activeMrLines) {
          if (!al.mrpShortageId) continue;
          alreadyRequestedByShortage.set(
            al.mrpShortageId,
            (alreadyRequestedByShortage.get(al.mrpShortageId) ?? 0n) + parseQty4(al.requestedQty),
          );
        }

        const shortageMap = new Map(shortages.map((s) => [s.id, s]));
        const availMap = await materialRequestsRepository.computeAvailableQtyByItemKey(
          org.id,
          shortages.map((s) => s.itemKey),
          tx,
        );

        const linePayloads = input.shortageSelections.map((sel, idx) => {
          const sh = shortageMap.get(sel.mrpShortageId)!;
          if (sh.status === 'RESOLVED') {
            throw ApiError.conflict(`MRP shortage ${sh.itemCodeSnapshot} is already resolved`);
          }
          const req4 = parseQty4(sel.requestedQty, 'requestedQty');
          const shQty4 = parseQty4(sh.shortageQty);
          const already4 = alreadyRequestedByShortage.get(sh.id) ?? 0n;
          const remaining4 = shQty4 > already4 ? shQty4 - already4 : 0n;
          if (req4 > remaining4) {
            throw ApiError.conflict(
              `Requested quantity (${formatQty4(req4)}) exceeds remaining unrequested shortage (${formatQty4(remaining4)}) for ${sh.itemCodeSnapshot}`,
            );
          }

          const isPart = sh.itemKey.startsWith('PART:');
          const rawId = sh.itemKey.split(':')[1] ?? null;
          const inv = availMap.get(sh.itemKey);
          return {
            lineNumber: idx + 1,
            itemKind: isPart ? ('PART' as const) : ('RAW_MATERIAL_SIZE' as const),
            itemConfigId: sh.itemConfigId ?? inv?.itemConfigId ?? null,
            partId: isPart ? rawId : null,
            rawMaterialId: null as string | null,
            rawMaterialSizeId: !isPart ? rawId : null,
            itemKey: sh.itemKey,
            itemCodeSnapshot: sh.itemCodeSnapshot,
            itemNameSnapshot: sh.itemNameSnapshot,
            uom: sh.baseUom,
            requestedQty: formatQty4(req4),
            availableQtySnapshot: inv?.availableQty ?? '0.0000',
            mrpShortageId: sh.id,
            mrpRequirementId: sh.requirementId,
            requiredByDate: sh.requiredByDate ?? input.requiredByDate,
            remarks: sel.remarks?.trim() || null,
          };
        });

        // Resolve parent rawMaterialId for RAW_MATERIAL_SIZE shortages so XOR CHECK passes cleanly
        const sizeIds = linePayloads
          .filter((l) => l.itemKind === 'RAW_MATERIAL_SIZE' && l.rawMaterialSizeId)
          .map((l) => l.rawMaterialSizeId!);
        if (sizeIds.length > 0) {
          const rmsRows = await tx
            .select({ id: rawMaterialSizes.id, rawMaterialId: rawMaterialSizes.rawMaterialId })
            .from(rawMaterialSizes)
            .where(inArray(rawMaterialSizes.id, sizeIds));
          const rmBySize = new Map(rmsRows.map((r) => [r.id, r.rawMaterialId]));
          for (const lp of linePayloads) {
            if (lp.itemKind === 'RAW_MATERIAL_SIZE' && lp.rawMaterialSizeId) {
              lp.rawMaterialId = rmBySize.get(lp.rawMaterialSizeId) ?? null;
              if (!lp.rawMaterialId) {
                throw ApiError.badRequest(
                  `Raw material parent missing for shortage item ${lp.itemCodeSnapshot}`,
                );
              }
            }
          }
        }

        const requestNumber = await allocateMaterialRequestNumber(tx);
        const [header] = await tx
          .insert(materialRequests)
          .values({
            organizationId: org.id,
            requestNumber,
            sourceType: 'MRP_SHORTAGE',
            status: 'DRAFT',
            requestingDepartment: input.requestingDepartment.trim(),
            requestedByUserId: actor.userId,
            mrpPlanId: run.planId,
            mrpPlanRunId: run.id,
            requiredByDate: input.requiredByDate,
            purpose: input.purpose.trim(),
            remarks: input.remarks?.trim() || null,
            procurementIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
            idempotencyKey: input.idempotencyKey ?? null,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        await tx.insert(materialRequestLines).values(
          linePayloads.map((l) => ({
            organizationId: org.id,
            materialRequestId: header!.id,
            ...l,
          })),
        );

        await recordHistory(tx, {
          orgId: org.id,
          materialRequestId: header!.id,
          action: 'CREATED_FROM_MRP',
          fromStatus: null,
          toStatus: 'DRAFT',
          actorUserId: actor.userId,
          notes: input.remarks ?? null,
          metadata: { mrpPlanId: run.planId, mrpPlanRunId: run.id, lineCount: linePayloads.length },
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'MATERIAL_REQUEST_CREATED_FROM_MRP',
            module: 'material_requests',
            entityType: 'material_request',
            entityId: header!.id,
            updatedValues: { requestNumber, mrpPlanRunId: run.id, lineCount: linePayloads.length },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        const detail = await materialRequestsRepository.getDetail(org.id, header!.id, tx);
        return { ...detail!, idempotentHit: false };
      });
    } catch (err) {
      mapPgError(err);
    }
  },

  async updateDraft(
    actor: MaterialRequestActorContext,
    id: string,
    input: UpdateMaterialRequestInput,
  ) {
    try {
      return await withTransaction(async (tx) => {
        const org = await materialRequestsRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [header] = await tx
          .select()
          .from(materialRequests)
          .where(and(eq(materialRequests.organizationId, org.id), eq(materialRequests.id, id)))
          .for('update')
          .limit(1);
        if (!header) throw ApiError.notFound('Material request not found');
        if (header.status !== 'DRAFT') {
          throw ApiError.conflict(`Only DRAFT material requests can be edited (current: ${header.status})`);
        }

        await tx
          .update(materialRequests)
          .set({
            ...(input.requestingDepartment
              ? { requestingDepartment: input.requestingDepartment.trim() }
              : {}),
            ...(input.requiredByDate ? { requiredByDate: input.requiredByDate } : {}),
            ...(input.purpose ? { purpose: input.purpose.trim() } : {}),
            ...(input.remarks !== undefined ? { remarks: input.remarks?.trim() || null } : {}),
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(materialRequests.id, header.id));

        if (input.lines) {
          const resolved = await resolveLinePayloads(tx, org.id, input.lines);
          await tx
            .delete(materialRequestLines)
            .where(eq(materialRequestLines.materialRequestId, header.id));
          await tx.insert(materialRequestLines).values(
            resolved.map((l) => ({
              organizationId: org.id,
              materialRequestId: header.id,
              ...l,
            })),
          );
        }

        await recordHistory(tx, {
          orgId: org.id,
          materialRequestId: header.id,
          action: 'UPDATED',
          fromStatus: 'DRAFT',
          toStatus: 'DRAFT',
          actorUserId: actor.userId,
        });

        return (await materialRequestsRepository.getDetail(org.id, header.id, tx))!;
      });
    } catch (err) {
      mapPgError(err);
    }
  },

  async submit(actor: MaterialRequestActorContext, id: string, notes?: string | null) {
    try {
      return await withTransaction(async (tx) => {
        const org = await materialRequestsRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [header] = await tx
          .select()
          .from(materialRequests)
          .where(and(eq(materialRequests.organizationId, org.id), eq(materialRequests.id, id)))
          .for('update')
          .limit(1);
        if (!header) throw ApiError.notFound('Material request not found');
        if (header.status !== 'DRAFT') {
          throw ApiError.conflict(`Only DRAFT material requests can be submitted (current: ${header.status})`);
        }

        await tx
          .update(materialRequests)
          .set({
            status: 'SUBMITTED',
            submittedByUserId: actor.userId,
            submittedAt: new Date(),
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(materialRequests.id, header.id));

        await recordHistory(tx, {
          orgId: org.id,
          materialRequestId: header.id,
          action: 'SUBMITTED',
          fromStatus: 'DRAFT',
          toStatus: 'SUBMITTED',
          actorUserId: actor.userId,
          notes,
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'MATERIAL_REQUEST_SUBMITTED',
            module: 'material_requests',
            entityType: 'material_request',
            entityId: header.id,
            updatedValues: { requestNumber: header.requestNumber, status: 'SUBMITTED' },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return (await materialRequestsRepository.getDetail(org.id, header.id, tx))!;
      });
    } catch (err) {
      mapPgError(err);
    }
  },

  async review(
    actor: MaterialRequestActorContext,
    id: string,
    input: ReviewMaterialRequestInput,
  ) {
    try {
      return await withTransaction(async (tx) => {
        const org = await materialRequestsRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [header] = await tx
          .select()
          .from(materialRequests)
          .where(and(eq(materialRequests.organizationId, org.id), eq(materialRequests.id, id)))
          .for('update')
          .limit(1);
        if (!header) throw ApiError.notFound('Material request not found');
        if (header.status !== 'SUBMITTED') {
          throw ApiError.conflict(
            `Only SUBMITTED material requests can be reviewed (current: ${header.status})`,
          );
        }

        // Separation of duties: creator/requester cannot approve their own request (unless SUPER_ADMIN)
        if (header.requestedByUserId === actor.userId && !isSuperAdmin(actor)) {
          throw ApiError.forbidden('You cannot approve or review your own material request');
        }

        const lines = await tx
          .select()
          .from(materialRequestLines)
          .where(eq(materialRequestLines.materialRequestId, header.id))
          .for('update');
        const lineMap = new Map(lines.map((l) => [l.id, l]));

        // M14-02: Require exactly one decision for every line so no line is stranded in PENDING.
        const decisionLineIds = new Set(input.lineDecisions.map((d) => d.lineId));
        if (decisionLineIds.size !== input.lineDecisions.length) {
          throw ApiError.badRequest('Duplicate lineId entries in lineDecisions are not allowed');
        }
        if (decisionLineIds.size !== lines.length) {
          throw ApiError.badRequest(
            `All ${lines.length} line(s) must receive an explicit APPROVE or REJECT decision (received ${decisionLineIds.size})`,
          );
        }

        let approvedCount = 0;
        let partialCount = 0;
        let rejectedCount = 0;

        for (const dec of input.lineDecisions) {
          const line = lineMap.get(dec.lineId);
          if (!line) throw ApiError.badRequest(`Line ${dec.lineId} not found on this material request`);
          const req4 = parseQty4(line.requestedQty);
          const app4 = dec.decision === 'REJECT' ? 0n : parseQty4(dec.approvedQty, 'approvedQty');
          if (app4 > req4) {
            throw ApiError.badRequest(
              `Approved quantity (${formatQty4(app4)}) exceeds requested quantity (${formatQty4(req4)}) on line ${line.lineNumber}`,
            );
          }

          let nextLineStatus: MaterialRequestLineStatus;
          if (dec.decision === 'REJECT' || app4 === 0n) {
            nextLineStatus = 'REJECTED';
            rejectedCount += 1;
          } else if (app4 < req4) {
            nextLineStatus = 'PARTIALLY_APPROVED';
            partialCount += 1;
          } else {
            nextLineStatus = 'APPROVED';
            approvedCount += 1;
          }

          await tx
            .update(materialRequestLines)
            .set({
              approvedQty: formatQty4(app4),
              lineStatus: nextLineStatus,
              remarks: dec.remarks?.trim() || line.remarks,
              updatedAt: new Date(),
            })
            .where(eq(materialRequestLines.id, line.id));
        }

        let nextStatus: MaterialRequestStatus;
        if (approvedCount === lines.length) {
          nextStatus = 'APPROVED';
        } else if (rejectedCount === lines.length) {
          nextStatus = 'REJECTED';
        } else if (approvedCount > 0 || partialCount > 0) {
          nextStatus = 'PARTIALLY_APPROVED';
        } else {
          nextStatus = 'REJECTED';
        }

        await tx
          .update(materialRequests)
          .set({
            status: nextStatus,
            reviewedByUserId: actor.userId,
            reviewedAt: new Date(),
            reviewNotes: input.notes?.trim() || null,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(materialRequests.id, header.id));

        await recordHistory(tx, {
          orgId: org.id,
          materialRequestId: header.id,
          action: nextStatus === 'REJECTED' ? 'REJECTED' : 'APPROVED',
          fromStatus: 'SUBMITTED',
          toStatus: nextStatus,
          actorUserId: actor.userId,
          notes: input.notes ?? null,
          metadata: { approvedCount, partialCount, rejectedCount },
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: nextStatus === 'REJECTED' ? 'MATERIAL_REQUEST_REJECTED' : 'MATERIAL_REQUEST_APPROVED',
            module: 'material_requests',
            entityType: 'material_request',
            entityId: header.id,
            updatedValues: { requestNumber: header.requestNumber, status: nextStatus },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return (await materialRequestsRepository.getDetail(org.id, header.id, tx))!;
      });
    } catch (err) {
      mapPgError(err);
    }
  },

  async cancel(actor: MaterialRequestActorContext, id: string, reason: string) {
    try {
      return await withTransaction(async (tx) => {
        const org = await materialRequestsRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [header] = await tx
          .select()
          .from(materialRequests)
          .where(and(eq(materialRequests.organizationId, org.id), eq(materialRequests.id, id)))
          .for('update')
          .limit(1);
        if (!header) throw ApiError.notFound('Material request not found');
        if (
          header.status === 'FULFILLED' ||
          header.status === 'CANCELLED' ||
          header.status === 'REJECTED'
        ) {
          throw ApiError.conflict(`Cannot cancel material request in status ${header.status}`);
        }

        await tx
          .update(materialRequests)
          .set({
            status: 'CANCELLED',
            cancelledByUserId: actor.userId,
            cancelledAt: new Date(),
            cancellationReason: reason.trim(),
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(materialRequests.id, header.id));

        await tx
          .update(materialRequestLines)
          .set({ lineStatus: 'CANCELLED', updatedAt: new Date() })
          .where(eq(materialRequestLines.materialRequestId, header.id));

        await recordHistory(tx, {
          orgId: org.id,
          materialRequestId: header.id,
          action: 'CANCELLED',
          fromStatus: header.status,
          toStatus: 'CANCELLED',
          actorUserId: actor.userId,
          notes: reason.trim(),
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'MATERIAL_REQUEST_CANCELLED',
            module: 'material_requests',
            entityType: 'material_request',
            entityId: header.id,
            updatedValues: { requestNumber: header.requestNumber, status: 'CANCELLED', reason },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return (await materialRequestsRepository.getDetail(org.id, header.id, tx))!;
      });
    } catch (err) {
      mapPgError(err);
    }
  },

  async fulfill(
    actor: MaterialRequestActorContext,
    id: string,
    input: FulfillMaterialRequestInput,
  ) {
    try {
      return await withTransaction(async (tx) => {
        const org = await materialRequestsRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [header] = await tx
          .select()
          .from(materialRequests)
          .where(and(eq(materialRequests.organizationId, org.id), eq(materialRequests.id, id)))
          .for('update')
          .limit(1);
        if (!header) throw ApiError.notFound('Material request not found');
        if (
          header.status !== 'APPROVED' &&
          header.status !== 'PARTIALLY_APPROVED' &&
          header.status !== 'PARTIALLY_FULFILLED'
        ) {
          throw ApiError.conflict(
            `Material request in status ${header.status} cannot be fulfilled`,
          );
        }

        const lines = await tx
          .select()
          .from(materialRequestLines)
          .where(eq(materialRequestLines.materialRequestId, header.id))
          .for('update');
        const lineMap = new Map(lines.map((l) => [l.id, l]));

        for (const fl of input.lines) {
          const line = lineMap.get(fl.lineId);
          if (!line) throw ApiError.badRequest(`Line ${fl.lineId} not found`);
          const app4 = parseQty4(line.approvedQty);
          const prev4 = parseQty4(line.fulfilledQty);
          const add4 = parseQty4(fl.fulfillQty, 'fulfillQty');
          if (prev4 + add4 > app4) {
            throw ApiError.conflict(
              `Fulfilled quantity (${formatQty4(prev4 + add4)}) exceeds approved quantity (${formatQty4(app4)}) on line ${line.lineNumber}`,
            );
          }

          if (fl.inventoryIssueId) {
            await materialRequestsRepository.acquireLock(
              tx,
              org.id,
              `inv_issue:${fl.inventoryIssueId}`,
            );
            const [iss] = await tx
              .select({
                id: inventoryIssues.id,
                itemConfigId: inventoryIssues.itemConfigId,
                issuedQty: inventoryIssues.issuedQty,
                reversedQty: inventoryIssues.reversedQty,
              })
              .from(inventoryIssues)
              .where(
                and(
                  eq(inventoryIssues.organizationId, org.id),
                  eq(inventoryIssues.id, fl.inventoryIssueId),
                ),
              )
              .for('update')
              .limit(1);
            if (!iss) {
              throw ApiError.badRequest(`Referenced inventory issue ${fl.inventoryIssueId} not found`);
            }
            if (line.itemConfigId && iss.itemConfigId !== line.itemConfigId) {
              throw ApiError.badRequest(
                `Inventory issue ${fl.inventoryIssueId} item does not match material request line ${line.lineNumber} (${line.itemCodeSnapshot})`,
              );
            }
            const linkedRows = await tx
              .select({ fulfilledQty: materialRequestLines.fulfilledQty })
              .from(materialRequestLines)
              .innerJoin(
                materialRequests,
                eq(materialRequests.id, materialRequestLines.materialRequestId),
              )
              .where(
                and(
                  eq(materialRequestLines.organizationId, org.id),
                  eq(materialRequestLines.inventoryIssueId, fl.inventoryIssueId),
                  notInArray(materialRequests.status, ['CANCELLED', 'REJECTED']),
                ),
              );
            const alreadyLinked4 = linkedRows.reduce((s, r) => s + parseQty4(r.fulfilledQty), 0n);
            const netIssued4 = parseQty4(iss.issuedQty) - parseQty4(iss.reversedQty);
            if (alreadyLinked4 + add4 > netIssued4) {
              throw ApiError.conflict(
                `Linking ${formatQty4(add4)} exceeds remaining linkable quantity (${formatQty4(netIssued4 > alreadyLinked4 ? netIssued4 - alreadyLinked4 : 0n)}) on inventory issue ${fl.inventoryIssueId}`,
              );
            }
          }
          if (fl.inventoryReservationId) {
            await materialRequestsRepository.acquireLock(
              tx,
              org.id,
              `inv_resv:${fl.inventoryReservationId}`,
            );
            const [resv] = await tx
              .select({
                id: inventoryReservations.id,
                itemConfigId: inventoryReservations.itemConfigId,
                reservedQty: inventoryReservations.reservedQty,
                status: inventoryReservations.status,
              })
              .from(inventoryReservations)
              .where(
                and(
                  eq(inventoryReservations.organizationId, org.id),
                  eq(inventoryReservations.id, fl.inventoryReservationId),
                ),
              )
              .for('update')
              .limit(1);
            if (!resv) {
              throw ApiError.badRequest(
                `Referenced inventory reservation ${fl.inventoryReservationId} not found`,
              );
            }
            if (line.itemConfigId && resv.itemConfigId !== line.itemConfigId) {
              throw ApiError.badRequest(
                `Inventory reservation ${fl.inventoryReservationId} item does not match material request line ${line.lineNumber} (${line.itemCodeSnapshot})`,
              );
            }
            const linkedResvRows = await tx
              .select({ fulfilledQty: materialRequestLines.fulfilledQty })
              .from(materialRequestLines)
              .innerJoin(
                materialRequests,
                eq(materialRequests.id, materialRequestLines.materialRequestId),
              )
              .where(
                and(
                  eq(materialRequestLines.organizationId, org.id),
                  eq(materialRequestLines.inventoryReservationId, fl.inventoryReservationId),
                  notInArray(materialRequests.status, ['CANCELLED', 'REJECTED']),
                ),
              );
            const alreadyLinkedResv4 = linkedResvRows.reduce(
              (s, r) => s + parseQty4(r.fulfilledQty),
              0n,
            );
            const reserved4 = parseQty4(resv.reservedQty);
            if (alreadyLinkedResv4 + add4 > reserved4) {
              throw ApiError.conflict(
                `Linking ${formatQty4(add4)} exceeds remaining linkable quantity (${formatQty4(reserved4 > alreadyLinkedResv4 ? reserved4 - alreadyLinkedResv4 : 0n)}) on inventory reservation ${fl.inventoryReservationId}`,
              );
            }
          }

          const nextFulfilled4 = prev4 + add4;
          const nextLineStatus: MaterialRequestLineStatus =
            nextFulfilled4 >= app4 ? 'FULFILLED' : 'PARTIALLY_FULFILLED';

          await tx
            .update(materialRequestLines)
            .set({
              fulfilledQty: formatQty4(nextFulfilled4),
              inventoryIssueId: fl.inventoryIssueId ?? line.inventoryIssueId,
              inventoryReservationId: fl.inventoryReservationId ?? line.inventoryReservationId,
              lineStatus: nextLineStatus,
              remarks: fl.remarks?.trim() || line.remarks,
              updatedAt: new Date(),
            })
            .where(eq(materialRequestLines.id, line.id));
        }

        const refreshedLines = await tx
          .select()
          .from(materialRequestLines)
          .where(eq(materialRequestLines.materialRequestId, header.id));
        const activeApproved = refreshedLines.filter((l) => parseQty4(l.approvedQty) > 0n);
        const allFulfilled =
          activeApproved.length > 0 &&
          activeApproved.every((l) => parseQty4(l.fulfilledQty) >= parseQty4(l.approvedQty));
        const nextStatus: MaterialRequestStatus = allFulfilled ? 'FULFILLED' : 'PARTIALLY_FULFILLED';

        await tx
          .update(materialRequests)
          .set({
            status: nextStatus,
            fulfilledAt: allFulfilled ? new Date() : header.fulfilledAt,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(materialRequests.id, header.id));

        await recordHistory(tx, {
          orgId: org.id,
          materialRequestId: header.id,
          action: allFulfilled ? 'FULFILLED' : 'PARTIALLY_FULFILLED',
          fromStatus: header.status,
          toStatus: nextStatus,
          actorUserId: actor.userId,
          notes: input.notes ?? null,
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: allFulfilled ? 'MATERIAL_REQUEST_FULFILLED' : 'MATERIAL_REQUEST_PARTIALLY_FULFILLED',
            module: 'material_requests',
            entityType: 'material_request',
            entityId: header.id,
            updatedValues: { requestNumber: header.requestNumber, status: nextStatus },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return (await materialRequestsRepository.getDetail(org.id, header.id, tx))!;
      });
    } catch (err) {
      mapPgError(err);
    }
  },
};
