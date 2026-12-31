import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  schema,
  withTransaction,
  type DatabaseTransaction,
} from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import {
  assertFractionPolicy4,
  computeProportionalOrResidualCost4,
  convertEnteredQtyToBase4,
  deriveLotQualityStatus,
  deriveUnitCostFromExtended4,
  formatFactor6,
  formatQty4,
  getAsiaKolkataTodayIso,
  multiplyQtyByUnitCost4,
  parseQty4,
} from './inventory.decimal.js';
import {
  allocateInventoryDocNumber,
  inventoryRepository,
  mapPgInventoryError,
  recordLedgerEntryTx,
} from './inventory.repository.js';
import { resolveConversionFactor6Tx } from './inventoryMaster.service.js';
import type {
  InventoryActorContext,
  LedgerMovementType,
  ReceiptType,
  StockStage,
} from './inventory.types.js';

const {
  inventoryItemConfigs,
  inventoryLotQcApplications,
  inventoryLots,
  inventoryReceiptLines,
  inventoryReceiptReversalLines,
  inventoryReceiptReversals,
  inventoryReceipts,
  productionWorkOrders,
  qcFinishedGoodsEligibility,
  qcProductionWorkOrders,
  qualityInspections,
  vendors,
} = schema;

function receiptMovementTypeFor(receiptType: ReceiptType): LedgerMovementType {
  switch (receiptType) {
    case 'OPENING_BALANCE':
      return 'OPENING_RECEIPT';
    case 'MANUAL_RECEIPT':
      return 'MANUAL_RECEIPT';
    case 'PURCHASE_GRN_REF':
      return 'PURCHASE_GRN_RECEIPT';
    case 'PRODUCTION_FG_RECEIPT':
      return 'FG_RECEIPT';
    case 'SUBCONTRACT_RETURN_REF':
      return 'SUBCONTRACT_RETURN_RECEIPT';
  }
}

/**
 * Transitions expired active lots inside a transaction without creating fake QC disposition rows.
 */
export async function syncLotExpiryHoldIfPastDueTx(
  tx: DatabaseTransaction,
  lot: typeof inventoryLots.$inferSelect,
  todayIso: string,
  actorUserId: string,
): Promise<typeof inventoryLots.$inferSelect> {
  if (!lot.expiryDate || lot.expiryDate >= todayIso) {
    return lot;
  }

  const avail4 = parseQty4(lot.availableQty);
  if (lot.hasExpiryHold && avail4 === 0n) {
    return lot;
  }

  const quar4 = parseQty4(lot.quarantinedQty) + avail4;
  const res4 = parseQty4(lot.reservedQty);
  const cons4 = parseQty4(lot.consumedQty);
  const rej4 = parseQty4(lot.rejectedQty);
  const supRet4 = parseQty4(lot.supplierReturnedQty);

  const nextStatus = deriveLotQualityStatus({
    availableQty4: 0n,
    reservedQty4: res4,
    consumedQty4: cons4,
    quarantinedQty4: quar4,
    rejectedQty4: rej4,
    supplierReturnedQty4: supRet4,
    hasQcHold: lot.hasQcHold,
    hasExpiryHold: true,
  });

  const [updated] = await tx
    .update(inventoryLots)
    .set({
      availableQty: '0.0000',
      quarantinedQty: formatQty4(quar4),
      hasExpiryHold: true,
      qualityStatus: nextStatus,
      updatedBy: actorUserId,
      updatedAt: new Date(),
    })
    .where(eq(inventoryLots.id, lot.id))
    .returning();

  if (avail4 > 0n) {
    const unitCost4 = parseQty4(lot.unitCostInr);
    const extCost4 = multiplyQtyByUnitCost4(avail4, unitCost4);
    await recordLedgerEntryTx(tx, {
      organizationId: lot.organizationId,
      itemConfigId: lot.itemConfigId,
      lot: updated,
      movementType: 'QC_QUARANTINE_HOLD',
      bucketAffected: 'QUARANTINED',
      qtyDelta: formatQty4(avail4),
      unitCostInr: lot.unitCostInr,
      extendedCostInr: formatQty4(extCost4),
      sourceType: 'LOT_EXPIRY',
      sourceId: lot.id,
      sourceReference: lot.lotNumber,
      reason: `Expiry date ${lot.expiryDate} passed (${todayIso}); quarantined automatically`,
      actorUserId,
    });
  }

  return updated;
}

export function createInventoryCoreService() {
  return {
    async createReceipt(
      actor: InventoryActorContext,
      input: {
        receiptType: ReceiptType;
        vendorId?: string | null;
        workOrderId?: string | null;
        sourceReference?: string | null;
        externalSourceId?: string | null;
        receivedAt?: string;
        notes?: string | null;
        idempotencyKey?: string | null;
        lines: Array<{
          itemConfigId: string;
          stockStage: StockStage;
          enteredUom?: string;
          enteredQty: string;
          unitCostInr?: string;
          extendedCostInr?: string;
          requiresQc?: boolean;
          supplierBatchNumber?: string | null;
          heatNumber?: string | null;
          millCertificateDocId?: string | null;
          qcEligibilityId?: string | null;
          storageBinRef?: string | null;
          expiryDate?: string | null;
          notes?: string | null;
        }>;
      },
      options?: { tx?: DatabaseTransaction },
    ) {
      const runInTx = <T>(fn: (tx: DatabaseTransaction) => Promise<T>) =>
        options?.tx ? fn(options.tx) : withTransaction(fn);
      try {
        return await runInTx(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);

          if (input.idempotencyKey) {
            const [existing] = await tx
              .select()
              .from(inventoryReceipts)
              .where(
                and(
                  eq(inventoryReceipts.organizationId, org.id),
                  eq(inventoryReceipts.idempotencyKey, input.idempotencyKey),
                ),
              )
              .limit(1);
            if (existing) {
              const existingLines = await tx
                .select()
                .from(inventoryReceiptLines)
                .where(eq(inventoryReceiptLines.receiptId, existing.id));
              const existingLots = await tx
                .select()
                .from(inventoryLots)
                .where(eq(inventoryLots.receiptId, existing.id));
              return { receipt: existing, lines: existingLines, lots: existingLots, idempotentHit: true };
            }
          }

          if (input.vendorId) {
            const [v] = await tx
              .select({ id: vendors.id })
              .from(vendors)
              .where(eq(vendors.id, input.vendorId))
              .limit(1);
            if (!v) throw ApiError.notFound('Vendor not found');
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
            if (!wo) throw ApiError.notFound('Production work order not found');
          }

          if (
            input.receiptType === 'PRODUCTION_FG_RECEIPT' &&
            input.lines.some((l) => !l.qcEligibilityId)
          ) {
            throw ApiError.badRequest(
              'Every line on PRODUCTION_FG_RECEIPT must reference a passed qcEligibilityId',
            );
          }

          // Lock distinct items in deterministic sorted order to prevent deadlocks
          const distinctItemIds = [...new Set(input.lines.map((l) => l.itemConfigId))].sort();
          const cfgMap = new Map<string, typeof inventoryItemConfigs.$inferSelect>();
          for (const itemId of distinctItemIds) {
            await inventoryRepository.acquireItemLock(tx, org.id, itemId);
            const cfg = await inventoryRepository.lockItemConfig(tx, org.id, itemId);
            if (!cfg) throw ApiError.notFound(`Inventory item configuration ${itemId} not found`);
            if (!cfg.isActive || !cfg.isInventoryManaged) {
              throw ApiError.conflict(`Item configuration ${cfg.itemKey} is inactive or non-managed`);
            }
            cfgMap.set(itemId, cfg);
          }

          const receiptNumber = await allocateInventoryDocNumber('INVENTORY_RECEIPT', tx);
          const receivedAtDate = input.receivedAt ? new Date(input.receivedAt) : new Date();
          const todayIso = getAsiaKolkataTodayIso();

          const [receipt] = await tx
            .insert(inventoryReceipts)
            .values({
              organizationId: org.id,
              receiptNumber,
              receiptType: input.receiptType,
              status: 'POSTED',
              vendorId: input.vendorId ?? null,
              workOrderId: input.workOrderId ?? null,
              sourceReference: input.sourceReference ?? null,
              externalSourceId: input.externalSourceId ?? null,
              receivedAt: receivedAtDate,
              notes: input.notes ?? null,
              idempotencyKey: input.idempotencyKey ?? null,
              receivedByUserId: actor.userId,
            })
            .returning();

          const createdLines = [];
          const createdLots = [];

          for (let i = 0; i < input.lines.length; i += 1) {
            const line = input.lines[i]!;
            const cfg = cfgMap.get(line.itemConfigId)!;

            const { enteredUom, factor6 } = await resolveConversionFactor6Tx(
              tx,
              org.id,
              cfg.id,
              cfg.baseUom,
              line.enteredUom,
            );
            const enteredQty4 = parseQty4(line.enteredQty, `lines[${i}].enteredQty`);
            const baseQty4 = convertEnteredQtyToBase4(enteredQty4, factor6);
            assertFractionPolicy4(baseQty4, cfg.allowFractionalQty, `Line ${i + 1} base quantity`);

            let extendedCost4 = 0n;
            let unitCost4 = 0n;
            if (line.extendedCostInr !== undefined) {
              extendedCost4 = parseQty4(line.extendedCostInr, 'extendedCostInr');
              unitCost4 = deriveUnitCostFromExtended4(extendedCost4, baseQty4);
            } else if (line.unitCostInr !== undefined) {
              const enteredUnitCost4 = parseQty4(line.unitCostInr, 'unitCostInr');
              // extendedCost = roundHalfUp(enteredQty * enteredUnitCost)
              extendedCost4 = multiplyQtyByUnitCost4(enteredQty4, enteredUnitCost4);
              unitCost4 = deriveUnitCostFromExtended4(extendedCost4, baseQty4);
            }

            // Validate Finished Goods QC Eligibility ceiling & Work Order / Part match when linked
            if (line.qcEligibilityId) {
              const [elig] = await tx
                .select()
                .from(qcFinishedGoodsEligibility)
                .where(
                  and(
                    eq(qcFinishedGoodsEligibility.organizationId, org.id),
                    eq(qcFinishedGoodsEligibility.id, line.qcEligibilityId),
                  ),
                )
                .for('update')
                .limit(1);
              if (!elig) throw ApiError.notFound('QC Finished Goods Eligibility record not found');
              if (elig.status !== 'ELIGIBLE') {
                throw ApiError.conflict(`FG Eligibility is in ${elig.status} status and cannot be received`);
              }

              const [qcWo] = await tx
                .select()
                .from(qcProductionWorkOrders)
                .where(
                  and(
                    eq(qcProductionWorkOrders.organizationId, org.id),
                    eq(qcProductionWorkOrders.id, elig.workOrderId),
                  ),
                )
                .limit(1);
              if (!qcWo) {
                throw ApiError.notFound('Associated QC Production Work Order not found');
              }
              if (cfg.itemKind !== 'PART' || cfg.partId !== qcWo.partId) {
                throw ApiError.badRequest(
                  `FG eligibility part (${qcWo.partId}) does not match inventory item configuration (${cfg.itemKey})`,
                );
              }
              if (input.workOrderId && qcWo.authoritativeWorkOrderId !== input.workOrderId) {
                throw ApiError.badRequest(
                  `FG eligibility belongs to a different production work order (${qcWo.workOrderNumber})`,
                );
              }

              const existingFgRows = await tx
                .select({
                  baseQty: inventoryReceiptLines.baseQty,
                  reversedQty: inventoryReceiptLines.reversedQty,
                })
                .from(inventoryReceiptLines)
                .where(
                  and(
                    eq(inventoryReceiptLines.organizationId, org.id),
                    eq(inventoryReceiptLines.qcEligibilityId, elig.id),
                  ),
                );
              let netReceived4 = 0n;
              for (const r of existingFgRows) {
                netReceived4 += parseQty4(r.baseQty) - parseQty4(r.reversedQty);
              }
              const eligQty4 = parseQty4(elig.eligibleQty);
              const dispatchedQty4 = parseQty4(elig.dispatchedQty);
              const effectiveUsed4 = dispatchedQty4 > netReceived4 ? dispatchedQty4 : netReceived4;
              if (effectiveUsed4 + baseQty4 > eligQty4) {
                throw ApiError.conflict(
                  `FG receipt (${formatQty4(baseQty4)}) exceeds remaining QC eligible quantity (${formatQty4(eligQty4 - effectiveUsed4)})`,
                );
              }
            }

            const requiresQc = line.requiresQc ?? cfg.requiresQcOnReceipt;
            const isExpiredAtReceipt = Boolean(line.expiryDate && line.expiryDate < todayIso);
            const hasExpiryHold = isExpiredAtReceipt;
            const routeToQuarantine = requiresQc || hasExpiryHold;

            const availableQty4 = routeToQuarantine ? 0n : baseQty4;
            const quarantinedQty4 = routeToQuarantine ? baseQty4 : 0n;
            const qualityStatus = deriveLotQualityStatus({
              availableQty4,
              reservedQty4: 0n,
              consumedQty4: 0n,
              quarantinedQty4,
              rejectedQty4: 0n,
              supplierReturnedQty4: 0n,
              hasQcHold: false,
              hasExpiryHold,
            });

            const lotNumber = await allocateInventoryDocNumber('INVENTORY_LOT', tx);
            const [lot] = await tx
              .insert(inventoryLots)
              .values({
                organizationId: org.id,
                itemConfigId: cfg.id,
                receiptId: receipt.id,
                lotNumber,
                stockStage: line.stockStage,
                vendorId: input.vendorId ?? null,
                supplierBatchNumber: line.supplierBatchNumber ?? null,
                heatNumber: line.heatNumber ?? null,
                millCertificateDocId: line.millCertificateDocId ?? null,
                hasQcHold: false,
                hasExpiryHold,
                qualityStatus,
                uom: cfg.baseUom,
                unitCostInr: formatQty4(unitCost4),
                receivedQty: formatQty4(baseQty4),
                availableQty: formatQty4(availableQty4),
                quarantinedQty: formatQty4(quarantinedQty4),
                storageBinRef: line.storageBinRef ?? cfg.defaultStorageBin ?? null,
                receivedAt: receivedAtDate,
                expiryDate: line.expiryDate ?? null,
                notes: line.notes ?? null,
                createdBy: actor.userId,
                updatedBy: actor.userId,
              })
              .returning();

            const [rcptLine] = await tx
              .insert(inventoryReceiptLines)
              .values({
                organizationId: org.id,
                receiptId: receipt.id,
                lineNumber: i + 1,
                itemConfigId: cfg.id,
                lotId: lot.id,
                stockStage: line.stockStage,
                enteredUom,
                enteredQty: formatQty4(enteredQty4),
                uomConversionFactor: formatFactor6(factor6),
                baseUom: cfg.baseUom,
                baseQty: formatQty4(baseQty4),
                unitCostInr: formatQty4(unitCost4),
                extendedCostInr: formatQty4(extendedCost4),
                requiresQc,
                supplierBatchNumber: line.supplierBatchNumber ?? null,
                heatNumber: line.heatNumber ?? null,
                millCertificateDocId: line.millCertificateDocId ?? null,
                qcEligibilityId: line.qcEligibilityId ?? null,
                storageBinRef: line.storageBinRef ?? cfg.defaultStorageBin ?? null,
                expiryDate: line.expiryDate ?? null,
              })
              .returning();

            await recordLedgerEntryTx(tx, {
              organizationId: org.id,
              itemConfigId: cfg.id,
              lot,
              movementType: receiptMovementTypeFor(input.receiptType),
              bucketAffected: routeToQuarantine ? 'QUARANTINED' : 'AVAILABLE',
              qtyDelta: formatQty4(baseQty4),
              unitCostInr: formatQty4(unitCost4),
              extendedCostInr: formatQty4(extendedCost4),
              sourceType: 'INVENTORY_RECEIPT',
              sourceId: receipt.id,
              sourceReference: receipt.receiptNumber,
              receiptId: receipt.id,
              reason: line.notes ?? input.notes ?? null,
              actorUserId: actor.userId,
              occurredAt: receivedAtDate,
            });

            if (line.qcEligibilityId) {
              await tx.insert(inventoryLotQcApplications).values({
                organizationId: org.id,
                lotId: lot.id,
                actionType: 'FG_ELIGIBILITY_RECEIPT',
                qcEligibilityId: line.qcEligibilityId,
                acceptedQty: formatQty4(availableQty4),
                quarantinedQty: formatQty4(quarantinedQty4),
                rejectedQty: '0.0000',
                supplierReturnedQty: '0.0000',
                reason: `Received via FG receipt ${receipt.receiptNumber}`,
                appliedByUserId: actor.userId,
              });
            }

            createdLines.push(rcptLine);
            createdLots.push(lot);
          }

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_RECEIPT_POSTED',
              module: 'inventory',
              entityType: 'inventory_receipt',
              entityId: receipt.id,
              updatedValues: {
                receiptNumber: receipt.receiptNumber,
                receiptType: receipt.receiptType,
                lineCount: createdLines.length,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return { receipt, lines: createdLines, lots: createdLots, idempotentHit: false };
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async reverseReceipt(
      actor: InventoryActorContext,
      receiptId: string,
      input: {
        reason: string;
        idempotencyKey?: string | null;
        lines: Array<{ receiptLineId: string; reverseQty: string }>;
      },
      options?: { tx?: DatabaseTransaction },
    ) {
      const runInTx = <T>(fn: (tx: DatabaseTransaction) => Promise<T>) =>
        options?.tx ? fn(options.tx) : withTransaction(fn);
      try {
        return await runInTx(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);

          if (input.idempotencyKey) {
            const [existing] = await tx
              .select()
              .from(inventoryReceiptReversals)
              .where(
                and(
                  eq(inventoryReceiptReversals.organizationId, org.id),
                  eq(inventoryReceiptReversals.idempotencyKey, input.idempotencyKey),
                ),
              )
              .limit(1);
            if (existing) {
              if (existing.receiptId !== receiptId) {
                throw ApiError.conflict('Idempotency key already used for a different receipt');
              }
              return { reversal: existing, idempotentHit: true };
            }
          }

          const [receipt] = await tx
            .select()
            .from(inventoryReceipts)
            .where(
              and(
                eq(inventoryReceipts.organizationId, org.id),
                eq(inventoryReceipts.id, receiptId),
              ),
            )
            .for('update')
            .limit(1);
          if (!receipt) throw ApiError.notFound('Inventory receipt not found');

          const rcptLines = await tx
            .select()
            .from(inventoryReceiptLines)
            .where(eq(inventoryReceiptLines.receiptId, receipt.id))
            .for('update');
          const lineMap = new Map(rcptLines.map((l) => [l.id, l]));

          const distinctItemIds = [...new Set(rcptLines.map((l) => l.itemConfigId))].sort();
          for (const itemId of distinctItemIds) {
            await inventoryRepository.acquireItemLock(tx, org.id, itemId);
          }

          const lotIds = [...new Set(rcptLines.map((l) => l.lotId))].sort();
          const lockedLots = await inventoryRepository.lockLotsByIds(tx, org.id, lotIds);
          const lotMap = new Map(lockedLots.map((l) => [l.id, l]));

          const itemCfgRows = await tx
            .select({ id: inventoryItemConfigs.id, allowFractionalQty: inventoryItemConfigs.allowFractionalQty })
            .from(inventoryItemConfigs)
            .where(inArray(inventoryItemConfigs.id, distinctItemIds));
          const cfgFracMap = new Map(itemCfgRows.map((c) => [c.id, c.allowFractionalQty]));

          const revNumber = await allocateInventoryDocNumber('INVENTORY_RECEIPT_REVERSAL', tx);
          let totalReversedQty4 = 0n;
          let totalReversedCost4 = 0n;

          const pendingLineUpdates: Array<{
            rline: typeof inventoryReceiptLines.$inferSelect;
            lot: typeof inventoryLots.$inferSelect;
            sourceBucket: 'AVAILABLE' | 'QUARANTINED';
            revQty4: bigint;
            revCost4: bigint;
          }> = [];

          for (const item of input.lines) {
            const rline = lineMap.get(item.receiptLineId);
            if (!rline) throw ApiError.badRequest(`Receipt line ${item.receiptLineId} does not belong to receipt`);
            const lot = lotMap.get(rline.lotId);
            if (!lot) throw ApiError.notFound('Receipt line lot not found');

            if (parseQty4(lot.adjustedNetQty) !== 0n) {
              throw ApiError.conflict(
                `Cannot reverse receipt line for lot ${lot.lotNumber} while non-zero adjustments exist; reverse adjustments first`,
              );
            }

            const revQty4 = parseQty4(item.reverseQty, 'reverseQty');
            if (revQty4 <= 0n) throw ApiError.badRequest('Reversal quantity must be positive');
            assertFractionPolicy4(revQty4, cfgFracMap.get(rline.itemConfigId) ?? false, 'Receipt reversal quantity');

            const base4 = parseQty4(rline.baseQty);
            const alreadyRev4 = parseQty4(rline.reversedQty);
            const remainingLineRev4 = base4 - alreadyRev4;
            if (revQty4 > remainingLineRev4) {
              throw ApiError.conflict(
                `Reversal quantity (${formatQty4(revQty4)}) exceeds remaining reversible receipt quantity (${formatQty4(remainingLineRev4)})`,
              );
            }

            const avail4 = parseQty4(lot.availableQty);
            const quar4 = parseQty4(lot.quarantinedQty);
            let sourceBucket: 'AVAILABLE' | 'QUARANTINED';
            if (avail4 >= revQty4) {
              sourceBucket = 'AVAILABLE';
            } else if (quar4 >= revQty4) {
              sourceBucket = 'QUARANTINED';
            } else {
              throw ApiError.conflict(
                `Lot ${lot.lotNumber} only has ${formatQty4(avail4)} available and ${formatQty4(quar4)} quarantined (consumed/reserved stock cannot be receipt-reversed)`,
              );
            }

            const revCost4 = computeProportionalOrResidualCost4({
              actionQty4: revQty4,
              remainingQtyBeforeAction4: remainingLineRev4,
              totalExtendedCost4: parseQty4(rline.extendedCostInr),
              alreadyReversedCost4: parseQty4(rline.reversedCostInr),
              fallbackUnitCost4: parseQty4(rline.unitCostInr),
            });

            totalReversedQty4 += revQty4;
            totalReversedCost4 += revCost4;
            pendingLineUpdates.push({ rline, lot, sourceBucket, revQty4, revCost4 });
          }

          const [reversalHeader] = await tx
            .insert(inventoryReceiptReversals)
            .values({
              organizationId: org.id,
              reversalNumber: revNumber,
              receiptId: receipt.id,
              totalReversedQty: formatQty4(totalReversedQty4),
              totalReversedCostInr: formatQty4(totalReversedCost4),
              reason: input.reason,
              idempotencyKey: input.idempotencyKey ?? null,
              reversedByUserId: actor.userId,
            })
            .returning();

          for (const entry of pendingLineUpdates) {
            const avail4 =
              parseQty4(entry.lot.availableQty) -
              (entry.sourceBucket === 'AVAILABLE' ? entry.revQty4 : 0n);
            const quar4 =
              parseQty4(entry.lot.quarantinedQty) -
              (entry.sourceBucket === 'QUARANTINED' ? entry.revQty4 : 0n);
            const rcptRev4 = parseQty4(entry.lot.receiptReversedQty) + entry.revQty4;
            const nextStatus = deriveLotQualityStatus({
              availableQty4: avail4,
              reservedQty4: parseQty4(entry.lot.reservedQty),
              consumedQty4: parseQty4(entry.lot.consumedQty),
              quarantinedQty4: quar4,
              rejectedQty4: parseQty4(entry.lot.rejectedQty),
              supplierReturnedQty4: parseQty4(entry.lot.supplierReturnedQty),
              hasQcHold: entry.lot.hasQcHold,
              hasExpiryHold: entry.lot.hasExpiryHold,
            });

            const [updatedLot] = await tx
              .update(inventoryLots)
              .set({
                availableQty: formatQty4(avail4),
                quarantinedQty: formatQty4(quar4),
                receiptReversedQty: formatQty4(rcptRev4),
                qualityStatus: nextStatus,
                updatedBy: actor.userId,
                updatedAt: new Date(),
              })
              .where(eq(inventoryLots.id, entry.lot.id))
              .returning();

            await tx
              .update(inventoryReceiptLines)
              .set({
                reversedQty: formatQty4(parseQty4(entry.rline.reversedQty) + entry.revQty4),
                reversedCostInr: formatQty4(parseQty4(entry.rline.reversedCostInr) + entry.revCost4),
                updatedAt: new Date(),
              })
              .where(eq(inventoryReceiptLines.id, entry.rline.id));

            await tx.insert(inventoryReceiptReversalLines).values({
              organizationId: org.id,
              receiptReversalId: reversalHeader.id,
              receiptLineId: entry.rline.id,
              lotId: entry.lot.id,
              sourceBucket: entry.sourceBucket,
              reversedQty: formatQty4(entry.revQty4),
              unitCostInr: entry.rline.unitCostInr,
              extendedCostInr: formatQty4(entry.revCost4),
            });

            await recordLedgerEntryTx(tx, {
              organizationId: org.id,
              itemConfigId: entry.rline.itemConfigId,
              lot: updatedLot,
              movementType: 'RECEIPT_REVERSAL',
              bucketAffected: entry.sourceBucket,
              qtyDelta: formatQty4(-entry.revQty4),
              unitCostInr: entry.rline.unitCostInr,
              extendedCostInr: formatQty4(entry.revCost4),
              sourceType: 'INVENTORY_RECEIPT_REVERSAL',
              sourceId: reversalHeader.id,
              sourceReference: reversalHeader.reversalNumber,
              receiptId: receipt.id,
              receiptReversalId: reversalHeader.id,
              reason: input.reason,
              actorUserId: actor.userId,
            });
          }

          // Recompute receipt status
          const updatedLines = await tx
            .select()
            .from(inventoryReceiptLines)
            .where(eq(inventoryReceiptLines.receiptId, receipt.id));
          const allReversed = updatedLines.every(
            (l) => parseQty4(l.reversedQty) === parseQty4(l.baseQty),
          );
          await tx
            .update(inventoryReceipts)
            .set({
              status: allReversed ? 'REVERSED' : 'PARTIALLY_REVERSED',
              updatedAt: new Date(),
            })
            .where(eq(inventoryReceipts.id, receipt.id));

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_RECEIPT_REVERSED',
              module: 'inventory',
              entityType: 'inventory_receipt_reversal',
              entityId: reversalHeader.id,
              updatedValues: {
                reversalNumber: revNumber,
                receiptNumber: receipt.receiptNumber,
                totalReversedQty: formatQty4(totalReversedQty4),
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return { reversal: reversalHeader, idempotentHit: false };
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async applyLotQcDisposition(
      actor: InventoryActorContext,
      lotId: string,
      input: {
        actionType:
          | 'INITIAL_INSPECTION_DISPOSITION'
          | 'REINSPECTION_HOLD'
          | 'REINSPECTION_RELEASE'
          | 'FG_ELIGIBILITY_RECEIPT';
        qualityInspectionId?: string | null;
        qcEligibilityId?: string | null;
        acceptedQty: string;
        quarantinedQty: string;
        rejectedQty: string;
        reason?: string | null;
        idempotencyKey?: string | null;
      },
      options?: { tx?: DatabaseTransaction },
    ) {
      const runInTx = <T>(fn: (tx: DatabaseTransaction) => Promise<T>) =>
        options?.tx ? fn(options.tx) : withTransaction(fn);
      try {
        return await runInTx(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);

          if (input.idempotencyKey) {
            const [existing] = await tx
              .select()
              .from(inventoryLotQcApplications)
              .where(
                and(
                  eq(inventoryLotQcApplications.organizationId, org.id),
                  eq(inventoryLotQcApplications.idempotencyKey, input.idempotencyKey),
                ),
              )
              .limit(1);
            if (existing) {
              if (existing.lotId !== lotId) {
                throw ApiError.conflict('Idempotency key already used for a different lot');
              }
              const [curLot] = await tx
                .select()
                .from(inventoryLots)
                .where(eq(inventoryLots.id, lotId))
                .limit(1);
              return { lot: curLot, qcApplication: existing, idempotentHit: true };
            }
          }

          const [preLot] = await tx
            .select()
            .from(inventoryLots)
            .where(and(eq(inventoryLots.organizationId, org.id), eq(inventoryLots.id, lotId)))
            .limit(1);
          if (!preLot) throw ApiError.notFound('Inventory lot not found');

          await inventoryRepository.acquireItemLock(tx, org.id, preLot.itemConfigId);
          const cfg = await inventoryRepository.lockItemConfig(tx, org.id, preLot.itemConfigId);
          const lockedLots = await inventoryRepository.lockLotsByIds(tx, org.id, [lotId]);
          const todayIso = getAsiaKolkataTodayIso();
          const lot = await syncLotExpiryHoldIfPastDueTx(tx, lockedLots[0]!, todayIso, actor.userId);

          const acc4 = parseQty4(input.acceptedQty, 'acceptedQty');
          const quarReq4 = parseQty4(input.quarantinedQty, 'quarantinedQty');
          const rejReq4 = parseQty4(input.rejectedQty, 'rejectedQty');
          if (acc4 + quarReq4 + rejReq4 <= 0n) {
            throw ApiError.badRequest('At least one disposition quantity must be greater than zero');
          }
          if (cfg) {
            assertFractionPolicy4(acc4, cfg.allowFractionalQty, 'QC accepted quantity', true);
            assertFractionPolicy4(quarReq4, cfg.allowFractionalQty, 'QC quarantined quantity', true);
            assertFractionPolicy4(rejReq4, cfg.allowFractionalQty, 'QC rejected quantity', true);
          }

          if (input.qualityInspectionId) {
            const [insp] = await tx
              .select()
              .from(qualityInspections)
              .where(
                and(
                  eq(qualityInspections.organizationId, org.id),
                  eq(qualityInspections.id, input.qualityInspectionId),
                ),
              )
              .limit(1);
            if (!insp) throw ApiError.notFound('Referenced Quality Inspection not found');
            if (acc4 > 0n && insp.status !== 'PASSED' && insp.status !== 'PARTIALLY_ACCEPTED') {
              throw ApiError.conflict(
                `Quality Inspection ${insp.inspectionNumber} is in status ${insp.status}; only PASSED or PARTIALLY_ACCEPTED inspections can release accepted stock`,
              );
            }
            if (rejReq4 > 0n && acc4 === 0n && (insp.status === 'IN_PROGRESS' || insp.status === 'SUBMITTED')) {
              throw ApiError.conflict(
                `Quality Inspection ${insp.inspectionNumber} is not finalized (${insp.status})`,
              );
            }
            if (insp.lotNumber && insp.lotNumber !== lot.lotNumber) {
              throw ApiError.badRequest(
                `Quality Inspection ${insp.inspectionNumber} references lot ${insp.lotNumber}, not ${lot.lotNumber}`,
              );
            }
            if (insp.partId && cfg?.partId && insp.partId !== cfg.partId) {
              throw ApiError.badRequest(
                `Quality Inspection ${insp.inspectionNumber} part does not match lot item configuration`,
              );
            }
          }

          let avail4 = parseQty4(lot.availableQty);
          let quar4 = parseQty4(lot.quarantinedQty);
          let rej4 = parseQty4(lot.rejectedQty);
          let hasQcHold = lot.hasQcHold;
          const hasExpiryHold = lot.hasExpiryHold;
          const ledgerEntries: Array<{
            movementType: LedgerMovementType;
            bucketAffected: 'AVAILABLE' | 'QUARANTINED' | 'REJECTED';
            qtyDelta4: bigint;
          }> = [];

          if (input.actionType === 'INITIAL_INSPECTION_DISPOSITION') {
            if (!input.qualityInspectionId) {
              throw ApiError.badRequest('qualityInspectionId is required for INITIAL_INSPECTION_DISPOSITION');
            }
            const totalProcessed = acc4 + rejReq4;
            if (totalProcessed > quar4) {
              throw ApiError.conflict(
                `Disposition qty (${formatQty4(totalProcessed)}) exceeds quarantined balance (${formatQty4(quar4)})`,
              );
            }
            if (hasExpiryHold && acc4 > 0n) {
              throw ApiError.conflict(
                `Lot ${lot.lotNumber} is under expiry hold and cannot release stock to AVAILABLE`,
              );
            }
            quar4 -= totalProcessed;
            avail4 += acc4;
            rej4 += rejReq4;
            hasQcHold = avail4 === 0n && quar4 > 0n;
            if (acc4 > 0n) {
              ledgerEntries.push({
                movementType: quar4 > 0n ? 'QC_PARTIAL_ACCEPT' : 'QC_ACCEPT_RELEASE',
                bucketAffected: 'AVAILABLE',
                qtyDelta4: acc4,
              });
            }
            if (rejReq4 > 0n) {
              ledgerEntries.push({
                movementType: 'QC_REJECT_SCRAP',
                bucketAffected: 'REJECTED',
                qtyDelta4: rejReq4,
              });
            }
          } else if (input.actionType === 'REINSPECTION_HOLD') {
            if (quarReq4 <= 0n || quarReq4 > avail4) {
              throw ApiError.conflict(
                `Hold quantity (${formatQty4(quarReq4)}) must be within available balance (${formatQty4(avail4)})`,
              );
            }
            avail4 -= quarReq4;
            quar4 += quarReq4;
            hasQcHold = avail4 === 0n && quar4 > 0n;
            ledgerEntries.push({
              movementType: 'QC_QUARANTINE_HOLD',
              bucketAffected: 'QUARANTINED',
              qtyDelta4: quarReq4,
            });
          } else if (input.actionType === 'REINSPECTION_RELEASE') {
            const releaseReq = acc4 + rejReq4;
            if (releaseReq > quar4) {
              throw ApiError.conflict(
                `Release/reject qty (${formatQty4(releaseReq)}) exceeds quarantined balance (${formatQty4(quar4)})`,
              );
            }
            if (hasExpiryHold && acc4 > 0n && rejReq4 === 0n) {
              throw ApiError.conflict(
                `Lot ${lot.lotNumber} is under expiry hold and cannot release quarantined stock to AVAILABLE`,
              );
            }
            if (hasExpiryHold) {
              // Reject can proceed to REJECTED; any accepted qty stays in QUARANTINED under hasExpiryHold
              quar4 -= rejReq4;
              rej4 += rejReq4;
              hasQcHold = false;
              if (rejReq4 > 0n) {
                ledgerEntries.push({
                  movementType: 'QC_REJECT_SCRAP',
                  bucketAffected: 'REJECTED',
                  qtyDelta4: rejReq4,
                });
              }
            } else {
              quar4 -= releaseReq;
              avail4 += acc4;
              rej4 += rejReq4;
              hasQcHold = avail4 === 0n && quar4 > 0n;
              if (acc4 > 0n) {
                ledgerEntries.push({
                  movementType: quar4 > 0n ? 'QC_PARTIAL_ACCEPT' : 'QC_ACCEPT_RELEASE',
                  bucketAffected: 'AVAILABLE',
                  qtyDelta4: acc4,
                });
              }
              if (rejReq4 > 0n) {
                ledgerEntries.push({
                  movementType: 'QC_REJECT_SCRAP',
                  bucketAffected: 'REJECTED',
                  qtyDelta4: rejReq4,
                });
              }
            }
          } else if (input.actionType === 'FG_ELIGIBILITY_RECEIPT') {
            if (!input.qcEligibilityId) {
              throw ApiError.badRequest('qcEligibilityId is required for FG_ELIGIBILITY_RECEIPT');
            }
            const [elig] = await tx
              .select()
              .from(qcFinishedGoodsEligibility)
              .where(
                and(
                  eq(qcFinishedGoodsEligibility.organizationId, org.id),
                  eq(qcFinishedGoodsEligibility.id, input.qcEligibilityId),
                ),
              )
              .for('update')
              .limit(1);
            if (!elig) throw ApiError.notFound('QC Finished Goods Eligibility record not found');
            if (elig.status !== 'ELIGIBLE') {
              throw ApiError.conflict(`FG Eligibility is in ${elig.status} status`);
            }
            const [qcWo] = await tx
              .select()
              .from(qcProductionWorkOrders)
              .where(eq(qcProductionWorkOrders.id, elig.workOrderId))
              .limit(1);
            if (!qcWo || cfg?.itemKind !== 'PART' || cfg.partId !== qcWo.partId) {
              throw ApiError.badRequest('FG eligibility part does not match lot item configuration');
            }

            const existingApps = await tx
              .select({ acceptedQty: inventoryLotQcApplications.acceptedQty })
              .from(inventoryLotQcApplications)
              .where(
                and(
                  eq(inventoryLotQcApplications.organizationId, org.id),
                  eq(inventoryLotQcApplications.qcEligibilityId, elig.id),
                  eq(inventoryLotQcApplications.actionType, 'FG_ELIGIBILITY_RECEIPT'),
                ),
              );
            let appliedAcc4 = 0n;
            for (const a of existingApps) appliedAcc4 += parseQty4(a.acceptedQty);
            if (appliedAcc4 + acc4 > parseQty4(elig.eligibleQty)) {
              throw ApiError.conflict(
                `FG release qty (${formatQty4(acc4)}) exceeds remaining eligible quantity (${formatQty4(parseQty4(elig.eligibleQty) - appliedAcc4)})`,
              );
            }

            const totalProcessed = acc4 + rejReq4;
            if (totalProcessed > quar4) {
              throw ApiError.conflict(
                `Disposition qty (${formatQty4(totalProcessed)}) exceeds quarantined balance (${formatQty4(quar4)})`,
              );
            }
            if (hasExpiryHold && acc4 > 0n) {
              throw ApiError.conflict(`Lot ${lot.lotNumber} is under expiry hold and cannot release to AVAILABLE`);
            }
            quar4 -= totalProcessed;
            avail4 += acc4;
            rej4 += rejReq4;
            hasQcHold = avail4 === 0n && quar4 > 0n;
            if (acc4 > 0n) {
              ledgerEntries.push({
                movementType: quar4 > 0n ? 'QC_PARTIAL_ACCEPT' : 'QC_ACCEPT_RELEASE',
                bucketAffected: 'AVAILABLE',
                qtyDelta4: acc4,
              });
            }
            if (rejReq4 > 0n) {
              ledgerEntries.push({
                movementType: 'QC_REJECT_SCRAP',
                bucketAffected: 'REJECTED',
                qtyDelta4: rejReq4,
              });
            }
          }

          const nextStatus = deriveLotQualityStatus({
            availableQty4: avail4,
            reservedQty4: parseQty4(lot.reservedQty),
            consumedQty4: parseQty4(lot.consumedQty),
            quarantinedQty4: quar4,
            rejectedQty4: rej4,
            supplierReturnedQty4: parseQty4(lot.supplierReturnedQty),
            hasQcHold,
            hasExpiryHold,
          });

          const [updatedLot] = await tx
            .update(inventoryLots)
            .set({
              availableQty: formatQty4(avail4),
              quarantinedQty: formatQty4(quar4),
              rejectedQty: formatQty4(rej4),
              hasQcHold,
              qualityStatus: nextStatus,
              latestInspectionId: input.qualityInspectionId ?? lot.latestInspectionId,
              updatedBy: actor.userId,
              updatedAt: new Date(),
            })
            .where(eq(inventoryLots.id, lot.id))
            .returning();

          const [qcApp] = await tx
            .insert(inventoryLotQcApplications)
            .values({
              organizationId: org.id,
              lotId: lot.id,
              actionType: input.actionType,
              qualityInspectionId: input.qualityInspectionId ?? null,
              qcEligibilityId: input.qcEligibilityId ?? null,
              acceptedQty: formatQty4(acc4),
              quarantinedQty: formatQty4(quarReq4),
              rejectedQty: formatQty4(rejReq4),
              supplierReturnedQty: '0.0000',
              reason: input.reason ?? null,
              idempotencyKey: input.idempotencyKey ?? null,
              appliedByUserId: actor.userId,
            })
            .returning();

          for (const le of ledgerEntries) {
            if (le.qtyDelta4 > 0n) {
              const unitCost4 = parseQty4(lot.unitCostInr);
              await recordLedgerEntryTx(tx, {
                organizationId: org.id,
                itemConfigId: lot.itemConfigId,
                lot: updatedLot,
                movementType: le.movementType,
                bucketAffected: le.bucketAffected,
                qtyDelta: formatQty4(le.qtyDelta4),
                unitCostInr: lot.unitCostInr,
                extendedCostInr: formatQty4(multiplyQtyByUnitCost4(le.qtyDelta4, unitCost4)),
                sourceType: 'INVENTORY_QC_APPLICATION',
                sourceId: qcApp.id,
                sourceReference: lot.lotNumber,
                qcApplicationId: qcApp.id,
                reason: input.reason ?? `QC action: ${input.actionType}`,
                actorUserId: actor.userId,
              });
            }
          }

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_LOT_QC_DISPOSITION',
              module: 'inventory',
              entityType: 'inventory_lot',
              entityId: lot.id,
              updatedValues: {
                actionType: input.actionType,
                qualityStatus: nextStatus,
                hasQcHold,
                hasExpiryHold,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return { lot: updatedLot, qcApplication: qcApp, idempotentHit: false };
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async quarantineLotExpiry(
      actor: InventoryActorContext,
      lotId: string,
      reason?: string,
    ) {
      return withTransaction(async (tx) => {
        const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [preLot] = await tx
          .select()
          .from(inventoryLots)
          .where(and(eq(inventoryLots.organizationId, org.id), eq(inventoryLots.id, lotId)))
          .limit(1);
        if (!preLot) throw ApiError.notFound('Inventory lot not found');

        await inventoryRepository.acquireItemLock(tx, org.id, preLot.itemConfigId);
        const [lot] = await inventoryRepository.lockLotsByIds(tx, org.id, [lotId]);
        if (!lot) throw ApiError.notFound('Inventory lot not found');

        const avail4 = parseQty4(lot.availableQty);
        const quar4 = parseQty4(lot.quarantinedQty) + avail4;
        const nextStatus = deriveLotQualityStatus({
          availableQty4: 0n,
          reservedQty4: parseQty4(lot.reservedQty),
          consumedQty4: parseQty4(lot.consumedQty),
          quarantinedQty4: quar4,
          rejectedQty4: parseQty4(lot.rejectedQty),
          supplierReturnedQty4: parseQty4(lot.supplierReturnedQty),
          hasQcHold: lot.hasQcHold,
          hasExpiryHold: true,
        });

        const [updatedLot] = await tx
          .update(inventoryLots)
          .set({
            availableQty: '0.0000',
            quarantinedQty: formatQty4(quar4),
            hasExpiryHold: true,
            qualityStatus: nextStatus,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(inventoryLots.id, lot.id))
          .returning();

        // Notice: expiry quarantine writes ledger entry WITHOUT creating any fake QC disposition record!
        if (avail4 > 0n) {
          const unitCost4 = parseQty4(lot.unitCostInr);
          await recordLedgerEntryTx(tx, {
            organizationId: org.id,
            itemConfigId: lot.itemConfigId,
            lot: updatedLot,
            movementType: 'QC_QUARANTINE_HOLD',
            bucketAffected: 'QUARANTINED',
            qtyDelta: formatQty4(avail4),
            unitCostInr: lot.unitCostInr,
            extendedCostInr: formatQty4(multiplyQtyByUnitCost4(avail4, unitCost4)),
            sourceType: 'LOT_EXPIRY',
            sourceId: lot.id,
            sourceReference: lot.lotNumber,
            reason: reason ?? `Manual expiry quarantine for lot ${lot.lotNumber}`,
            actorUserId: actor.userId,
          });
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'INVENTORY_LOT_EXPIRY_QUARANTINED',
            module: 'inventory',
            entityType: 'inventory_lot',
            entityId: lot.id,
            updatedValues: { hasExpiryHold: true, qualityStatus: nextStatus, reason },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return updatedLot;
      });
    },
  };
}

export const inventoryCoreService = createInventoryCoreService();
