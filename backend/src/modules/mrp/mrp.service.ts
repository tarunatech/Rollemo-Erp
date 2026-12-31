import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import {
  mrpBomExplosionLines,
  mrpPlanDemands,
  mrpPlanRuns,
  mrpPlans,
  mrpRequirements,
  mrpShortages,
  mrpSupplySnapshots,
} from '../../database/schema/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import {
  formatQty4,
  getAsiaKolkataTodayIso,
  parseQty4,
} from '../inventory/inventory.decimal.js';
import { compareMrpRuns, computeMrpRun } from './mrp.engine.js';
import { allocateMrpPlanNumber, mrpRepository } from './mrp.repository.js';
import type {
  CreateMrpPlanInput,
  MrpActorContext,
  MrpEngineDemandInput,
  MrpEngineManualSupplyInput,
  MrpListPlansParams,
  MrpListShortagesParams,
  MrpRunInputSnapshot,
  RecalculateMrpPlanInput,
} from './mrp.types.js';

function mapPgMrpError(err: unknown): never {
  if (err instanceof ApiError) throw err;
  const pgErr = (err as { cause?: { code?: string; message?: string }; code?: string; message?: string })
    ?.cause ?? (err as { code?: string; message?: string });
  const code = pgErr?.code;
  const msg = pgErr?.message ?? '';
  if (code === '23505') {
    throw ApiError.conflict('Duplicate MRP record or idempotency key conflict');
  }
  if (code === '23514') {
    throw ApiError.conflict(msg || 'MRP database integrity check failed');
  }
  if (code === '23503') {
    throw ApiError.badRequest(msg || 'Referenced entity does not exist');
  }
  throw err;
}

async function executeAndPersistRun(params: {
  tx: DatabaseTransaction;
  org: { id: string; timezone: string };
  actor: MrpActorContext;
  planId: string;
  planNumber: string;
  runNumber: number;
  previousRunId: string | null;
  inputSnapshot: MrpRunInputSnapshot;
  reason?: string | null;
  idempotencyKey?: string | null;
}) {
  const { tx, org, actor, planId, runNumber, previousRunId, inputSnapshot } = params;
  const asOfDate = getAsiaKolkataTodayIso(new Date());

  const [partsMap, boms, invSnapshot] = await Promise.all([
    mrpRepository.loadActivePartsMap(tx),
    mrpRepository.loadAllActiveBomRevisions(tx),
    mrpRepository.loadInventorySupplySnapshot(org.id, tx),
  ]);

  const mappingBySoItem = new Map(
    inputSnapshot.itemMappings.map((m) => [m.salesOrderItemId, m.partId]),
  );

  // Validate explicit item mappings refer to active parts
  for (const m of inputSnapshot.itemMappings) {
    if (!partsMap.byId.has(m.partId)) {
      throw ApiError.badRequest(`Mapped part ${m.partId} does not exist or is inactive`);
    }
  }

  // Load firm Sales Order demand lines
  const soLines = await mrpRepository.loadFirmSalesOrderDemands(
    org.id,
    inputSnapshot.selectedSalesOrderIds,
    inputSnapshot.horizonStartDate,
    inputSnapshot.horizonEndDate,
    tx,
  );
  // M10-02: Only subtract committed Work Order qty when active Work Orders are included in this plan.
  const committedWoBySoItem = inputSnapshot.includeActiveWorkOrders
    ? await mrpRepository.loadWorkOrderCommittedBySoItem(
        org.id,
        soLines.map((l) => l.itemId),
        tx,
      )
    : new Map<string, bigint>();

  const demands: MrpEngineDemandInput[] = [];
  for (const line of soLines) {
    const ordered4 = parseQty4(line.orderedQty);
    const fulfilled4 = parseQty4(line.fulfilledQty);
    const remaining4 = ordered4 - fulfilled4;
    if (remaining4 <= 0n) continue;

    // Subtract quantity already covered by active linked Work Orders to prevent double-counting
    const committed4 = committedWoBySoItem.get(line.itemId) ?? 0n;
    const netDemand4 = remaining4 > committed4 ? remaining4 - committed4 : 0n;

    const explicitPartId = mappingBySoItem.get(line.itemId);
    const matchedPart = explicitPartId
      ? partsMap.byId.get(explicitPartId) ?? null
      : partsMap.byNumberLower.get(line.customerPartNumber.trim().toLowerCase()) ?? null;

    demands.push({
      key: `SO:${line.itemId}`,
      sourceType: 'SALES_ORDER',
      salesOrderId: line.soId,
      salesOrderItemId: line.itemId,
      workOrderId: null,
      partId: matchedPart?.id ?? null,
      bomRevisionId: null,
      sourceReference: `${line.soNumber} / L${line.lineNumber}`,
      partNumber: matchedPart?.partNumber ?? line.customerPartNumber,
      partName: matchedPart?.partDescription ?? line.partName,
      originalQty: formatQty4(ordered4),
      fulfilledOrCompletedQty: formatQty4(fulfilled4),
      committedWoQty: formatQty4(committed4),
      netDemandQty: formatQty4(netDemand4),
      uom: matchedPart?.uom ?? line.uom,
      requiredByDate: line.requiredByDate,
      mappingStatus: matchedPart ? 'RESOLVED' : 'UNMAPPED_PART',
    });
  }

  // Load active Work Orders if enabled
  const workOrderIssuedByKey = new Map<string, string>();
  if (inputSnapshot.includeActiveWorkOrders) {
    const woRows = await mrpRepository.loadActiveWorkOrders(
      org.id,
      inputSnapshot.selectedWorkOrderIds,
      tx,
    );
    const netIssuedMap = await mrpRepository.loadWorkOrderNetIssuedMap(
      org.id,
      woRows.map((w) => w.id),
      tx,
    );
    for (const [k, v] of netIssuedMap.entries()) {
      workOrderIssuedByKey.set(k, v);
    }

    // M10-02: Also load any pinned BOM revisions (including SUPERSEDED) referenced by active Work Orders
    const missingPinnedRevIds = woRows
      .map((w) => w.bomRevisionId)
      .filter((id): id is string => Boolean(id) && !boms.byRevisionId.has(id!));
    if (missingPinnedRevIds.length > 0) {
      const pinnedMap = await mrpRepository.loadBomRevisionsByIds(missingPinnedRevIds, tx);
      for (const [revId, revObj] of pinnedMap.entries()) {
        boms.byRevisionId.set(revId, revObj);
      }
    }

    for (const wo of woRows) {
      if (
        inputSnapshot.horizonStartDate &&
        wo.plannedDueDate &&
        wo.plannedDueDate < inputSnapshot.horizonStartDate
      ) {
        continue;
      }
      if (
        inputSnapshot.horizonEndDate &&
        wo.plannedDueDate &&
        wo.plannedDueDate > inputSnapshot.horizonEndDate
      ) {
        continue;
      }

      const planned4 = parseQty4(wo.plannedQty);
      const completed4 = parseQty4(wo.completedGoodQty);
      const remaining4 = planned4 > completed4 ? planned4 - completed4 : 0n;
      if (remaining4 <= 0n) continue;

      demands.push({
        key: `WO:${wo.id}`,
        sourceType: 'WORK_ORDER',
        salesOrderId: wo.salesOrderId ?? null,
        salesOrderItemId: wo.salesOrderItemId ?? null,
        workOrderId: wo.id,
        partId: wo.partId,
        bomRevisionId: wo.bomRevisionId ?? null,
        sourceReference: wo.workOrderNumber,
        partNumber: wo.partNumberSnapshot,
        partName: wo.partNameSnapshot,
        originalQty: formatQty4(planned4),
        fulfilledOrCompletedQty: formatQty4(completed4),
        committedWoQty: '0.0000',
        netDemandQty: formatQty4(remaining4),
        uom: wo.uom,
        requiredByDate: wo.plannedDueDate,
        mappingStatus: 'RESOLVED',
      });
    }
  }

  // Normalize plan-scoped expected incoming supplies
  const manualIncomingSupplies: MrpEngineManualSupplyInput[] = inputSnapshot.manualIncomingSupplies.map(
    (s) => {
      const itemKey =
        s.itemKind === 'PART' ? `PART:${s.partId}` : `RMS:${s.rawMaterialSizeId}`;
      const invItem = invSnapshot.inventoryByItemKey.get(itemKey);
      return {
        sourceKey: s.sourceKey,
        sourceReference: s.sourceReference,
        itemKey,
        itemConfigId: invItem?.itemConfigId ?? null,
        qty: s.qty,
        uom: s.uom,
        expectedDate: s.expectedDate,
        status: s.status,
      };
    },
  );

  // Run deterministic pure calculation
  const computed = computeMrpRun({
    asOfDate,
    maxBomDepth: inputSnapshot.maxBomDepth,
    includeSafetyStock: inputSnapshot.includeSafetyStock,
    demands,
    bomByParentPartId: boms.byParentPartId,
    bomByRevisionId: boms.byRevisionId,
    inventoryByItemKey: invSnapshot.inventoryByItemKey,
    lotsByItemKey: invSnapshot.lotsByItemKey,
    manualIncomingSupplies,
    workOrderIssuedByKey,
  });

  // Insert immutable run record
  const [run] = await tx
    .insert(mrpPlanRuns)
    .values({
      organizationId: org.id,
      planId,
      runNumber,
      previousRunId,
      asOfDate,
      timezone: 'Asia/Kolkata',
      status: computed.status,
      inputSnapshotJson: inputSnapshot,
      summaryJson: computed.summary,
      warningsJson: computed.warnings,
      idempotencyKey: params.idempotencyKey ?? null,
      recalculationReason: params.reason ?? null,
      executedBy: actor.userId,
    })
    .returning();

  // Persist frozen demand rows
  const demandIdByKey = new Map<string, string>();
  if (demands.length > 0) {
    const insertedDemands = await tx
      .insert(mrpPlanDemands)
      .values(
        demands.map((d) => ({
          organizationId: org.id,
          planRunId: run.id,
          sourceType: d.sourceType,
          salesOrderId: d.salesOrderId,
          salesOrderItemId: d.salesOrderItemId,
          workOrderId: d.workOrderId,
          partId: d.partId,
          bomRevisionId: d.bomRevisionId,
          sourceReference: d.sourceReference,
          partNumberSnapshot: d.partNumber,
          partNameSnapshot: d.partName,
          originalQty: d.originalQty,
          fulfilledOrCompletedQty: d.fulfilledOrCompletedQty,
          committedWoQty: d.committedWoQty,
          netDemandQty: d.netDemandQty,
          uom: d.uom,
          requiredByDate: d.requiredByDate,
          mappingStatus: d.mappingStatus,
        })),
      )
      .returning();
    for (let i = 0; i < demands.length; i++) {
      demandIdByKey.set(demands[i]!.key, insertedDemands[i]!.id);
    }
  }

  // Persist frozen BOM explosion lines
  if (computed.explosionLines.length > 0) {
    await tx.insert(mrpBomExplosionLines).values(
      computed.explosionLines.map((e) => ({
        organizationId: org.id,
        planRunId: run.id,
        demandId: demandIdByKey.get(e.demandKey)!,
        level: e.level,
        parentPartId: e.parentPartId,
        componentType: e.componentType,
        componentPartId: e.componentPartId,
        rawMaterialId: e.rawMaterialId,
        rawMaterialSizeId: e.rawMaterialSizeId,
        itemKey: e.itemKey,
        itemCodeSnapshot: e.itemCodeSnapshot,
        itemNameSnapshot: e.itemNameSnapshot,
        bomId: e.bomId,
        bomRevisionId: e.bomRevisionId,
        bomLineId: e.bomLineId,
        makeBuy: e.makeBuy,
        qtyPerParent: e.qtyPerParent,
        scrapPct: e.scrapPct,
        netQty: e.netQty,
        scrapQty: e.scrapQty,
        grossQty: e.grossQty,
        bomUom: e.bomUom,
        baseUom: e.baseUom,
        uomConversionFactor: e.uomConversionFactor,
        baseGrossQty: e.baseGrossQty,
        requiredByDate: e.requiredByDate,
        pathSnapshot: e.pathSnapshot,
        isLeafRequirement: e.isLeafRequirement,
      })),
    );
  }

  // Persist frozen supply snapshots
  if (computed.supplySnapshots.length > 0) {
    await tx.insert(mrpSupplySnapshots).values(
      computed.supplySnapshots.map((s) => ({
        organizationId: org.id,
        planRunId: run.id,
        itemKey: s.itemKey,
        itemConfigId: s.itemConfigId,
        sourceType: s.sourceType,
        sourceKey: s.sourceKey,
        sourceReference: s.sourceReference,
        qty: s.qty,
        uom: s.uom,
        expectedDate: s.expectedDate,
        isEligible: s.isEligible,
        exclusionReason: s.exclusionReason,
      })),
    );
  }

  // Persist consolidated requirements & shortages
  if (computed.requirements.length > 0) {
    const insertedReqs = await tx
      .insert(mrpRequirements)
      .values(
        computed.requirements.map((r) => ({
          organizationId: org.id,
          planRunId: run.id,
          itemConfigId: r.itemConfigId,
          itemKind: r.itemKind,
          itemKey: r.itemKey,
          partId: r.partId,
          rawMaterialId: r.rawMaterialId,
          rawMaterialSizeId: r.rawMaterialSizeId,
          itemCodeSnapshot: r.itemCodeSnapshot,
          itemNameSnapshot: r.itemNameSnapshot,
          baseUom: r.baseUom,
          grossRequirementQty: r.grossRequirementQty,
          eligibleAvailableQty: r.eligibleAvailableQty,
          reservedQty: r.reservedQty,
          quarantinedQty: r.quarantinedQty,
          rejectedQty: r.rejectedQty,
          expiredQty: r.expiredQty,
          eligibleIncomingQty: r.eligibleIncomingQty,
          safetyStockQty: r.safetyStockQty,
          netRequirementQty: r.netRequirementQty,
          shortageQty: r.shortageQty,
          recommendedProcurementQty: r.recommendedProcurementQty,
          safetyStockShortfallQty: r.safetyStockShortfallQty,
          earliestRequiredDate: r.earliestRequiredDate,
          earliestExpectedIncomingDate: r.earliestExpectedIncomingDate,
          demandCount: r.demandCount,
          explosionLineCount: r.explosionLineCount,
          isInventoryConfigured: r.isInventoryConfigured,
        })),
      )
      .returning();

    const shortagePayloads = computed.requirements
      .map((r, idx) => ({ r, reqRow: insertedReqs[idx]! }))
      .filter(({ r }) => parseQty4(r.shortageQty) > 0n);

    if (shortagePayloads.length > 0) {
      await tx.insert(mrpShortages).values(
        shortagePayloads.map(({ r, reqRow }) => ({
          organizationId: org.id,
          planId,
          planRunId: run.id,
          requirementId: reqRow.id,
          itemConfigId: r.itemConfigId,
          itemKey: r.itemKey,
          itemCodeSnapshot: r.itemCodeSnapshot,
          itemNameSnapshot: r.itemNameSnapshot,
          baseUom: r.baseUom,
          requiredQty: r.grossRequirementQty,
          eligibleAvailableQty: r.eligibleAvailableQty,
          allocatedQty: r.reservedQty,
          expectedIncomingQty: r.eligibleIncomingQty,
          shortageQty: r.shortageQty,
          requiredByDate: r.earliestRequiredDate,
          sourceSummaryJson: r.sourceTraces,
          status: 'OPEN' as const,
          materialRequestIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
          materialRequestRef: null,
        })),
      );
    }
  }

  // Update mutable header pointer
  await tx
    .update(mrpPlans)
    .set({
      status: computed.status,
      currentRunNumber: runNumber,
      latestRunId: run.id,
      updatedBy: actor.userId,
      updatedAt: new Date(),
    })
    .where(eq(mrpPlans.id, planId));

  return run;
}

export const mrpService = {
  async getDashboard(actor: MrpActorContext) {
    const org = await mrpRepository.resolveOrganizationScope(actor.organizationId);
    const todayIso = getAsiaKolkataTodayIso(new Date());

    const [planCounts, recentPlansResult, shortagesResult] = await Promise.all([
      withTransaction(async (tx) => {
        const rows = await tx
          .select({
            status: mrpPlans.status,
            cnt: sql<string>`count(*)::text`,
          })
          .from(mrpPlans)
          .where(eq(mrpPlans.organizationId, org.id))
          .groupBy(mrpPlans.status);

        const latestRunIds = await tx
          .select({ latestRunId: mrpPlans.latestRunId })
          .from(mrpPlans)
          .where(eq(mrpPlans.organizationId, org.id));
        const ids = latestRunIds.map((r) => r.latestRunId).filter((x): x is string => Boolean(x));

        let totalRequirements = 0;
        let totalShortages = 0;
        if (ids.length > 0) {
          const [reqCnt] = await tx
            .select({ total: sql<string>`count(*)::text` })
            .from(mrpRequirements)
            .where(inArray(mrpRequirements.planRunId, ids));
          const [shCnt] = await tx
            .select({ total: sql<string>`count(*)::text` })
            .from(mrpShortages)
            .where(inArray(mrpShortages.planRunId, ids));
          totalRequirements = Number(reqCnt?.total ?? 0);
          totalShortages = Number(shCnt?.total ?? 0);
        }
        return { rows, totalRequirements, totalShortages };
      }),
      mrpRepository.listPlans(org.id, { page: 1, limit: 5 }),
      mrpRepository.listShortages(org.id, { page: 1, limit: 8, onlyLatestRuns: true }),
    ]);

    const activePlansCount = planCounts.rows.reduce((sum, r) => sum + Number(r.cnt), 0);
    const upcomingShortages = shortagesResult.items.filter(
      (s) => !s.requiredByDate || s.requiredByDate >= todayIso,
    );

    return {
      todayIso,
      activePlansCount,
      totalRequirementsCount: planCounts.totalRequirements,
      totalShortageItems: planCounts.totalShortages,
      upcomingRequiredCount: upcomingShortages.length,
      latestRunStatus: recentPlansResult.items[0]?.status ?? null,
      recentPlans: recentPlansResult.items,
      upcomingShortages: shortagesResult.items,
      integrationStatus: {
        salesOrders: 'CONNECTED',
        itemMaster: 'CONNECTED',
        bom: 'CONNECTED',
        workOrders: 'CONNECTED',
        inventory: 'CONNECTED',
        materialRequests: 'NOT_IMPLEMENTED',
        purchaseOrders: 'NOT_IMPLEMENTED',
      },
    };
  },

  async getLookups(actor: MrpActorContext) {
    const org = await mrpRepository.resolveOrganizationScope(actor.organizationId);
    return mrpRepository.getLookups(org.id);
  },

  async listPlans(actor: MrpActorContext, params: MrpListPlansParams) {
    const org = await mrpRepository.resolveOrganizationScope(actor.organizationId);
    return mrpRepository.listPlans(org.id, params);
  },

  async createPlanAndRun(actor: MrpActorContext, input: CreateMrpPlanInput) {
    try {
      return await withTransaction(async (tx) => {
        const org = await mrpRepository.resolveOrganizationScope(actor.organizationId, tx);
        if (input.idempotencyKey) {
          await mrpRepository.acquirePlanLock(tx, org.id, `idem:${input.idempotencyKey}`);
        } else {
          await mrpRepository.acquirePlanLock(tx, org.id, 'CREATE_PLAN');
        }

        if (input.idempotencyKey) {
          const [existingRun] = await tx
            .select()
            .from(mrpPlanRuns)
            .where(
              and(
                eq(mrpPlanRuns.organizationId, org.id),
                eq(mrpPlanRuns.idempotencyKey, input.idempotencyKey),
              ),
            )
            .limit(1);
          if (existingRun) {
            const [existingPlan] = await tx
              .select()
              .from(mrpPlans)
              .where(eq(mrpPlans.id, existingRun.planId))
              .limit(1);
            const detail = await mrpRepository.getRunDetail(org.id, existingRun.id, tx);
            return { plan: existingPlan, ...detail, idempotentHit: true };
          }
        }

        const planNumber = await allocateMrpPlanNumber(tx);
        const [plan] = await tx
          .insert(mrpPlans)
          .values({
            organizationId: org.id,
            planNumber,
            planName: input.planName.trim(),
            status: 'COMPLETED',
            currentRunNumber: 1,
            horizonStartDate: input.horizonStartDate ?? null,
            horizonEndDate: input.horizonEndDate ?? null,
            includeActiveWorkOrders: input.includeActiveWorkOrders ?? true,
            includeSafetyStock: input.includeSafetyStock ?? false,
            maxBomDepth: input.maxBomDepth ?? 20,
            notes: input.notes ?? null,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        const inputSnapshot: MrpRunInputSnapshot = {
          horizonStartDate: input.horizonStartDate ?? null,
          horizonEndDate: input.horizonEndDate ?? null,
          includeActiveWorkOrders: input.includeActiveWorkOrders ?? true,
          includeSafetyStock: input.includeSafetyStock ?? false,
          maxBomDepth: input.maxBomDepth ?? 20,
          selectedSalesOrderIds: input.selectedSalesOrderIds ?? [],
          selectedWorkOrderIds: input.selectedWorkOrderIds ?? [],
          itemMappings: input.itemMappings ?? [],
          manualIncomingSupplies: input.manualIncomingSupplies ?? [],
        };

        const run = await executeAndPersistRun({
          tx,
          org,
          actor,
          planId: plan.id,
          planNumber,
          runNumber: 1,
          previousRunId: null,
          inputSnapshot,
          idempotencyKey: input.idempotencyKey ?? null,
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'MRP_PLAN_EXECUTED',
            module: 'mrp',
            entityType: 'mrp_plan',
            entityId: plan.id,
            updatedValues: {
              planNumber,
              runNumber: 1,
              status: run.status,
              summary: run.summaryJson,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        const [updatedPlan] = await tx
          .select()
          .from(mrpPlans)
          .where(eq(mrpPlans.id, plan.id))
          .limit(1);
        const detail = await mrpRepository.getRunDetail(org.id, run.id, tx);
        return { plan: updatedPlan, ...detail, idempotentHit: false };
      });
    } catch (err) {
      mapPgMrpError(err);
    }
  },

  async getPlanDetail(actor: MrpActorContext, planId: string, runId?: string) {
    const org = await mrpRepository.resolveOrganizationScope(actor.organizationId);
    const result = await withTransaction(async (tx) => {
      const [plan] = await tx
        .select()
        .from(mrpPlans)
        .where(and(eq(mrpPlans.organizationId, org.id), eq(mrpPlans.id, planId)))
        .limit(1);
      if (!plan) throw ApiError.notFound('MRP plan not found');

      const targetRunId = runId ?? plan.latestRunId;
      if (!targetRunId) throw ApiError.notFound('No calculation runs found for MRP plan');

      const runDetail = await mrpRepository.getRunDetail(org.id, targetRunId, tx);
      if (!runDetail || runDetail.run.planId !== plan.id) {
        throw ApiError.notFound('MRP plan run not found');
      }

      const runs = await tx
        .select()
        .from(mrpPlanRuns)
        .where(and(eq(mrpPlanRuns.organizationId, org.id), eq(mrpPlanRuns.planId, plan.id)))
        .orderBy(desc(mrpPlanRuns.runNumber));

      return { plan, runs, ...runDetail };
    });
    return result;
  },

  async listPlanRuns(actor: MrpActorContext, planId: string) {
    const org = await mrpRepository.resolveOrganizationScope(actor.organizationId);
    return withTransaction(async (tx) => {
      const [plan] = await tx
        .select({ id: mrpPlans.id })
        .from(mrpPlans)
        .where(and(eq(mrpPlans.organizationId, org.id), eq(mrpPlans.id, planId)))
        .limit(1);
      if (!plan) throw ApiError.notFound('MRP plan not found');

      return tx
        .select()
        .from(mrpPlanRuns)
        .where(and(eq(mrpPlanRuns.organizationId, org.id), eq(mrpPlanRuns.planId, planId)))
        .orderBy(desc(mrpPlanRuns.runNumber));
    });
  },

  async recalculatePlan(actor: MrpActorContext, planId: string, input: RecalculateMrpPlanInput) {
    try {
      return await withTransaction(async (tx) => {
        const org = await mrpRepository.resolveOrganizationScope(actor.organizationId, tx);
        // M10-07: Acquire idempotency lock BEFORE plan lock consistently with createPlanAndRun
        if (input.idempotencyKey) {
          await mrpRepository.acquirePlanLock(tx, org.id, `idem:${input.idempotencyKey}`);
        }
        await mrpRepository.acquirePlanLock(tx, org.id, planId);

        const [plan] = await tx
          .select()
          .from(mrpPlans)
          .where(and(eq(mrpPlans.organizationId, org.id), eq(mrpPlans.id, planId)))
          .for('update')
          .limit(1);
        if (!plan) throw ApiError.notFound('MRP plan not found');

        if (input.idempotencyKey) {
          const [existingRun] = await tx
            .select()
            .from(mrpPlanRuns)
            .where(
              and(
                eq(mrpPlanRuns.organizationId, org.id),
                eq(mrpPlanRuns.idempotencyKey, input.idempotencyKey),
              ),
            )
            .limit(1);
          if (existingRun) {
            if (existingRun.planId !== planId) {
              throw ApiError.conflict('Idempotency key already used for a different MRP plan');
            }
            const detail = await mrpRepository.getRunDetail(org.id, existingRun.id, tx);
            return { plan, ...detail, idempotentHit: true };
          }
        }

        const prevRun = plan.latestRunId
          ? (
              await tx
                .select()
                .from(mrpPlanRuns)
                .where(eq(mrpPlanRuns.id, plan.latestRunId))
                .limit(1)
            )[0] ?? null
          : null;

        const prevInput = prevRun?.inputSnapshotJson;
        const nextInput: MrpRunInputSnapshot = {
          horizonStartDate:
            input.horizonStartDate !== undefined
              ? input.horizonStartDate
              : prevInput?.horizonStartDate ?? plan.horizonStartDate ?? null,
          horizonEndDate:
            input.horizonEndDate !== undefined
              ? input.horizonEndDate
              : prevInput?.horizonEndDate ?? plan.horizonEndDate ?? null,
          includeActiveWorkOrders:
            input.includeActiveWorkOrders ??
            prevInput?.includeActiveWorkOrders ??
            plan.includeActiveWorkOrders,
          includeSafetyStock:
            input.includeSafetyStock ?? prevInput?.includeSafetyStock ?? plan.includeSafetyStock,
          maxBomDepth: input.maxBomDepth ?? prevInput?.maxBomDepth ?? plan.maxBomDepth,
          selectedSalesOrderIds:
            input.selectedSalesOrderIds ?? prevInput?.selectedSalesOrderIds ?? [],
          selectedWorkOrderIds:
            input.selectedWorkOrderIds ?? prevInput?.selectedWorkOrderIds ?? [],
          itemMappings: input.itemMappings ?? prevInput?.itemMappings ?? [],
          manualIncomingSupplies:
            input.manualIncomingSupplies ?? prevInput?.manualIncomingSupplies ?? [],
        };

        const nextRunNumber = plan.currentRunNumber + 1;
        const run = await executeAndPersistRun({
          tx,
          org,
          actor,
          planId: plan.id,
          planNumber: plan.planNumber,
          runNumber: nextRunNumber,
          previousRunId: prevRun?.id ?? null,
          inputSnapshot: nextInput,
          reason: input.reason ?? null,
          idempotencyKey: input.idempotencyKey ?? null,
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'MRP_PLAN_RECALCULATED',
            module: 'mrp',
            entityType: 'mrp_plan',
            entityId: plan.id,
            updatedValues: {
              planNumber: plan.planNumber,
              previousRunNumber: plan.currentRunNumber,
              newRunNumber: nextRunNumber,
              status: run.status,
              reason: input.reason ?? null,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        const [updatedPlan] = await tx
          .select()
          .from(mrpPlans)
          .where(eq(mrpPlans.id, plan.id))
          .limit(1);
        const detail = await mrpRepository.getRunDetail(org.id, run.id, tx);
        return { plan: updatedPlan, ...detail, idempotentHit: false };
      });
    } catch (err) {
      mapPgMrpError(err);
    }
  },

  async comparePlanRuns(
    actor: MrpActorContext,
    planId: string,
    query: { fromRunId?: string; toRunId?: string },
  ) {
    const org = await mrpRepository.resolveOrganizationScope(actor.organizationId);
    return withTransaction(async (tx) => {
      const [plan] = await tx
        .select({ id: mrpPlans.id })
        .from(mrpPlans)
        .where(and(eq(mrpPlans.organizationId, org.id), eq(mrpPlans.id, planId)))
        .limit(1);
      if (!plan) throw ApiError.notFound('MRP plan not found');

      const runs = await tx
        .select()
        .from(mrpPlanRuns)
        .where(and(eq(mrpPlanRuns.organizationId, org.id), eq(mrpPlanRuns.planId, planId)))
        .orderBy(desc(mrpPlanRuns.runNumber));

      if (runs.length < 2 && (!query.fromRunId || !query.toRunId)) {
        throw ApiError.badRequest('At least two plan runs are required to compare changes');
      }

      const toRun = query.toRunId ? runs.find((r) => r.id === query.toRunId) : runs[0];
      const fromRun = query.fromRunId
        ? runs.find((r) => r.id === query.fromRunId)
        : runs.find((r) => r.id === toRun?.previousRunId) ?? runs[1];

      if (!fromRun || !toRun) {
        throw ApiError.notFound('One or both specified MRP runs were not found for this plan');
      }

      const [fromReqs, toReqs] = await Promise.all([
        tx
          .select()
          .from(mrpRequirements)
          .where(eq(mrpRequirements.planRunId, fromRun.id))
          .orderBy(asc(mrpRequirements.itemKey)),
        tx
          .select()
          .from(mrpRequirements)
          .where(eq(mrpRequirements.planRunId, toRun.id))
          .orderBy(asc(mrpRequirements.itemKey)),
      ]);

      return compareMrpRuns({
        planId,
        fromRunId: fromRun.id,
        fromRunNumber: fromRun.runNumber,
        toRunId: toRun.id,
        toRunNumber: toRun.runNumber,
        fromRequirements: fromReqs,
        toRequirements: toReqs,
      });
    });
  },

  async listShortages(actor: MrpActorContext, params: MrpListShortagesParams) {
    const org = await mrpRepository.resolveOrganizationScope(actor.organizationId);
    return mrpRepository.listShortages(org.id, params);
  },

  async acknowledgeShortage(actor: MrpActorContext, shortageId: string, notes: string) {
    try {
      return await withTransaction(async (tx) => {
        const org = await mrpRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [shortage] = await tx
          .select()
          .from(mrpShortages)
          .where(and(eq(mrpShortages.organizationId, org.id), eq(mrpShortages.id, shortageId)))
          .for('update')
          .limit(1);
        if (!shortage) throw ApiError.notFound('MRP shortage not found');

        // M10-06: Enforce valid workflow state transitions on shortage acknowledgement
        if (shortage.status === 'RESOLVED') {
          throw ApiError.conflict('Cannot acknowledge a resolved MRP shortage');
        }
        if (shortage.status === 'ACKNOWLEDGED') {
          throw ApiError.conflict('MRP shortage is already acknowledged');
        }

        const [updated] = await tx
          .update(mrpShortages)
          .set({
            status: 'ACKNOWLEDGED',
            acknowledgedBy: actor.userId,
            acknowledgedAt: new Date(),
            acknowledgementNotes: notes.trim(),
            updatedAt: new Date(),
          })
          .where(eq(mrpShortages.id, shortage.id))
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'MRP_SHORTAGE_ACKNOWLEDGED',
            module: 'mrp',
            entityType: 'mrp_shortage',
            entityId: shortage.id,
            updatedValues: {
              itemKey: shortage.itemKey,
              shortageQty: shortage.shortageQty,
              status: 'ACKNOWLEDGED',
              notes: notes.trim(),
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return updated;
      });
    } catch (err) {
      mapPgMrpError(err);
    }
  },
};
