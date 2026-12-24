import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import {
  getDb,
  schema,
  withTransaction,
  type DatabaseTransaction,
} from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { bomExplosionService } from '../bom/bomExplosion.service.js';
import { escapeIlikePattern } from '../rfqs/rfq.repository.js';
import {
  FACTOR_6,
  convertEnteredQtyToBase4,
  formatFactor6,
  formatQty4,
  getAsiaKolkataTodayIso,
  normalizeUom,
  parseFactor6,
  parseQty4,
  resolveBuiltInUomFactor6,
} from './inventory.decimal.js';
import { inventoryRepository, mapPgInventoryError } from './inventory.repository.js';
import type { InventoryActorContext, LotView } from './inventory.types.js';

const {
  inventoryAdjustments,
  inventoryIssueAllocations,
  inventoryIssues,
  inventoryItemConfigs,
  inventoryLotQcApplications,
  inventoryLots,
  inventoryReceiptLines,
  inventoryReceiptReversals,
  inventoryReceipts,
  inventoryReservationAllocations,
  inventoryReservations,
  inventoryReturns,
  inventorySupplierReturns,
  inventoryUomConversions,
  parts,
  productionWorkOrders,
  rawMaterials,
  rawMaterialSizes,
  salesOrderHeaders,
  users,
  vendors,
} = schema;

export function hasValuationAccess(actor: InventoryActorContext): boolean {
  return (
    actor.roleCodes.includes('SUPER_ADMIN') ||
    actor.permissions.includes('*') ||
    actor.permissions.includes('inventory.valuation.read')
  );
}

/**
 * Resolves conversion factor from `enteredUom` -> `itemConfig.baseUom` (scale 6).
 */
export async function resolveConversionFactor6Tx(
  tx: DatabaseTransaction,
  orgId: string,
  itemConfigId: string,
  baseUom: string,
  enteredUomRaw?: string | null,
): Promise<{ enteredUom: string; factor6: bigint }> {
  const normBase = normalizeUom(baseUom);
  const enteredUom = enteredUomRaw ? normalizeUom(enteredUomRaw) : normBase;
  if (enteredUom === normBase) {
    return { enteredUom, factor6: FACTOR_6 };
  }

  const [explicit] = await tx
    .select()
    .from(inventoryUomConversions)
    .where(
      and(
        eq(inventoryUomConversions.organizationId, orgId),
        eq(inventoryUomConversions.itemConfigId, itemConfigId),
        eq(inventoryUomConversions.isActive, true),
        sql`upper(btrim(${inventoryUomConversions.fromUom})) = ${enteredUom}`,
      ),
    )
    .limit(1);

  if (explicit) {
    return {
      enteredUom,
      factor6: parseFactor6(explicit.toBaseFactor, 'toBaseFactor'),
    };
  }

  const builtIn = resolveBuiltInUomFactor6(enteredUom, normBase);
  if (builtIn !== null) {
    return { enteredUom, factor6: builtIn };
  }

  throw ApiError.badRequest(
    `No active UOM conversion configured from "${enteredUom}" to base UOM "${normBase}"`,
  );
}

export function createInventoryMasterService() {
  return {
    async getLookups(actor: InventoryActorContext) {
      const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId);
      return inventoryRepository.getLookups(org.id);
    },

    async getDashboard(actor: InventoryActorContext) {
      const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId);
      return inventoryRepository.getDashboardSummary(org.id, hasValuationAccess(actor));
    },

    async listItems(
      actor: InventoryActorContext,
      filters: {
        page: number;
        limit: number;
        search?: string;
        itemKind?: 'PART' | 'RAW_MATERIAL_SIZE';
        isActive?: boolean;
        lowStockOnly?: boolean;
      },
    ) {
      const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId);
      return inventoryRepository.listItemConfigs(org.id, {
        ...filters,
        canViewValuation: hasValuationAccess(actor),
      });
    },

    async getItemDetail(actor: InventoryActorContext, itemConfigId: string) {
      const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId);
      const canVal = hasValuationAccess(actor);

      const { items } = await inventoryRepository.listItemConfigs(org.id, {
        page: 1,
        limit: 1,
        id: itemConfigId,
        unbounded: true,
        canViewValuation: canVal,
      });
      const item = items[0];
      if (!item) {
        throw ApiError.notFound('Inventory item configuration not found');
      }

      const db = getDb();
      const [conversions, usedUoms, lotsRes, ledgerRes] = await Promise.all([
        db
          .select()
          .from(inventoryUomConversions)
          .where(
            and(
              eq(inventoryUomConversions.organizationId, org.id),
              eq(inventoryUomConversions.itemConfigId, itemConfigId),
            ),
          )
          .orderBy(asc(inventoryUomConversions.fromUom)),
        db
          .selectDistinct({ enteredUom: sql<string>`upper(btrim(${inventoryReceiptLines.enteredUom}))` })
          .from(inventoryReceiptLines)
          .where(
            and(
              eq(inventoryReceiptLines.organizationId, org.id),
              eq(inventoryReceiptLines.itemConfigId, itemConfigId),
            ),
          ),
        inventoryRepository.listLots(org.id, {
          page: 1,
          limit: 50,
          itemConfigId,
          canViewValuation: canVal,
        }),
        inventoryRepository.listLedger(org.id, {
          page: 1,
          limit: 50,
          itemConfigId,
          canViewValuation: canVal,
        }),
      ]);

      const usedUomSet = new Set(usedUoms.map((u) => u.enteredUom));

      return {
        item,
        conversions: conversions.map((c) => ({
          id: c.id,
          itemConfigId: c.itemConfigId,
          fromUom: c.fromUom,
          toBaseFactor: c.toBaseFactor,
          isActive: c.isActive,
          isUsedInReceipts: usedUomSet.has(c.fromUom.trim().toUpperCase()),
          createdAt: c.createdAt.toISOString(),
        })),
        lots: lotsRes.items,
        recentLedger: ledgerRes.items,
        fifoAllocations: await db
          .select({
            id: inventoryIssueAllocations.id,
            issueId: inventoryIssues.id,
            issueNumber: inventoryIssues.issueNumber,
            issueType: inventoryIssues.issueType,
            lotId: inventoryLots.id,
            lotNumber: inventoryLots.lotNumber,
            fifoSequence: inventoryIssueAllocations.fifoSequence,
            issuedQty: inventoryIssueAllocations.issuedQty,
            reversedQty: inventoryIssueAllocations.reversedQty,
            returnedQty: inventoryIssueAllocations.returnedQty,
            unitCostInr: inventoryIssueAllocations.unitCostInr,
            extendedCostInr: inventoryIssueAllocations.extendedCostInr,
            issuedAt: inventoryIssues.issuedAt,
          })
          .from(inventoryIssueAllocations)
          .innerJoin(inventoryIssues, eq(inventoryIssues.id, inventoryIssueAllocations.issueId))
          .innerJoin(inventoryLots, eq(inventoryLots.id, inventoryIssueAllocations.lotId))
          .where(
            and(
              eq(inventoryIssues.organizationId, org.id),
              eq(inventoryIssues.itemConfigId, itemConfigId),
            ),
          )
          .orderBy(desc(inventoryIssues.issuedAt), asc(inventoryIssueAllocations.fifoSequence))
          .limit(50)
          .then((rows) =>
            rows.map((r) => ({
              ...r,
              unitCostInr: canVal ? r.unitCostInr : null,
              extendedCostInr: canVal ? r.extendedCostInr : null,
              issuedAt: r.issuedAt.toISOString(),
            })),
          ),
      };
    },

    async createItemConfig(
      actor: InventoryActorContext,
      input: {
        itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
        partId?: string | null;
        rawMaterialId?: string | null;
        rawMaterialSizeId?: string | null;
        baseUom?: string;
        allowFractionalQty?: boolean;
        isInventoryManaged?: boolean;
        requiresQcOnReceipt?: boolean;
        reorderPointQty?: string | null;
        safetyStockQty?: string | null;
        defaultStorageBin?: string | null;
        isActive?: boolean;
      },
    ) {
      try {
        return await withTransaction(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);
          let itemKey = '';
          let resolvedBaseUom = input.baseUom ? normalizeUom(input.baseUom) : '';

          if (input.itemKind === 'PART') {
            if (!input.partId) throw ApiError.badRequest('partId is required for PART items');
            const [part] = await tx
              .select()
              .from(parts)
              .where(eq(parts.id, input.partId))
              .limit(1);
            if (!part) throw ApiError.notFound('Referenced part not found');
            itemKey = `PART:${part.id}`;
            if (!resolvedBaseUom) resolvedBaseUom = normalizeUom(part.uom);
          } else {
            if (!input.rawMaterialId || !input.rawMaterialSizeId) {
              throw ApiError.badRequest('rawMaterialId and rawMaterialSizeId are required');
            }
            const [size] = await tx
              .select()
              .from(rawMaterialSizes)
              .where(
                and(
                  eq(rawMaterialSizes.id, input.rawMaterialSizeId),
                  eq(rawMaterialSizes.rawMaterialId, input.rawMaterialId),
                ),
              )
              .limit(1);
            if (!size) throw ApiError.notFound('Referenced raw material size not found');
            itemKey = `RMS:${size.id}`;
            if (!resolvedBaseUom) resolvedBaseUom = 'KG';
          }

          const [created] = await tx
            .insert(inventoryItemConfigs)
            .values({
              organizationId: org.id,
              itemKind: input.itemKind,
              partId: input.itemKind === 'PART' ? input.partId! : null,
              rawMaterialId: input.itemKind === 'RAW_MATERIAL_SIZE' ? input.rawMaterialId! : null,
              rawMaterialSizeId:
                input.itemKind === 'RAW_MATERIAL_SIZE' ? input.rawMaterialSizeId! : null,
              itemKey,
              baseUom: resolvedBaseUom,
              allowFractionalQty: input.allowFractionalQty ?? false,
              isInventoryManaged: input.isInventoryManaged ?? true,
              requiresQcOnReceipt: input.requiresQcOnReceipt ?? false,
              reorderPointQty:
                input.reorderPointQty !== undefined && input.reorderPointQty !== null
                  ? formatQty4(parseQty4(input.reorderPointQty, 'reorderPointQty'))
                  : null,
              safetyStockQty:
                input.safetyStockQty !== undefined && input.safetyStockQty !== null
                  ? formatQty4(parseQty4(input.safetyStockQty, 'safetyStockQty'))
                  : null,
              defaultStorageBin: input.defaultStorageBin ?? null,
              isActive: input.isActive ?? true,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            })
            .returning();

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_ITEM_CONFIG_CREATED',
              module: 'inventory',
              entityType: 'inventory_item_config',
              entityId: created.id,
              updatedValues: created as unknown as Record<string, unknown>,
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return created;
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async updateItemConfig(
      actor: InventoryActorContext,
      itemConfigId: string,
      input: {
        baseUom?: string;
        allowFractionalQty?: boolean;
        isInventoryManaged?: boolean;
        requiresQcOnReceipt?: boolean;
        reorderPointQty?: string | null;
        safetyStockQty?: string | null;
        defaultStorageBin?: string | null;
        isActive?: boolean;
      },
    ) {
      try {
        return await withTransaction(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);
          await inventoryRepository.acquireItemLock(tx, org.id, itemConfigId);
          const existing = await inventoryRepository.lockItemConfig(tx, org.id, itemConfigId);
          if (!existing) throw ApiError.notFound('Inventory item configuration not found');

          const nextBaseUom = input.baseUom ? normalizeUom(input.baseUom) : existing.baseUom;
          if (nextBaseUom !== existing.baseUom) {
            const [hasLot] = await tx
              .select({ id: inventoryLots.id })
              .from(inventoryLots)
              .where(eq(inventoryLots.itemConfigId, existing.id))
              .limit(1);
            if (hasLot) {
              throw ApiError.conflict(
                'Cannot change baseUom once inventory lots or ledger movements exist for this item',
              );
            }
          }

          const [updated] = await tx
            .update(inventoryItemConfigs)
            .set({
              baseUom: nextBaseUom,
              allowFractionalQty: input.allowFractionalQty ?? existing.allowFractionalQty,
              isInventoryManaged: input.isInventoryManaged ?? existing.isInventoryManaged,
              requiresQcOnReceipt: input.requiresQcOnReceipt ?? existing.requiresQcOnReceipt,
              reorderPointQty:
                input.reorderPointQty === undefined
                  ? existing.reorderPointQty
                  : input.reorderPointQty === null
                    ? null
                    : formatQty4(parseQty4(input.reorderPointQty, 'reorderPointQty')),
              safetyStockQty:
                input.safetyStockQty === undefined
                  ? existing.safetyStockQty
                  : input.safetyStockQty === null
                    ? null
                    : formatQty4(parseQty4(input.safetyStockQty, 'safetyStockQty')),
              defaultStorageBin:
                input.defaultStorageBin === undefined
                  ? existing.defaultStorageBin
                  : input.defaultStorageBin,
              isActive: input.isActive ?? existing.isActive,
              updatedBy: actor.userId,
              updatedAt: new Date(),
            })
            .where(eq(inventoryItemConfigs.id, existing.id))
            .returning();

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_ITEM_CONFIG_UPDATED',
              module: 'inventory',
              entityType: 'inventory_item_config',
              entityId: updated.id,
              previousValues: existing as unknown as Record<string, unknown>,
              updatedValues: updated as unknown as Record<string, unknown>,
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return updated;
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async createUomConversion(
      actor: InventoryActorContext,
      itemConfigId: string,
      input: { fromUom: string; toBaseFactor: string },
    ) {
      try {
        return await withTransaction(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);
          await inventoryRepository.acquireItemLock(tx, org.id, itemConfigId);
          const cfg = await inventoryRepository.lockItemConfig(tx, org.id, itemConfigId);
          if (!cfg) throw ApiError.notFound('Inventory item configuration not found');

          const normFrom = normalizeUom(input.fromUom);
          if (normFrom === cfg.baseUom) {
            throw ApiError.badRequest(`Conversion source UOM cannot equal base UOM (${cfg.baseUom})`);
          }
          const factor6 = parseFactor6(input.toBaseFactor, 'toBaseFactor');
          if (factor6 <= 0n) {
            throw ApiError.badRequest('Conversion factor must be positive');
          }

          const [created] = await tx
            .insert(inventoryUomConversions)
            .values({
              organizationId: org.id,
              itemConfigId: cfg.id,
              fromUom: normFrom,
              toBaseFactor: formatFactor6(factor6),
              isActive: true,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            })
            .returning();

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_UOM_CONVERSION_CREATED',
              module: 'inventory',
              entityType: 'inventory_uom_conversion',
              entityId: created.id,
              updatedValues: created as unknown as Record<string, unknown>,
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return created;
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async toggleUomConversion(
      actor: InventoryActorContext,
      itemConfigId: string,
      conversionId: string,
      isActive: boolean,
    ) {
      return withTransaction(async (tx) => {
        const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [existing] = await tx
          .select()
          .from(inventoryUomConversions)
          .where(
            and(
              eq(inventoryUomConversions.organizationId, org.id),
              eq(inventoryUomConversions.itemConfigId, itemConfigId),
              eq(inventoryUomConversions.id, conversionId),
            ),
          )
          .for('update')
          .limit(1);
        if (!existing) throw ApiError.notFound('UOM conversion not found');

        const [updated] = await tx
          .update(inventoryUomConversions)
          .set({ isActive, updatedBy: actor.userId, updatedAt: new Date() })
          .where(eq(inventoryUomConversions.id, existing.id))
          .returning();

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'INVENTORY_UOM_CONVERSION_TOGGLED',
            module: 'inventory',
            entityType: 'inventory_uom_conversion',
            entityId: updated.id,
            previousValues: { isActive: existing.isActive },
            updatedValues: { isActive: updated.isActive },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );
        return updated;
      });
    },

    async listLots(
      actor: InventoryActorContext,
      filters: {
        page: number;
        limit: number;
        search?: string;
        itemConfigId?: string;
        qualityStatus?: string;
        stockStage?: string;
        expiredOnly?: boolean;
        onHandOnly?: boolean;
        vendorId?: string;
      },
    ) {
      const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId);
      return inventoryRepository.listLots(org.id, {
        ...filters,
        canViewValuation: hasValuationAccess(actor),
      });
    },

    async getLotDetail(actor: InventoryActorContext, lotId: string) {
      const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId);
      const canVal = hasValuationAccess(actor);
      const db = getDb();

      const { items } = await inventoryRepository.listLots(org.id, {
        page: 1,
        limit: 1,
        id: lotId,
        canViewValuation: canVal,
      });
      const lot: LotView | undefined = items[0];
      if (!lot) throw ApiError.notFound('Inventory lot not found');

      const [ledgerRes, qcApps] = await Promise.all([
        inventoryRepository.listLedger(org.id, {
          page: 1,
          limit: 100,
          lotId,
          canViewValuation: canVal,
        }),
        db
          .select()
          .from(inventoryLotQcApplications)
          .where(
            and(
              eq(inventoryLotQcApplications.organizationId, org.id),
              eq(inventoryLotQcApplications.lotId, lotId),
            ),
          )
          .orderBy(desc(inventoryLotQcApplications.appliedAt)),
      ]);

      return {
        lot,
        ledger: ledgerRes.items,
        qcApplications: qcApps.map((q) => ({
          ...q,
          appliedAt: q.appliedAt.toISOString(),
        })),
      };
    },

    async listLedger(
      actor: InventoryActorContext,
      filters: {
        page: number;
        limit: number;
        itemConfigId?: string;
        lotId?: string;
        movementType?: string;
        sourceReference?: string;
        dateFrom?: string;
        dateTo?: string;
        search?: string;
      },
    ) {
      const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId);
      return inventoryRepository.listLedger(org.id, {
        ...filters,
        canViewValuation: hasValuationAccess(actor),
      });
    },

    async listReceipts(
      actor: InventoryActorContext,
      params: { page: number; limit: number; search?: string; status?: string; vendorId?: string },
    ) {
      const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId);
      const canVal = hasValuationAccess(actor);
      const db = getDb();
      const conds = [eq(inventoryReceipts.organizationId, org.id)];
      void conds;
      const conditions: SQL[] = [eq(inventoryReceipts.organizationId, org.id)];
      if (params.status) {
        conditions.push(eq(inventoryReceipts.status, params.status as 'POSTED' | 'PARTIALLY_REVERSED' | 'REVERSED'));
      }
      if (params.vendorId) conditions.push(eq(inventoryReceipts.vendorId, params.vendorId));
      if (params.search) {
        const pattern = `%${escapeIlikePattern(params.search)}%`;
        const cond = or(
          ilike(inventoryReceipts.receiptNumber, pattern),
          ilike(inventoryReceipts.sourceReference, pattern),
          ilike(vendors.displayName, pattern),
        );
        if (cond) conditions.push(cond);
      }

      const whereExpr = and(...conditions);
      const offset = (params.page - 1) * params.limit;

      const [rows, countRows] = await Promise.all([
        db
          .select({
            rcpt: inventoryReceipts,
            vendorName: vendors.displayName,
            woNumber: productionWorkOrders.workOrderNumber,
            receiverName: users.email,
          })
          .from(inventoryReceipts)
          .leftJoin(vendors, eq(vendors.id, inventoryReceipts.vendorId))
          .leftJoin(productionWorkOrders, eq(productionWorkOrders.id, inventoryReceipts.workOrderId))
          .leftJoin(users, eq(users.id, inventoryReceipts.receivedByUserId))
          .where(whereExpr)
          .orderBy(desc(inventoryReceipts.receivedAt))
          .limit(params.limit)
          .offset(offset),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(inventoryReceipts)
          .leftJoin(vendors, eq(vendors.id, inventoryReceipts.vendorId))
          .where(whereExpr),
      ]);

      const receiptIds = rows.map((r) => r.rcpt.id);
      const linesByRcpt = new Map<string, Array<Record<string, unknown>>>();
      const revsByRcpt = new Map<string, Array<Record<string, unknown>>>();

      if (receiptIds.length > 0) {
        const [lineRows, revRows] = await Promise.all([
          db
            .select({
              line: inventoryReceiptLines,
              lotNumber: inventoryLots.lotNumber,
              lotAvailableQty: inventoryLots.availableQty,
              lotQuarantinedQty: inventoryLots.quarantinedQty,
              lotQualityStatus: inventoryLots.qualityStatus,
              hasQcHold: inventoryLots.hasQcHold,
              hasExpiryHold: inventoryLots.hasExpiryHold,
              itemKey: inventoryItemConfigs.itemKey,
              partNumber: parts.partNumber,
              materialGrade: rawMaterials.materialGrade,
              sizeLabel: rawMaterialSizes.sizeLabel,
            })
            .from(inventoryReceiptLines)
            .innerJoin(inventoryLots, eq(inventoryLots.id, inventoryReceiptLines.lotId))
            .innerJoin(inventoryItemConfigs, eq(inventoryItemConfigs.id, inventoryReceiptLines.itemConfigId))
            .leftJoin(parts, eq(parts.id, inventoryItemConfigs.partId))
            .leftJoin(rawMaterials, eq(rawMaterials.id, inventoryItemConfigs.rawMaterialId))
            .leftJoin(rawMaterialSizes, eq(rawMaterialSizes.id, inventoryItemConfigs.rawMaterialSizeId))
            .where(inArray(inventoryReceiptLines.receiptId, receiptIds))
            .orderBy(asc(inventoryReceiptLines.lineNumber)),
          db
            .select({
              rev: inventoryReceiptReversals,
              actorName: users.email,
            })
            .from(inventoryReceiptReversals)
            .leftJoin(users, eq(users.id, inventoryReceiptReversals.reversedByUserId))
            .where(inArray(inventoryReceiptReversals.receiptId, receiptIds))
            .orderBy(desc(inventoryReceiptReversals.reversedAt)),
        ]);

        for (const lr of lineRows) {
          const arr = linesByRcpt.get(lr.line.receiptId) ?? [];
          arr.push({
            id: lr.line.id,
            lineNumber: lr.line.lineNumber,
            itemConfigId: lr.line.itemConfigId,
            itemCode: lr.partNumber ?? `${lr.materialGrade ?? ''} / ${lr.sizeLabel ?? ''}`.trim(),
            lotId: lr.line.lotId,
            lotNumber: lr.lotNumber,
            stockStage: lr.line.stockStage,
            enteredUom: lr.line.enteredUom,
            enteredQty: lr.line.enteredQty,
            uomConversionFactor: lr.line.uomConversionFactor,
            baseUom: lr.line.baseUom,
            baseQty: lr.line.baseQty,
            reversedQty: lr.line.reversedQty,
            remainingReversibleQty: formatQty4(parseQty4(lr.line.baseQty) - parseQty4(lr.line.reversedQty)),
            unitCostInr: canVal ? lr.line.unitCostInr : null,
            extendedCostInr: canVal ? lr.line.extendedCostInr : null,
            reversedCostInr: canVal ? lr.line.reversedCostInr : null,
            requiresQc: lr.line.requiresQc,
            lotAvailableQty: lr.lotAvailableQty,
            lotQuarantinedQty: lr.lotQuarantinedQty,
            lotQualityStatus: lr.lotQualityStatus,
            hasQcHold: lr.hasQcHold,
            hasExpiryHold: lr.hasExpiryHold,
            qcEligibilityId: lr.line.qcEligibilityId,
            expiryDate: lr.line.expiryDate,
          });
          linesByRcpt.set(lr.line.receiptId, arr);
        }

        for (const rr of revRows) {
          const arr = revsByRcpt.get(rr.rev.receiptId) ?? [];
          arr.push({
            id: rr.rev.id,
            reversalNumber: rr.rev.reversalNumber,
            totalReversedQty: rr.rev.totalReversedQty,
            totalReversedCostInr: canVal ? rr.rev.totalReversedCostInr : null,
            reason: rr.rev.reason,
            actorName: rr.actorName ?? null,
            reversedAt: rr.rev.reversedAt.toISOString(),
          });
          revsByRcpt.set(rr.rev.receiptId, arr);
        }
      }

      const total = countRows[0]?.count ?? 0;
      return {
        items: rows.map((r) => ({
          id: r.rcpt.id,
          receiptNumber: r.rcpt.receiptNumber,
          receiptType: r.rcpt.receiptType,
          status: r.rcpt.status,
          vendorId: r.rcpt.vendorId,
          vendorName: r.vendorName ?? null,
          workOrderId: r.rcpt.workOrderId,
          workOrderNumber: r.woNumber ?? null,
          sourceReference: r.rcpt.sourceReference,
          receivedAt: r.rcpt.receivedAt.toISOString(),
          receiverName: r.receiverName ?? null,
          notes: r.rcpt.notes,
          lines: linesByRcpt.get(r.rcpt.id) ?? [],
          reversals: revsByRcpt.get(r.rcpt.id) ?? [],
        })),
        meta: {
          page: params.page,
          limit: params.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / params.limit)),
        },
      };
    },

    async listReservations(
      actor: InventoryActorContext,
      params: { page: number; limit: number; search?: string; status?: string; itemConfigId?: string; workOrderId?: string },
    ) {
      const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId);
      const db = getDb();
      const conditions: SQL[] = [eq(inventoryReservations.organizationId, org.id)];
      if (params.status) {
        conditions.push(eq(inventoryReservations.status, params.status as 'ACTIVE' | 'PARTIALLY_CONSUMED' | 'CONSUMED' | 'RELEASED' | 'CANCELLED'));
      }
      if (params.itemConfigId) conditions.push(eq(inventoryReservations.itemConfigId, params.itemConfigId));
      if (params.workOrderId) conditions.push(eq(inventoryReservations.workOrderId, params.workOrderId));
      if (params.search) {
        const pattern = `%${escapeIlikePattern(params.search)}%`;
        const cond = or(
          ilike(inventoryReservations.reservationNumber, pattern),
          ilike(inventoryReservations.sourceReference, pattern),
          ilike(inventoryItemConfigs.itemKey, pattern),
        );
        if (cond) conditions.push(cond);
      }

      const whereExpr = and(...conditions);
      const offset = (params.page - 1) * params.limit;
      const [rows, countRows] = await Promise.all([
        db
          .select({
            res: inventoryReservations,
            itemKey: inventoryItemConfigs.itemKey,
            partNumber: parts.partNumber,
            partDescription: parts.partDescription,
            materialGrade: rawMaterials.materialGrade,
            sizeLabel: rawMaterialSizes.sizeLabel,
            woNumber: productionWorkOrders.workOrderNumber,
            soNumber: salesOrderHeaders.salesOrderNumber,
          })
          .from(inventoryReservations)
          .innerJoin(inventoryItemConfigs, eq(inventoryItemConfigs.id, inventoryReservations.itemConfigId))
          .leftJoin(parts, eq(parts.id, inventoryItemConfigs.partId))
          .leftJoin(rawMaterials, eq(rawMaterials.id, inventoryItemConfigs.rawMaterialId))
          .leftJoin(rawMaterialSizes, eq(rawMaterialSizes.id, inventoryItemConfigs.rawMaterialSizeId))
          .leftJoin(productionWorkOrders, eq(productionWorkOrders.id, inventoryReservations.workOrderId))
          .leftJoin(salesOrderHeaders, eq(salesOrderHeaders.id, inventoryReservations.salesOrderId))
          .where(whereExpr)
          .orderBy(desc(inventoryReservations.createdAt))
          .limit(params.limit)
          .offset(offset),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(inventoryReservations)
          .innerJoin(inventoryItemConfigs, eq(inventoryItemConfigs.id, inventoryReservations.itemConfigId))
          .where(whereExpr),
      ]);

      const resIds = rows.map((r) => r.res.id);
      const allocsByRes = new Map<string, Array<Record<string, unknown>>>();
      if (resIds.length > 0) {
        const allocRows = await db
          .select({
            alloc: inventoryReservationAllocations,
            lotNumber: inventoryLots.lotNumber,
            hasExpiryHold: inventoryLots.hasExpiryHold,
            hasQcHold: inventoryLots.hasQcHold,
          })
          .from(inventoryReservationAllocations)
          .innerJoin(inventoryLots, eq(inventoryLots.id, inventoryReservationAllocations.lotId))
          .where(inArray(inventoryReservationAllocations.reservationId, resIds));
        for (const a of allocRows) {
          const arr = allocsByRes.get(a.alloc.reservationId) ?? [];
          arr.push({
            id: a.alloc.id,
            lotId: a.alloc.lotId,
            lotNumber: a.lotNumber,
            allocatedQty: a.alloc.allocatedQty,
            consumedQty: a.alloc.consumedQty,
            releasedQty: a.alloc.releasedQty,
            remainingQty: formatQty4(
              parseQty4(a.alloc.allocatedQty) - parseQty4(a.alloc.consumedQty) - parseQty4(a.alloc.releasedQty),
            ),
            hasExpiryHold: a.hasExpiryHold,
            hasQcHold: a.hasQcHold,
          });
          allocsByRes.set(a.alloc.reservationId, arr);
        }
      }

      const total = countRows[0]?.count ?? 0;
      return {
        items: rows.map((r) => ({
          id: r.res.id,
          reservationNumber: r.res.reservationNumber,
          itemConfigId: r.res.itemConfigId,
          itemCode: r.partNumber ?? `${r.materialGrade ?? ''} / ${r.sizeLabel ?? ''}`.trim(),
          itemName: r.partDescription ?? r.itemKey,
          sourceType: r.res.sourceType,
          sourceId: r.res.sourceId,
          workOrderId: r.res.workOrderId,
          workOrderNumber: r.woNumber ?? null,
          salesOrderId: r.res.salesOrderId,
          salesOrderNumber: r.soNumber ?? null,
          sourceReference: r.res.sourceReference,
          status: r.res.status,
          uom: r.res.uom,
          requestedQty: r.res.requestedQty,
          reservedQty: r.res.reservedQty,
          consumedQty: r.res.consumedQty,
          releasedQty: r.res.releasedQty,
          remainingQty: formatQty4(
            parseQty4(r.res.reservedQty) - parseQty4(r.res.consumedQty) - parseQty4(r.res.releasedQty),
          ),
          expiresAt: r.res.expiresAt ? r.res.expiresAt.toISOString() : null,
          notes: r.res.notes,
          cancelReason: r.res.cancelReason,
          createdAt: r.res.createdAt.toISOString(),
          allocations: allocsByRes.get(r.res.id) ?? [],
        })),
        meta: {
          page: params.page,
          limit: params.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / params.limit)),
        },
      };
    },

    async listIssues(
      actor: InventoryActorContext,
      params: { page: number; limit: number; search?: string; status?: string; itemConfigId?: string; workOrderId?: string },
    ) {
      const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId);
      const canVal = hasValuationAccess(actor);
      const db = getDb();
      const conditions: SQL[] = [eq(inventoryIssues.organizationId, org.id)];
      if (params.status) {
        conditions.push(eq(inventoryIssues.status, params.status as 'POSTED' | 'PARTIALLY_REVERSED' | 'REVERSED'));
      }
      if (params.itemConfigId) conditions.push(eq(inventoryIssues.itemConfigId, params.itemConfigId));
      if (params.workOrderId) conditions.push(eq(inventoryIssues.workOrderId, params.workOrderId));
      if (params.search) {
        const pattern = `%${escapeIlikePattern(params.search)}%`;
        const cond = or(
          ilike(inventoryIssues.issueNumber, pattern),
          ilike(inventoryIssues.reason, pattern),
          ilike(inventoryItemConfigs.itemKey, pattern),
        );
        if (cond) conditions.push(cond);
      }

      const whereExpr = and(...conditions);
      const offset = (params.page - 1) * params.limit;
      const [rows, countRows] = await Promise.all([
        db
          .select({
            iss: inventoryIssues,
            itemKey: inventoryItemConfigs.itemKey,
            partNumber: parts.partNumber,
            partDescription: parts.partDescription,
            materialGrade: rawMaterials.materialGrade,
            sizeLabel: rawMaterialSizes.sizeLabel,
            woNumber: productionWorkOrders.workOrderNumber,
            actorName: users.email,
          })
          .from(inventoryIssues)
          .innerJoin(inventoryItemConfigs, eq(inventoryItemConfigs.id, inventoryIssues.itemConfigId))
          .leftJoin(parts, eq(parts.id, inventoryItemConfigs.partId))
          .leftJoin(rawMaterials, eq(rawMaterials.id, inventoryItemConfigs.rawMaterialId))
          .leftJoin(rawMaterialSizes, eq(rawMaterialSizes.id, inventoryItemConfigs.rawMaterialSizeId))
          .leftJoin(productionWorkOrders, eq(productionWorkOrders.id, inventoryIssues.workOrderId))
          .leftJoin(users, eq(users.id, inventoryIssues.issuedByUserId))
          .where(whereExpr)
          .orderBy(desc(inventoryIssues.issuedAt))
          .limit(params.limit)
          .offset(offset),
        db
          .select({ count: sql<number>`COUNT(*)::int` })
          .from(inventoryIssues)
          .innerJoin(inventoryItemConfigs, eq(inventoryItemConfigs.id, inventoryIssues.itemConfigId))
          .where(whereExpr),
      ]);

      const issIds = rows.map((r) => r.iss.id);
      const allocsByIss = new Map<string, Array<Record<string, unknown>>>();
      if (issIds.length > 0) {
        const allocRows = await db
          .select({
            alloc: inventoryIssueAllocations,
            lotNumber: inventoryLots.lotNumber,
          })
          .from(inventoryIssueAllocations)
          .innerJoin(inventoryLots, eq(inventoryLots.id, inventoryIssueAllocations.lotId))
          .where(inArray(inventoryIssueAllocations.issueId, issIds))
          .orderBy(asc(inventoryIssueAllocations.fifoSequence));
        for (const a of allocRows) {
          const arr = allocsByIss.get(a.alloc.issueId) ?? [];
          const rem4 =
            parseQty4(a.alloc.issuedQty) -
            parseQty4(a.alloc.reversedQty) -
            parseQty4(a.alloc.returnedQty);
          arr.push({
            id: a.alloc.id,
            lotId: a.alloc.lotId,
            lotNumber: a.lotNumber,
            fifoSequence: a.alloc.fifoSequence,
            issuedQty: a.alloc.issuedQty,
            reversedQty: a.alloc.reversedQty,
            returnedQty: a.alloc.returnedQty,
            remainingEligibleQty: formatQty4(rem4),
            unitCostInr: canVal ? a.alloc.unitCostInr : null,
            extendedCostInr: canVal ? a.alloc.extendedCostInr : null,
            reversedCostInr: canVal ? a.alloc.reversedCostInr : null,
          });
          allocsByIss.set(a.alloc.issueId, arr);
        }
      }

      const total = countRows[0]?.count ?? 0;
      return {
        items: rows.map((r) => ({
          id: r.iss.id,
          issueNumber: r.iss.issueNumber,
          itemConfigId: r.iss.itemConfigId,
          itemCode: r.partNumber ?? `${r.materialGrade ?? ''} / ${r.sizeLabel ?? ''}`.trim(),
          itemName: r.partDescription ?? r.itemKey,
          issueType: r.iss.issueType,
          reservationId: r.iss.reservationId,
          workOrderId: r.iss.workOrderId,
          workOrderNumber: r.woNumber ?? null,
          status: r.iss.status,
          uom: r.iss.uom,
          requestedQty: r.iss.requestedQty,
          issuedQty: r.iss.issuedQty,
          shortfallQty: r.iss.shortfallQty,
          reversedQty: r.iss.reversedQty,
          returnedQty: r.iss.returnedQty,
          remainingEligibleQty: formatQty4(
            parseQty4(r.iss.issuedQty) - parseQty4(r.iss.reversedQty) - parseQty4(r.iss.returnedQty),
          ),
          totalCostInr: canVal ? r.iss.totalCostInr : null,
          reversedCostInr: canVal ? r.iss.reversedCostInr : null,
          reason: r.iss.reason,
          issuedByName: r.actorName ?? null,
          issuedAt: r.iss.issuedAt.toISOString(),
          allocations: allocsByIss.get(r.iss.id) ?? [],
        })),
        meta: {
          page: params.page,
          limit: params.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / params.limit)),
        },
      };
    },

    async listReturnsAndAdjustments(
      actor: InventoryActorContext,
      params: {
        page: number;
        limit: number;
        workOrderId?: string;
        search?: string;
        status?: string;
        itemConfigId?: string;
        vendorId?: string;
      },
    ) {
      const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId);
      const canVal = hasValuationAccess(actor);
      const db = getDb();
      const offset = (params.page - 1) * params.limit;

      const retConds: SQL[] = [eq(inventoryReturns.organizationId, org.id)];
      if (params.workOrderId) retConds.push(eq(inventoryReturns.workOrderId, params.workOrderId));
      if (params.itemConfigId) retConds.push(eq(inventoryReturns.itemConfigId, params.itemConfigId));
      if (params.status) retConds.push(eq(inventoryReturns.status, params.status as 'POSTED' | 'PARTIALLY_REVERSED' | 'REVERSED'));
      if (params.search) {
        const pattern = `%${escapeIlikePattern(params.search)}%`;
        const cond = or(
          ilike(inventoryReturns.returnNumber, pattern),
          ilike(inventoryReturns.reason, pattern),
          ilike(inventoryIssues.issueNumber, pattern),
        );
        if (cond) retConds.push(cond);
      }

      const srConds: SQL[] = [eq(inventorySupplierReturns.organizationId, org.id)];
      if (params.vendorId) srConds.push(eq(inventorySupplierReturns.vendorId, params.vendorId));
      if (params.search) {
        const pattern = `%${escapeIlikePattern(params.search)}%`;
        const cond = or(
          ilike(inventorySupplierReturns.supplierReturnNumber, pattern),
          ilike(inventorySupplierReturns.reason, pattern),
          ilike(vendors.displayName, pattern),
        );
        if (cond) srConds.push(cond);
      }

      const adjConds: SQL[] = [eq(inventoryAdjustments.organizationId, org.id)];
      if (params.itemConfigId) adjConds.push(eq(inventoryAdjustments.itemConfigId, params.itemConfigId));
      if (params.status) adjConds.push(eq(inventoryAdjustments.status, params.status as 'POSTED' | 'REVERSED'));
      if (params.search) {
        const pattern = `%${escapeIlikePattern(params.search)}%`;
        const cond = or(
          ilike(inventoryAdjustments.adjustmentNumber, pattern),
          ilike(inventoryAdjustments.reasonCode, pattern),
          ilike(inventoryLots.lotNumber, pattern),
        );
        if (cond) adjConds.push(cond);
      }

      const [returnsRows, supRetRows, adjRows] = await Promise.all([
        db
          .select({
            ret: inventoryReturns,
            issueNumber: inventoryIssues.issueNumber,
            woNumber: productionWorkOrders.workOrderNumber,
            itemKey: inventoryItemConfigs.itemKey,
            partNumber: parts.partNumber,
          })
          .from(inventoryReturns)
          .innerJoin(inventoryIssues, eq(inventoryIssues.id, inventoryReturns.issueId))
          .innerJoin(inventoryItemConfigs, eq(inventoryItemConfigs.id, inventoryReturns.itemConfigId))
          .leftJoin(parts, eq(parts.id, inventoryItemConfigs.partId))
          .leftJoin(productionWorkOrders, eq(productionWorkOrders.id, inventoryReturns.workOrderId))
          .where(and(...retConds))
          .orderBy(desc(inventoryReturns.returnedAt))
          .limit(params.limit)
          .offset(offset),
        db
          .select({
            sr: inventorySupplierReturns,
            vendorName: vendors.displayName,
            receiptNumber: inventoryReceipts.receiptNumber,
          })
          .from(inventorySupplierReturns)
          .innerJoin(vendors, eq(vendors.id, inventorySupplierReturns.vendorId))
          .leftJoin(inventoryReceipts, eq(inventoryReceipts.id, inventorySupplierReturns.receiptId))
          .where(and(...srConds))
          .orderBy(desc(inventorySupplierReturns.returnedAt))
          .limit(params.limit)
          .offset(offset),
        db
          .select({
            adj: inventoryAdjustments,
            lotNumber: inventoryLots.lotNumber,
            itemKey: inventoryItemConfigs.itemKey,
            partNumber: parts.partNumber,
            adjustedByEmail: users.email,
          })
          .from(inventoryAdjustments)
          .innerJoin(inventoryLots, eq(inventoryLots.id, inventoryAdjustments.lotId))
          .innerJoin(inventoryItemConfigs, eq(inventoryItemConfigs.id, inventoryAdjustments.itemConfigId))
          .leftJoin(parts, eq(parts.id, inventoryItemConfigs.partId))
          .leftJoin(users, eq(users.id, inventoryAdjustments.adjustedByUserId))
          .where(and(...adjConds))
          .orderBy(desc(inventoryAdjustments.adjustedAt))
          .limit(params.limit)
          .offset(offset),
      ]);

      const canRet =
        actor.roleCodes.includes('SUPER_ADMIN') ||
        actor.permissions.includes('*') ||
        actor.permissions.includes('inventory.returns.read');
      const canSr =
        actor.roleCodes.includes('SUPER_ADMIN') ||
        actor.permissions.includes('*') ||
        actor.permissions.includes('inventory.supplier_returns.read');
      const canAdj =
        actor.roleCodes.includes('SUPER_ADMIN') ||
        actor.permissions.includes('*') ||
        actor.permissions.includes('inventory.adjustments.read');

      return {
        shopFloorReturns: canRet
          ? returnsRows.map((r) => ({
          id: r.ret.id,
          returnNumber: r.ret.returnNumber,
          issueId: r.ret.issueId,
          issueNumber: r.issueNumber,
          workOrderNumber: r.woNumber ?? null,
          itemCode: r.partNumber ?? r.itemKey,
          status: r.ret.status,
          requiresQc: r.ret.requiresQc,
          uom: r.ret.uom,
          returnedQty: r.ret.returnedQty,
          reversedQty: r.ret.reversedQty,
          remainingReversibleQty: formatQty4(parseQty4(r.ret.returnedQty) - parseQty4(r.ret.reversedQty)),
          totalCostInr: canVal ? r.ret.totalCostInr : null,
          reason: r.ret.reason,
          returnedAt: r.ret.returnedAt.toISOString(),
        }))
          : [],
        supplierReturns: canSr
          ? supRetRows.map((r) => ({
          id: r.sr.id,
          supplierReturnNumber: r.sr.supplierReturnNumber,
          vendorName: r.vendorName,
          receiptNumber: r.receiptNumber ?? null,
          totalReturnedQty: r.sr.totalReturnedQty,
          totalCostInr: canVal ? r.sr.totalCostInr : null,
          reason: r.sr.reason,
          returnedAt: r.sr.returnedAt.toISOString(),
        }))
          : [],
        adjustments: canAdj
          ? adjRows.map((r) => ({
          id: r.adj.id,
          adjustmentNumber: r.adj.adjustmentNumber,
          lotId: r.adj.lotId,
          lotNumber: r.lotNumber,
          itemCode: r.partNumber ?? r.itemKey,
          adjustmentType: r.adj.adjustmentType,
          status: r.adj.status,
          uom: r.adj.uom,
          qty: r.adj.qty,
          unitCostInr: canVal ? r.adj.unitCostInr : null,
          extendedCostInr: canVal ? r.adj.extendedCostInr : null,
          reasonCode: r.adj.reasonCode,
          reasonNotes: r.adj.reasonNotes,
          adjustedByUserId: r.adj.adjustedByUserId,
          adjustedByEmail: r.adjustedByEmail ?? null,
          approvedByUserId: r.adj.approvedByUserId ?? null,
          approvedAt: r.adj.approvedAt ? r.adj.approvedAt.toISOString() : null,
          reversedAt: r.adj.reversedAt ? r.adj.reversedAt.toISOString() : null,
          reversalReason: r.adj.reversalReason,
          adjustedAt: r.adj.adjustedAt.toISOString(),
        }))
          : [],
      };
    },

    /**
     * Module 11 <-> Module 13 bridge:
     * Computes live BOM material requirements vs reserved/issued/returned/available quantities for a Work Order.
     */
    async getWorkOrderMaterialRequirements(
      actor: InventoryActorContext,
      workOrderId: string,
    ) {
      const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId);
      const db = getDb();
      const [wo] = await db
        .select()
        .from(productionWorkOrders)
        .where(
          and(
            eq(productionWorkOrders.organizationId, org.id),
            eq(productionWorkOrders.id, workOrderId),
          ),
        )
        .limit(1);
      if (!wo) throw ApiError.notFound('Work order not found');

      if (!wo.bomRevisionId) {
        return {
          workOrderId: wo.id,
          workOrderNumber: wo.workOrderNumber,
          plannedQty: wo.plannedQty,
          bomRevisionId: null,
          warnings: ['Work order does not have a pinned BOM revision'],
          requirements: [],
        };
      }

      const [revRow] = await db
        .select({ bomId: schema.bomRevisions.bomId, id: schema.bomRevisions.id })
        .from(schema.bomRevisions)
        .where(eq(schema.bomRevisions.id, wo.bomRevisionId))
        .limit(1);
      if (!revRow) {
        return {
          workOrderId: wo.id,
          workOrderNumber: wo.workOrderNumber,
          plannedQty: wo.plannedQty,
          bomRevisionId: wo.bomRevisionId,
          warnings: ['Referenced BOM revision not found'],
          requirements: [],
        };
      }

      const explosion = await bomExplosionService.getConsolidatedExplosion(
        revRow.bomId,
        revRow.id,
        wo.plannedQty,
      );

      // Load configured inventory items, active reservations for WO, and issues/returns for WO
      const [itemList, resRows, issRows, retRows] = await Promise.all([
        inventoryRepository.listItemConfigs(org.id, {
          page: 1,
          limit: 100,
          unbounded: true,
          canViewValuation: false,
        }),
        db
          .select()
          .from(inventoryReservations)
          .where(
            and(
              eq(inventoryReservations.organizationId, org.id),
              eq(inventoryReservations.workOrderId, wo.id),
            ),
          ),
        db
          .select()
          .from(inventoryIssues)
          .where(
            and(
              eq(inventoryIssues.organizationId, org.id),
              eq(inventoryIssues.workOrderId, wo.id),
            ),
          ),
        db
          .select()
          .from(inventoryReturns)
          .where(
            and(
              eq(inventoryReturns.organizationId, org.id),
              eq(inventoryReturns.workOrderId, wo.id),
            ),
          ),
      ]);

      const cfgByTarget = new Map<string, (typeof itemList.items)[number]>();
      for (const it of itemList.items) {
        if (it.itemKind === 'PART' && it.partId) {
          cfgByTarget.set(`PART:${it.partId}`, it);
        } else if (it.itemKind === 'RAW_MATERIAL_SIZE' && it.rawMaterialSizeId) {
          cfgByTarget.set(`RMS:${it.rawMaterialSizeId}`, it);
        }
      }

      const bomWarnings = [...explosion.warnings];
      const requirements = [];
      for (const ci of explosion.consolidatedItems) {
        const key =
          ci.componentType === 'PART'
            ? `PART:${ci.componentId}`
            : `RMS:${ci.componentId}`;
        const cfg = cfgByTarget.get(key) ?? null;

        let woReserved4 = 0n;
        let woIssued4 = 0n;
        let woReturned4 = 0n;
        let requiredInBase4 = parseQty4(ci.totalGrossQuantity);
        let uomConverted = !cfg || normalizeUom(ci.uom) === normalizeUom(cfg.baseUom);

        if (cfg) {
          if (!uomConverted) {
            try {
              const { factor6 } = await resolveConversionFactor6Tx(
                db as unknown as DatabaseTransaction,
                org.id,
                cfg.id,
                cfg.baseUom,
                ci.uom,
              );
              requiredInBase4 = convertEnteredQtyToBase4(requiredInBase4, factor6);
              uomConverted = true;
            } catch {
              bomWarnings.push(
                `Missing active UOM conversion from BOM UOM ${ci.uom} to Inventory base UOM ${cfg.baseUom} for ${ci.componentCode}`,
              );
            }
          }
          for (const r of resRows.filter((x) => x.itemConfigId === cfg.id)) {
            woReserved4 +=
              parseQty4(r.reservedQty) - parseQty4(r.consumedQty) - parseQty4(r.releasedQty);
          }
          for (const i of issRows.filter((x) => x.itemConfigId === cfg.id)) {
            woIssued4 += parseQty4(i.issuedQty) - parseQty4(i.reversedQty);
          }
          for (const rt of retRows.filter((x) => x.itemConfigId === cfg.id)) {
            woReturned4 += parseQty4(rt.returnedQty) - parseQty4(rt.reversedQty);
          }
        }

        const netConsumed4 = woIssued4 > woReturned4 ? woIssued4 - woReturned4 : 0n;
        const covered4 = netConsumed4 + woReserved4;
        const remainingToIssue4 =
          uomConverted && requiredInBase4 > netConsumed4 ? requiredInBase4 - netConsumed4 : 0n;
        const remainingUnreserved4 =
          uomConverted && requiredInBase4 > covered4 ? requiredInBase4 - covered4 : 0n;
        const avail4 = cfg ? parseQty4(cfg.availableQty) : 0n;
        const shortfall4 =
          uomConverted && remainingUnreserved4 > avail4 ? remainingUnreserved4 - avail4 : 0n;

        requirements.push({
          componentType: ci.componentType,
          componentId: ci.componentId,
          componentCode: ci.componentCode,
          componentName: ci.componentName,
          makeBuy: ci.makeBuy,
          bomUom: ci.uom,
          bomRequiredQty: ci.totalGrossQuantity,
          requiredQty: formatQty4(requiredInBase4),
          uomConverted,
          itemConfigId: cfg?.id ?? null,
          baseUom: cfg?.baseUom ?? null,
          storeAvailableQty: cfg?.availableQty ?? '0.0000',
          woReservedOpenQty: formatQty4(woReserved4),
          woNetIssuedQty: formatQty4(netConsumed4),
          remainingToIssueQty: formatQty4(remainingToIssue4),
          remainingToReserveQty: formatQty4(remainingUnreserved4),
          shortfallQty: formatQty4(shortfall4),
          isConfiguredInInventory: Boolean(cfg),
        });
      }

      return {
        workOrderId: wo.id,
        workOrderNumber: wo.workOrderNumber,
        plannedQty: wo.plannedQty,
        bomRevisionId: wo.bomRevisionId,
        todayIso: getAsiaKolkataTodayIso(),
        warnings: bomWarnings,
        requirements,
      };
    },
  };
}

export const inventoryMasterService = createInventoryMasterService();
