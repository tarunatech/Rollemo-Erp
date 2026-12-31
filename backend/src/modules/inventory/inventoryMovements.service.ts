import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { schema, withTransaction, type DatabaseTransaction } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import {
  assertFractionPolicy4,
  computeProportionalOrResidualCost4,
  convertEnteredQtyToBase4,
  deriveLotQualityStatus,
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
import { syncLotExpiryHoldIfPastDueTx } from './inventoryCore.service.js';
import { hasValuationAccess, resolveConversionFactor6Tx } from './inventoryMaster.service.js';
import type {
  AdjustmentType,
  InventoryActorContext,
  IssueType,
  LedgerMovementType,
  ReservationSourceType,
} from './inventory.types.js';

const {
  inventoryAdjustments,
  inventoryIssueAllocations,
  inventoryIssueReversalAllocations,
  inventoryIssueReversals,
  inventoryIssues,
  inventoryItemConfigs,
  inventoryLots,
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
  productionWorkOrders,
  qualityRejections,
  salesOrderHeaders,
  vendors,
} = schema;

function compareFifoLots(
  a: typeof inventoryLots.$inferSelect,
  b: typeof inventoryLots.$inferSelect,
): number {
  const recvDiff = a.receivedAt.getTime() - b.receivedAt.getTime();
  if (recvDiff !== 0) return recvDiff;
  const createdDiff = a.createdAt.getTime() - b.createdAt.getTime();
  if (createdDiff !== 0) return createdDiff;
  return a.id.localeCompare(b.id);
}

export function createInventoryMovementsService() {
  return {
    async createReservation(
      actor: InventoryActorContext,
      input: {
        itemConfigId: string;
        sourceType: ReservationSourceType;
        sourceId?: string | null;
        workOrderId?: string | null;
        salesOrderId?: string | null;
        sourceReference?: string | null;
        requestedUom?: string;
        requestedQty: string;
        expiresAt?: string | null;
        notes?: string | null;
        idempotencyKey?: string | null;
      },
    ) {
      try {
        return await withTransaction(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);

          if (input.idempotencyKey) {
            const [existing] = await tx
              .select()
              .from(inventoryReservations)
              .where(
                and(
                  eq(inventoryReservations.organizationId, org.id),
                  eq(inventoryReservations.idempotencyKey, input.idempotencyKey),
                ),
              )
              .limit(1);
            if (existing) {
              const allocs = await tx
                .select()
                .from(inventoryReservationAllocations)
                .where(eq(inventoryReservationAllocations.reservationId, existing.id));
              return { reservation: existing, allocations: allocs, idempotentHit: true };
            }
          }

          await inventoryRepository.acquireItemLock(tx, org.id, input.itemConfigId);
          const cfg = await inventoryRepository.lockItemConfig(tx, org.id, input.itemConfigId);
          if (!cfg) throw ApiError.notFound('Inventory item configuration not found');
          if (!cfg.isActive || !cfg.isInventoryManaged) {
            throw ApiError.conflict(`Item ${cfg.itemKey} is inactive or non-managed`);
          }

          if (input.workOrderId) {
            const [wo] = await tx
              .select({ id: productionWorkOrders.id, status: productionWorkOrders.status })
              .from(productionWorkOrders)
              .where(
                and(
                  eq(productionWorkOrders.organizationId, org.id),
                  eq(productionWorkOrders.id, input.workOrderId),
                ),
              )
              .limit(1);
            if (!wo) throw ApiError.notFound('Referenced work order not found');
            if (!['RELEASED', 'IN_PROGRESS', 'ON_HOLD'].includes(wo.status)) {
              throw ApiError.conflict(
                `Cannot reserve material for work order in ${wo.status} status; release the work order first`,
              );
            }
          }

          if (input.salesOrderId) {
            const [so] = await tx
              .select({ id: salesOrderHeaders.id })
              .from(salesOrderHeaders)
              .where(
                and(
                  eq(salesOrderHeaders.organizationId, org.id),
                  eq(salesOrderHeaders.id, input.salesOrderId),
                ),
              )
              .limit(1);
            if (!so) throw ApiError.notFound('Referenced sales order not found');
          }

          const { factor6 } = await resolveConversionFactor6Tx(
            tx,
            org.id,
            cfg.id,
            cfg.baseUom,
            input.requestedUom,
          );
          const reqBase4 = convertEnteredQtyToBase4(
            parseQty4(input.requestedQty, 'requestedQty'),
            factor6,
          );
          assertFractionPolicy4(reqBase4, cfg.allowFractionalQty, 'Requested reservation quantity');

          // Lock candidate lots in ID order, enforce expiry sweep, then sort strictly FIFO
          const lockedRawLots = await inventoryRepository.lockCandidateAvailableLots(
            tx,
            org.id,
            cfg.id,
          );
          const todayIso = getAsiaKolkataTodayIso();
          const eligibleLots: Array<typeof inventoryLots.$inferSelect> = [];
          for (const rawLot of lockedRawLots) {
            const checked = await syncLotExpiryHoldIfPastDueTx(tx, rawLot, todayIso, actor.userId);
            if (
              parseQty4(checked.availableQty) > 0n &&
              !checked.hasQcHold &&
              !checked.hasExpiryHold &&
              (checked.qualityStatus === 'ACCEPTED' || checked.qualityStatus === 'PARTIALLY_ACCEPTED')
            ) {
              eligibleLots.push(checked);
            }
          }
          eligibleLots.sort(compareFifoLots);

          const totalAvailable4 = eligibleLots.reduce(
            (sum, l) => sum + parseQty4(l.availableQty),
            0n,
          );
          if (totalAvailable4 < reqBase4) {
            throw ApiError.conflict(
              `Insufficient eligible unexpired stock to reserve ${formatQty4(reqBase4)} ${cfg.baseUom} (available: ${formatQty4(totalAvailable4)} ${cfg.baseUom})`,
            );
          }

          const reservationNumber = await allocateInventoryDocNumber('INVENTORY_RESERVATION', tx);
          const [reservation] = await tx
            .insert(inventoryReservations)
            .values({
              organizationId: org.id,
              reservationNumber,
              itemConfigId: cfg.id,
              sourceType: input.sourceType,
              sourceId: input.sourceId ?? input.workOrderId ?? input.salesOrderId ?? null,
              workOrderId: input.workOrderId ?? null,
              salesOrderId: input.salesOrderId ?? null,
              sourceReference: input.sourceReference ?? null,
              status: 'ACTIVE',
              uom: cfg.baseUom,
              requestedQty: formatQty4(reqBase4),
              reservedQty: formatQty4(reqBase4),
              expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
              notes: input.notes ?? null,
              idempotencyKey: input.idempotencyKey ?? null,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            })
            .returning();

          let remaining4 = reqBase4;
          const allocations = [];
          for (const lot of eligibleLots) {
            if (remaining4 <= 0n) break;
            const avail4 = parseQty4(lot.availableQty);
            const take4 = avail4 >= remaining4 ? remaining4 : avail4;
            if (take4 <= 0n) continue;

            const newAvail4 = avail4 - take4;
            const newRes4 = parseQty4(lot.reservedQty) + take4;
            const nextStatus = deriveLotQualityStatus({
              availableQty4: newAvail4,
              reservedQty4: newRes4,
              consumedQty4: parseQty4(lot.consumedQty),
              quarantinedQty4: parseQty4(lot.quarantinedQty),
              rejectedQty4: parseQty4(lot.rejectedQty),
              supplierReturnedQty4: parseQty4(lot.supplierReturnedQty),
              hasQcHold: lot.hasQcHold,
              hasExpiryHold: lot.hasExpiryHold,
            });

            const [updatedLot] = await tx
              .update(inventoryLots)
              .set({
                availableQty: formatQty4(newAvail4),
                reservedQty: formatQty4(newRes4),
                qualityStatus: nextStatus,
                updatedBy: actor.userId,
                updatedAt: new Date(),
              })
              .where(eq(inventoryLots.id, lot.id))
              .returning();

            const [alloc] = await tx
              .insert(inventoryReservationAllocations)
              .values({
                organizationId: org.id,
                reservationId: reservation.id,
                lotId: lot.id,
                allocatedQty: formatQty4(take4),
              })
              .returning();
            allocations.push(alloc);

            const unitCost4 = parseQty4(lot.unitCostInr);
            await recordLedgerEntryTx(tx, {
              organizationId: org.id,
              itemConfigId: cfg.id,
              lot: updatedLot,
              movementType: 'RESERVE',
              bucketAffected: 'RESERVED',
              qtyDelta: formatQty4(take4),
              unitCostInr: lot.unitCostInr,
              extendedCostInr: formatQty4(multiplyQtyByUnitCost4(take4, unitCost4)),
              sourceType: 'INVENTORY_RESERVATION',
              sourceId: reservation.id,
              sourceReference: reservation.reservationNumber,
              reservationId: reservation.id,
              reason: input.notes ?? null,
              actorUserId: actor.userId,
            });

            remaining4 -= take4;
          }

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_RESERVATION_CREATED',
              module: 'inventory',
              entityType: 'inventory_reservation',
              entityId: reservation.id,
              updatedValues: {
                reservationNumber: reservation.reservationNumber,
                reservedQty: reservation.reservedQty,
                lotCount: allocations.length,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return { reservation, allocations, idempotentHit: false };
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async releaseOrCancelReservation(
      actor: InventoryActorContext,
      reservationId: string,
      mode: 'RELEASE' | 'CANCEL',
      input: { releaseQty?: string; reason?: string; idempotencyKey?: string | null },
    ) {
      try {
        return await withTransaction(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);
          const [res] = await tx
            .select()
            .from(inventoryReservations)
            .where(
              and(
                eq(inventoryReservations.organizationId, org.id),
                eq(inventoryReservations.id, reservationId),
              ),
            )
            .for('update')
            .limit(1);
          if (!res) throw ApiError.notFound('Reservation not found');

          if (mode === 'RELEASE' && input.idempotencyKey) {
            const [existingLedger] = await tx
              .select({ id: inventoryStockLedger.id })
              .from(inventoryStockLedger)
              .where(
                and(
                  eq(inventoryStockLedger.organizationId, org.id),
                  eq(inventoryStockLedger.reservationId, res.id),
                  eq(inventoryStockLedger.requestIdempotencyKey, input.idempotencyKey),
                ),
              )
              .limit(1);
            if (existingLedger) {
              return { reservation: res, idempotentHit: true };
            }
          }

          if (res.status === 'CONSUMED' || res.status === 'RELEASED' || res.status === 'CANCELLED') {
            throw ApiError.conflict(`Reservation is already in terminal status ${res.status}`);
          }
          if (mode === 'CANCEL' && parseQty4(res.consumedQty) > 0n) {
            throw ApiError.conflict(
              'Partially consumed reservation cannot be CANCELLED; use RELEASE for remaining open quantity',
            );
          }

          await inventoryRepository.acquireItemLock(tx, org.id, res.itemConfigId);
          const cfg = await inventoryRepository.lockItemConfig(tx, org.id, res.itemConfigId);

          const allocs = await tx
            .select()
            .from(inventoryReservationAllocations)
            .where(eq(inventoryReservationAllocations.reservationId, res.id))
            .orderBy(asc(inventoryReservationAllocations.id))
            .for('update');

          const lockedLots = await inventoryRepository.lockLotsByIds(
            tx,
            org.id,
            allocs.map((a) => a.lotId),
          );
          const todayIso = getAsiaKolkataTodayIso();
          const lotMap = new Map<string, typeof inventoryLots.$inferSelect>();
          for (const l of lockedLots) {
            const checked = await syncLotExpiryHoldIfPastDueTx(tx, l, todayIso, actor.userId);
            lotMap.set(checked.id, checked);
          }

          const totalRemaining4 =
            parseQty4(res.reservedQty) - parseQty4(res.consumedQty) - parseQty4(res.releasedQty);
          const reqRelease4 =
            mode === 'CANCEL' || !input.releaseQty
              ? totalRemaining4
              : parseQty4(input.releaseQty, 'releaseQty');
          if (reqRelease4 <= 0n || reqRelease4 > totalRemaining4) {
            throw ApiError.conflict(
              `Release qty (${formatQty4(reqRelease4)}) exceeds open reservation balance (${formatQty4(totalRemaining4)})`,
            );
          }
          if (cfg) {
            assertFractionPolicy4(reqRelease4, cfg.allowFractionalQty, 'Reservation release quantity');
          }

          let remToRelease4 = reqRelease4;
          for (const alloc of allocs) {
            if (remToRelease4 <= 0n) break;
            const allocOpen4 =
              parseQty4(alloc.allocatedQty) -
              parseQty4(alloc.consumedQty) -
              parseQty4(alloc.releasedQty);
            if (allocOpen4 <= 0n) continue;

            const take4 = allocOpen4 >= remToRelease4 ? remToRelease4 : allocOpen4;
            const lot = lotMap.get(alloc.lotId)!;

            const routeToQuarantine =
              lot.hasExpiryHold ||
              lot.hasQcHold ||
              (lot.expiryDate !== null && lot.expiryDate < todayIso);

            const newRes4 = parseQty4(lot.reservedQty) - take4;
            const newAvail4 = routeToQuarantine
              ? parseQty4(lot.availableQty)
              : parseQty4(lot.availableQty) + take4;
            const newQuar4 = routeToQuarantine
              ? parseQty4(lot.quarantinedQty) + take4
              : parseQty4(lot.quarantinedQty);
            const hasExpiryHold = lot.hasExpiryHold || Boolean(lot.expiryDate && lot.expiryDate < todayIso);

            const nextStatus = deriveLotQualityStatus({
              availableQty4: newAvail4,
              reservedQty4: newRes4,
              consumedQty4: parseQty4(lot.consumedQty),
              quarantinedQty4: newQuar4,
              rejectedQty4: parseQty4(lot.rejectedQty),
              supplierReturnedQty4: parseQty4(lot.supplierReturnedQty),
              hasQcHold: lot.hasQcHold,
              hasExpiryHold,
            });

            const [updatedLot] = await tx
              .update(inventoryLots)
              .set({
                availableQty: formatQty4(newAvail4),
                reservedQty: formatQty4(newRes4),
                quarantinedQty: formatQty4(newQuar4),
                hasExpiryHold,
                qualityStatus: nextStatus,
                updatedBy: actor.userId,
                updatedAt: new Date(),
              })
              .where(eq(inventoryLots.id, lot.id))
              .returning();

            await tx
              .update(inventoryReservationAllocations)
              .set({
                releasedQty: formatQty4(parseQty4(alloc.releasedQty) + take4),
                updatedAt: new Date(),
              })
              .where(eq(inventoryReservationAllocations.id, alloc.id));

            const unitCost4 = parseQty4(lot.unitCostInr);
            await recordLedgerEntryTx(tx, {
              organizationId: org.id,
              itemConfigId: res.itemConfigId,
              lot: updatedLot,
              movementType: routeToQuarantine
                ? 'RESERVATION_RELEASE_QUARANTINED'
                : 'RESERVATION_RELEASE',
              bucketAffected: routeToQuarantine ? 'QUARANTINED' : 'AVAILABLE',
              qtyDelta: formatQty4(take4),
              unitCostInr: lot.unitCostInr,
              extendedCostInr: formatQty4(multiplyQtyByUnitCost4(take4, unitCost4)),
              sourceType: 'INVENTORY_RESERVATION',
              sourceId: res.id,
              sourceReference: res.reservationNumber,
              reservationId: res.id,
              requestIdempotencyKey: mode === 'RELEASE' ? (input.idempotencyKey ?? null) : null,
              reason:
                input.reason ??
                (routeToQuarantine
                  ? 'Reservation released on expired/held lot into QUARANTINED'
                  : 'Reservation released to AVAILABLE'),
              actorUserId: actor.userId,
            });

            remToRelease4 -= take4;
          }

          const newReleasedTotal4 = parseQty4(res.releasedQty) + reqRelease4;
          const openAfter4 = parseQty4(res.reservedQty) - parseQty4(res.consumedQty) - newReleasedTotal4;
          const nextResStatus =
            mode === 'CANCEL'
              ? 'CANCELLED'
              : openAfter4 === 0n
                ? 'RELEASED'
                : parseQty4(res.consumedQty) > 0n
                  ? 'PARTIALLY_CONSUMED'
                  : 'ACTIVE';

          const [updatedRes] = await tx
            .update(inventoryReservations)
            .set({
              releasedQty: formatQty4(newReleasedTotal4),
              status: nextResStatus,
              cancelReason: mode === 'CANCEL' ? (input.reason ?? 'Cancelled') : res.cancelReason,
              updatedBy: actor.userId,
              updatedAt: new Date(),
            })
            .where(eq(inventoryReservations.id, res.id))
            .returning();

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: mode === 'CANCEL' ? 'INVENTORY_RESERVATION_CANCELLED' : 'INVENTORY_RESERVATION_RELEASED',
              module: 'inventory',
              entityType: 'inventory_reservation',
              entityId: res.id,
              updatedValues: {
                status: nextResStatus,
                releasedQty: updatedRes.releasedQty,
                reason: input.reason ?? null,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return { reservation: updatedRes, idempotentHit: false };
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async createIssue(
      actor: InventoryActorContext,
      input: {
        itemConfigId: string;
        issueType: IssueType;
        reservationId?: string | null;
        workOrderId?: string | null;
        lotId?: string | null;
        requestedUom?: string;
        requestedQty: string;
        allowPartialFulfillment?: boolean;
        allowedStockStages?: ReadonlyArray<
          'RAW_MATERIAL' | 'BOUGHT_OUT' | 'WIP_COMPONENT' | 'FINISHED_GOOD' | 'TOOLING_SPARE'
        >;
        reason: string;
        issuedAt?: string;
        idempotencyKey?: string | null;
      },
      existingTx?: DatabaseTransaction,
    ) {
      const runTx = existingTx
        ? <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => fn(existingTx)
        : withTransaction;
      try {
        return await runTx(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);
          const canVal = hasValuationAccess(actor);

          if (input.idempotencyKey) {
            const [existing] = await tx
              .select()
              .from(inventoryIssues)
              .where(
                and(
                  eq(inventoryIssues.organizationId, org.id),
                  eq(inventoryIssues.idempotencyKey, input.idempotencyKey),
                ),
              )
              .limit(1);
            if (existing) {
              const allocRows = await tx
                .select()
                .from(inventoryIssueAllocations)
                .where(eq(inventoryIssueAllocations.issueId, existing.id))
                .orderBy(asc(inventoryIssueAllocations.fifoSequence));
              return {
                issue: {
                  ...existing,
                  totalCostInr: canVal ? existing.totalCostInr : null,
                },
                allocations: allocRows.map((a) => ({
                  ...a,
                  unitCostInr: canVal ? a.unitCostInr : null,
                  extendedCostInr: canVal ? a.extendedCostInr : null,
                })),
                idempotentHit: true,
              };
            }
          }

          await inventoryRepository.acquireItemLock(tx, org.id, input.itemConfigId);
          const cfg = await inventoryRepository.lockItemConfig(tx, org.id, input.itemConfigId);
          if (!cfg) throw ApiError.notFound('Inventory item configuration not found');
          if (!cfg.isActive || !cfg.isInventoryManaged) {
            throw ApiError.conflict(`Item ${cfg.itemKey} is inactive or non-managed`);
          }

          if (input.issueType === 'WORK_ORDER_ISSUE' && !input.workOrderId && !input.reservationId) {
            throw ApiError.badRequest('WORK_ORDER_ISSUE requires workOrderId');
          }
          if (input.issueType === 'RESERVATION_CONSUMPTION' && !input.reservationId) {
            throw ApiError.badRequest('RESERVATION_CONSUMPTION requires reservationId');
          }

          const { factor6 } = await resolveConversionFactor6Tx(
            tx,
            org.id,
            cfg.id,
            cfg.baseUom,
            input.requestedUom,
          );
          const reqBase4 = convertEnteredQtyToBase4(
            parseQty4(input.requestedQty, 'requestedQty'),
            factor6,
          );
          assertFractionPolicy4(reqBase4, cfg.allowFractionalQty, 'Requested issue quantity');

          const issuedAtDate = input.issuedAt ? new Date(input.issuedAt) : new Date();
          // Always enforce expiry holds using current Asia/Kolkata business date so backdated issuedAt cannot bypass expiry
          const todayIso = getAsiaKolkataTodayIso();
          const allowPartial = input.allowPartialFulfillment ?? false;

          let resolvedWorkOrderId = input.workOrderId ?? null;
          let allocationPlan: Array<{
            lot: typeof inventoryLots.$inferSelect;
            take4: bigint;
            resAllocId: string | null;
            fromReserved: boolean;
          }> = [];

          if (input.reservationId) {
            const [res] = await tx
              .select()
              .from(inventoryReservations)
              .where(
                and(
                  eq(inventoryReservations.organizationId, org.id),
                  eq(inventoryReservations.id, input.reservationId),
                ),
              )
              .for('update')
              .limit(1);
            if (!res) throw ApiError.notFound('Reservation not found');
            if (res.itemConfigId !== cfg.id) {
              throw ApiError.badRequest('Reservation belongs to a different item configuration');
            }
            if (res.status === 'RELEASED' || res.status === 'CANCELLED' || res.status === 'CONSUMED') {
              throw ApiError.conflict(`Reservation is in ${res.status} status and cannot be consumed`);
            }
            if (!resolvedWorkOrderId) resolvedWorkOrderId = res.workOrderId;

            const resAllocs = await tx
              .select()
              .from(inventoryReservationAllocations)
              .where(eq(inventoryReservationAllocations.reservationId, res.id))
              .orderBy(asc(inventoryReservationAllocations.id))
              .for('update');

            const lockedLots = await inventoryRepository.lockLotsByIds(
              tx,
              org.id,
              resAllocs.map((a) => a.lotId),
            );
            const lotMap = new Map<string, typeof inventoryLots.$inferSelect>();
            for (const rl of lockedLots) {
              lotMap.set(rl.id, await syncLotExpiryHoldIfPastDueTx(tx, rl, todayIso, actor.userId));
            }

            // Order reservation allocations strictly by lot FIFO
            const pairs = resAllocs
              .map((a) => ({ alloc: a, lot: lotMap.get(a.lotId)! }))
              .sort((x, y) => compareFifoLots(x.lot, y.lot));

            let eligibleReserved4 = 0n;
            const eligiblePairs: typeof pairs = [];
            for (const p of pairs) {
              const openAlloc4 =
                parseQty4(p.alloc.allocatedQty) -
                parseQty4(p.alloc.consumedQty) -
                parseQty4(p.alloc.releasedQty);
              if (openAlloc4 <= 0n) continue;
              if (p.lot.hasQcHold || p.lot.hasExpiryHold) continue;
              if (
                input.allowedStockStages &&
                !input.allowedStockStages.includes(p.lot.stockStage)
              ) {
                continue;
              }
              eligibleReserved4 += openAlloc4;
              eligiblePairs.push(p);
            }

            if (eligibleReserved4 === 0n) {
              throw ApiError.conflict(
                'No unheld/unexpired reserved stock available to issue on this reservation',
              );
            }
            if (!allowPartial && eligibleReserved4 < reqBase4) {
              throw ApiError.conflict(
                `Insufficient eligible reserved stock (${formatQty4(eligibleReserved4)} vs requested ${formatQty4(reqBase4)})`,
              );
            }

            let rem4 = reqBase4;
            for (const p of eligiblePairs) {
              if (rem4 <= 0n) break;
              const openAlloc4 =
                parseQty4(p.alloc.allocatedQty) -
                parseQty4(p.alloc.consumedQty) -
                parseQty4(p.alloc.releasedQty);
              const take4 = openAlloc4 >= rem4 ? rem4 : openAlloc4;
              allocationPlan.push({
                lot: p.lot,
                take4,
                resAllocId: p.alloc.id,
                fromReserved: true,
              });
              rem4 -= take4;
            }
          } else {
            // Strict FIFO across AVAILABLE unheld & unexpired lots
            const lockedRawLots = await inventoryRepository.lockCandidateAvailableLots(
              tx,
              org.id,
              cfg.id,
            );
            const candidateLots = input.lotId
              ? lockedRawLots.filter((rl) => rl.id === input.lotId)
              : lockedRawLots;
            if (input.lotId && candidateLots.length === 0) {
              throw ApiError.conflict(`Specified inventory lot ${input.lotId} is not available for ${cfg.itemKey}`);
            }
            if (input.lotId && input.allowedStockStages) {
              const targetLot = candidateLots[0]!;
              if (!input.allowedStockStages.includes(targetLot.stockStage)) {
                throw ApiError.conflict(
                  `Inventory lot ${targetLot.lotNumber} has stock stage ${targetLot.stockStage} and is not eligible (required: ${input.allowedStockStages.join(', ')})`,
                );
              }
            }
            const eligibleLots: Array<typeof inventoryLots.$inferSelect> = [];
            for (const rl of candidateLots) {
              const checked = await syncLotExpiryHoldIfPastDueTx(tx, rl, todayIso, actor.userId);
              if (
                parseQty4(checked.availableQty) > 0n &&
                !checked.hasQcHold &&
                !checked.hasExpiryHold &&
                (!input.allowedStockStages ||
                  input.allowedStockStages.includes(checked.stockStage)) &&
                (checked.qualityStatus === 'ACCEPTED' || checked.qualityStatus === 'PARTIALLY_ACCEPTED')
              ) {
                eligibleLots.push(checked);
              }
            }
            eligibleLots.sort(compareFifoLots);

            const totalEligible4 = eligibleLots.reduce((s, l) => s + parseQty4(l.availableQty), 0n);
            if (totalEligible4 === 0n) {
              throw ApiError.conflict(`No eligible FIFO stock available for ${cfg.itemKey}`);
            }
            if (!allowPartial && totalEligible4 < reqBase4) {
              throw ApiError.conflict(
                `Insufficient available FIFO stock for ${cfg.itemKey}: available ${formatQty4(totalEligible4)} ${cfg.baseUom}, requested ${formatQty4(reqBase4)} ${cfg.baseUom}`,
              );
            }

            let rem4 = reqBase4;
            for (const lot of eligibleLots) {
              if (rem4 <= 0n) break;
              const avail4 = parseQty4(lot.availableQty);
              const take4 = avail4 >= rem4 ? rem4 : avail4;
              if (take4 <= 0n) continue;
              allocationPlan.push({
                lot,
                take4,
                resAllocId: null,
                fromReserved: false,
              });
              rem4 -= take4;
            }
          }

          if (resolvedWorkOrderId) {
            const [wo] = await tx
              .select({ id: productionWorkOrders.id, status: productionWorkOrders.status })
              .from(productionWorkOrders)
              .where(
                and(
                  eq(productionWorkOrders.organizationId, org.id),
                  eq(productionWorkOrders.id, resolvedWorkOrderId),
                ),
              )
              .limit(1);
            if (!wo) throw ApiError.notFound('Work order not found');
            if (!['RELEASED', 'IN_PROGRESS', 'ON_HOLD'].includes(wo.status)) {
              throw ApiError.conflict(
                `Cannot issue material to work order in ${wo.status} status; work order must be RELEASED, IN_PROGRESS, or ON_HOLD`,
              );
            }
          }

          const issuedTotal4 = allocationPlan.reduce((s, a) => s + a.take4, 0n);
          const shortfall4 = reqBase4 - issuedTotal4;
          let totalCost4 = 0n;
          const allocCosts4: bigint[] = [];
          for (const plan of allocationPlan) {
            const c4 = multiplyQtyByUnitCost4(plan.take4, parseQty4(plan.lot.unitCostInr));
            allocCosts4.push(c4);
            totalCost4 += c4;
          }

          const issueNumber = await allocateInventoryDocNumber('INVENTORY_ISSUE', tx);
          const [issue] = await tx
            .insert(inventoryIssues)
            .values({
              organizationId: org.id,
              issueNumber,
              itemConfigId: cfg.id,
              issueType: input.issueType,
              reservationId: input.reservationId ?? null,
              workOrderId: resolvedWorkOrderId,
              status: 'POSTED',
              uom: cfg.baseUom,
              allowPartialFulfillment: allowPartial,
              requestedQty: formatQty4(reqBase4),
              issuedQty: formatQty4(issuedTotal4),
              shortfallQty: formatQty4(shortfall4),
              totalCostInr: formatQty4(totalCost4),
              reason: input.reason,
              issuedAt: issuedAtDate,
              idempotencyKey: input.idempotencyKey ?? null,
              issuedByUserId: actor.userId,
            })
            .returning();

          const ledgerMovement: LedgerMovementType =
            input.issueType === 'RESERVATION_CONSUMPTION'
              ? 'RESERVATION_CONSUMPTION'
              : input.issueType === 'WORK_ORDER_ISSUE'
                ? 'WORK_ORDER_ISSUE'
                : 'FIFO_ISSUE';

          const createdAllocs = [];
          for (let i = 0; i < allocationPlan.length; i += 1) {
            const plan = allocationPlan[i]!;
            const extCost4 = allocCosts4[i]!;

            const newAvail4 = plan.fromReserved
              ? parseQty4(plan.lot.availableQty)
              : parseQty4(plan.lot.availableQty) - plan.take4;
            const newRes4 = plan.fromReserved
              ? parseQty4(plan.lot.reservedQty) - plan.take4
              : parseQty4(plan.lot.reservedQty);
            const newCons4 = parseQty4(plan.lot.consumedQty) + plan.take4;
            const nextStatus = deriveLotQualityStatus({
              availableQty4: newAvail4,
              reservedQty4: newRes4,
              consumedQty4: newCons4,
              quarantinedQty4: parseQty4(plan.lot.quarantinedQty),
              rejectedQty4: parseQty4(plan.lot.rejectedQty),
              supplierReturnedQty4: parseQty4(plan.lot.supplierReturnedQty),
              hasQcHold: plan.lot.hasQcHold,
              hasExpiryHold: plan.lot.hasExpiryHold,
            });

            const [updatedLot] = await tx
              .update(inventoryLots)
              .set({
                availableQty: formatQty4(newAvail4),
                reservedQty: formatQty4(newRes4),
                consumedQty: formatQty4(newCons4),
                qualityStatus: nextStatus,
                updatedBy: actor.userId,
                updatedAt: new Date(),
              })
              .where(eq(inventoryLots.id, plan.lot.id))
              .returning();

            if (plan.resAllocId) {
              await tx
                .update(inventoryReservationAllocations)
                .set({
                  consumedQty: sql`${inventoryReservationAllocations.consumedQty} + ${formatQty4(plan.take4)}::numeric`,
                  updatedAt: new Date(),
                })
                .where(eq(inventoryReservationAllocations.id, plan.resAllocId));
            }

            const [issAlloc] = await tx
              .insert(inventoryIssueAllocations)
              .values({
                organizationId: org.id,
                issueId: issue.id,
                lotId: plan.lot.id,
                reservationAllocationId: plan.resAllocId,
                fifoSequence: i + 1,
                issuedQty: formatQty4(plan.take4),
                unitCostInr: plan.lot.unitCostInr,
                extendedCostInr: formatQty4(extCost4),
              })
              .returning();
            createdAllocs.push(issAlloc);

            await recordLedgerEntryTx(tx, {
              organizationId: org.id,
              itemConfigId: cfg.id,
              lot: updatedLot,
              movementType: ledgerMovement,
              bucketAffected: plan.fromReserved ? 'RESERVED' : 'AVAILABLE',
              qtyDelta: formatQty4(-plan.take4),
              unitCostInr: plan.lot.unitCostInr,
              extendedCostInr: formatQty4(extCost4),
              sourceType: 'INVENTORY_ISSUE',
              sourceId: issue.id,
              sourceReference: issue.issueNumber,
              issueId: issue.id,
              reservationId: input.reservationId ?? null,
              reason: input.reason,
              actorUserId: actor.userId,
              occurredAt: issuedAtDate,
            });
          }

          if (input.reservationId) {
            const [res] = await tx
              .select()
              .from(inventoryReservations)
              .where(eq(inventoryReservations.id, input.reservationId))
              .limit(1);
            if (res) {
              const newConsTotal4 = parseQty4(res.consumedQty) + issuedTotal4;
              const open4 =
                parseQty4(res.reservedQty) - newConsTotal4 - parseQty4(res.releasedQty);
              await tx
                .update(inventoryReservations)
                .set({
                  consumedQty: formatQty4(newConsTotal4),
                  status: open4 === 0n ? 'CONSUMED' : 'PARTIALLY_CONSUMED',
                  updatedBy: actor.userId,
                  updatedAt: new Date(),
                })
                .where(eq(inventoryReservations.id, res.id));
            }
          }

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_ISSUE_POSTED',
              module: 'inventory',
              entityType: 'inventory_issue',
              entityId: issue.id,
              updatedValues: {
                issueNumber: issue.issueNumber,
                issuedQty: issue.issuedQty,
                lotCount: createdAllocs.length,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return {
            issue: {
              ...issue,
              totalCostInr: canVal ? issue.totalCostInr : null,
            },
            allocations: createdAllocs.map((a) => ({
              ...a,
              unitCostInr: canVal ? a.unitCostInr : null,
              extendedCostInr: canVal ? a.extendedCostInr : null,
            })),
            idempotentHit: false,
          };
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async reverseIssue(
      actor: InventoryActorContext,
      issueId: string,
      input: {
        reason: string;
        idempotencyKey?: string | null;
        allocations?: Array<{ issueAllocationId: string; reverseQty: string }>;
        reverseQty?: string;
      },
      existingTx?: DatabaseTransaction,
    ) {
      const runTx = existingTx
        ? <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => fn(existingTx)
        : withTransaction;
      try {
        return await runTx(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);

          if (input.idempotencyKey) {
            const [existing] = await tx
              .select()
              .from(inventoryIssueReversals)
              .where(
                and(
                  eq(inventoryIssueReversals.organizationId, org.id),
                  eq(inventoryIssueReversals.idempotencyKey, input.idempotencyKey),
                ),
              )
              .limit(1);
            if (existing) {
              if (existing.issueId !== issueId) {
                throw ApiError.conflict('Idempotency key already used for a different issue');
              }
              return { reversal: existing, idempotentHit: true };
            }
          }

          const [issue] = await tx
            .select()
            .from(inventoryIssues)
            .where(and(eq(inventoryIssues.organizationId, org.id), eq(inventoryIssues.id, issueId)))
            .for('update')
            .limit(1);
          if (!issue) throw ApiError.notFound('Inventory issue not found');

          await inventoryRepository.acquireItemLock(tx, org.id, issue.itemConfigId);
          const cfg = await inventoryRepository.lockItemConfig(tx, org.id, issue.itemConfigId);

          const allocs = await tx
            .select()
            .from(inventoryIssueAllocations)
            .where(eq(inventoryIssueAllocations.issueId, issue.id))
            .orderBy(asc(inventoryIssueAllocations.fifoSequence))
            .for('update');
          const allocMap = new Map(allocs.map((a) => [a.id, a]));

          const lockedLots = await inventoryRepository.lockLotsByIds(
            tx,
            org.id,
            allocs.map((a) => a.lotId),
          );
          const todayIso = getAsiaKolkataTodayIso();
          const lotMap = new Map<string, typeof inventoryLots.$inferSelect>();
          for (const rl of lockedLots) {
            lotMap.set(rl.id, await syncLotExpiryHoldIfPastDueTx(tx, rl, todayIso, actor.userId));
          }

          const targetLines: Array<{ alloc: typeof inventoryIssueAllocations.$inferSelect; qty4: bigint }> = [];
          if (input.allocations && input.allocations.length > 0) {
            for (const item of input.allocations) {
              const alloc = allocMap.get(item.issueAllocationId);
              if (!alloc) throw ApiError.badRequest('Issue allocation does not belong to issue');
              targetLines.push({ alloc, qty4: parseQty4(item.reverseQty, 'reverseQty') });
            }
          } else {
            const totalEligible4 =
              parseQty4(issue.issuedQty) - parseQty4(issue.reversedQty) - parseQty4(issue.returnedQty);
            const wanted4 = input.reverseQty ? parseQty4(input.reverseQty, 'reverseQty') : totalEligible4;
            if (wanted4 <= 0n || wanted4 > totalEligible4) {
              throw ApiError.conflict(
                `Issue reversal qty (${formatQty4(wanted4)}) exceeds eligible unreturned/unreversed qty (${formatQty4(totalEligible4)})`,
              );
            }
            // Reverse LIFO (most recent FIFO sequence first) or deterministic order across remaining allocations
            let rem4 = wanted4;
            for (const alloc of [...allocs].reverse()) {
              if (rem4 <= 0n) break;
              const elig4 =
                parseQty4(alloc.issuedQty) - parseQty4(alloc.reversedQty) - parseQty4(alloc.returnedQty);
              if (elig4 <= 0n) continue;
              const take4 = elig4 >= rem4 ? rem4 : elig4;
              targetLines.push({ alloc, qty4: take4 });
              rem4 -= take4;
            }
          }

          let totalRevQty4 = 0n;
          let totalRevCost4 = 0n;
          const prepared: Array<{
            alloc: typeof inventoryIssueAllocations.$inferSelect;
            lot: typeof inventoryLots.$inferSelect;
            qty4: bigint;
            cost4: bigint;
            restoredBucket: 'AVAILABLE' | 'QUARANTINED';
          }> = [];

          for (const t of targetLines) {
            const elig4 =
              parseQty4(t.alloc.issuedQty) -
              parseQty4(t.alloc.reversedQty) -
              parseQty4(t.alloc.returnedQty);
            if (t.qty4 <= 0n || t.qty4 > elig4) {
              throw ApiError.conflict(
                `Issue reversal (${formatQty4(t.qty4)}) exceeds eligible remaining qty (${formatQty4(elig4)}) on allocation`,
              );
            }
            if (cfg) {
              assertFractionPolicy4(t.qty4, cfg.allowFractionalQty, 'Issue reversal quantity');
            }
            const retCostRows = await tx
              .select({ extCost: inventoryReturnAllocations.extendedCostInr })
              .from(inventoryReturnAllocations)
              .where(eq(inventoryReturnAllocations.issueAllocationId, t.alloc.id));
            let returnedCost4 = 0n;
            for (const rc of retCostRows) {
              returnedCost4 += parseQty4(rc.extCost);
            }
            const maxReversibleCost4 =
              parseQty4(t.alloc.extendedCostInr) > returnedCost4
                ? parseQty4(t.alloc.extendedCostInr) - returnedCost4
                : 0n;
            const lot = lotMap.get(t.alloc.lotId)!;
            const cost4 = computeProportionalOrResidualCost4({
              actionQty4: t.qty4,
              remainingQtyBeforeAction4: elig4,
              totalExtendedCost4: maxReversibleCost4,
              alreadyReversedCost4: parseQty4(t.alloc.reversedCostInr),
              fallbackUnitCost4: parseQty4(t.alloc.unitCostInr),
            });
            const isExpiredOrHeld =
              lot.hasExpiryHold ||
              lot.hasQcHold ||
              (lot.expiryDate !== null && lot.expiryDate < todayIso);
            const restoredBucket: 'AVAILABLE' | 'QUARANTINED' = isExpiredOrHeld
              ? 'QUARANTINED'
              : 'AVAILABLE';

            totalRevQty4 += t.qty4;
            totalRevCost4 += cost4;
            prepared.push({ alloc: t.alloc, lot, qty4: t.qty4, cost4, restoredBucket });
          }

          const revNumber = await allocateInventoryDocNumber('INVENTORY_ISSUE_REVERSAL', tx);
          const [reversal] = await tx
            .insert(inventoryIssueReversals)
            .values({
              organizationId: org.id,
              reversalNumber: revNumber,
              issueId: issue.id,
              uom: issue.uom,
              totalReversedQty: formatQty4(totalRevQty4),
              totalReversedCostInr: formatQty4(totalRevCost4),
              reason: input.reason,
              idempotencyKey: input.idempotencyKey ?? null,
              reversedByUserId: actor.userId,
            })
            .returning();

          for (const p of prepared) {
            const hasExpiryHold =
              p.lot.hasExpiryHold || Boolean(p.lot.expiryDate && p.lot.expiryDate < todayIso);
            const newAvail4 =
              parseQty4(p.lot.availableQty) + (p.restoredBucket === 'AVAILABLE' ? p.qty4 : 0n);
            const newQuar4 =
              parseQty4(p.lot.quarantinedQty) + (p.restoredBucket === 'QUARANTINED' ? p.qty4 : 0n);
            const newCons4 = parseQty4(p.lot.consumedQty) - p.qty4;
            const nextStatus = deriveLotQualityStatus({
              availableQty4: newAvail4,
              reservedQty4: parseQty4(p.lot.reservedQty),
              consumedQty4: newCons4,
              quarantinedQty4: newQuar4,
              rejectedQty4: parseQty4(p.lot.rejectedQty),
              supplierReturnedQty4: parseQty4(p.lot.supplierReturnedQty),
              hasQcHold: p.lot.hasQcHold,
              hasExpiryHold,
            });

            const [updatedLot] = await tx
              .update(inventoryLots)
              .set({
                availableQty: formatQty4(newAvail4),
                quarantinedQty: formatQty4(newQuar4),
                consumedQty: formatQty4(newCons4),
                hasExpiryHold,
                qualityStatus: nextStatus,
                updatedBy: actor.userId,
                updatedAt: new Date(),
              })
              .where(eq(inventoryLots.id, p.lot.id))
              .returning();

            await tx
              .update(inventoryIssueAllocations)
              .set({
                reversedQty: formatQty4(parseQty4(p.alloc.reversedQty) + p.qty4),
                reversedCostInr: formatQty4(parseQty4(p.alloc.reversedCostInr) + p.cost4),
                updatedAt: new Date(),
              })
              .where(eq(inventoryIssueAllocations.id, p.alloc.id));

            await tx.insert(inventoryIssueReversalAllocations).values({
              organizationId: org.id,
              issueReversalId: reversal.id,
              issueAllocationId: p.alloc.id,
              lotId: p.lot.id,
              restoredBucket: p.restoredBucket,
              reversedQty: formatQty4(p.qty4),
              unitCostInr: p.alloc.unitCostInr,
              extendedCostInr: formatQty4(p.cost4),
            });

            await recordLedgerEntryTx(tx, {
              organizationId: org.id,
              itemConfigId: issue.itemConfigId,
              lot: updatedLot,
              movementType: 'ISSUE_REVERSAL',
              bucketAffected: p.restoredBucket,
              qtyDelta: formatQty4(p.qty4),
              unitCostInr: p.alloc.unitCostInr,
              extendedCostInr: formatQty4(p.cost4),
              sourceType: 'INVENTORY_ISSUE_REVERSAL',
              sourceId: reversal.id,
              sourceReference: reversal.reversalNumber,
              issueId: issue.id,
              issueReversalId: reversal.id,
              reason: input.reason,
              actorUserId: actor.userId,
            });
          }

          const newIssRev4 = parseQty4(issue.reversedQty) + totalRevQty4;
          const allClosed = newIssRev4 + parseQty4(issue.returnedQty) === parseQty4(issue.issuedQty);
          await tx
            .update(inventoryIssues)
            .set({
              reversedQty: formatQty4(newIssRev4),
              reversedCostInr: formatQty4(parseQty4(issue.reversedCostInr) + totalRevCost4),
              status: allClosed && parseQty4(issue.returnedQty) === 0n ? 'REVERSED' : 'PARTIALLY_REVERSED',
              updatedAt: new Date(),
            })
            .where(eq(inventoryIssues.id, issue.id));

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_ISSUE_REVERSED',
              module: 'inventory',
              entityType: 'inventory_issue_reversal',
              entityId: reversal.id,
              updatedValues: {
                reversalNumber: revNumber,
                issueNumber: issue.issueNumber,
                totalReversedQty: formatQty4(totalRevQty4),
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return { reversal, idempotentHit: false };
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async createReturn(
      actor: InventoryActorContext,
      input: {
        issueId: string;
        requiresQc?: boolean;
        reason: string;
        idempotencyKey?: string | null;
        allocations?: Array<{ issueAllocationId: string; returnQty: string }>;
        returnQty?: string;
      },
    ) {
      try {
        return await withTransaction(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);

          if (input.idempotencyKey) {
            const [existing] = await tx
              .select()
              .from(inventoryReturns)
              .where(
                and(
                  eq(inventoryReturns.organizationId, org.id),
                  eq(inventoryReturns.idempotencyKey, input.idempotencyKey),
                ),
              )
              .limit(1);
            if (existing) return { returnDoc: existing, idempotentHit: true };
          }

          const [issue] = await tx
            .select()
            .from(inventoryIssues)
            .where(
              and(eq(inventoryIssues.organizationId, org.id), eq(inventoryIssues.id, input.issueId)),
            )
            .for('update')
            .limit(1);
          if (!issue) throw ApiError.notFound('Inventory issue not found');

          await inventoryRepository.acquireItemLock(tx, org.id, issue.itemConfigId);
          const cfg = await inventoryRepository.lockItemConfig(tx, org.id, issue.itemConfigId);

          const allocs = await tx
            .select()
            .from(inventoryIssueAllocations)
            .where(eq(inventoryIssueAllocations.issueId, issue.id))
            .orderBy(asc(inventoryIssueAllocations.fifoSequence))
            .for('update');
          const allocMap = new Map(allocs.map((a) => [a.id, a]));

          const lockedLots = await inventoryRepository.lockLotsByIds(
            tx,
            org.id,
            allocs.map((a) => a.lotId),
          );
          const todayIso = getAsiaKolkataTodayIso();
          const lotMap = new Map<string, typeof inventoryLots.$inferSelect>();
          for (const rl of lockedLots) {
            lotMap.set(rl.id, await syncLotExpiryHoldIfPastDueTx(tx, rl, todayIso, actor.userId));
          }

          const targetLines: Array<{ alloc: typeof inventoryIssueAllocations.$inferSelect; qty4: bigint }> = [];
          if (input.allocations && input.allocations.length > 0) {
            for (const item of input.allocations) {
              const alloc = allocMap.get(item.issueAllocationId);
              if (!alloc) throw ApiError.badRequest('Issue allocation does not belong to issue');
              targetLines.push({ alloc, qty4: parseQty4(item.returnQty, 'returnQty') });
            }
          } else {
            const totalEligible4 =
              parseQty4(issue.issuedQty) - parseQty4(issue.reversedQty) - parseQty4(issue.returnedQty);
            const wanted4 = input.returnQty ? parseQty4(input.returnQty, 'returnQty') : totalEligible4;
            if (wanted4 <= 0n || wanted4 > totalEligible4) {
              throw ApiError.conflict(
                `Return qty (${formatQty4(wanted4)}) exceeds eligible consumed qty (${formatQty4(totalEligible4)})`,
              );
            }
            let rem4 = wanted4;
            for (const alloc of [...allocs].reverse()) {
              if (rem4 <= 0n) break;
              const elig4 =
                parseQty4(alloc.issuedQty) - parseQty4(alloc.reversedQty) - parseQty4(alloc.returnedQty);
              if (elig4 <= 0n) continue;
              const take4 = elig4 >= rem4 ? rem4 : elig4;
              targetLines.push({ alloc, qty4: take4 });
              rem4 -= take4;
            }
          }

          let totalRetQty4 = 0n;
          let totalRetCost4 = 0n;
          const prepared: Array<{
            alloc: typeof inventoryIssueAllocations.$inferSelect;
            lot: typeof inventoryLots.$inferSelect;
            qty4: bigint;
            cost4: bigint;
            restoredBucket: 'AVAILABLE' | 'QUARANTINED';
          }> = [];

          for (const t of targetLines) {
            const elig4 =
              parseQty4(t.alloc.issuedQty) -
              parseQty4(t.alloc.reversedQty) -
              parseQty4(t.alloc.returnedQty);
            if (t.qty4 <= 0n || t.qty4 > elig4) {
              throw ApiError.conflict(
                `Return qty (${formatQty4(t.qty4)}) exceeds eligible qty (${formatQty4(elig4)}) on allocation`,
              );
            }
            if (cfg) {
              assertFractionPolicy4(t.qty4, cfg.allowFractionalQty, 'Shop-floor return quantity');
            }
            const lot = lotMap.get(t.alloc.lotId)!;
            const cost4 = multiplyQtyByUnitCost4(t.qty4, parseQty4(t.alloc.unitCostInr));
            const routeQuarantine =
              Boolean(input.requiresQc) ||
              lot.hasQcHold ||
              lot.hasExpiryHold ||
              lot.qualityStatus === 'PENDING_QC' ||
              Boolean(lot.expiryDate && lot.expiryDate < todayIso);

            totalRetQty4 += t.qty4;
            totalRetCost4 += cost4;
            prepared.push({
              alloc: t.alloc,
              lot,
              qty4: t.qty4,
              cost4,
              restoredBucket: routeQuarantine ? 'QUARANTINED' : 'AVAILABLE',
            });
          }

          const returnNumber = await allocateInventoryDocNumber('INVENTORY_RETURN', tx);
          const [returnDoc] = await tx
            .insert(inventoryReturns)
            .values({
              organizationId: org.id,
              returnNumber,
              itemConfigId: issue.itemConfigId,
              issueId: issue.id,
              workOrderId: issue.workOrderId,
              status: 'POSTED',
              requiresQc: Boolean(input.requiresQc),
              uom: issue.uom,
              returnedQty: formatQty4(totalRetQty4),
              totalCostInr: formatQty4(totalRetCost4),
              reason: input.reason,
              idempotencyKey: input.idempotencyKey ?? null,
              returnedByUserId: actor.userId,
            })
            .returning();

          for (const p of prepared) {
            const hasExpiryHold =
              p.lot.hasExpiryHold || Boolean(p.lot.expiryDate && p.lot.expiryDate < todayIso);
            const hasQcHold = p.lot.hasQcHold || Boolean(input.requiresQc);
            const newAvail4 =
              parseQty4(p.lot.availableQty) + (p.restoredBucket === 'AVAILABLE' ? p.qty4 : 0n);
            const newQuar4 =
              parseQty4(p.lot.quarantinedQty) + (p.restoredBucket === 'QUARANTINED' ? p.qty4 : 0n);
            const newRet4 = parseQty4(p.lot.returnedQty) + p.qty4;

            // Note: returned_qty & consumed_qty keep conservation balanced:
            // LHS gains +p.qty4 (avail/quar) - p.qty4 (consumed) = net 0; wait!
            // WAIT — look closely at inv_lots_conservation_chk!!
            // LHS = avail + reserved + consumed + quarantined + rejected + supRet + rcptRev + retRev
            // RHS = received + returned + adjustedNet
            // If returned stock reduces consumedQty by p.qty4 AND increases avail/quar by p.qty4, LHS net delta = 0, while returned += p.qty4 on RHS?! NO!!
            // Let's check conservation! When stock is CONSUMED via issue, consumed_qty goes UP by +Q and available_qty goes DOWN by -Q (LHS invariant preserved!).
            // When returned from shop floor: returned_qty (RHS) increases by +Q, available/quarantined (LHS) increases by +Q, and consumed_qty stays cumulative OR consumed stays unchanged and LHS += Q = RHS += Q!!
            // Let's verify!! Read inv_lots_conservation_chk carefully:
            // (available + reserved + consumed + quarantined + rejected + supplier_returned + receipt_reversed + return_reversed) = (received + returned + adjusted_net)
            // YES!! In that equation:
            // - On ISSUE: available (-Q), consumed (+Q) -> LHS net 0, RHS net 0.
            // - On ISSUE REVERSAL: consumed (-Q), available/quarantined (+Q) -> LHS net 0, RHS net 0.
            // - On SHOP-FLOOR RETURN: available/quarantined (+Q) on LHS, AND returned_qty (+Q) on RHS!! (consumed_qty tracks gross historical issues minus issue reversals!).
            // - On RETURN REVERSAL: return_reversed_qty (+Q) & available/quarantined (-Q) on LHS -> LHS net 0, RHS net 0!!
            // OMG!! Verifying that algebraically BEFORE running PG just prevented a conservation violation bug!!
            const nextStatus = deriveLotQualityStatus({
              availableQty4: newAvail4,
              reservedQty4: parseQty4(p.lot.reservedQty),
              consumedQty4: parseQty4(p.lot.consumedQty),
              quarantinedQty4: newQuar4,
              rejectedQty4: parseQty4(p.lot.rejectedQty),
              supplierReturnedQty4: parseQty4(p.lot.supplierReturnedQty),
              hasQcHold,
              hasExpiryHold,
            });

            const [updatedLot] = await tx
              .update(inventoryLots)
              .set({
                availableQty: formatQty4(newAvail4),
                quarantinedQty: formatQty4(newQuar4),
                returnedQty: formatQty4(newRet4),
                hasQcHold,
                hasExpiryHold,
                qualityStatus: nextStatus,
                updatedBy: actor.userId,
                updatedAt: new Date(),
              })
              .where(eq(inventoryLots.id, p.lot.id))
              .returning();

            await tx
              .update(inventoryIssueAllocations)
              .set({
                returnedQty: formatQty4(parseQty4(p.alloc.returnedQty) + p.qty4),
                updatedAt: new Date(),
              })
              .where(eq(inventoryIssueAllocations.id, p.alloc.id));

            await tx.insert(inventoryReturnAllocations).values({
              organizationId: org.id,
              returnId: returnDoc.id,
              issueAllocationId: p.alloc.id,
              lotId: p.lot.id,
              restoredBucket: p.restoredBucket,
              returnedQty: formatQty4(p.qty4),
              unitCostInr: p.alloc.unitCostInr,
              extendedCostInr: formatQty4(p.cost4),
            });

            await recordLedgerEntryTx(tx, {
              organizationId: org.id,
              itemConfigId: issue.itemConfigId,
              lot: updatedLot,
              movementType: 'SHOP_FLOOR_RETURN',
              bucketAffected: p.restoredBucket,
              qtyDelta: formatQty4(p.qty4),
              unitCostInr: p.alloc.unitCostInr,
              extendedCostInr: formatQty4(p.cost4),
              sourceType: 'INVENTORY_RETURN',
              sourceId: returnDoc.id,
              sourceReference: returnDoc.returnNumber,
              issueId: issue.id,
              returnId: returnDoc.id,
              reason: input.reason,
              actorUserId: actor.userId,
            });
          }

          await tx
            .update(inventoryIssues)
            .set({
              returnedQty: formatQty4(parseQty4(issue.returnedQty) + totalRetQty4),
              updatedAt: new Date(),
            })
            .where(eq(inventoryIssues.id, issue.id));

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_SHOP_FLOOR_RETURN_POSTED',
              module: 'inventory',
              entityType: 'inventory_return',
              entityId: returnDoc.id,
              updatedValues: {
                returnNumber,
                issueNumber: issue.issueNumber,
                returnedQty: formatQty4(totalRetQty4),
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return { returnDoc, idempotentHit: false };
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async reverseReturn(
      actor: InventoryActorContext,
      returnId: string,
      input: {
        reason: string;
        idempotencyKey?: string | null;
        allocations?: Array<{ returnAllocationId: string; reverseQty: string }>;
        reverseQty?: string;
      },
    ) {
      try {
        return await withTransaction(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);

          if (input.idempotencyKey) {
            const [existing] = await tx
              .select()
              .from(inventoryReturnReversals)
              .where(
                and(
                  eq(inventoryReturnReversals.organizationId, org.id),
                  eq(inventoryReturnReversals.idempotencyKey, input.idempotencyKey),
                ),
              )
              .limit(1);
            if (existing) {
              if (existing.returnId !== returnId) {
                throw ApiError.conflict('Idempotency key already used for a different return');
              }
              return { reversal: existing, idempotentHit: true };
            }
          }

          const [ret] = await tx
            .select()
            .from(inventoryReturns)
            .where(and(eq(inventoryReturns.organizationId, org.id), eq(inventoryReturns.id, returnId)))
            .for('update')
            .limit(1);
          if (!ret) throw ApiError.notFound('Inventory return not found');

          await inventoryRepository.acquireItemLock(tx, org.id, ret.itemConfigId);
          const cfg = await inventoryRepository.lockItemConfig(tx, org.id, ret.itemConfigId);

          const rAllocs = await tx
            .select()
            .from(inventoryReturnAllocations)
            .where(eq(inventoryReturnAllocations.returnId, ret.id))
            .orderBy(asc(inventoryReturnAllocations.id))
            .for('update');
          const allocMap = new Map(rAllocs.map((a) => [a.id, a]));

          const lockedLots = await inventoryRepository.lockLotsByIds(
            tx,
            org.id,
            rAllocs.map((a) => a.lotId),
          );
          const todayIso = getAsiaKolkataTodayIso();
          const lotMap = new Map<string, typeof inventoryLots.$inferSelect>();
          for (const rl of lockedLots) {
            lotMap.set(rl.id, await syncLotExpiryHoldIfPastDueTx(tx, rl, todayIso, actor.userId));
          }

          const targets: Array<{ alloc: typeof inventoryReturnAllocations.$inferSelect; qty4: bigint }> = [];
          if (input.allocations && input.allocations.length > 0) {
            for (const item of input.allocations) {
              const alloc = allocMap.get(item.returnAllocationId);
              if (!alloc) throw ApiError.badRequest('Return allocation does not belong to return');
              targets.push({ alloc, qty4: parseQty4(item.reverseQty, 'reverseQty') });
            }
          } else {
            const eligTotal4 = parseQty4(ret.returnedQty) - parseQty4(ret.reversedQty);
            const wanted4 = input.reverseQty ? parseQty4(input.reverseQty, 'reverseQty') : eligTotal4;
            if (wanted4 <= 0n || wanted4 > eligTotal4) {
              throw ApiError.conflict(
                `Return reversal (${formatQty4(wanted4)}) exceeds reversible return qty (${formatQty4(eligTotal4)})`,
              );
            }
            let rem4 = wanted4;
            for (const alloc of rAllocs) {
              if (rem4 <= 0n) break;
              const elig4 = parseQty4(alloc.returnedQty) - parseQty4(alloc.reversedQty);
              if (elig4 <= 0n) continue;
              const take4 = elig4 >= rem4 ? rem4 : elig4;
              targets.push({ alloc, qty4: take4 });
              rem4 -= take4;
            }
          }

          let totalRev4 = 0n;
          let totalCost4 = 0n;
          const prepared: Array<{
            alloc: typeof inventoryReturnAllocations.$inferSelect;
            lot: typeof inventoryLots.$inferSelect;
            qty4: bigint;
            cost4: bigint;
            sourceBucket: 'AVAILABLE' | 'QUARANTINED';
          }> = [];

          for (const t of targets) {
            const elig4 = parseQty4(t.alloc.returnedQty) - parseQty4(t.alloc.reversedQty);
            if (t.qty4 <= 0n || t.qty4 > elig4) {
              throw ApiError.conflict(
                `Return reversal (${formatQty4(t.qty4)}) exceeds allocation reversible qty (${formatQty4(elig4)})`,
              );
            }
            if (cfg) {
              assertFractionPolicy4(t.qty4, cfg.allowFractionalQty, 'Return reversal quantity');
            }
            const lot = lotMap.get(t.alloc.lotId)!;
            const avail4 = parseQty4(lot.availableQty);
            const quar4 = parseQty4(lot.quarantinedQty);
            // If expired or held, must come from QUARANTINED; otherwise prefer restoredBucket then fallback
            let sourceBucket: 'AVAILABLE' | 'QUARANTINED';
            if (lot.hasQcHold || lot.hasExpiryHold) {
              if (quar4 < t.qty4) {
                throw ApiError.conflict(
                  `Insufficient QUARANTINED qty (${formatQty4(quar4)}) on held/expired lot ${lot.lotNumber} to reverse return`,
                );
              }
              sourceBucket = 'QUARANTINED';
            } else if (t.alloc.restoredBucket === 'AVAILABLE' && avail4 >= t.qty4) {
              sourceBucket = 'AVAILABLE';
            } else if (quar4 >= t.qty4) {
              sourceBucket = 'QUARANTINED';
            } else if (avail4 >= t.qty4) {
              sourceBucket = 'AVAILABLE';
            } else {
              throw ApiError.conflict(
                `Insufficient unreserved stock on lot ${lot.lotNumber} to reverse return`,
              );
            }

            const cost4 = multiplyQtyByUnitCost4(t.qty4, parseQty4(t.alloc.unitCostInr));
            totalRev4 += t.qty4;
            totalCost4 += cost4;
            prepared.push({ alloc: t.alloc, lot, qty4: t.qty4, cost4, sourceBucket });
          }

          const revNumber = await allocateInventoryDocNumber('INVENTORY_RETURN_REVERSAL', tx);
          const [reversal] = await tx
            .insert(inventoryReturnReversals)
            .values({
              organizationId: org.id,
              reversalNumber: revNumber,
              returnId: ret.id,
              uom: ret.uom,
              totalReversedQty: formatQty4(totalRev4),
              totalReversedCostInr: formatQty4(totalCost4),
              reason: input.reason,
              idempotencyKey: input.idempotencyKey ?? null,
              reversedByUserId: actor.userId,
            })
            .returning();

          for (const p of prepared) {
            const newAvail4 =
              parseQty4(p.lot.availableQty) - (p.sourceBucket === 'AVAILABLE' ? p.qty4 : 0n);
            const newQuar4 =
              parseQty4(p.lot.quarantinedQty) - (p.sourceBucket === 'QUARANTINED' ? p.qty4 : 0n);
            const newRetRev4 = parseQty4(p.lot.returnReversedQty) + p.qty4;
            const nextStatus = deriveLotQualityStatus({
              availableQty4: newAvail4,
              reservedQty4: parseQty4(p.lot.reservedQty),
              consumedQty4: parseQty4(p.lot.consumedQty),
              quarantinedQty4: newQuar4,
              rejectedQty4: parseQty4(p.lot.rejectedQty),
              supplierReturnedQty4: parseQty4(p.lot.supplierReturnedQty),
              hasQcHold: p.lot.hasQcHold,
              hasExpiryHold: p.lot.hasExpiryHold,
            });

            const [updatedLot] = await tx
              .update(inventoryLots)
              .set({
                availableQty: formatQty4(newAvail4),
                quarantinedQty: formatQty4(newQuar4),
                returnReversedQty: formatQty4(newRetRev4),
                qualityStatus: nextStatus,
                updatedBy: actor.userId,
                updatedAt: new Date(),
              })
              .where(eq(inventoryLots.id, p.lot.id))
              .returning();

            await tx
              .update(inventoryReturnAllocations)
              .set({
                reversedQty: formatQty4(parseQty4(p.alloc.reversedQty) + p.qty4),
                updatedAt: new Date(),
              })
              .where(eq(inventoryReturnAllocations.id, p.alloc.id));

            await tx.insert(inventoryReturnReversalAllocations).values({
              organizationId: org.id,
              returnReversalId: reversal.id,
              returnAllocationId: p.alloc.id,
              lotId: p.lot.id,
              sourceBucket: p.sourceBucket,
              reversedQty: formatQty4(p.qty4),
              unitCostInr: p.alloc.unitCostInr,
              extendedCostInr: formatQty4(p.cost4),
            });

            await recordLedgerEntryTx(tx, {
              organizationId: org.id,
              itemConfigId: ret.itemConfigId,
              lot: updatedLot,
              movementType: 'SHOP_FLOOR_RETURN_REVERSAL',
              bucketAffected: p.sourceBucket,
              qtyDelta: formatQty4(-p.qty4),
              unitCostInr: p.alloc.unitCostInr,
              extendedCostInr: formatQty4(p.cost4),
              sourceType: 'INVENTORY_RETURN_REVERSAL',
              sourceId: reversal.id,
              sourceReference: reversal.reversalNumber,
              returnId: ret.id,
              returnReversalId: reversal.id,
              reason: input.reason,
              actorUserId: actor.userId,
            });
          }

          const newRetRevTotal4 = parseQty4(ret.reversedQty) + totalRev4;
          await tx
            .update(inventoryReturns)
            .set({
              reversedQty: formatQty4(newRetRevTotal4),
              status: newRetRevTotal4 === parseQty4(ret.returnedQty) ? 'REVERSED' : 'PARTIALLY_REVERSED',
              updatedAt: new Date(),
            })
            .where(eq(inventoryReturns.id, ret.id));

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_RETURN_REVERSED',
              module: 'inventory',
              entityType: 'inventory_return_reversal',
              entityId: reversal.id,
              updatedValues: {
                reversalNumber: revNumber,
                returnNumber: ret.returnNumber,
                totalReversedQty: formatQty4(totalRev4),
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return { reversal, idempotentHit: false };
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async createSupplierReturn(
      actor: InventoryActorContext,
      input: {
        vendorId: string;
        receiptId?: string | null;
        qualityRejectionId?: string | null;
        reason: string;
        idempotencyKey?: string | null;
        lines: Array<{
          lotId: string;
          sourceBucket?: 'AVAILABLE' | 'QUARANTINED';
          returnQty: string;
        }>;
      },
    ) {
      try {
        return await withTransaction(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);

          if (input.idempotencyKey) {
            const [existing] = await tx
              .select()
              .from(inventorySupplierReturns)
              .where(
                and(
                  eq(inventorySupplierReturns.organizationId, org.id),
                  eq(inventorySupplierReturns.idempotencyKey, input.idempotencyKey),
                ),
              )
              .limit(1);
            if (existing) return { supplierReturn: existing, idempotentHit: true };
          }

          const [v] = await tx
            .select({ id: vendors.id })
            .from(vendors)
            .where(eq(vendors.id, input.vendorId))
            .limit(1);
          if (!v) throw ApiError.notFound('Vendor not found');

          if (input.receiptId) {
            const [r] = await tx
              .select({ id: inventoryReceipts.id })
              .from(inventoryReceipts)
              .where(
                and(
                  eq(inventoryReceipts.organizationId, org.id),
                  eq(inventoryReceipts.id, input.receiptId),
                ),
              )
              .limit(1);
            if (!r) throw ApiError.notFound('Referenced receipt not found');
          }

          let linkedQr: typeof qualityRejections.$inferSelect | null = null;
          if (input.qualityRejectionId) {
            const [qr] = await tx
              .select()
              .from(qualityRejections)
              .where(
                and(
                  eq(qualityRejections.organizationId, org.id),
                  eq(qualityRejections.id, input.qualityRejectionId),
                ),
              )
              .limit(1);
            if (!qr) throw ApiError.notFound('Referenced quality rejection not found');
            if (qr.vendorId && qr.vendorId !== input.vendorId) {
              throw ApiError.badRequest('Quality rejection belongs to a different vendor');
            }
            linkedQr = qr;
          }

          const lotIds = [...new Set(input.lines.map((l) => l.lotId))];
          const preLots = await tx
            .select({ id: inventoryLots.id, itemConfigId: inventoryLots.itemConfigId })
            .from(inventoryLots)
            .where(and(eq(inventoryLots.organizationId, org.id), inArray(inventoryLots.id, lotIds)));
          const itemIds = [...new Set(preLots.map((l) => l.itemConfigId))].sort();
          const cfgMap = new Map<string, typeof inventoryItemConfigs.$inferSelect>();
          for (const itemId of itemIds) {
            await inventoryRepository.acquireItemLock(tx, org.id, itemId);
            const cfg = await inventoryRepository.lockItemConfig(tx, org.id, itemId);
            if (cfg) cfgMap.set(itemId, cfg);
          }

          const lockedRawLots = await inventoryRepository.lockLotsByIds(tx, org.id, lotIds);
          const todayIso = getAsiaKolkataTodayIso();
          const lotMap = new Map<string, typeof inventoryLots.$inferSelect>();
          for (const rl of lockedRawLots) {
            lotMap.set(rl.id, await syncLotExpiryHoldIfPastDueTx(tx, rl, todayIso, actor.userId));
          }
          let totalQty4 = 0n;
          let totalCost4 = 0n;
          const prepared: Array<{
            lot: typeof inventoryLots.$inferSelect;
            sourceBucket: 'AVAILABLE' | 'QUARANTINED';
            qty4: bigint;
            cost4: bigint;
          }> = [];

          for (const line of input.lines) {
            const lot = lotMap.get(line.lotId);
            if (!lot) throw ApiError.notFound(`Lot ${line.lotId} not found`);
            if (lot.vendorId && lot.vendorId !== input.vendorId) {
              throw ApiError.badRequest(`Lot ${lot.lotNumber} belongs to a different vendor`);
            }
            const cfg = cfgMap.get(lot.itemConfigId);
            if (linkedQr && linkedQr.partId && cfg?.partId && cfg.partId !== linkedQr.partId) {
              throw ApiError.badRequest(
                `Lot ${lot.lotNumber} item does not match quality rejection part`,
              );
            }
            const qty4 = parseQty4(line.returnQty, 'returnQty');
            if (qty4 <= 0n) throw ApiError.badRequest('Supplier return quantity must be positive');
            if (cfg) {
              assertFractionPolicy4(qty4, cfg.allowFractionalQty, 'Supplier return quantity');
            }

            const avail4 = parseQty4(lot.availableQty);
            const quar4 = parseQty4(lot.quarantinedQty);
            let bucket: 'AVAILABLE' | 'QUARANTINED' = line.sourceBucket ?? (quar4 >= qty4 ? 'QUARANTINED' : 'AVAILABLE');
            if (bucket === 'QUARANTINED' && quar4 < qty4) {
              throw ApiError.conflict(`Insufficient QUARANTINED balance (${formatQty4(quar4)}) on lot ${lot.lotNumber}`);
            }
            if (bucket === 'AVAILABLE' && avail4 < qty4) {
              throw ApiError.conflict(`Insufficient AVAILABLE balance (${formatQty4(avail4)}) on lot ${lot.lotNumber}`);
            }

            const cost4 = multiplyQtyByUnitCost4(qty4, parseQty4(lot.unitCostInr));
            totalQty4 += qty4;
            totalCost4 += cost4;
            prepared.push({ lot, sourceBucket: bucket, qty4, cost4 });
          }

          if (linkedQr) {
            const prevSrs = await tx
              .select({ totalReturnedQty: inventorySupplierReturns.totalReturnedQty })
              .from(inventorySupplierReturns)
              .where(
                and(
                  eq(inventorySupplierReturns.organizationId, org.id),
                  eq(inventorySupplierReturns.qualityRejectionId, linkedQr.id),
                ),
              );
            let prevReturned4 = 0n;
            for (const s of prevSrs) prevReturned4 += parseQty4(s.totalReturnedQty);
            const maxReject4 = parseQty4(linkedQr.rejectedQty);
            if (prevReturned4 + totalQty4 > maxReject4) {
              throw ApiError.conflict(
                `Supplier return (${formatQty4(totalQty4)}) exceeds remaining rejected quantity (${formatQty4(maxReject4 - prevReturned4)})`,
              );
            }
          }

          const srNumber = await allocateInventoryDocNumber('INVENTORY_SUPPLIER_RETURN', tx);
          const [supplierReturn] = await tx
            .insert(inventorySupplierReturns)
            .values({
              organizationId: org.id,
              supplierReturnNumber: srNumber,
              vendorId: input.vendorId,
              receiptId: input.receiptId ?? null,
              qualityRejectionId: input.qualityRejectionId ?? null,
              totalReturnedQty: formatQty4(totalQty4),
              totalCostInr: formatQty4(totalCost4),
              reason: input.reason,
              idempotencyKey: input.idempotencyKey ?? null,
              returnedByUserId: actor.userId,
            })
            .returning();

          for (const p of prepared) {
            const newAvail4 =
              parseQty4(p.lot.availableQty) - (p.sourceBucket === 'AVAILABLE' ? p.qty4 : 0n);
            const newQuar4 =
              parseQty4(p.lot.quarantinedQty) - (p.sourceBucket === 'QUARANTINED' ? p.qty4 : 0n);
            const newSupRet4 = parseQty4(p.lot.supplierReturnedQty) + p.qty4;
            const nextStatus = deriveLotQualityStatus({
              availableQty4: newAvail4,
              reservedQty4: parseQty4(p.lot.reservedQty),
              consumedQty4: parseQty4(p.lot.consumedQty),
              quarantinedQty4: newQuar4,
              rejectedQty4: parseQty4(p.lot.rejectedQty),
              supplierReturnedQty4: newSupRet4,
              hasQcHold: p.lot.hasQcHold,
              hasExpiryHold: p.lot.hasExpiryHold,
            });

            const [updatedLot] = await tx
              .update(inventoryLots)
              .set({
                availableQty: formatQty4(newAvail4),
                quarantinedQty: formatQty4(newQuar4),
                supplierReturnedQty: formatQty4(newSupRet4),
                qualityStatus: nextStatus,
                updatedBy: actor.userId,
                updatedAt: new Date(),
              })
              .where(eq(inventoryLots.id, p.lot.id))
              .returning();

            await tx.insert(inventorySupplierReturnLines).values({
              organizationId: org.id,
              supplierReturnId: supplierReturn.id,
              lotId: p.lot.id,
              sourceBucket: p.sourceBucket,
              returnedQty: formatQty4(p.qty4),
              unitCostInr: p.lot.unitCostInr,
              extendedCostInr: formatQty4(p.cost4),
            });

            await recordLedgerEntryTx(tx, {
              organizationId: org.id,
              itemConfigId: p.lot.itemConfigId,
              lot: updatedLot,
              movementType: 'SUPPLIER_RETURN',
              bucketAffected: p.sourceBucket,
              qtyDelta: formatQty4(-p.qty4),
              unitCostInr: p.lot.unitCostInr,
              extendedCostInr: formatQty4(p.cost4),
              sourceType: 'INVENTORY_SUPPLIER_RETURN',
              sourceId: supplierReturn.id,
              sourceReference: supplierReturn.supplierReturnNumber,
              supplierReturnId: supplierReturn.id,
              reason: input.reason,
              actorUserId: actor.userId,
            });
          }

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_SUPPLIER_RETURN_POSTED',
              module: 'inventory',
              entityType: 'inventory_supplier_return',
              entityId: supplierReturn.id,
              updatedValues: {
                supplierReturnNumber: srNumber,
                totalReturnedQty: formatQty4(totalQty4),
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return { supplierReturn, idempotentHit: false };
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async createAdjustment(
      actor: InventoryActorContext,
      input: {
        itemConfigId: string;
        lotId: string;
        adjustmentType: AdjustmentType;
        qty: string;
        sourceBucket?: 'AVAILABLE' | 'QUARANTINED';
        reasonCode: string;
        reasonNotes: string;
        idempotencyKey?: string | null;
      },
    ) {
      try {
        return await withTransaction(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);

          if (input.adjustmentType === 'SCRAP_WRITE_OFF') {
            const canApprove =
              actor.roleCodes.includes('SUPER_ADMIN') ||
              actor.permissions.includes('*') ||
              actor.permissions.includes('inventory.adjustments.approve');
            if (!canApprove) {
              throw ApiError.forbidden(
                'SCRAP_WRITE_OFF adjustments require inventory.adjustments.approve permission',
              );
            }
          }

          if (input.idempotencyKey) {
            const [existing] = await tx
              .select()
              .from(inventoryAdjustments)
              .where(
                and(
                  eq(inventoryAdjustments.organizationId, org.id),
                  eq(inventoryAdjustments.idempotencyKey, input.idempotencyKey),
                ),
              )
              .limit(1);
            if (existing) {
              const [existingLot] = await tx
                .select()
                .from(inventoryLots)
                .where(eq(inventoryLots.id, existing.lotId))
                .limit(1);
              return { adjustment: existing, lot: existingLot, idempotentHit: true };
            }
          }

          await inventoryRepository.acquireItemLock(tx, org.id, input.itemConfigId);
          const cfg = await inventoryRepository.lockItemConfig(tx, org.id, input.itemConfigId);
          if (!cfg) throw ApiError.notFound('Inventory item configuration not found');

          const [rawLot] = await inventoryRepository.lockLotsByIds(tx, org.id, [input.lotId]);
          if (!rawLot || rawLot.itemConfigId !== cfg.id) {
            throw ApiError.notFound('Lot not found for specified item configuration');
          }
          const todayIso = getAsiaKolkataTodayIso();
          const lot = await syncLotExpiryHoldIfPastDueTx(tx, rawLot, todayIso, actor.userId);

          const qty4 = parseQty4(input.qty, 'qty');
          assertFractionPolicy4(qty4, cfg.allowFractionalQty, 'Adjustment quantity');

          let avail4 = parseQty4(lot.availableQty);
          let quar4 = parseQty4(lot.quarantinedQty);
          let adjNet4 = parseQty4(lot.adjustedNetQty);
          const targetBucket: 'AVAILABLE' | 'QUARANTINED' =
            input.adjustmentType === 'INCREASE'
              ? (lot.hasQcHold || lot.hasExpiryHold || lot.qualityStatus === 'PENDING_QC'
                  ? 'QUARANTINED'
                  : 'AVAILABLE')
              : (input.sourceBucket ?? 'AVAILABLE');

          if (input.adjustmentType === 'INCREASE') {
            if (targetBucket === 'AVAILABLE') avail4 += qty4;
            else quar4 += qty4;
            adjNet4 += qty4;
          } else {
            if (targetBucket === 'AVAILABLE') {
              if (avail4 < qty4) {
                throw ApiError.conflict(`Insufficient AVAILABLE balance (${formatQty4(avail4)}) on lot ${lot.lotNumber}`);
              }
              avail4 -= qty4;
            } else {
              if (quar4 < qty4) {
                throw ApiError.conflict(`Insufficient QUARANTINED balance (${formatQty4(quar4)}) on lot ${lot.lotNumber}`);
              }
              quar4 -= qty4;
            }
            adjNet4 -= qty4;
          }

          const nextStatus = deriveLotQualityStatus({
            availableQty4: avail4,
            reservedQty4: parseQty4(lot.reservedQty),
            consumedQty4: parseQty4(lot.consumedQty),
            quarantinedQty4: quar4,
            rejectedQty4: parseQty4(lot.rejectedQty),
            supplierReturnedQty4: parseQty4(lot.supplierReturnedQty),
            hasQcHold: lot.hasQcHold,
            hasExpiryHold: lot.hasExpiryHold,
          });

          const [updatedLot] = await tx
            .update(inventoryLots)
            .set({
              availableQty: formatQty4(avail4),
              quarantinedQty: formatQty4(quar4),
              adjustedNetQty: formatQty4(adjNet4),
              qualityStatus: nextStatus,
              updatedBy: actor.userId,
              updatedAt: new Date(),
            })
            .where(eq(inventoryLots.id, lot.id))
            .returning();

          const extCost4 = multiplyQtyByUnitCost4(qty4, parseQty4(lot.unitCostInr));
          const adjNumber = await allocateInventoryDocNumber('INVENTORY_ADJUSTMENT', tx);
          const [adjustment] = await tx
            .insert(inventoryAdjustments)
            .values({
              organizationId: org.id,
              adjustmentNumber: adjNumber,
              itemConfigId: cfg.id,
              lotId: lot.id,
              adjustmentType: input.adjustmentType,
              status: 'POSTED',
              uom: lot.uom,
              qty: formatQty4(qty4),
              unitCostInr: lot.unitCostInr,
              extendedCostInr: formatQty4(extCost4),
              reasonCode: input.reasonCode,
              reasonNotes: input.reasonNotes,
              idempotencyKey: input.idempotencyKey ?? null,
              adjustedByUserId: actor.userId,
            })
            .returning();

          const movementType: LedgerMovementType =
            input.adjustmentType === 'INCREASE'
              ? 'ADJUSTMENT_IN'
              : input.adjustmentType === 'SCRAP_WRITE_OFF'
                ? 'SCRAP_WRITE_OFF'
                : 'ADJUSTMENT_OUT';

          await recordLedgerEntryTx(tx, {
            organizationId: org.id,
            itemConfigId: cfg.id,
            lot: updatedLot,
            movementType,
            bucketAffected: targetBucket,
            qtyDelta: formatQty4(input.adjustmentType === 'INCREASE' ? qty4 : -qty4),
            unitCostInr: lot.unitCostInr,
            extendedCostInr: formatQty4(extCost4),
            sourceType: 'INVENTORY_ADJUSTMENT',
            sourceId: adjustment.id,
            sourceReference: adjustment.adjustmentNumber,
            adjustmentId: adjustment.id,
            reason: `${input.reasonCode}: ${input.reasonNotes}`,
            actorUserId: actor.userId,
          });

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_ADJUSTMENT_POSTED',
              module: 'inventory',
              entityType: 'inventory_adjustment',
              entityId: adjustment.id,
              updatedValues: {
                adjustmentNumber: adjNumber,
                adjustmentType: input.adjustmentType,
                qty: formatQty4(qty4),
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return { adjustment, lot: updatedLot, idempotentHit: false };
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async approveAdjustment(actor: InventoryActorContext, adjustmentId: string) {
      try {
        return await withTransaction(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);
          const [adj] = await tx
            .select()
            .from(inventoryAdjustments)
            .where(
              and(
                eq(inventoryAdjustments.organizationId, org.id),
                eq(inventoryAdjustments.id, adjustmentId),
              ),
            )
            .for('update')
            .limit(1);
          if (!adj) throw ApiError.notFound('Inventory adjustment not found');
          if (adj.status === 'REVERSED') {
            throw ApiError.conflict('Cannot approve a REVERSED adjustment');
          }
          if (adj.approvedByUserId) {
            throw ApiError.conflict('Inventory adjustment has already been approved');
          }
          if (
            adj.adjustedByUserId === actor.userId &&
            !actor.roleCodes.includes('SUPER_ADMIN') &&
            !actor.permissions.includes('*')
          ) {
            throw ApiError.forbidden('Adjustment creator cannot self-approve their own posted adjustment');
          }

          const [updatedAdj] = await tx
            .update(inventoryAdjustments)
            .set({
              approvedByUserId: actor.userId,
              approvedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(inventoryAdjustments.id, adj.id))
            .returning();

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_ADJUSTMENT_APPROVED',
              module: 'inventory',
              entityType: 'inventory_adjustment',
              entityId: adj.id,
              updatedValues: {
                adjustmentNumber: adj.adjustmentNumber,
                approvedByUserId: actor.userId,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return { adjustment: updatedAdj };
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },

    async reverseAdjustment(
      actor: InventoryActorContext,
      adjustmentId: string,
      input: { reason: string; idempotencyKey?: string | null },
    ) {
      try {
        return await withTransaction(async (tx) => {
          const org = await inventoryRepository.resolveOrganizationScope(actor.organizationId, tx);

          if (input.idempotencyKey) {
            const [existing] = await tx
              .select()
              .from(inventoryAdjustments)
              .where(
                and(
                  eq(inventoryAdjustments.organizationId, org.id),
                  eq(inventoryAdjustments.reversalIdempotencyKey, input.idempotencyKey),
                ),
              )
              .limit(1);
            if (existing) {
              if (existing.id !== adjustmentId) {
                throw ApiError.conflict('Reversal idempotency key already used for a different adjustment');
              }
              return { adjustment: existing, idempotentHit: true };
            }
          }

          const [adj] = await tx
            .select()
            .from(inventoryAdjustments)
            .where(
              and(
                eq(inventoryAdjustments.organizationId, org.id),
                eq(inventoryAdjustments.id, adjustmentId),
              ),
            )
            .for('update')
            .limit(1);
          if (!adj) throw ApiError.notFound('Inventory adjustment not found');
          if (adj.status === 'REVERSED') {
            throw ApiError.conflict('Inventory adjustment is already REVERSED');
          }
          if (
            adj.adjustedByUserId === actor.userId &&
            !actor.roleCodes.includes('SUPER_ADMIN') &&
            !actor.permissions.includes('*')
          ) {
            throw ApiError.forbidden('Adjustment creator cannot self-reverse their own posted adjustment');
          }

          await inventoryRepository.acquireItemLock(tx, org.id, adj.itemConfigId);
          const [rawLot] = await inventoryRepository.lockLotsByIds(tx, org.id, [adj.lotId]);
          if (!rawLot) throw ApiError.notFound('Adjustment lot not found');
          const todayIso = getAsiaKolkataTodayIso();
          const lot = await syncLotExpiryHoldIfPastDueTx(tx, rawLot, todayIso, actor.userId);

          const qty4 = parseQty4(adj.qty);
          let avail4 = parseQty4(lot.availableQty);
          let quar4 = parseQty4(lot.quarantinedQty);
          let adjNet4 = parseQty4(lot.adjustedNetQty);
          let bucket: 'AVAILABLE' | 'QUARANTINED';
          let delta4: bigint;

          if (adj.adjustmentType === 'INCREASE') {
            // Reverse an increase by removing from AVAILABLE or QUARANTINED
            if (avail4 >= qty4) {
              avail4 -= qty4;
              bucket = 'AVAILABLE';
            } else if (quar4 >= qty4) {
              quar4 -= qty4;
              bucket = 'QUARANTINED';
            } else {
              throw ApiError.conflict(
                `Cannot reverse INCREASE adjustment ${adj.adjustmentNumber}: stock has already been consumed or reserved`,
              );
            }
            adjNet4 -= qty4;
            delta4 = -qty4;
          } else {
            // Reverse DECREASE / SCRAP_WRITE_OFF: restore to QUARANTINED if held/expired, else AVAILABLE
            const isHeldOrExp =
              lot.hasQcHold ||
              lot.hasExpiryHold ||
              lot.qualityStatus === 'PENDING_QC' ||
              Boolean(lot.expiryDate && lot.expiryDate < todayIso);
            bucket = isHeldOrExp ? 'QUARANTINED' : 'AVAILABLE';
            if (bucket === 'QUARANTINED') quar4 += qty4;
            else avail4 += qty4;
            adjNet4 += qty4;
            delta4 = qty4;
          }

          const nextStatus = deriveLotQualityStatus({
            availableQty4: avail4,
            reservedQty4: parseQty4(lot.reservedQty),
            consumedQty4: parseQty4(lot.consumedQty),
            quarantinedQty4: quar4,
            rejectedQty4: parseQty4(lot.rejectedQty),
            supplierReturnedQty4: parseQty4(lot.supplierReturnedQty),
            hasQcHold: lot.hasQcHold,
            hasExpiryHold: lot.hasExpiryHold,
          });

          const [updatedLot] = await tx
            .update(inventoryLots)
            .set({
              availableQty: formatQty4(avail4),
              quarantinedQty: formatQty4(quar4),
              adjustedNetQty: formatQty4(adjNet4),
              qualityStatus: nextStatus,
              updatedBy: actor.userId,
              updatedAt: new Date(),
            })
            .where(eq(inventoryLots.id, lot.id))
            .returning();

          const [updatedAdj] = await tx
            .update(inventoryAdjustments)
            .set({
              status: 'REVERSED',
              reversedRestoredBucket: bucket,
              reversedByUserId: actor.userId,
              reversedAt: new Date(),
              reversalReason: input.reason,
              reversalIdempotencyKey: input.idempotencyKey ?? null,
              updatedAt: new Date(),
            })
            .where(eq(inventoryAdjustments.id, adj.id))
            .returning();

          await recordLedgerEntryTx(tx, {
            organizationId: org.id,
            itemConfigId: adj.itemConfigId,
            lot: updatedLot,
            movementType: 'ADJUSTMENT_REVERSAL',
            bucketAffected: bucket,
            qtyDelta: formatQty4(delta4),
            unitCostInr: adj.unitCostInr,
            extendedCostInr: adj.extendedCostInr,
            sourceType: 'INVENTORY_ADJUSTMENT',
            sourceId: adj.id,
            sourceReference: adj.adjustmentNumber,
            adjustmentId: adj.id,
            reason: input.reason,
            actorUserId: actor.userId,
          });

          await auditLogService.record(
            {
              actorUserId: actor.userId,
              action: 'INVENTORY_ADJUSTMENT_REVERSED',
              module: 'inventory',
              entityType: 'inventory_adjustment',
              entityId: adj.id,
              updatedValues: {
                adjustmentNumber: adj.adjustmentNumber,
                reversedRestoredBucket: bucket,
                reason: input.reason,
              },
              ipAddress: actor.ipAddress ?? null,
              userAgent: actor.userAgent ?? null,
            },
            tx,
          );

          return { adjustment: updatedAdj, lot: updatedLot, idempotentHit: false };
        });
      } catch (err) {
        mapPgInventoryError(err);
      }
    },
  };
}

export const inventoryMovementsService = createInventoryMovementsService();
