import { and, eq, inArray, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DatabaseTransaction } from '../../database/index.js';
import {
  deliveryChallanLines,
  deliveryChallanLotAllocations,
  deliveryChallans,
  inventoryItemConfigs,
  inventoryLots,
  qcFinishedGoodsEligibility,
} from '../../database/schema/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { formatScaled, parseDecimalScaled } from '../costing/costing.calculator.js';
import { documentSequenceService } from '../document-sequences/documentSequence.service.js';
import { inventoryMovementsService } from '../inventory/inventoryMovements.service.js';
import type { InventoryActorContext } from '../inventory/inventory.types.js';
import { salesOrderService } from '../sales-orders/salesOrder.service.js';
import { dispatchRepository } from './dispatch.repository.js';
import type { DispatchActorContext } from './dispatch.types.js';
import {
  cancelChallanBodySchema,
  confirmDeliveryBodySchema,
  createChallanBodySchema,
  updateDraftChallanBodySchema,
} from './dispatch.validation.js';
import { dispatchPdfService } from './dispatchPdf.service.js';

const QTY_SCALE_3 = 3;

function toInventoryActor(actor: DispatchActorContext, orgId: string): InventoryActorContext {
  return {
    userId: actor.userId,
    organizationId: orgId,
    roleCodes: [],
    permissions: actor.permissions ?? [],
    ipAddress: actor.ipAddress ?? null,
    userAgent: actor.userAgent ?? null,
  };
}

export function createDispatchService() {
  async function validateLinesInTx(
    tx: DatabaseTransaction,
    orgId: string,
    salesOrderId: string,
    excludeChallanId: string | null,
    lines: Array<{
      salesOrderItemId: string;
      salesOrderScheduleId?: string | null;
      itemConfigId: string;
      requestedLotId?: string | null;
      qcEligibilityId?: string | null;
      quantity: string;
    }>,
  ) {
    const so = await dispatchRepository.getSalesOrderForDispatch(orgId, salesOrderId, tx);
    if (!so) throw ApiError.notFound('Sales order not found');
    if (!['CONFIRMED', 'PARTIALLY_COMPLETED'].includes(so.header.status)) {
      throw ApiError.conflict(
        `Sales order ${so.header.salesOrderNumber} in status ${so.header.status} cannot be dispatched`,
      );
    }

    const soItemMap = new Map(so.items.map((i) => [i.id, i]));
    const soSchedMap = new Map(so.schedules.map((s) => [s.id, s]));
    const openChallanMap = await dispatchRepository.getOpenChallanQtyBySoItems(
      orgId,
      so.items.map((i) => i.id),
      excludeChallanId,
      tx,
    );

    const runningSoItemTotals = new Map<string, bigint>();
    const validated: Array<{
      salesOrderItemId: string;
      salesOrderScheduleId: string | null;
      itemConfigId: string;
      requestedLotId: string | null;
      qcEligibilityId: string | null;
      itemDescription: string;
      uom: string;
      quantity: string;
    }> = [];

    for (const reqLine of lines) {
      const soItem = soItemMap.get(reqLine.salesOrderItemId);
      if (!soItem) {
        throw ApiError.badRequest(`Sales order item ${reqLine.salesOrderItemId} does not belong to SO`);
      }
      if (reqLine.salesOrderScheduleId) {
        const sch = soSchedMap.get(reqLine.salesOrderScheduleId);
        if (!sch || sch.salesOrderItemId !== soItem.id) {
          throw ApiError.badRequest('Delivery schedule does not belong to the specified SO item');
        }
        if (sch.status === 'CANCELLED') {
          throw ApiError.conflict(`Delivery schedule #${sch.scheduleNumber} is CANCELLED`);
        }
      }

      const [cfg] = await tx
        .select()
        .from(inventoryItemConfigs)
        .where(
          and(
            eq(inventoryItemConfigs.organizationId, orgId),
            eq(inventoryItemConfigs.id, reqLine.itemConfigId),
          ),
        )
        .limit(1);
      if (!cfg || !cfg.isActive || !cfg.isInventoryManaged) {
        throw ApiError.badRequest('Inventory item configuration not found or inactive');
      }

      const req3 = parseDecimalScaled(reqLine.quantity, QTY_SCALE_3, 'quantity');
      const ordered3 = parseDecimalScaled(soItem.orderedQuantity, QTY_SCALE_3, 'orderedQuantity');
      const existingChallan3 = parseDecimalScaled(
        openChallanMap.get(soItem.id) ?? '0.000',
        QTY_SCALE_3,
        'openChallanQty',
      );
      const pendingLineSum3 = runningSoItemTotals.get(soItem.id) ?? 0n;
      if (existingChallan3 + pendingLineSum3 + req3 > ordered3) {
        const rem3 = ordered3 > existingChallan3 + pendingLineSum3
          ? ordered3 - existingChallan3 - pendingLineSum3
          : 0n;
        throw ApiError.conflict(
          `Dispatch quantity (${reqLine.quantity}) exceeds remaining order quantity (${formatScaled(rem3, QTY_SCALE_3, 3)}) for ${soItem.partName}`,
        );
      }
      runningSoItemTotals.set(soItem.id, pendingLineSum3 + req3);

      if (reqLine.requestedLotId) {
        const [lot] = await tx
          .select()
          .from(inventoryLots)
          .where(
            and(
              eq(inventoryLots.organizationId, orgId),
              eq(inventoryLots.id, reqLine.requestedLotId),
              eq(inventoryLots.itemConfigId, cfg.id),
            ),
          )
          .limit(1);
        if (!lot) {
          throw ApiError.badRequest('Requested inventory lot does not belong to this item and organization');
        }
        if (lot.stockStage !== 'FINISHED_GOOD') {
          throw ApiError.conflict(
            `Lot ${lot.lotNumber} has stock stage ${lot.stockStage}; only FINISHED_GOOD lots can be dispatched`,
          );
        }
        if (lot.hasQcHold || lot.hasExpiryHold || !['ACCEPTED', 'PARTIALLY_ACCEPTED'].includes(lot.qualityStatus)) {
          throw ApiError.conflict(`Lot ${lot.lotNumber} is not QC-accepted/unheld for dispatch`);
        }
        const avail3 = parseDecimalScaled(lot.availableQty.slice(0, -1), QTY_SCALE_3, 'availableQty');
        if (avail3 < req3) {
          throw ApiError.conflict(
            `Lot ${lot.lotNumber} has insufficient available stock (${lot.availableQty})`,
          );
        }
      }

      if (reqLine.qcEligibilityId) {
        const [elig] = await tx
          .select()
          .from(qcFinishedGoodsEligibility)
          .where(
            and(
              eq(qcFinishedGoodsEligibility.organizationId, orgId),
              eq(qcFinishedGoodsEligibility.id, reqLine.qcEligibilityId),
            ),
          )
          .limit(1);
        if (!elig) throw ApiError.badRequest('QC eligibility record not found');
        if (elig.status !== 'ELIGIBLE') {
          throw ApiError.conflict(`QC eligibility is in ${elig.status} status and cannot be dispatched`);
        }
        if (elig.inventoryLotId && reqLine.requestedLotId && elig.inventoryLotId !== reqLine.requestedLotId) {
          throw ApiError.conflict(
            'QC eligibility record is bound to a different inventory lot than requestedLotId',
          );
        }
        const elig3 = parseDecimalScaled(elig.eligibleQty, QTY_SCALE_3, 'eligibleQty');
        const used3 = parseDecimalScaled(elig.dispatchedQty, QTY_SCALE_3, 'dispatchedQty');
        if (elig3 - used3 < req3) {
          throw ApiError.conflict(
            `Requested quantity (${reqLine.quantity}) exceeds remaining QC-approved quantity (${formatScaled(elig3 - used3, QTY_SCALE_3, 3)})`,
          );
        }
      }

      validated.push({
        salesOrderItemId: soItem.id,
        salesOrderScheduleId: reqLine.salesOrderScheduleId ?? null,
        itemConfigId: cfg.id,
        requestedLotId: reqLine.requestedLotId ?? null,
        qcEligibilityId: reqLine.qcEligibilityId ?? null,
        itemDescription: `${soItem.customerPartNumber} — ${soItem.partName}`,
        uom: soItem.uom,
        quantity: reqLine.quantity,
      });
    }

    return { so, validated };
  }

  return {
    async getLookups(actor: DispatchActorContext) {
      const org = await dispatchRepository.resolveOrganizationScope(actor.organizationId ?? null);
      return dispatchRepository.getLookups(org.id);
    },

    async getSalesOrderForDispatch(actor: DispatchActorContext, salesOrderId: string) {
      const org = await dispatchRepository.resolveOrganizationScope(actor.organizationId ?? null);
      const db = getDb();
      const so = await dispatchRepository.getSalesOrderForDispatch(org.id, salesOrderId, db);
      if (!so) throw ApiError.notFound('Sales order not found');
      const openChallanMap = await dispatchRepository.getOpenChallanQtyBySoItems(
        org.id,
        so.items.map((i) => i.id),
        null,
        db,
      );
      return {
        ...so,
        openChallanQtyByItem: Object.fromEntries(openChallanMap),
      };
    },

    async listChallans(
      actor: DispatchActorContext,
      params: { page: number; limit: number; status?: string; search?: string; salesOrderId?: string },
    ) {
      const org = await dispatchRepository.resolveOrganizationScope(actor.organizationId ?? null);
      return dispatchRepository.listChallans(org.id, params);
    },

    async getChallanById(actor: DispatchActorContext, id: string) {
      const org = await dispatchRepository.resolveOrganizationScope(actor.organizationId ?? null);
      const detail = await dispatchRepository.findChallanById(org.id, id);
      if (!detail) throw ApiError.notFound('Delivery challan not found');
      return detail;
    },

    async createDraftChallan(actor: DispatchActorContext, rawBody: unknown) {
      const input = createChallanBodySchema.parse(rawBody);
      return withTransaction(async (tx) => {
        const org = await dispatchRepository.resolveOrganizationScope(actor.organizationId ?? null, tx);
        if (input.idempotencyKey) {
          const [existing] = await tx
            .select({ id: deliveryChallans.id })
            .from(deliveryChallans)
            .where(
              and(
                eq(deliveryChallans.organizationId, org.id),
                eq(deliveryChallans.idempotencyKey, input.idempotencyKey),
              ),
            )
            .limit(1);
          if (existing) {
            return (await dispatchRepository.findChallanById(org.id, existing.id, tx))!;
          }
        }

        await dispatchRepository.acquireAdvisoryLock(`dispatch-so:${org.id}:${input.salesOrderId}`, tx);
        const { so, validated } = await validateLinesInTx(
          tx,
          org.id,
          input.salesOrderId,
          null,
          input.lines,
        );

        const seq = await documentSequenceService.allocateNextNumber('DELIVERY_CHALLAN', { tx });
        const [created] = await tx
          .insert(deliveryChallans)
          .values({
            organizationId: org.id,
            challanNumber: seq.documentNumber,
            status: 'DRAFT',
            salesOrderId: so.header.id,
            customerId: so.header.customerId,
            challanDate: input.challanDate,
            vehicleNumber: input.vehicleNumber ?? null,
            transporterName: input.transporterName ?? null,
            lrNumber: input.lrNumber ?? null,
            deliveryAddressSnapshot: so.header.shippingAddressSnapshot ?? so.header.billingAddressSnapshot,
            notes: input.notes ?? null,
            idempotencyKey: input.idempotencyKey ?? null,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        await tx.insert(deliveryChallanLines).values(
          validated.map((l, idx) => ({
            organizationId: org.id,
            deliveryChallanId: created!.id,
            lineNumber: idx + 1,
            salesOrderItemId: l.salesOrderItemId,
            salesOrderScheduleId: l.salesOrderScheduleId,
            itemConfigId: l.itemConfigId,
            requestedLotId: l.requestedLotId,
            qcEligibilityId: l.qcEligibilityId,
            itemDescription: l.itemDescription,
            uom: l.uom,
            dispatchedQty: l.quantity,
            deliveredQty: '0.000',
          })),
        );

        await dispatchRepository.appendHistory(
          {
            organizationId: org.id,
            deliveryChallanId: created!.id,
            fromStatus: null,
            toStatus: 'DRAFT',
            action: 'CHALLAN_CREATED',
            actorUserId: actor.userId,
            notes: `Draft created for ${so.header.salesOrderNumber}`,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'DELIVERY_CHALLAN_CREATED',
            module: 'dispatch',
            entityType: 'delivery_challan',
            entityId: created!.id,
            updatedValues: {
              challanNumber: created!.challanNumber,
              salesOrderId: so.header.id,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return (await dispatchRepository.findChallanById(org.id, created!.id, tx))!;
      });
    },

    async updateDraftChallan(actor: DispatchActorContext, id: string, rawBody: unknown) {
      const input = updateDraftChallanBodySchema.parse(rawBody);
      return withTransaction(async (tx) => {
        const org = await dispatchRepository.resolveOrganizationScope(actor.organizationId ?? null, tx);
        const [locked] = await tx
          .select()
          .from(deliveryChallans)
          .where(and(eq(deliveryChallans.organizationId, org.id), eq(deliveryChallans.id, id)))
          .for('update');
        if (!locked) throw ApiError.notFound('Delivery challan not found');
        if (locked.status !== 'DRAFT') {
          throw ApiError.conflict(`Only DRAFT challans can be edited (current: ${locked.status})`);
        }

        if (input.lines) {
          await dispatchRepository.acquireAdvisoryLock(`dispatch-so:${org.id}:${locked.salesOrderId}`, tx);
          const { validated } = await validateLinesInTx(
            tx,
            org.id,
            locked.salesOrderId,
            locked.id,
            input.lines,
          );
          await tx.delete(deliveryChallanLines).where(eq(deliveryChallanLines.deliveryChallanId, id));
          await tx.insert(deliveryChallanLines).values(
            validated.map((l, idx) => ({
              organizationId: org.id,
              deliveryChallanId: id,
              lineNumber: idx + 1,
              salesOrderItemId: l.salesOrderItemId,
              salesOrderScheduleId: l.salesOrderScheduleId,
              itemConfigId: l.itemConfigId,
              requestedLotId: l.requestedLotId,
              qcEligibilityId: l.qcEligibilityId,
              itemDescription: l.itemDescription,
              uom: l.uom,
              dispatchedQty: l.quantity,
              deliveredQty: '0.000',
            })),
          );
        }

        await tx
          .update(deliveryChallans)
          .set({
            challanDate: input.challanDate ?? locked.challanDate,
            vehicleNumber: input.vehicleNumber !== undefined ? input.vehicleNumber : locked.vehicleNumber,
            transporterName:
              input.transporterName !== undefined ? input.transporterName : locked.transporterName,
            lrNumber: input.lrNumber !== undefined ? input.lrNumber : locked.lrNumber,
            notes: input.notes !== undefined ? input.notes : locked.notes,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(deliveryChallans.id, id));

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'DELIVERY_CHALLAN_UPDATED',
            module: 'dispatch',
            entityType: 'delivery_challan',
            entityId: id,
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return (await dispatchRepository.findChallanById(org.id, id, tx))!;
      });
    },

    async finalizeDispatch(actor: DispatchActorContext, id: string) {
      return withTransaction(async (tx) => {
        const org = await dispatchRepository.resolveOrganizationScope(actor.organizationId ?? null, tx);
        const [locked] = await tx
          .select()
          .from(deliveryChallans)
          .where(and(eq(deliveryChallans.organizationId, org.id), eq(deliveryChallans.id, id)))
          .for('update');
        if (!locked) throw ApiError.notFound('Delivery challan not found');
        if (locked.status !== 'DRAFT') {
          throw ApiError.conflict(`Challan ${locked.challanNumber} in status ${locked.status} cannot be dispatched`);
        }

        await dispatchRepository.acquireAdvisoryLock(`dispatch-so:${org.id}:${locked.salesOrderId}`, tx);

        const lines = await tx
          .select()
          .from(deliveryChallanLines)
          .where(eq(deliveryChallanLines.deliveryChallanId, id))
          .orderBy(deliveryChallanLines.lineNumber)
          .for('update');
        if (lines.length === 0) throw ApiError.badRequest('Delivery challan has no lines');

        const invActor = toInventoryActor(actor, org.id);
        const now = new Date();
        const itemUpdates: Array<{
          salesOrderItemId: string;
          scheduleId?: string | null;
          quantityDelta: string;
        }> = [];

        for (const line of lines) {
          let effectiveLotId = line.requestedLotId ?? null;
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
              .for('update');
            if (!elig || elig.status !== 'ELIGIBLE') {
              throw ApiError.conflict('QC finished goods eligibility is missing, held, or already dispatched');
            }
            if (elig.inventoryLotId) {
              if (effectiveLotId && effectiveLotId !== elig.inventoryLotId) {
                throw ApiError.conflict(
                  'QC eligibility record does not match the requested inventory lot',
                );
              }
              effectiveLotId = elig.inventoryLotId;
            }
            const elig3 = parseDecimalScaled(elig.eligibleQty, QTY_SCALE_3, 'eligibleQty');
            const used3 = parseDecimalScaled(elig.dispatchedQty, QTY_SCALE_3, 'dispatchedQty');
            const req3 = parseDecimalScaled(line.dispatchedQty, QTY_SCALE_3, 'dispatchedQty');
            if (elig3 - used3 < req3) {
              throw ApiError.conflict(
                `Insufficient QC-eligible quantity (${formatScaled(elig3 - used3, QTY_SCALE_3, 3)}) for ${line.itemDescription}`,
              );
            }
            const nextUsed3 = used3 + req3;
            const nextEligStatus = nextUsed3 >= elig3 ? 'DISPATCHED' : 'ELIGIBLE';
            await tx
              .update(qcFinishedGoodsEligibility)
              .set({
                dispatchedQty: formatScaled(nextUsed3, QTY_SCALE_3, 3),
                status: nextEligStatus,
                updatedAt: now,
              })
              .where(eq(qcFinishedGoodsEligibility.id, elig.id));
          }

          const issueResult = await inventoryMovementsService.createIssue(
            invActor,
            {
              itemConfigId: line.itemConfigId,
              issueType: 'FIFO_GENERAL',
              lotId: effectiveLotId,
              allowedStockStages: ['FINISHED_GOOD'],
              requestedQty: line.dispatchedQty,
              allowPartialFulfillment: false,
              reason: `Delivery Challan ${locked.challanNumber}`,
              idempotencyKey: `dc-dispatch:${locked.id}:${line.id}`,
            },
            tx,
          );

          await tx
            .update(deliveryChallanLines)
            .set({ inventoryIssueId: issueResult.issue.id, updatedAt: now })
            .where(eq(deliveryChallanLines.id, line.id));

          if (issueResult.allocations.length > 0) {
            const lotIds = issueResult.allocations.map((a) => a.lotId);
            const lotRows = await tx
              .select({ id: inventoryLots.id, lotNumber: inventoryLots.lotNumber })
              .from(inventoryLots)
              .where(inArray(inventoryLots.id, lotIds));
            const lotNumMap = new Map(lotRows.map((l) => [l.id, l.lotNumber]));

            await tx.insert(deliveryChallanLotAllocations).values(
              issueResult.allocations.map((a) => ({
                organizationId: org.id,
                deliveryChallanLineId: line.id,
                inventoryLotId: a.lotId,
                inventoryIssueAllocationId: a.id,
                lotNumberSnapshot: lotNumMap.get(a.lotId) ?? a.lotId,
                allocatedQty: a.issuedQty,
              })),
            );
          }

          itemUpdates.push({
            salesOrderItemId: line.salesOrderItemId,
            scheduleId: line.salesOrderScheduleId,
            quantityDelta: line.dispatchedQty,
          });
        }

        await salesOrderService.applyFulfillmentProgressTx(
          {
            organizationId: org.id,
            salesOrderId: locked.salesOrderId,
            dispatchReference: locked.challanNumber,
            eventAt: now,
            mode: 'DISPATCH',
            itemUpdates,
          },
          actor.userId,
          tx,
          { ipAddress: actor.ipAddress, userAgent: actor.userAgent },
        );

        await tx
          .update(deliveryChallans)
          .set({
            status: 'DISPATCHED',
            dispatchedAt: now,
            dispatchedBy: actor.userId,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(deliveryChallans.id, id));

        await dispatchRepository.appendHistory(
          {
            organizationId: org.id,
            deliveryChallanId: id,
            fromStatus: 'DRAFT',
            toStatus: 'DISPATCHED',
            action: 'CHALLAN_DISPATCHED',
            actorUserId: actor.userId,
            notes: `Dispatched ${lines.length} line(s) with FIFO inventory deduction`,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'DELIVERY_CHALLAN_DISPATCHED',
            module: 'dispatch',
            entityType: 'delivery_challan',
            entityId: id,
            previousValues: { status: 'DRAFT' },
            updatedValues: { status: 'DISPATCHED', challanNumber: locked.challanNumber },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return (await dispatchRepository.findChallanById(org.id, id, tx))!;
      });
    },

    async confirmDelivery(actor: DispatchActorContext, id: string, rawBody: unknown) {
      const input = confirmDeliveryBodySchema.parse(rawBody);
      return withTransaction(async (tx) => {
        const org = await dispatchRepository.resolveOrganizationScope(actor.organizationId ?? null, tx);
        const [locked] = await tx
          .select()
          .from(deliveryChallans)
          .where(and(eq(deliveryChallans.organizationId, org.id), eq(deliveryChallans.id, id)))
          .for('update');
        if (!locked) throw ApiError.notFound('Delivery challan not found');
        if (!['DISPATCHED', 'PARTIALLY_DELIVERED'].includes(locked.status)) {
          throw ApiError.conflict(
            `Delivery cannot be confirmed for challan in status ${locked.status}`,
          );
        }

        const lines = await tx
          .select()
          .from(deliveryChallanLines)
          .where(eq(deliveryChallanLines.deliveryChallanId, id))
          .orderBy(deliveryChallanLines.lineNumber)
          .for('update');
        const lineMap = new Map(lines.map((l) => [l.id, l]));
        const now = new Date();
        const itemUpdates: Array<{
          salesOrderItemId: string;
          scheduleId?: string | null;
          quantityDelta: string;
        }> = [];
        const seenLines = new Set<string>();

        for (const reqLine of input.lines) {
          if (seenLines.has(reqLine.challanLineId)) {
            throw ApiError.badRequest('Duplicate challanLineId in delivery confirmation');
          }
          seenLines.add(reqLine.challanLineId);
          const line = lineMap.get(reqLine.challanLineId);
          if (!line) throw ApiError.badRequest('Challan line not found');

          const disp3 = parseDecimalScaled(line.dispatchedQty, QTY_SCALE_3, 'dispatchedQty');
          const prevDeliv3 = parseDecimalScaled(line.deliveredQty, QTY_SCALE_3, 'deliveredQty');
          const delta3 = parseDecimalScaled(reqLine.deliveredQtyDelta, QTY_SCALE_3, 'deliveredQtyDelta');
          if (prevDeliv3 + delta3 > disp3) {
            throw ApiError.conflict(
              `Delivered quantity exceeds dispatched quantity (${line.dispatchedQty}) on ${line.itemDescription}`,
            );
          }

          const nextDelivStr = formatScaled(prevDeliv3 + delta3, QTY_SCALE_3, 3);
          await tx
            .update(deliveryChallanLines)
            .set({ deliveredQty: nextDelivStr, updatedAt: now })
            .where(eq(deliveryChallanLines.id, line.id));
          line.deliveredQty = nextDelivStr;

          itemUpdates.push({
            salesOrderItemId: line.salesOrderItemId,
            scheduleId: line.salesOrderScheduleId,
            quantityDelta: reqLine.deliveredQtyDelta,
          });
        }

        await salesOrderService.applyFulfillmentProgressTx(
          {
            organizationId: org.id,
            salesOrderId: locked.salesOrderId,
            dispatchReference: locked.challanNumber,
            eventAt: now,
            mode: 'DELIVERY',
            itemUpdates,
          },
          actor.userId,
          tx,
          { ipAddress: actor.ipAddress, userAgent: actor.userAgent },
        );

        const allDelivered = lines.every(
          (l) =>
            parseDecimalScaled(l.deliveredQty, QTY_SCALE_3, 'deliveredQty') >=
            parseDecimalScaled(l.dispatchedQty, QTY_SCALE_3, 'dispatchedQty'),
        );
        const nextStatus = allDelivered ? 'DELIVERED' : 'PARTIALLY_DELIVERED';

        await tx
          .update(deliveryChallans)
          .set({
            status: nextStatus,
            deliveredAt: now,
            deliveredBy: actor.userId,
            deliveryConfirmationNotes: input.notes ?? locked.deliveryConfirmationNotes,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(deliveryChallans.id, id));

        await dispatchRepository.appendHistory(
          {
            organizationId: org.id,
            deliveryChallanId: id,
            fromStatus: locked.status,
            toStatus: nextStatus,
            action: 'DELIVERY_CONFIRMED',
            actorUserId: actor.userId,
            notes: input.notes ?? null,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'DELIVERY_CHALLAN_DELIVERED',
            module: 'dispatch',
            entityType: 'delivery_challan',
            entityId: id,
            previousValues: { status: locked.status },
            updatedValues: { status: nextStatus },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return (await dispatchRepository.findChallanById(org.id, id, tx))!;
      });
    },

    async cancelChallan(actor: DispatchActorContext, id: string, rawBody: unknown) {
      const input = cancelChallanBodySchema.parse(rawBody);
      return withTransaction(async (tx) => {
        const org = await dispatchRepository.resolveOrganizationScope(actor.organizationId ?? null, tx);
        const [locked] = await tx
          .select()
          .from(deliveryChallans)
          .where(and(eq(deliveryChallans.organizationId, org.id), eq(deliveryChallans.id, id)))
          .for('update');
        if (!locked) throw ApiError.notFound('Delivery challan not found');
        if (!['DRAFT', 'DISPATCHED'].includes(locked.status)) {
          throw ApiError.conflict(`Cannot cancel delivery challan in status ${locked.status}`);
        }

        const lines = await tx
          .select()
          .from(deliveryChallanLines)
          .where(eq(deliveryChallanLines.deliveryChallanId, id))
          .orderBy(deliveryChallanLines.lineNumber)
          .for('update');

        const hasInvoices = await dispatchRepository.hasActiveLinkedInvoices(
          org.id,
          id,
          lines.map((l) => l.id),
          tx,
        );
        if (hasInvoices) {
          throw ApiError.conflict('Cannot cancel delivery challan because an active Sales Invoice is linked');
        }

        const now = new Date();
        if (locked.status === 'DISPATCHED') {
          const invActor = toInventoryActor(actor, org.id);
          const itemUpdates: Array<{
            salesOrderItemId: string;
            scheduleId?: string | null;
            quantityDelta: string;
          }> = [];

          for (const line of lines) {
            if (line.inventoryIssueId) {
              await inventoryMovementsService.reverseIssue(
                invActor,
                line.inventoryIssueId,
                {
                  reason: `Challan ${locked.challanNumber} cancelled: ${input.reason}`,
                  idempotencyKey: `dc-cancel:${locked.id}:${line.id}`,
                },
                tx,
              );
            }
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
                .for('update');
              if (elig) {
                const elig3 = parseDecimalScaled(elig.eligibleQty, QTY_SCALE_3, 'eligibleQty');
                const used3 = parseDecimalScaled(elig.dispatchedQty, QTY_SCALE_3, 'dispatchedQty');
                const req3 = parseDecimalScaled(line.dispatchedQty, QTY_SCALE_3, 'dispatchedQty');
                const nextUsed3 = used3 > req3 ? used3 - req3 : 0n;
                // Preserve HOLD if QC revoked/held the eligibility after dispatch; only restore DISPATCHED -> ELIGIBLE
                const nextStatus =
                  elig.status === 'HOLD'
                    ? 'HOLD'
                    : nextUsed3 < elig3
                      ? 'ELIGIBLE'
                      : 'DISPATCHED';
                await tx
                  .update(qcFinishedGoodsEligibility)
                  .set({
                    dispatchedQty: formatScaled(nextUsed3, QTY_SCALE_3, 3),
                    status: nextStatus,
                    updatedAt: now,
                  })
                  .where(eq(qcFinishedGoodsEligibility.id, elig.id));
              }
            }
            itemUpdates.push({
              salesOrderItemId: line.salesOrderItemId,
              scheduleId: line.salesOrderScheduleId,
              quantityDelta: line.dispatchedQty,
            });
          }

          await salesOrderService.applyFulfillmentProgressTx(
            {
              organizationId: org.id,
              salesOrderId: locked.salesOrderId,
              dispatchReference: locked.challanNumber,
              eventAt: now,
              mode: 'DISPATCH_REVERSAL',
              itemUpdates,
            },
            actor.userId,
            tx,
            { ipAddress: actor.ipAddress, userAgent: actor.userAgent },
          );
        }

        await tx
          .update(deliveryChallans)
          .set({
            status: 'CANCELLED',
            cancelledAt: now,
            cancelledBy: actor.userId,
            cancellationReason: input.reason,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(deliveryChallans.id, id));

        await dispatchRepository.appendHistory(
          {
            organizationId: org.id,
            deliveryChallanId: id,
            fromStatus: locked.status,
            toStatus: 'CANCELLED',
            action: 'CHALLAN_CANCELLED',
            actorUserId: actor.userId,
            notes: input.reason,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'DELIVERY_CHALLAN_CANCELLED',
            module: 'dispatch',
            entityType: 'delivery_challan',
            entityId: id,
            previousValues: { status: locked.status },
            updatedValues: { status: 'CANCELLED', cancellationReason: input.reason },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return (await dispatchRepository.findChallanById(org.id, id, tx))!;
      });
    },

    async getChallanPdf(actor: DispatchActorContext, id: string) {
      const detail = await this.getChallanById(actor, id);
      const buffer = await dispatchPdfService.renderDeliveryChallanPdf(detail);
      return {
        filename: `${detail.header.challanNumber}.pdf`,
        buffer,
      };
    },
  };
}

export const dispatchService = createDispatchService();
