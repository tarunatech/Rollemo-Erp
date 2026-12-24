import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import {
  getDb,
  schema,
  type DatabaseTransaction,
  type DbExecutor,
} from '../../database/index.js';
import type { PaginationMeta } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { documentSequenceRepository } from '../document-sequences/documentSequence.repository.js';
import {
  computePeriodLabel,
  DEFAULT_DOCUMENT_SEQUENCES,
  documentSequenceService,
} from '../document-sequences/documentSequence.service.js';
import { escapeIlikePattern } from '../rfqs/rfq.repository.js';
import {
  buildLotBalanceSnapshot,
  formatQty4,
  getAsiaKolkataTodayIso,
  maskLedgerSnapshot,
  multiplyQtyByUnitCost4,
  parseQty4,
} from './inventory.decimal.js';
import type {
  InventoryDashboardSummary,
  ItemConfigListItem,
  LedgerMovementType,
  LotView,
  StockBucket,
} from './inventory.types.js';

const {
  documents,
  inventoryAdjustments,
  inventoryIssueAllocations,
  inventoryIssueReversalAllocations,
  inventoryIssueReversals,
  inventoryIssues,
  inventoryItemConfigs,
  inventoryLotQcApplications,
  inventoryLots,
  inventoryReceiptLines,
  inventoryReceiptReversalLines,
  inventoryReceiptReversals,
  inventoryReceipts,
  inventoryReservationAllocations,
  inventoryReservations,
  inventoryReturnAllocations,
  inventoryReturnReversalAllocations,
  inventoryReturnReversals,
  inventoryReturns,
  inventoryStockLedger,
  inventorySupplierReturnLines,
  inventorySupplierReturns,
  inventoryUomConversions,
  organizations,
  parts,
  productionWorkOrders,
  qcFinishedGoodsEligibility,
  qcProductionWorkOrders,
  qualityInspections,
  qualityRejections,
  rawMaterials,
  rawMaterialSizes,
  salesOrderHeaders,
  users,
  vendors,
} = schema;

export function mapPgInventoryError(err: unknown): never {
  const candidate = err as {
    code?: string;
    constraint?: string;
    message?: string;
    cause?: { code?: string; constraint?: string; message?: string };
  };
  const code = candidate?.code ?? candidate?.cause?.code;
  const constraint = candidate?.constraint ?? candidate?.cause?.constraint ?? '';
  const msg = candidate?.message ?? candidate?.cause?.message ?? '';

  if (code === '23505') {
    if (constraint.includes('inv_cfg_org_part_uq') || constraint.includes('inv_cfg_org_rms_uq') || constraint.includes('inv_cfg_org_key_uq')) {
      throw ApiError.conflict('Inventory item configuration already exists for this part or raw material size');
    }
    if (constraint.includes('inv_uom_conv_cfg_from_uq')) {
      throw ApiError.conflict('A UOM conversion already exists for that source unit on this item');
    }
    if (constraint.includes('inv_lot_qc_apps_initial_insp_uq')) {
      throw ApiError.conflict('Initial QC disposition for this inspection and lot has already been applied');
    }
    if (constraint.includes('idem')) {
      throw ApiError.conflict('Duplicate idempotency key for this inventory operation');
    }
    throw ApiError.conflict('Inventory record violates a unique constraint');
  }

  if (code === '23514') {
    throw ApiError.conflict(msg || 'Inventory database integrity constraint failed');
  }

  if (code === '23503') {
    throw ApiError.badRequest(msg || 'Referenced inventory or master record does not exist in this organization');
  }

  throw err;
}

export async function allocateInventoryDocNumber(
  docType: string,
  tx: DatabaseTransaction,
): Promise<string> {
  try {
    const res = await documentSequenceService.allocateNextNumber(docType, { tx });
    return res.documentNumber;
  } catch (err) {
    const def = DEFAULT_DOCUMENT_SEQUENCES.find((d) => d.documentType === docType);
    if (
      def &&
      err instanceof ApiError &&
      err.statusCode === 404
    ) {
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
      } else {
        await documentSequenceRepository.upsert(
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
      const res = await documentSequenceService.allocateNextNumber(docType, { tx });
      return res.documentNumber;
    }
    throw err;
  }
}

export async function recordLedgerEntryTx(
  tx: DatabaseTransaction,
  params: {
    organizationId: string;
    itemConfigId: string;
    lot: typeof inventoryLots.$inferSelect;
    movementType: LedgerMovementType;
    bucketAffected: StockBucket;
    qtyDelta: string;
    unitCostInr: string;
    extendedCostInr: string;
    sourceType: string;
    sourceId: string | null;
    sourceReference: string | null;
    receiptId?: string | null;
    receiptReversalId?: string | null;
    reservationId?: string | null;
    issueId?: string | null;
    issueReversalId?: string | null;
    returnId?: string | null;
    returnReversalId?: string | null;
    supplierReturnId?: string | null;
    adjustmentId?: string | null;
    qcApplicationId?: string | null;
    reversesLedgerId?: string | null;
    requestIdempotencyKey?: string | null;
    reason?: string | null;
    actorUserId: string;
    occurredAt?: Date;
  },
) {
  const ledgerNumber = await allocateInventoryDocNumber('INVENTORY_LEDGER', tx);
  const snapshot = buildLotBalanceSnapshot({
    lotNumber: params.lot.lotNumber,
    qualityStatus: params.lot.qualityStatus,
    uom: params.lot.uom,
    unitCostInr: params.lot.unitCostInr,
    availableQty4: parseQty4(params.lot.availableQty),
    reservedQty4: parseQty4(params.lot.reservedQty),
    quarantinedQty4: parseQty4(params.lot.quarantinedQty),
    consumedQty4: parseQty4(params.lot.consumedQty),
    rejectedQty4: parseQty4(params.lot.rejectedQty),
    supplierReturnedQty4: parseQty4(params.lot.supplierReturnedQty),
    receiptReversedQty4: parseQty4(params.lot.receiptReversedQty),
    returnReversedQty4: parseQty4(params.lot.returnReversedQty),
    receivedQty4: parseQty4(params.lot.receivedQty),
    returnedQty4: parseQty4(params.lot.returnedQty),
    adjustedNetQty4: parseQty4(params.lot.adjustedNetQty),
  });

  const [entry] = await tx
    .insert(inventoryStockLedger)
    .values({
      organizationId: params.organizationId,
      ledgerNumber,
      itemConfigId: params.itemConfigId,
      lotId: params.lot.id,
      movementType: params.movementType,
      bucketAffected: params.bucketAffected,
      qtyDelta: params.qtyDelta,
      uom: params.lot.uom,
      unitCostInr: params.unitCostInr,
      extendedCostInr: params.extendedCostInr,
      balanceAfterLotJson: snapshot,
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      sourceReference: params.sourceReference,
      receiptId: params.receiptId ?? null,
      receiptReversalId: params.receiptReversalId ?? null,
      reservationId: params.reservationId ?? null,
      issueId: params.issueId ?? null,
      issueReversalId: params.issueReversalId ?? null,
      returnId: params.returnId ?? null,
      returnReversalId: params.returnReversalId ?? null,
      supplierReturnId: params.supplierReturnId ?? null,
      adjustmentId: params.adjustmentId ?? null,
      qcApplicationId: params.qcApplicationId ?? null,
      reversesLedgerId: params.reversesLedgerId ?? null,
      requestIdempotencyKey: params.requestIdempotencyKey ?? null,
      reason: params.reason ?? null,
      actorUserId: params.actorUserId,
      occurredAt: params.occurredAt ?? new Date(),
    })
    .returning();

  return entry;
}

function buildMeta(page: number, limit: number, total: number): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export function createInventoryRepository() {
  return {
    async resolveOrganizationScope(
      organizationId?: string | null,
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

    async acquireItemLock(
      tx: DatabaseTransaction,
      orgId: string,
      itemConfigId: string,
    ): Promise<void> {
      const lockKey = `${orgId}:${itemConfigId}`;
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);
    },

    async lockItemConfig(
      tx: DatabaseTransaction,
      orgId: string,
      itemConfigId: string,
    ) {
      const [row] = await tx
        .select()
        .from(inventoryItemConfigs)
        .where(
          and(
            eq(inventoryItemConfigs.organizationId, orgId),
            eq(inventoryItemConfigs.id, itemConfigId),
          ),
        )
        .for('update')
        .limit(1);
      return row ?? null;
    },

    async lockLotsByIds(
      tx: DatabaseTransaction,
      orgId: string,
      lotIds: readonly string[],
    ) {
      if (lotIds.length === 0) return [];
      const sortedUnique = [...new Set(lotIds)].sort();
      return tx
        .select()
        .from(inventoryLots)
        .where(
          and(
            eq(inventoryLots.organizationId, orgId),
            inArray(inventoryLots.id, sortedUnique),
          ),
        )
        .orderBy(asc(inventoryLots.id))
        .for('update');
    },

    async lockCandidateAvailableLots(
      tx: DatabaseTransaction,
      orgId: string,
      itemConfigId: string,
    ) {
      // Lock in deterministic ID order to avoid lock-order deadlocks, then FIFO sort in memory
      return tx
        .select()
        .from(inventoryLots)
        .where(
          and(
            eq(inventoryLots.organizationId, orgId),
            eq(inventoryLots.itemConfigId, itemConfigId),
            sql`${inventoryLots.availableQty} > 0`,
          ),
        )
        .orderBy(asc(inventoryLots.id))
        .for('update');
    },

    async getLookups(orgId: string, db: DbExecutor = getDb()) {
      const [partRows, rmSizeRows, vendorRows, woRows, soRows, inspRows, eligRows, rejRows, docRows] =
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
            .limit(300),
          db
            .select({
              sizeId: rawMaterialSizes.id,
              rawMaterialId: rawMaterials.id,
              materialGrade: rawMaterials.materialGrade,
              materialNumber: rawMaterials.materialNumber,
              sizeLabel: rawMaterialSizes.sizeLabel,
              isActive: rawMaterialSizes.isActive,
            })
            .from(rawMaterialSizes)
            .innerJoin(rawMaterials, eq(rawMaterials.id, rawMaterialSizes.rawMaterialId))
            .where(and(eq(rawMaterialSizes.isActive, true), eq(rawMaterials.isActive, true)))
            .orderBy(asc(rawMaterials.materialGrade), asc(rawMaterialSizes.sizeLabel))
            .limit(300),
          db
            .select({
              id: vendors.id,
              vendorCode: vendors.vendorCode,
              vendorName: vendors.displayName,
            })
            .from(vendors)
            .where(eq(vendors.status, 'ACTIVE'))
            .orderBy(asc(vendors.displayName))
            .limit(300),
          db
            .select({
              id: productionWorkOrders.id,
              workOrderNumber: productionWorkOrders.workOrderNumber,
              partNumberSnapshot: productionWorkOrders.partNumberSnapshot,
              partNameSnapshot: productionWorkOrders.partNameSnapshot,
              plannedQty: productionWorkOrders.plannedQty,
              status: productionWorkOrders.status,
            })
            .from(productionWorkOrders)
            .where(
              and(
                eq(productionWorkOrders.organizationId, orgId),
                inArray(productionWorkOrders.status, ['DRAFT', 'RELEASED', 'IN_PROGRESS', 'ON_HOLD']),
              ),
            )
            .orderBy(desc(productionWorkOrders.createdAt))
            .limit(150),
          db
            .select({
              id: salesOrderHeaders.id,
              salesOrderNumber: salesOrderHeaders.salesOrderNumber,
              customerNameSnapshot: salesOrderHeaders.customerNameSnapshot,
              status: salesOrderHeaders.status,
            })
            .from(salesOrderHeaders)
            .where(
              and(
                eq(salesOrderHeaders.organizationId, orgId),
                inArray(salesOrderHeaders.status, ['CONFIRMED', 'PARTIALLY_COMPLETED', 'ON_HOLD']),
              ),
            )
            .orderBy(desc(salesOrderHeaders.createdAt))
            .limit(150),
          db
            .select({
              id: qualityInspections.id,
              inspectionNumber: qualityInspections.inspectionNumber,
              checkpointType: qualityInspections.checkpointType,
              status: qualityInspections.status,
              lotNumber: qualityInspections.lotNumber,
              inspectedQty: qualityInspections.inspectedQty,
              acceptedQty: qualityInspections.acceptedQty,
              reworkQty: qualityInspections.reworkQty,
              rejectedQty: qualityInspections.rejectedQty,
            })
            .from(qualityInspections)
            .where(eq(qualityInspections.organizationId, orgId))
            .orderBy(desc(qualityInspections.createdAt))
            .limit(150),
          db
            .select({
              id: qcFinishedGoodsEligibility.id,
              workOrderId: qcProductionWorkOrders.authoritativeWorkOrderId,
              qcWorkOrderId: qcFinishedGoodsEligibility.workOrderId,
              finalInspectionId: qcFinishedGoodsEligibility.finalInspectionId,
              eligibleQty: qcFinishedGoodsEligibility.eligibleQty,
              dispatchedQty: qcFinishedGoodsEligibility.dispatchedQty,
              status: qcFinishedGoodsEligibility.status,
              partId: qcProductionWorkOrders.partId,
              workOrderNumber: qcProductionWorkOrders.workOrderNumber,
            })
            .from(qcFinishedGoodsEligibility)
            .innerJoin(
              qcProductionWorkOrders,
              eq(qcProductionWorkOrders.id, qcFinishedGoodsEligibility.workOrderId),
            )
            .where(
              and(
                eq(qcFinishedGoodsEligibility.organizationId, orgId),
                eq(qcFinishedGoodsEligibility.status, 'ELIGIBLE'),
              ),
            )
            .orderBy(desc(qcFinishedGoodsEligibility.verifiedAt))
            .limit(100),
          db
            .select({
              id: qualityRejections.id,
              sourceType: qualityRejections.sourceType,
              vendorId: qualityRejections.vendorId,
              partId: qualityRejections.partId,
              rejectedQty: qualityRejections.rejectedQty,
              uom: qualityRejections.uom,
              reasonCode: qualityRejections.reasonCode,
              disposition: qualityRejections.disposition,
              recordedAt: qualityRejections.recordedAt,
            })
            .from(qualityRejections)
            .where(eq(qualityRejections.organizationId, orgId))
            .orderBy(desc(qualityRejections.recordedAt))
            .limit(100),
          db
            .select({
              id: documents.id,
              originalFilename: documents.originalFilename,
              mimeType: documents.mimeType,
            })
            .from(documents)
            .orderBy(desc(documents.uploadedAt))
            .limit(100),
        ]);

      return {
        parts: partRows,
        rawMaterialSizes: rmSizeRows,
        vendors: vendorRows,
        workOrders: woRows,
        salesOrders: soRows,
        qualityInspections: inspRows,
        fgEligibilities: eligRows,
        qualityRejections: rejRows,
        documents: docRows,
      };
    },

    async listItemConfigs(
      orgId: string,
      params: {
        page: number;
        limit: number;
        id?: string;
        search?: string;
        itemKind?: 'PART' | 'RAW_MATERIAL_SIZE';
        isActive?: boolean;
        lowStockOnly?: boolean;
        unbounded?: boolean;
        canViewValuation: boolean;
      },
      db: DbExecutor = getDb(),
    ): Promise<{ items: ItemConfigListItem[]; meta: PaginationMeta }> {
      const todayIso = getAsiaKolkataTodayIso();
      const conditions: SQL[] = [eq(inventoryItemConfigs.organizationId, orgId)];
      if (params.id) {
        conditions.push(eq(inventoryItemConfigs.id, params.id));
      }
      if (params.itemKind) {
        conditions.push(eq(inventoryItemConfigs.itemKind, params.itemKind));
      }
      if (params.isActive !== undefined) {
        conditions.push(eq(inventoryItemConfigs.isActive, params.isActive));
      }
      if (params.search) {
        const pattern = `%${escapeIlikePattern(params.search)}%`;
        const searchCond = or(
          ilike(inventoryItemConfigs.itemKey, pattern),
          ilike(parts.partNumber, pattern),
          ilike(parts.partDescription, pattern),
          ilike(rawMaterials.materialGrade, pattern),
          ilike(rawMaterialSizes.sizeLabel, pattern),
        );
        if (searchCond) conditions.push(searchCond);
      }

      const rows = await db
        .select({
          cfg: inventoryItemConfigs,
          partNumber: parts.partNumber,
          partDescription: parts.partDescription,
          partItemType: parts.itemType,
          materialGrade: rawMaterials.materialGrade,
          sizeLabel: rawMaterialSizes.sizeLabel,
          availableSum: sql<string>`COALESCE(SUM(${inventoryLots.availableQty}), 0)::text`,
          reservedSum: sql<string>`COALESCE(SUM(${inventoryLots.reservedQty}), 0)::text`,
          quarantinedSum: sql<string>`COALESCE(SUM(${inventoryLots.quarantinedQty}), 0)::text`,
          expiredOnHandSum: sql<string>`COALESCE(SUM(CASE WHEN (${inventoryLots.hasExpiryHold} = true OR (${inventoryLots.expiryDate} IS NOT NULL AND ${inventoryLots.expiryDate} < ${todayIso}::date)) THEN (${inventoryLots.availableQty} + ${inventoryLots.reservedQty} + ${inventoryLots.quarantinedQty}) ELSE 0 END), 0)::text`,
          activeLotCount: sql<number>`COUNT(CASE WHEN (${inventoryLots.availableQty} + ${inventoryLots.reservedQty} + ${inventoryLots.quarantinedQty}) > 0 THEN 1 END)::int`,
          valuationSum: sql<string>`ROUND(COALESCE(SUM((${inventoryLots.availableQty} + ${inventoryLots.reservedQty} + ${inventoryLots.quarantinedQty}) * ${inventoryLots.unitCostInr}), 0), 4)::text`,
        })
        .from(inventoryItemConfigs)
        .leftJoin(parts, eq(parts.id, inventoryItemConfigs.partId))
        .leftJoin(rawMaterials, eq(rawMaterials.id, inventoryItemConfigs.rawMaterialId))
        .leftJoin(rawMaterialSizes, eq(rawMaterialSizes.id, inventoryItemConfigs.rawMaterialSizeId))
        .leftJoin(
          inventoryLots,
          and(
            eq(inventoryLots.organizationId, inventoryItemConfigs.organizationId),
            eq(inventoryLots.itemConfigId, inventoryItemConfigs.id),
          ),
        )
        .where(and(...conditions))
        .groupBy(
          inventoryItemConfigs.id,
          parts.partNumber,
          parts.partDescription,
          parts.itemType,
          rawMaterials.materialGrade,
          rawMaterialSizes.sizeLabel,
        )
        .orderBy(asc(inventoryItemConfigs.itemKey));

      const mapped: ItemConfigListItem[] = rows.map((r) => {
        const avail4 = parseQty4(r.availableSum);
        const res4 = parseQty4(r.reservedSum);
        const quar4 = parseQty4(r.quarantinedSum);
        const onHand4 = avail4 + res4 + quar4;
        const reorder4 = r.cfg.reorderPointQty !== null ? parseQty4(r.cfg.reorderPointQty) : null;
        const belowReorder =
          reorder4 !== null && r.cfg.isActive && r.cfg.isInventoryManaged && avail4 <= reorder4;

        const itemCode =
          r.cfg.itemKind === 'PART'
            ? (r.partNumber ?? r.cfg.itemKey)
            : `${r.materialGrade ?? 'RM'} / ${r.sizeLabel ?? ''}`.trim();
        const itemName =
          r.cfg.itemKind === 'PART'
            ? (r.partDescription ?? r.cfg.itemKey)
            : `${r.materialGrade ?? ''} — ${r.sizeLabel ?? ''}`.trim();

        return {
          id: r.cfg.id,
          organizationId: r.cfg.organizationId,
          itemKind: r.cfg.itemKind,
          partId: r.cfg.partId,
          rawMaterialId: r.cfg.rawMaterialId,
          rawMaterialSizeId: r.cfg.rawMaterialSizeId,
          itemKey: r.cfg.itemKey,
          itemCode,
          itemName,
          partItemType: r.partItemType ?? null,
          baseUom: r.cfg.baseUom,
          allowFractionalQty: r.cfg.allowFractionalQty,
          isInventoryManaged: r.cfg.isInventoryManaged,
          requiresQcOnReceipt: r.cfg.requiresQcOnReceipt,
          reorderPointQty: r.cfg.reorderPointQty,
          safetyStockQty: r.cfg.safetyStockQty,
          defaultStorageBin: r.cfg.defaultStorageBin,
          isActive: r.cfg.isActive,
          availableQty: formatQty4(avail4),
          reservedQty: formatQty4(res4),
          quarantinedQty: formatQty4(quar4),
          physicalOnHandQty: formatQty4(onHand4),
          expiredOnHandQty: formatQty4(parseQty4(r.expiredOnHandSum)),
          activeLotCount: r.activeLotCount,
          belowReorderPoint: belowReorder,
          totalValuationInr: params.canViewValuation
            ? formatQty4(parseQty4(r.valuationSum, 'valuationSum'))
            : null,
          createdAt: r.cfg.createdAt.toISOString(),
          updatedAt: r.cfg.updatedAt.toISOString(),
        };
      });

      const filtered = params.lowStockOnly ? mapped.filter((m) => m.belowReorderPoint) : mapped;
      if (params.unbounded) {
        return {
          items: filtered,
          meta: buildMeta(1, Math.max(1, filtered.length), filtered.length),
        };
      }
      const offset = (params.page - 1) * params.limit;
      const sliced = filtered.slice(offset, offset + params.limit);
      return {
        items: sliced,
        meta: buildMeta(params.page, params.limit, filtered.length),
      };
    },

    async listLots(
      orgId: string,
      params: {
        page: number;
        limit: number;
        id?: string;
        search?: string;
        itemConfigId?: string;
        qualityStatus?: string;
        stockStage?: string;
        expiredOnly?: boolean;
        onHandOnly?: boolean;
        vendorId?: string;
        canViewValuation: boolean;
      },
      db: DbExecutor = getDb(),
    ): Promise<{ items: LotView[]; meta: PaginationMeta }> {
      const todayIso = getAsiaKolkataTodayIso();
      const conditions: SQL[] = [eq(inventoryLots.organizationId, orgId)];
      if (params.id) conditions.push(eq(inventoryLots.id, params.id));
      if (params.itemConfigId) conditions.push(eq(inventoryLots.itemConfigId, params.itemConfigId));
      if (params.qualityStatus) {
        conditions.push(eq(inventoryLots.qualityStatus, params.qualityStatus as LotView['qualityStatus']));
      }
      if (params.stockStage) {
        conditions.push(eq(inventoryLots.stockStage, params.stockStage as LotView['stockStage']));
      }
      if (params.vendorId) conditions.push(eq(inventoryLots.vendorId, params.vendorId));
      if (params.onHandOnly) {
        conditions.push(sql`(${inventoryLots.availableQty} + ${inventoryLots.reservedQty} + ${inventoryLots.quarantinedQty}) > 0`);
      }
      if (params.expiredOnly) {
        conditions.push(
          sql`(${inventoryLots.hasExpiryHold} = true OR (${inventoryLots.expiryDate} IS NOT NULL AND ${inventoryLots.expiryDate} < ${todayIso}::date))`,
        );
      }
      if (params.search) {
        const pattern = `%${escapeIlikePattern(params.search)}%`;
        const searchCond = or(
          ilike(inventoryLots.lotNumber, pattern),
          ilike(inventoryLots.heatNumber, pattern),
          ilike(inventoryLots.supplierBatchNumber, pattern),
          ilike(inventoryItemConfigs.itemKey, pattern),
          ilike(parts.partNumber, pattern),
          ilike(parts.partDescription, pattern),
          ilike(rawMaterials.materialGrade, pattern),
        );
        if (searchCond) conditions.push(searchCond);
      }

      const whereExpr = and(...conditions);
      const offset = (params.page - 1) * params.limit;

      const [rows, countRows] = await Promise.all([
        db
          .select({
            lot: inventoryLots,
            cfg: inventoryItemConfigs,
            partNumber: parts.partNumber,
            partDescription: parts.partDescription,
            materialGrade: rawMaterials.materialGrade,
            sizeLabel: rawMaterialSizes.sizeLabel,
            receiptNumber: inventoryReceipts.receiptNumber,
            vendorName: vendors.displayName,
          })
          .from(inventoryLots)
          .innerJoin(
            inventoryItemConfigs,
            eq(inventoryItemConfigs.id, inventoryLots.itemConfigId),
          )
          .leftJoin(parts, eq(parts.id, inventoryItemConfigs.partId))
          .leftJoin(rawMaterials, eq(rawMaterials.id, inventoryItemConfigs.rawMaterialId))
          .leftJoin(rawMaterialSizes, eq(rawMaterialSizes.id, inventoryItemConfigs.rawMaterialSizeId))
          .leftJoin(inventoryReceipts, eq(inventoryReceipts.id, inventoryLots.receiptId))
          .leftJoin(vendors, eq(vendors.id, inventoryLots.vendorId))
          .where(whereExpr)
          .orderBy(asc(inventoryLots.receivedAt), asc(inventoryLots.createdAt), asc(inventoryLots.id))
          .limit(params.limit)
          .offset(offset),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(inventoryLots)
          .innerJoin(
            inventoryItemConfigs,
            eq(inventoryItemConfigs.id, inventoryLots.itemConfigId),
          )
          .leftJoin(parts, eq(parts.id, inventoryItemConfigs.partId))
          .leftJoin(rawMaterials, eq(rawMaterials.id, inventoryItemConfigs.rawMaterialId))
          .leftJoin(rawMaterialSizes, eq(rawMaterialSizes.id, inventoryItemConfigs.rawMaterialSizeId))
          .where(whereExpr),
      ]);

      const items: LotView[] = rows.map((r) => {
        const avail4 = parseQty4(r.lot.availableQty);
        const res4 = parseQty4(r.lot.reservedQty);
        const quar4 = parseQty4(r.lot.quarantinedQty);
        const onHand4 = avail4 + res4 + quar4;
        const unitCost4 = parseQty4(r.lot.unitCostInr);
        const isExpiredByDate =
          r.lot.expiryDate !== null && r.lot.expiryDate < todayIso;

        const itemCode =
          r.cfg.itemKind === 'PART'
            ? (r.partNumber ?? r.cfg.itemKey)
            : `${r.materialGrade ?? 'RM'} / ${r.sizeLabel ?? ''}`.trim();
        const itemName =
          r.cfg.itemKind === 'PART'
            ? (r.partDescription ?? r.cfg.itemKey)
            : `${r.materialGrade ?? ''} — ${r.sizeLabel ?? ''}`.trim();

        return {
          id: r.lot.id,
          organizationId: r.lot.organizationId,
          itemConfigId: r.lot.itemConfigId,
          itemCode,
          itemName,
          itemKind: r.cfg.itemKind,
          receiptId: r.lot.receiptId,
          receiptNumber: r.receiptNumber ?? null,
          lotNumber: r.lot.lotNumber,
          stockStage: r.lot.stockStage,
          vendorId: r.lot.vendorId,
          vendorName: r.vendorName ?? null,
          supplierBatchNumber: r.lot.supplierBatchNumber,
          heatNumber: r.lot.heatNumber,
          millCertificateDocId: r.lot.millCertificateDocId,
          latestInspectionId: r.lot.latestInspectionId,
          hasQcHold: r.lot.hasQcHold,
          hasExpiryHold: r.lot.hasExpiryHold,
          isExpiredByDate,
          qualityStatus: r.lot.qualityStatus,
          uom: r.lot.uom,
          unitCostInr: params.canViewValuation ? r.lot.unitCostInr : null,
          availableValuationInr: params.canViewValuation
            ? formatQty4(multiplyQtyByUnitCost4(avail4, unitCost4))
            : null,
          onHandValuationInr: params.canViewValuation
            ? formatQty4(multiplyQtyByUnitCost4(onHand4, unitCost4))
            : null,
          receivedQty: r.lot.receivedQty,
          availableQty: r.lot.availableQty,
          reservedQty: r.lot.reservedQty,
          consumedQty: r.lot.consumedQty,
          quarantinedQty: r.lot.quarantinedQty,
          rejectedQty: r.lot.rejectedQty,
          supplierReturnedQty: r.lot.supplierReturnedQty,
          receiptReversedQty: r.lot.receiptReversedQty,
          returnReversedQty: r.lot.returnReversedQty,
          returnedQty: r.lot.returnedQty,
          adjustedNetQty: r.lot.adjustedNetQty,
          physicalOnHandQty: formatQty4(onHand4),
          storageBinRef: r.lot.storageBinRef,
          receivedAt: r.lot.receivedAt.toISOString(),
          expiryDate: r.lot.expiryDate,
          notes: r.lot.notes,
        };
      });

      return {
        items,
        meta: buildMeta(params.page, params.limit, countRows[0]?.count ?? 0),
      };
    },

    async listLedger(
      orgId: string,
      params: {
        page: number;
        limit: number;
        itemConfigId?: string;
        lotId?: string;
        movementType?: string;
        sourceReference?: string;
        dateFrom?: string;
        dateTo?: string;
        search?: string;
        canViewValuation: boolean;
      },
      db: DbExecutor = getDb(),
    ) {
      const conditions: SQL[] = [eq(inventoryStockLedger.organizationId, orgId)];
      if (params.itemConfigId) {
        conditions.push(eq(inventoryStockLedger.itemConfigId, params.itemConfigId));
      }
      if (params.lotId) {
        conditions.push(eq(inventoryStockLedger.lotId, params.lotId));
      }
      if (params.movementType) {
        conditions.push(
          eq(inventoryStockLedger.movementType, params.movementType as LedgerMovementType),
        );
      }
      if (params.sourceReference) {
        conditions.push(
          ilike(inventoryStockLedger.sourceReference, `%${escapeIlikePattern(params.sourceReference)}%`),
        );
      }
      if (params.dateFrom) {
        conditions.push(gte(inventoryStockLedger.occurredAt, new Date(`${params.dateFrom}T00:00:00.000+05:30`)));
      }
      if (params.dateTo) {
        conditions.push(lte(inventoryStockLedger.occurredAt, new Date(`${params.dateTo}T23:59:59.999+05:30`)));
      }
      if (params.search) {
        const pattern = `%${escapeIlikePattern(params.search)}%`;
        const searchCond = or(
          ilike(inventoryStockLedger.ledgerNumber, pattern),
          ilike(inventoryStockLedger.sourceReference, pattern),
          ilike(inventoryLots.lotNumber, pattern),
          ilike(inventoryItemConfigs.itemKey, pattern),
        );
        if (searchCond) conditions.push(searchCond);
      }

      const whereExpr = and(...conditions);
      const offset = (params.page - 1) * params.limit;

      const [rows, countRows] = await Promise.all([
        db
          .select({
            entry: inventoryStockLedger,
            lotNumber: inventoryLots.lotNumber,
            itemKey: inventoryItemConfigs.itemKey,
            partNumber: parts.partNumber,
            partDescription: parts.partDescription,
            materialGrade: rawMaterials.materialGrade,
            sizeLabel: rawMaterialSizes.sizeLabel,
            actorName: users.email,
          })
          .from(inventoryStockLedger)
          .innerJoin(inventoryLots, eq(inventoryLots.id, inventoryStockLedger.lotId))
          .innerJoin(inventoryItemConfigs, eq(inventoryItemConfigs.id, inventoryStockLedger.itemConfigId))
          .leftJoin(parts, eq(parts.id, inventoryItemConfigs.partId))
          .leftJoin(rawMaterials, eq(rawMaterials.id, inventoryItemConfigs.rawMaterialId))
          .leftJoin(rawMaterialSizes, eq(rawMaterialSizes.id, inventoryItemConfigs.rawMaterialSizeId))
          .leftJoin(users, eq(users.id, inventoryStockLedger.actorUserId))
          .where(whereExpr)
          .orderBy(desc(inventoryStockLedger.occurredAt), desc(inventoryStockLedger.createdAt))
          .limit(params.limit)
          .offset(offset),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(inventoryStockLedger)
          .innerJoin(inventoryLots, eq(inventoryLots.id, inventoryStockLedger.lotId))
          .innerJoin(inventoryItemConfigs, eq(inventoryItemConfigs.id, inventoryStockLedger.itemConfigId))
          .where(whereExpr),
      ]);

      return {
        items: rows.map((r) => ({
          id: r.entry.id,
          ledgerNumber: r.entry.ledgerNumber,
          itemConfigId: r.entry.itemConfigId,
          itemCode: r.partNumber ?? `${r.materialGrade ?? ''} / ${r.sizeLabel ?? ''}`.trim(),
          itemName: r.partDescription ?? r.itemKey,
          lotId: r.entry.lotId,
          lotNumber: r.lotNumber,
          movementType: r.entry.movementType,
          bucketAffected: r.entry.bucketAffected,
          qtyDelta: r.entry.qtyDelta,
          uom: r.entry.uom,
          unitCostInr: params.canViewValuation ? r.entry.unitCostInr : null,
          extendedCostInr: params.canViewValuation ? r.entry.extendedCostInr : null,
          balanceAfterLotJson: maskLedgerSnapshot(
            r.entry.balanceAfterLotJson,
            params.canViewValuation,
          ),
          sourceType: r.entry.sourceType,
          sourceId: r.entry.sourceId,
          sourceReference: r.entry.sourceReference,
          reversesLedgerId: r.entry.reversesLedgerId,
          reason: r.entry.reason,
          actorName: r.actorName ?? null,
          occurredAt: r.entry.occurredAt.toISOString(),
        })),
        meta: buildMeta(params.page, params.limit, countRows[0]?.count ?? 0),
      };
    },

    async getDashboardSummary(
      orgId: string,
      canViewValuation: boolean,
      db: DbExecutor = getDb(),
    ): Promise<InventoryDashboardSummary> {
      const todayIso = getAsiaKolkataTodayIso();
      const [allItems, receiptRows, issueRows, adjRows] = await Promise.all([
        this.listItemConfigs(orgId, { page: 1, limit: 100, unbounded: true, canViewValuation }, db),
        db
          .select({
            id: inventoryReceipts.id,
            receiptNumber: inventoryReceipts.receiptNumber,
            receiptType: inventoryReceipts.receiptType,
            status: inventoryReceipts.status,
            vendorName: vendors.displayName,
            receivedAt: inventoryReceipts.receivedAt,
            lineCount: sql<number>`COUNT(${inventoryReceiptLines.id})::int`,
          })
          .from(inventoryReceipts)
          .leftJoin(vendors, eq(vendors.id, inventoryReceipts.vendorId))
          .leftJoin(inventoryReceiptLines, eq(inventoryReceiptLines.receiptId, inventoryReceipts.id))
          .where(eq(inventoryReceipts.organizationId, orgId))
          .groupBy(inventoryReceipts.id, vendors.displayName)
          .orderBy(desc(inventoryReceipts.receivedAt))
          .limit(5),
        db
          .select({
            id: inventoryIssues.id,
            issueNumber: inventoryIssues.issueNumber,
            issueType: inventoryIssues.issueType,
            issuedQty: inventoryIssues.issuedQty,
            uom: inventoryIssues.uom,
            totalCostInr: inventoryIssues.totalCostInr,
            issuedAt: inventoryIssues.issuedAt,
            itemKey: inventoryItemConfigs.itemKey,
            partNumber: parts.partNumber,
            partDescription: parts.partDescription,
            materialGrade: rawMaterials.materialGrade,
            sizeLabel: rawMaterialSizes.sizeLabel,
          })
          .from(inventoryIssues)
          .innerJoin(inventoryItemConfigs, eq(inventoryItemConfigs.id, inventoryIssues.itemConfigId))
          .leftJoin(parts, eq(parts.id, inventoryItemConfigs.partId))
          .leftJoin(rawMaterials, eq(rawMaterials.id, inventoryItemConfigs.rawMaterialId))
          .leftJoin(rawMaterialSizes, eq(rawMaterialSizes.id, inventoryItemConfigs.rawMaterialSizeId))
          .where(eq(inventoryIssues.organizationId, orgId))
          .orderBy(desc(inventoryIssues.issuedAt))
          .limit(5),
        db
          .select({
            id: inventoryAdjustments.id,
            adjustmentNumber: inventoryAdjustments.adjustmentNumber,
            adjustmentType: inventoryAdjustments.adjustmentType,
            status: inventoryAdjustments.status,
            qty: inventoryAdjustments.qty,
            uom: inventoryAdjustments.uom,
            reasonCode: inventoryAdjustments.reasonCode,
            adjustedAt: inventoryAdjustments.adjustedAt,
            lotNumber: inventoryLots.lotNumber,
            itemKey: inventoryItemConfigs.itemKey,
            partNumber: parts.partNumber,
          })
          .from(inventoryAdjustments)
          .innerJoin(inventoryLots, eq(inventoryLots.id, inventoryAdjustments.lotId))
          .innerJoin(inventoryItemConfigs, eq(inventoryItemConfigs.id, inventoryAdjustments.itemConfigId))
          .leftJoin(parts, eq(parts.id, inventoryItemConfigs.partId))
          .where(eq(inventoryAdjustments.organizationId, orgId))
          .orderBy(desc(inventoryAdjustments.adjustedAt))
          .limit(5),
      ]);

      let availSum = 0n;
      let resSum = 0n;
      let quarSum = 0n;
      let expSum = 0n;
      let totalVal = 0n;
      const lowStockItems: ItemConfigListItem[] = [];

      for (const item of allItems.items) {
        availSum += parseQty4(item.availableQty);
        resSum += parseQty4(item.reservedQty);
        quarSum += parseQty4(item.quarantinedQty);
        expSum += parseQty4(item.expiredOnHandQty);
        if (canViewValuation && item.totalValuationInr !== null) {
          totalVal += parseQty4(item.totalValuationInr);
        }
        if (item.belowReorderPoint) {
          lowStockItems.push(item);
        }
      }
      void todayIso;

      return {
        totalConfiguredItems: allItems.items.length,
        activeConfiguredItems: allItems.items.filter((i) => i.isActive).length,
        availableStockQty: formatQty4(availSum),
        reservedStockQty: formatQty4(resSum),
        quarantinedStockQty: formatQty4(quarSum),
        expiredOnHandQty: formatQty4(expSum),
        lowStockAlertCount: lowStockItems.length,
        totalValuationInr: canViewValuation ? formatQty4(totalVal) : null,
        canViewValuation,
        lowStockItems: lowStockItems.slice(0, 10),
        recentReceipts: receiptRows.map((r) => ({
          id: r.id,
          receiptNumber: r.receiptNumber,
          receiptType: r.receiptType,
          status: r.status,
          vendorName: r.vendorName ?? null,
          receivedAt: r.receivedAt.toISOString(),
          lineCount: r.lineCount,
        })),
        recentIssues: issueRows.map((i) => ({
          id: i.id,
          issueNumber: i.issueNumber,
          issueType: i.issueType,
          itemCode: i.partNumber ?? `${i.materialGrade ?? ''} / ${i.sizeLabel ?? ''}`.trim(),
          itemName: i.partDescription ?? i.itemKey,
          issuedQty: i.issuedQty,
          uom: i.uom,
          totalCostInr: canViewValuation ? i.totalCostInr : null,
          issuedAt: i.issuedAt.toISOString(),
        })),
        recentAdjustments: adjRows.map((a) => ({
          id: a.id,
          adjustmentNumber: a.adjustmentNumber,
          adjustmentType: a.adjustmentType,
          status: a.status,
          lotNumber: a.lotNumber,
          itemCode: a.partNumber ?? a.itemKey,
          qty: a.qty,
          uom: a.uom,
          reasonCode: a.reasonCode,
          adjustedAt: a.adjustedAt.toISOString(),
        })),
      };
    },
  };
}

export const inventoryRepository = createInventoryRepository();
