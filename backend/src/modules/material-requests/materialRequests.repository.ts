import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { getDb, type DatabaseTransaction, type DbExecutor } from '../../database/index.js';
import {
  inventoryItemConfigs,
  inventoryLots,
  materialRequestHistory,
  materialRequestLines,
  materialRequests,
  mrpPlans,
  mrpShortages,
  organizations,
  parts,
  productionWorkOrders,
  rawMaterialSizes,
  rawMaterials,
} from '../../database/schema/index.js';
import { ApiError } from '../../utils/ApiError.js';
import {
  DEFAULT_DOCUMENT_SEQUENCES,
  computePeriodLabel,
  documentSequenceService,
} from '../document-sequences/documentSequence.service.js';
import { documentSequenceRepository } from '../document-sequences/documentSequence.repository.js';
import { formatQty4, getAsiaKolkataTodayIso, parseQty4 } from '../inventory/inventory.decimal.js';
import type { ListMaterialRequestsParams } from './materialRequests.types.js';

export async function allocateMaterialRequestNumber(tx: DatabaseTransaction): Promise<string> {
  try {
    const res = await documentSequenceService.allocateNextNumber('MATERIAL_REQUEST', { tx });
    return res.documentNumber;
  } catch (err) {
    const def = DEFAULT_DOCUMENT_SEQUENCES.find((d) => d.documentType === 'MATERIAL_REQUEST');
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
      const res = await documentSequenceService.allocateNextNumber('MATERIAL_REQUEST', { tx });
      return res.documentNumber;
    }
    throw err;
  }
}

export const materialRequestsRepository = {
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
    if (activeOrgs.length === 0) throw ApiError.notFound('No active organization configured');
    if (activeOrgs.length > 1) {
      throw ApiError.conflict(
        'Multiple active organizations exist; explicit organizationId scope is required',
      );
    }
    return activeOrgs[0]!;
  },

  async acquireLock(tx: DatabaseTransaction, orgId: string, scopeKey: string) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`mr:${orgId}:${scopeKey}`}))`);
  },

  async getLookups(orgId: string, exec: DbExecutor = getDb()) {
    const [partRows, rmSizeRows, woRows, shortageRows] = await Promise.all([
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
          id: productionWorkOrders.id,
          workOrderNumber: productionWorkOrders.workOrderNumber,
          partNumberSnapshot: productionWorkOrders.partNumberSnapshot,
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
          id: mrpShortages.id,
          planId: mrpShortages.planId,
          planRunId: mrpShortages.planRunId,
          planNumber: mrpPlans.planNumber,
          itemKey: mrpShortages.itemKey,
          itemCodeSnapshot: mrpShortages.itemCodeSnapshot,
          itemNameSnapshot: mrpShortages.itemNameSnapshot,
          baseUom: mrpShortages.baseUom,
          shortageQty: mrpShortages.shortageQty,
          requiredByDate: mrpShortages.requiredByDate,
          status: mrpShortages.status,
        })
        .from(mrpShortages)
        .innerJoin(mrpPlans, eq(mrpPlans.id, mrpShortages.planId))
        .where(
          and(
            eq(mrpShortages.organizationId, orgId),
            inArray(mrpShortages.status, ['OPEN', 'ACKNOWLEDGED']),
          ),
        )
        .orderBy(asc(mrpShortages.requiredByDate), desc(mrpShortages.shortageQty))
        .limit(100),
    ]);

    return {
      parts: partRows,
      rawMaterialSizes: rmSizeRows,
      activeWorkOrders: woRows,
      eligibleMrpShortages: shortageRows,
    };
  },

  async computeAvailableQtyByItemKey(
    orgId: string,
    itemKeys: string[],
    exec: DbExecutor = getDb(),
  ): Promise<Map<string, { itemConfigId: string; availableQty: string; baseUom: string }>> {
    const result = new Map<string, { itemConfigId: string; availableQty: string; baseUom: string }>();
    const uniqueKeys = Array.from(new Set(itemKeys.filter(Boolean)));
    if (uniqueKeys.length === 0) return result;

    const todayIst = getAsiaKolkataTodayIso(new Date());
    const configs = await exec
      .select({
        id: inventoryItemConfigs.id,
        itemKey: inventoryItemConfigs.itemKey,
        baseUom: inventoryItemConfigs.baseUom,
      })
      .from(inventoryItemConfigs)
      .where(
        and(
          eq(inventoryItemConfigs.organizationId, orgId),
          inArray(inventoryItemConfigs.itemKey, uniqueKeys),
        ),
      );

    if (configs.length === 0) return result;
    const cfgIds = configs.map((c) => c.id);
    const lots = await exec
      .select({
        itemConfigId: inventoryLots.itemConfigId,
        availableQty: inventoryLots.availableQty,
        qualityStatus: inventoryLots.qualityStatus,
        hasQcHold: inventoryLots.hasQcHold,
        hasExpiryHold: inventoryLots.hasExpiryHold,
        expiryDate: inventoryLots.expiryDate,
      })
      .from(inventoryLots)
      .where(and(eq(inventoryLots.organizationId, orgId), inArray(inventoryLots.itemConfigId, cfgIds)));

    const availByCfg = new Map<string, bigint>();
    for (const l of lots) {
      const eligible =
        (l.qualityStatus === 'ACCEPTED' || l.qualityStatus === 'PARTIALLY_ACCEPTED') &&
        !l.hasQcHold &&
        !l.hasExpiryHold &&
        (!l.expiryDate || l.expiryDate >= todayIst);
      if (!eligible) continue;
      availByCfg.set(l.itemConfigId, (availByCfg.get(l.itemConfigId) ?? 0n) + parseQty4(l.availableQty));
    }

    for (const c of configs) {
      result.set(c.itemKey, {
        itemConfigId: c.id,
        availableQty: formatQty4(availByCfg.get(c.id) ?? 0n),
        baseUom: c.baseUom,
      });
    }
    return result;
  },

  async list(orgId: string, params: ListMaterialRequestsParams, exec: DbExecutor = getDb()) {
    const conds = [eq(materialRequests.organizationId, orgId)];
    if (params.status) conds.push(eq(materialRequests.status, params.status));
    if (params.sourceType) conds.push(eq(materialRequests.sourceType, params.sourceType));
    if (params.department?.trim()) {
      conds.push(ilike(materialRequests.requestingDepartment, `%${params.department.trim()}%`));
    }
    if (params.search?.trim()) {
      const pat = `%${params.search.trim()}%`;
      conds.push(
        or(
          ilike(materialRequests.requestNumber, pat),
          ilike(materialRequests.requestingDepartment, pat),
          ilike(materialRequests.purpose, pat),
        )!,
      );
    }
    const whereClause = and(...conds);
    const offset = (params.page - 1) * params.limit;

    const [countRows, rows] = await Promise.all([
      exec
        .select({ total: sql<string>`count(*)::text` })
        .from(materialRequests)
        .where(whereClause),
      exec
        .select()
        .from(materialRequests)
        .where(whereClause)
        .orderBy(desc(materialRequests.createdAt))
        .limit(params.limit)
        .offset(offset),
    ]);

    const total = Number(countRows[0]?.total ?? 0);
    return {
      items: rows,
      meta: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
      },
    };
  },

  async getDetail(orgId: string, id: string, exec: DbExecutor = getDb()) {
    const [header] = await exec
      .select()
      .from(materialRequests)
      .where(and(eq(materialRequests.organizationId, orgId), eq(materialRequests.id, id)))
      .limit(1);
    if (!header) return null;

    const [lines, history] = await Promise.all([
      exec
        .select()
        .from(materialRequestLines)
        .where(
          and(
            eq(materialRequestLines.organizationId, orgId),
            eq(materialRequestLines.materialRequestId, header.id),
          ),
        )
        .orderBy(asc(materialRequestLines.lineNumber)),
      exec
        .select()
        .from(materialRequestHistory)
        .where(
          and(
            eq(materialRequestHistory.organizationId, orgId),
            eq(materialRequestHistory.materialRequestId, header.id),
          ),
        )
        .orderBy(desc(materialRequestHistory.createdAt)),
    ]);

    return { request: header, lines, history };
  },
};
