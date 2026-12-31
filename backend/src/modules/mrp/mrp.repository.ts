import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { getDb, type DatabaseTransaction, type DbExecutor } from '../../database/index.js';
import {
  bomHeaders,
  bomLines,
  bomRevisions,
  inventoryIssues,
  inventoryItemConfigs,
  inventoryLots,
  inventoryReturns,
  inventoryUomConversions,
  mrpBomExplosionLines,
  mrpPlanDemands,
  mrpPlanRuns,
  mrpPlans,
  mrpRequirements,
  mrpShortages,
  mrpSupplySnapshots,
  organizations,
  parts,
  productionWorkOrders,
  rawMaterialSizes,
  rawMaterials,
  salesOrderDeliverySchedules,
  salesOrderHeaders,
  salesOrderItems,
} from '../../database/schema/index.js';
import { ApiError } from '../../utils/ApiError.js';
import {
  DEFAULT_DOCUMENT_SEQUENCES,
  computePeriodLabel,
  documentSequenceService,
} from '../document-sequences/documentSequence.service.js';
import { documentSequenceRepository } from '../document-sequences/documentSequence.repository.js';
import { parseQty4, formatQty4 } from '../inventory/inventory.decimal.js';
import type {
  MrpEngineBomRevision,
  MrpEngineInventoryItem,
  MrpEngineInventoryLot,
  MrpListPlansParams,
  MrpListShortagesParams,
} from './mrp.types.js';

export async function allocateMrpPlanNumber(tx: DatabaseTransaction): Promise<string> {
  try {
    const res = await documentSequenceService.allocateNextNumber('MRP_PLAN', { tx });
    return res.documentNumber;
  } catch (err) {
    const def = DEFAULT_DOCUMENT_SEQUENCES.find((d) => d.documentType === 'MRP_PLAN');
    if (def && err instanceof ApiError && err.statusCode === 404) {
      if (documentSequenceRepository.insertIfNotExists) {
        await documentSequenceRepository.insertIfNotExists(
          {
            documentType: def.documentType,
            prefix: def.prefix,
            padding: def.padding,
            resetCycle: def.resetCycle,
            currentPeriod: computePeriodLabel(def.resetCycle, new Date()),
            nextNumber: 1,
            isActive: true,
          },
          tx,
        );
      }
      const res = await documentSequenceService.allocateNextNumber('MRP_PLAN', { tx });
      return res.documentNumber;
    }
    throw err;
  }
}

export const mrpRepository = {
  async resolveOrganizationScope(
    preferredOrgId: string | null,
    exec: DbExecutor = getDb(),
  ): Promise<{ id: string; timezone: string }> {
    if (preferredOrgId) {
      const [org] = await exec
        .select({ id: organizations.id, timezone: organizations.timezone })
        .from(organizations)
        .where(eq(organizations.id, preferredOrgId))
        .limit(1);
      if (!org) throw ApiError.notFound('Organization not found');
      return org;
    }
    const activeOrgs = await exec
      .select({ id: organizations.id, timezone: organizations.timezone })
      .from(organizations)
      .where(eq(organizations.isActive, true))
      .orderBy(asc(organizations.createdAt))
      .limit(2);
    if (activeOrgs.length === 0) {
      throw ApiError.notFound('No active organization configured');
    }
    if (activeOrgs.length > 1) {
      throw ApiError.conflict(
        'Multiple active organizations exist; explicit organizationId scope is required',
      );
    }
    return activeOrgs[0]!;
  },

  async acquirePlanLock(tx: DatabaseTransaction, orgId: string, scopeKey: string) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`mrp:${orgId}:${scopeKey}`}))`);
  },

  async getLookups(orgId: string, exec: DbExecutor = getDb()) {
    const [soRows, woRows, partRows, rmSizeRows, invItems] = await Promise.all([
      exec
        .select({
          id: salesOrderHeaders.id,
          salesOrderNumber: salesOrderHeaders.salesOrderNumber,
          customerNameSnapshot: salesOrderHeaders.customerNameSnapshot,
          status: salesOrderHeaders.status,
          requestedDeliveryDate: salesOrderHeaders.requestedDeliveryDate,
          committedDeliveryDate: salesOrderHeaders.committedDeliveryDate,
        })
        .from(salesOrderHeaders)
        .where(
          and(
            eq(salesOrderHeaders.organizationId, orgId),
            inArray(salesOrderHeaders.status, ['CONFIRMED', 'PARTIALLY_COMPLETED']),
          ),
        )
        .orderBy(desc(salesOrderHeaders.orderDate), asc(salesOrderHeaders.salesOrderNumber))
        .limit(100),
      exec
        .select({
          id: productionWorkOrders.id,
          workOrderNumber: productionWorkOrders.workOrderNumber,
          partId: productionWorkOrders.partId,
          partNumberSnapshot: productionWorkOrders.partNumberSnapshot,
          partNameSnapshot: productionWorkOrders.partNameSnapshot,
          plannedQty: productionWorkOrders.plannedQty,
          completedGoodQty: productionWorkOrders.completedGoodQty,
          status: productionWorkOrders.status,
          plannedDueDate: productionWorkOrders.plannedDueDate,
        })
        .from(productionWorkOrders)
        .where(
          and(
            eq(productionWorkOrders.organizationId, orgId),
            inArray(productionWorkOrders.status, ['DRAFT', 'RELEASED', 'IN_PROGRESS', 'ON_HOLD']),
          ),
        )
        .orderBy(desc(productionWorkOrders.createdAt))
        .limit(100),
      exec
        .select({
          id: parts.id,
          partNumber: parts.partNumber,
          partDescription: parts.partDescription,
          uom: parts.uom,
        })
        .from(parts)
        .where(eq(parts.isActive, true))
        .orderBy(asc(parts.partNumber))
        .limit(200),
      exec
        .select({
          sizeId: rawMaterialSizes.id,
          rawMaterialId: rawMaterials.id,
          materialGrade: rawMaterials.materialGrade,
          sizeLabel: rawMaterialSizes.sizeLabel,
        })
        .from(rawMaterialSizes)
        .innerJoin(rawMaterials, eq(rawMaterials.id, rawMaterialSizes.rawMaterialId))
        .where(and(eq(rawMaterials.isActive, true), eq(rawMaterialSizes.isActive, true)))
        .orderBy(asc(rawMaterials.materialGrade), asc(rawMaterialSizes.sizeLabel))
        .limit(200),
      exec
        .select({
          id: inventoryItemConfigs.id,
          itemKind: inventoryItemConfigs.itemKind,
          itemKey: inventoryItemConfigs.itemKey,
          baseUom: inventoryItemConfigs.baseUom,
          partId: inventoryItemConfigs.partId,
          rawMaterialId: inventoryItemConfigs.rawMaterialId,
          rawMaterialSizeId: inventoryItemConfigs.rawMaterialSizeId,
        })
        .from(inventoryItemConfigs)
        .where(and(eq(inventoryItemConfigs.organizationId, orgId), eq(inventoryItemConfigs.isActive, true)))
        .limit(200),
    ]);

    return {
      eligibleSalesOrders: soRows,
      activeWorkOrders: woRows,
      parts: partRows,
      rawMaterialSizes: rmSizeRows,
      inventoryItems: invItems,
    };
  },

  async loadFirmSalesOrderDemands(
    orgId: string,
    selectedSalesOrderIds: string[],
    horizonStartDate: string | null,
    horizonEndDate: string | null,
    exec: DbExecutor = getDb(),
  ) {
    const conds = [
      eq(salesOrderHeaders.organizationId, orgId),
      inArray(salesOrderHeaders.status, ['CONFIRMED', 'PARTIALLY_COMPLETED']),
    ];
    if (selectedSalesOrderIds.length > 0) {
      conds.push(inArray(salesOrderHeaders.id, selectedSalesOrderIds));
    }

    const rows = await exec
      .select({
        soId: salesOrderHeaders.id,
        soNumber: salesOrderHeaders.salesOrderNumber,
        soStatus: salesOrderHeaders.status,
        soOrderDate: salesOrderHeaders.orderDate,
        soRequestedDate: salesOrderHeaders.requestedDeliveryDate,
        soCommittedDate: salesOrderHeaders.committedDeliveryDate,
        itemId: salesOrderItems.id,
        lineNumber: salesOrderItems.lineNumber,
        customerPartNumber: salesOrderItems.customerPartNumber,
        partName: salesOrderItems.partName,
        orderedQuantity: salesOrderItems.orderedQuantity,
        fulfilledQuantity: salesOrderItems.fulfilledQuantity,
        uom: salesOrderItems.uom,
        itemCommitmentDate: salesOrderItems.deliveryCommitmentDate,
      })
      .from(salesOrderItems)
      .innerJoin(salesOrderHeaders, eq(salesOrderHeaders.id, salesOrderItems.salesOrderId))
      .where(and(...conds))
      .orderBy(asc(salesOrderHeaders.salesOrderNumber), asc(salesOrderItems.lineNumber));

    if (rows.length === 0) return [];

    const itemIds = rows.map((r) => r.itemId);
    const schedules = await exec
      .select()
      .from(salesOrderDeliverySchedules)
      .where(
        and(
          inArray(salesOrderDeliverySchedules.salesOrderItemId, itemIds),
          inArray(salesOrderDeliverySchedules.status, ['PENDING', 'COMMITTED', 'PARTIALLY_DISPATCHED']),
        ),
      );
    const schedByItem = new Map<string, typeof schedules>();
    for (const s of schedules) {
      const list = schedByItem.get(s.salesOrderItemId) ?? [];
      list.push(s);
      schedByItem.set(s.salesOrderItemId, list);
    }

    const results: Array<{
      soId: string;
      soNumber: string;
      itemId: string;
      lineNumber: number;
      customerPartNumber: string;
      partName: string;
      orderedQty: string;
      fulfilledQty: string;
      uom: string;
      requiredByDate: string | null;
    }> = [];

    for (const r of rows) {
      const activeScheds = schedByItem.get(r.itemId) ?? [];
      let requiredByDate =
        r.itemCommitmentDate ?? r.soCommittedDate ?? r.soRequestedDate ?? r.soOrderDate ?? null;
      if (activeScheds.length > 0) {
        const earliest = activeScheds
          .map((s) => s.committedDeliveryDate ?? s.requestedDeliveryDate)
          .filter(Boolean)
          .sort()[0];
        if (earliest) requiredByDate = earliest;
      }

      if (horizonStartDate && requiredByDate && requiredByDate < horizonStartDate) continue;
      if (horizonEndDate && requiredByDate && requiredByDate > horizonEndDate) continue;

      results.push({
        soId: r.soId,
        soNumber: r.soNumber,
        itemId: r.itemId,
        lineNumber: r.lineNumber,
        customerPartNumber: r.customerPartNumber,
        partName: r.partName,
        orderedQty: r.orderedQuantity,
        fulfilledQty: r.fulfilledQuantity,
        uom: r.uom,
        requiredByDate,
      });
    }

    return results;
  },

  async loadActiveWorkOrders(
    orgId: string,
    selectedWorkOrderIds: string[],
    exec: DbExecutor = getDb(),
  ) {
    const conds = [
      eq(productionWorkOrders.organizationId, orgId),
      inArray(productionWorkOrders.status, ['DRAFT', 'RELEASED', 'IN_PROGRESS', 'ON_HOLD']),
    ];
    if (selectedWorkOrderIds.length > 0) {
      conds.push(inArray(productionWorkOrders.id, selectedWorkOrderIds));
    }
    return exec
      .select({
        id: productionWorkOrders.id,
        workOrderNumber: productionWorkOrders.workOrderNumber,
        salesOrderId: productionWorkOrders.salesOrderId,
        salesOrderItemId: productionWorkOrders.salesOrderItemId,
        partId: productionWorkOrders.partId,
        bomRevisionId: productionWorkOrders.bomRevisionId,
        partNumberSnapshot: productionWorkOrders.partNumberSnapshot,
        partNameSnapshot: productionWorkOrders.partNameSnapshot,
        plannedQty: productionWorkOrders.plannedQty,
        completedGoodQty: productionWorkOrders.completedGoodQty,
        uom: productionWorkOrders.uom,
        plannedDueDate: productionWorkOrders.plannedDueDate,
        status: productionWorkOrders.status,
      })
      .from(productionWorkOrders)
      .where(and(...conds))
      .orderBy(asc(productionWorkOrders.workOrderNumber));
  },

  async loadWorkOrderCommittedBySoItem(orgId: string, soItemIds: string[], exec: DbExecutor = getDb()) {
    const map = new Map<string, bigint>();
    if (soItemIds.length === 0) return map;
    const rows = await exec
      .select({
        salesOrderItemId: productionWorkOrders.salesOrderItemId,
        plannedQty: productionWorkOrders.plannedQty,
      })
      .from(productionWorkOrders)
      .where(
        and(
          eq(productionWorkOrders.organizationId, orgId),
          inArray(productionWorkOrders.salesOrderItemId, soItemIds),
          inArray(productionWorkOrders.status, ['DRAFT', 'RELEASED', 'IN_PROGRESS', 'ON_HOLD']),
        ),
      );
    for (const r of rows) {
      if (!r.salesOrderItemId) continue;
      map.set(r.salesOrderItemId, (map.get(r.salesOrderItemId) ?? 0n) + parseQty4(r.plannedQty));
    }
    return map;
  },

  async loadWorkOrderNetIssuedMap(orgId: string, workOrderIds: string[], exec: DbExecutor = getDb()) {
    const result = new Map<string, string>();
    if (workOrderIds.length === 0) return result;
    const issueRows = await exec
      .select({
        workOrderId: inventoryIssues.workOrderId,
        itemKey: inventoryItemConfigs.itemKey,
        issueId: inventoryIssues.id,
        issuedQty: inventoryIssues.issuedQty,
        reversedQty: inventoryIssues.reversedQty,
      })
      .from(inventoryIssues)
      .innerJoin(inventoryItemConfigs, eq(inventoryItemConfigs.id, inventoryIssues.itemConfigId))
      .where(
        and(
          eq(inventoryIssues.organizationId, orgId),
          inArray(inventoryIssues.workOrderId, workOrderIds),
        ),
      );
    if (issueRows.length === 0) return result;
    const issueIds = issueRows.map((i) => i.issueId);
    const returnRows = await exec
      .select({
        issueId: inventoryReturns.issueId,
        returnedQty: inventoryReturns.returnedQty,
        reversedQty: inventoryReturns.reversedQty,
      })
      .from(inventoryReturns)
      .where(
        and(
          eq(inventoryReturns.organizationId, orgId),
          inArray(inventoryReturns.issueId, issueIds),
        ),
      );
    const netRetByIssue = new Map<string, bigint>();
    for (const ret of returnRows) {
      const netRet = parseQty4(ret.returnedQty) - parseQty4(ret.reversedQty);
      netRetByIssue.set(ret.issueId, (netRetByIssue.get(ret.issueId) ?? 0n) + netRet);
    }

    const totals = new Map<string, bigint>();
    for (const iss of issueRows) {
      if (!iss.workOrderId) continue;
      const key = `${iss.workOrderId}:${iss.itemKey}`;
      const netIss =
        parseQty4(iss.issuedQty) - parseQty4(iss.reversedQty) - (netRetByIssue.get(iss.issueId) ?? 0n);
      if (netIss > 0n) {
        totals.set(key, (totals.get(key) ?? 0n) + netIss);
      }
    }
    for (const [k, v] of totals.entries()) {
      result.set(k, formatQty4(v));
    }
    return result;
  },

  async loadActivePartsMap(exec: DbExecutor = getDb()) {
    const rows = await exec
      .select({
        id: parts.id,
        partNumber: parts.partNumber,
        partDescription: parts.partDescription,
        uom: parts.uom,
        isActive: parts.isActive,
      })
      .from(parts)
      .where(eq(parts.isActive, true));
    const byId = new Map(rows.map((p) => [p.id, p]));
    const byNumberLower = new Map(rows.map((p) => [p.partNumber.trim().toLowerCase(), p]));
    return { byId, byNumberLower };
  },

  async loadAllActiveBomRevisions(exec: DbExecutor = getDb()): Promise<{
    byParentPartId: Map<string, MrpEngineBomRevision>;
    byRevisionId: Map<string, MrpEngineBomRevision>;
  }> {
    const headers = await exec
      .select({
        bomId: bomHeaders.id,
        bomNumber: bomHeaders.bomNumber,
        parentPartId: bomHeaders.parentPartId,
        revisionId: bomRevisions.id,
        revisionNumber: bomRevisions.revisionNumber,
        status: bomRevisions.status,
        effectiveFrom: bomRevisions.effectiveFrom,
      })
      .from(bomHeaders)
      .innerJoin(bomRevisions, eq(bomRevisions.id, bomHeaders.activeRevisionId))
      .where(and(eq(bomHeaders.isActive, true), eq(bomRevisions.status, 'ACTIVE')));

    const byParentPartId = new Map<string, MrpEngineBomRevision>();
    const byRevisionId = new Map<string, MrpEngineBomRevision>();
    if (headers.length === 0) return { byParentPartId, byRevisionId };

    const revIds = headers.map((h) => h.revisionId);
    const lines = await exec
      .select({
        bomRevisionId: bomLines.bomRevisionId,
        bomLineId: bomLines.id,
        lineNumber: bomLines.lineNumber,
        componentType: bomLines.componentType,
        componentPartId: bomLines.componentPartId,
        componentPartNumber: parts.partNumber,
        componentPartDescription: parts.partDescription,
        componentPartItemType: parts.itemType,
        rawMaterialId: bomLines.rawMaterialId,
        rawMaterialSizeId: bomLines.rawMaterialSizeId,
        rawMaterialGrade: rawMaterials.materialGrade,
        rawMaterialSizeLabel: rawMaterialSizes.sizeLabel,
        quantityPerParent: bomLines.quantityPerParent,
        uom: bomLines.uom,
        scrapPct: bomLines.scrapPct,
        makeBuy: bomLines.makeBuy,
      })
      .from(bomLines)
      .leftJoin(parts, eq(parts.id, bomLines.componentPartId))
      .leftJoin(rawMaterials, eq(rawMaterials.id, bomLines.rawMaterialId))
      .leftJoin(rawMaterialSizes, eq(rawMaterialSizes.id, bomLines.rawMaterialSizeId))
      .where(inArray(bomLines.bomRevisionId, revIds))
      .orderBy(asc(bomLines.lineNumber));

    const headerMap = new Map(headers.map((h) => [h.revisionId, h]));
    for (const h of headers) {
      const obj: MrpEngineBomRevision = {
        bomId: h.bomId,
        bomNumber: h.bomNumber,
        revisionId: h.revisionId,
        revisionNumber: h.revisionNumber,
        parentPartId: h.parentPartId,
        status: h.status,
        effectiveFrom: h.effectiveFrom,
        lines: [],
      };
      byParentPartId.set(h.parentPartId, obj);
      byRevisionId.set(h.revisionId, obj);
    }

    for (const l of lines) {
      const hdr = headerMap.get(l.bomRevisionId);
      const revObj = byRevisionId.get(l.bomRevisionId);
      if (!hdr || !revObj) continue;
      revObj.lines.push({
        bomId: hdr.bomId,
        bomRevisionId: l.bomRevisionId,
        bomLineId: l.bomLineId,
        componentType: l.componentType,
        componentPartId: l.componentPartId,
        componentPartNumber: l.componentPartNumber,
        componentPartDescription: l.componentPartDescription,
        componentPartItemType: l.componentPartItemType,
        rawMaterialId: l.rawMaterialId,
        rawMaterialSizeId: l.rawMaterialSizeId,
        rawMaterialGrade: l.rawMaterialGrade,
        rawMaterialSizeLabel: l.rawMaterialSizeLabel,
        quantityPerParent: l.quantityPerParent,
        uom: l.uom,
        scrapPct: l.scrapPct,
        makeBuy: l.makeBuy,
      });
    }

    return { byParentPartId, byRevisionId };
  },

  async loadBomRevisionsByIds(
    revisionIds: string[],
    exec: DbExecutor = getDb(),
  ): Promise<Map<string, MrpEngineBomRevision>> {
    const uniqueIds = Array.from(new Set(revisionIds.filter(Boolean)));
    const result = new Map<string, MrpEngineBomRevision>();
    if (uniqueIds.length === 0) return result;

    const headers = await exec
      .select({
        bomId: bomHeaders.id,
        bomNumber: bomHeaders.bomNumber,
        parentPartId: bomHeaders.parentPartId,
        revisionId: bomRevisions.id,
        revisionNumber: bomRevisions.revisionNumber,
        status: bomRevisions.status,
        effectiveFrom: bomRevisions.effectiveFrom,
      })
      .from(bomRevisions)
      .innerJoin(bomHeaders, eq(bomHeaders.id, bomRevisions.bomId))
      .where(inArray(bomRevisions.id, uniqueIds));

    if (headers.length === 0) return result;

    const lines = await exec
      .select({
        bomRevisionId: bomLines.bomRevisionId,
        bomLineId: bomLines.id,
        lineNumber: bomLines.lineNumber,
        componentType: bomLines.componentType,
        componentPartId: bomLines.componentPartId,
        componentPartNumber: parts.partNumber,
        componentPartDescription: parts.partDescription,
        componentPartItemType: parts.itemType,
        rawMaterialId: bomLines.rawMaterialId,
        rawMaterialSizeId: bomLines.rawMaterialSizeId,
        rawMaterialGrade: rawMaterials.materialGrade,
        rawMaterialSizeLabel: rawMaterialSizes.sizeLabel,
        quantityPerParent: bomLines.quantityPerParent,
        uom: bomLines.uom,
        scrapPct: bomLines.scrapPct,
        makeBuy: bomLines.makeBuy,
      })
      .from(bomLines)
      .leftJoin(parts, eq(parts.id, bomLines.componentPartId))
      .leftJoin(rawMaterials, eq(rawMaterials.id, bomLines.rawMaterialId))
      .leftJoin(rawMaterialSizes, eq(rawMaterialSizes.id, bomLines.rawMaterialSizeId))
      .where(inArray(bomLines.bomRevisionId, headers.map((h) => h.revisionId)))
      .orderBy(asc(bomLines.lineNumber));

    const headerMap = new Map(headers.map((h) => [h.revisionId, h]));
    for (const h of headers) {
      result.set(h.revisionId, {
        bomId: h.bomId,
        bomNumber: h.bomNumber,
        revisionId: h.revisionId,
        revisionNumber: h.revisionNumber,
        parentPartId: h.parentPartId,
        status: h.status,
        effectiveFrom: h.effectiveFrom,
        lines: [],
      });
    }

    for (const l of lines) {
      const hdr = headerMap.get(l.bomRevisionId);
      const revObj = result.get(l.bomRevisionId);
      if (!hdr || !revObj) continue;
      revObj.lines.push({
        bomId: hdr.bomId,
        bomRevisionId: l.bomRevisionId,
        bomLineId: l.bomLineId,
        componentType: l.componentType,
        componentPartId: l.componentPartId,
        componentPartNumber: l.componentPartNumber,
        componentPartDescription: l.componentPartDescription,
        componentPartItemType: l.componentPartItemType,
        rawMaterialId: l.rawMaterialId,
        rawMaterialSizeId: l.rawMaterialSizeId,
        rawMaterialGrade: l.rawMaterialGrade,
        rawMaterialSizeLabel: l.rawMaterialSizeLabel,
        quantityPerParent: l.quantityPerParent,
        uom: l.uom,
        scrapPct: l.scrapPct,
        makeBuy: l.makeBuy,
      });
    }

    return result;
  },

  async loadInventorySupplySnapshot(orgId: string, exec: DbExecutor = getDb()): Promise<{
    inventoryByItemKey: Map<string, MrpEngineInventoryItem>;
    lotsByItemKey: Map<string, MrpEngineInventoryLot[]>;
  }> {
    const items = await exec
      .select()
      .from(inventoryItemConfigs)
      .where(and(eq(inventoryItemConfigs.organizationId, orgId), eq(inventoryItemConfigs.isActive, true)));

    const inventoryByItemKey = new Map<string, MrpEngineInventoryItem>();
    const lotsByItemKey = new Map<string, MrpEngineInventoryLot[]>();
    if (items.length === 0) return { inventoryByItemKey, lotsByItemKey };

    const cfgIds = items.map((i) => i.id);
    const [convs, lots] = await Promise.all([
      exec
        .select()
        .from(inventoryUomConversions)
        .where(
          and(
            eq(inventoryUomConversions.organizationId, orgId),
            inArray(inventoryUomConversions.itemConfigId, cfgIds),
          ),
        ),
      exec
        .select()
        .from(inventoryLots)
        .where(and(eq(inventoryLots.organizationId, orgId), inArray(inventoryLots.itemConfigId, cfgIds))),
    ]);

    const convsByCfg = new Map<string, typeof convs>();
    for (const c of convs) {
      const list = convsByCfg.get(c.itemConfigId) ?? [];
      list.push(c);
      convsByCfg.set(c.itemConfigId, list);
    }

    const keyByCfg = new Map<string, string>();
    for (const item of items) {
      keyByCfg.set(item.id, item.itemKey);
      inventoryByItemKey.set(item.itemKey, {
        itemConfigId: item.id,
        itemKind: item.itemKind,
        itemKey: item.itemKey,
        partId: item.partId,
        rawMaterialId: item.rawMaterialId,
        rawMaterialSizeId: item.rawMaterialSizeId,
        baseUom: item.baseUom,
        safetyStockQty: item.safetyStockQty,
        isActive: item.isActive,
        uomConversions: (convsByCfg.get(item.id) ?? []).map((c) => ({
          fromUom: c.fromUom,
          toBaseFactor: c.toBaseFactor,
          isActive: c.isActive,
        })),
      });
    }

    for (const l of lots) {
      const itemKey = keyByCfg.get(l.itemConfigId);
      if (!itemKey) continue;
      const list = lotsByItemKey.get(itemKey) ?? [];
      list.push({
        id: l.id,
        itemConfigId: l.itemConfigId,
        itemKey,
        lotNumber: l.lotNumber,
        qualityStatus: l.qualityStatus,
        hasQcHold: l.hasQcHold,
        hasExpiryHold: l.hasExpiryHold,
        availableQty: l.availableQty,
        reservedQty: l.reservedQty,
        quarantinedQty: l.quarantinedQty,
        rejectedQty: l.rejectedQty,
        uom: l.uom,
        expiryDate: l.expiryDate,
      });
      lotsByItemKey.set(itemKey, list);
    }

    return { inventoryByItemKey, lotsByItemKey };
  },

  async listPlans(orgId: string, params: MrpListPlansParams, exec: DbExecutor = getDb()) {
    const conds = [eq(mrpPlans.organizationId, orgId)];
    if (params.status) conds.push(eq(mrpPlans.status, params.status));
    if (params.search?.trim()) {
      const pat = `%${params.search.trim()}%`;
      conds.push(or(ilike(mrpPlans.planNumber, pat), ilike(mrpPlans.planName, pat))!);
    }
    const whereClause = and(...conds);
    const offset = (params.page - 1) * params.limit;

    const [countRows, rows] = await Promise.all([
      exec.select({ total: sql<string>`count(*)::text` }).from(mrpPlans).where(whereClause),
      exec
        .select()
        .from(mrpPlans)
        .where(whereClause)
        .orderBy(desc(mrpPlans.updatedAt), desc(mrpPlans.createdAt))
        .limit(params.limit)
        .offset(offset),
    ]);

    const total = Number(countRows[0]?.total ?? 0);
    const runIds = rows.map((r) => r.latestRunId).filter((x): x is string => Boolean(x));
    const runs =
      runIds.length > 0
        ? await exec.select().from(mrpPlanRuns).where(inArray(mrpPlanRuns.id, runIds))
        : [];
    const runMap = new Map(runs.map((r) => [r.id, r]));

    return {
      items: rows.map((p) => ({
        ...p,
        latestRun: p.latestRunId ? runMap.get(p.latestRunId) ?? null : null,
      })),
      meta: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
      },
    };
  },

  async listShortages(orgId: string, params: MrpListShortagesParams, exec: DbExecutor = getDb()) {
    const conds = [eq(mrpShortages.organizationId, orgId)];
    if (params.status) conds.push(eq(mrpShortages.status, params.status));
    if (params.planId) conds.push(eq(mrpShortages.planId, params.planId));
    if (params.onlyLatestRuns !== false) {
      conds.push(eq(mrpShortages.planRunId, mrpPlans.latestRunId));
    }
    if (params.search?.trim()) {
      const pat = `%${params.search.trim()}%`;
      conds.push(
        or(
          ilike(mrpShortages.itemCodeSnapshot, pat),
          ilike(mrpShortages.itemNameSnapshot, pat),
          ilike(mrpPlans.planNumber, pat),
          ilike(mrpPlans.planName, pat),
        )!,
      );
    }
    const whereClause = and(...conds);
    const offset = (params.page - 1) * params.limit;

    const [countRows, rows] = await Promise.all([
      exec
        .select({ total: sql<string>`count(*)::text` })
        .from(mrpShortages)
        .innerJoin(mrpPlans, eq(mrpPlans.id, mrpShortages.planId))
        .where(whereClause),
      exec
        .select({
          shortage: mrpShortages,
          planNumber: mrpPlans.planNumber,
          planName: mrpPlans.planName,
        })
        .from(mrpShortages)
        .innerJoin(mrpPlans, eq(mrpPlans.id, mrpShortages.planId))
        .where(whereClause)
        .orderBy(asc(mrpShortages.requiredByDate), desc(mrpShortages.shortageQty))
        .limit(params.limit)
        .offset(offset),
    ]);

    const total = Number(countRows[0]?.total ?? 0);
    return {
      items: rows.map((r) => ({
        ...r.shortage,
        planNumber: r.planNumber,
        planName: r.planName,
      })),
      meta: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
      },
    };
  },

  async getRunDetail(orgId: string, runId: string, exec: DbExecutor = getDb()) {
    const [run] = await exec
      .select()
      .from(mrpPlanRuns)
      .where(and(eq(mrpPlanRuns.organizationId, orgId), eq(mrpPlanRuns.id, runId)))
      .limit(1);
    if (!run) return null;

    const [demands, explosionLines, supplySnapshots, requirements, shortages] = await Promise.all([
      exec
        .select()
        .from(mrpPlanDemands)
        .where(and(eq(mrpPlanDemands.organizationId, orgId), eq(mrpPlanDemands.planRunId, run.id)))
        .orderBy(asc(mrpPlanDemands.sourceReference)),
      exec
        .select()
        .from(mrpBomExplosionLines)
        .where(
          and(
            eq(mrpBomExplosionLines.organizationId, orgId),
            eq(mrpBomExplosionLines.planRunId, run.id),
          ),
        )
        .orderBy(asc(mrpBomExplosionLines.level), asc(mrpBomExplosionLines.pathSnapshot)),
      exec
        .select()
        .from(mrpSupplySnapshots)
        .where(
          and(
            eq(mrpSupplySnapshots.organizationId, orgId),
            eq(mrpSupplySnapshots.planRunId, run.id),
          ),
        )
        .orderBy(asc(mrpSupplySnapshots.itemKey), asc(mrpSupplySnapshots.sourceType)),
      exec
        .select()
        .from(mrpRequirements)
        .where(and(eq(mrpRequirements.organizationId, orgId), eq(mrpRequirements.planRunId, run.id)))
        .orderBy(desc(mrpRequirements.shortageQty), asc(mrpRequirements.itemCodeSnapshot)),
      exec
        .select()
        .from(mrpShortages)
        .where(and(eq(mrpShortages.organizationId, orgId), eq(mrpShortages.planRunId, run.id)))
        .orderBy(asc(mrpShortages.requiredByDate), desc(mrpShortages.shortageQty)),
    ]);

    return {
      run,
      demands,
      explosionLines,
      supplySnapshots,
      requirements,
      shortages,
    };
  },
};
