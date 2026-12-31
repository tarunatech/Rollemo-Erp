import { and, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import {
  goodsReceiptNoteLines,
  goodsReceiptNotes,
  inventoryItemConfigs,
  inventoryReceiptLines,
  inventoryReceipts,
  materialRequestLines,
  materialRequests,
  parts,
  purchaseOrderHistory,
  purchaseOrderLines,
  purchaseOrders,
  qualityInspections,
  rawMaterialSizes,
  rawMaterials,
  vendors,
} from '../../database/schema/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { formatQty4, parseQty4 } from '../inventory/inventory.decimal.js';
import { inventoryCoreService } from '../inventory/inventoryCore.service.js';
import {
  computePoLineCommercials,
  computePoTotals,
} from './procurement.decimal.js';
import {
  allocateProcurementDocNumber,
  procurementRepository,
} from './procurement.repository.js';
import type {
  CreateGrnInput,
  CreatePurchaseOrderInput,
  GrnQcStatus,
  GrnStatus,
  ListGrnsParams,
  ListPurchaseOrdersParams,
  ProcurementActorContext,
  PurchaseOrderLineInput,
  PurchaseOrderLineStatus,
  PurchaseOrderStatus,
  RecordGrnQcResultInput,
  UpdatePurchaseOrderInput,
} from './procurement.types.js';

function mapPgError(err: unknown): never {
  if (err instanceof ApiError) throw err;
  const pgErr =
    (err as { cause?: { code?: string; message?: string }; code?: string; message?: string })
      ?.cause ?? (err as { code?: string; message?: string });
  if (pgErr?.code === '23505') {
    throw ApiError.conflict('Duplicate PO/GRN number or idempotency key');
  }
  if (pgErr?.code === '23514') {
    throw ApiError.conflict(pgErr?.message || 'Procurement constraint violation');
  }
  if (pgErr?.code === '23503') {
    throw ApiError.badRequest(pgErr?.message || 'Referenced record does not exist');
  }
  throw err;
}

function isSuperAdmin(actor: ProcurementActorContext): boolean {
  return actor.roleCodes.includes('SUPER_ADMIN') || actor.permissions.includes('*');
}

async function recordPoHistory(
  tx: DatabaseTransaction,
  params: {
    orgId: string;
    purchaseOrderId: string;
    action: string;
    fromStatus: PurchaseOrderStatus | null;
    toStatus: PurchaseOrderStatus;
    actorUserId: string;
    notes?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  await tx.insert(purchaseOrderHistory).values({
    organizationId: params.orgId,
    purchaseOrderId: params.purchaseOrderId,
    action: params.action,
    fromStatus: params.fromStatus,
    toStatus: params.toStatus,
    actorUserId: params.actorUserId,
    notes: params.notes?.trim() || null,
    metadataJson: params.metadata ?? {},
  });
}

async function resolvePoLines(
  tx: DatabaseTransaction,
  orgId: string,
  lines: PurchaseOrderLineInput[],
  excludePoId?: string,
) {
  // Serialize MR line ordering checks deterministically
  const mrLineIds = Array.from(
    new Set(lines.map((l) => l.materialRequestLineId).filter((x): x is string => Boolean(x))),
  ).sort();
  for (const mlId of mrLineIds) {
    await procurementRepository.acquireLock(tx, orgId, `mr_line:${mlId}`);
  }

  const partIds = lines.filter((l) => l.itemKind === 'PART' && l.partId).map((l) => l.partId!);
  const rmsIds = lines
    .filter((l) => l.itemKind === 'RAW_MATERIAL_SIZE' && l.rawMaterialSizeId)
    .map((l) => l.rawMaterialSizeId!);

  const [partRows, rmsRows, invCfgs, mrLineRows] = await Promise.all([
    partIds.length > 0
      ? tx.select().from(parts).where(inArray(parts.id, partIds))
      : Promise.resolve([]),
    rmsIds.length > 0
      ? tx
          .select({
            sizeId: rawMaterialSizes.id,
            rawMaterialId: rawMaterials.id,
            materialGrade: rawMaterials.materialGrade,
            sizeLabel: rawMaterialSizes.sizeLabel,
          })
          .from(rawMaterialSizes)
          .innerJoin(rawMaterials, eq(rawMaterials.id, rawMaterialSizes.rawMaterialId))
          .where(inArray(rawMaterialSizes.id, rmsIds))
      : Promise.resolve([]),
    tx
      .select({ id: inventoryItemConfigs.id, itemKey: inventoryItemConfigs.itemKey })
      .from(inventoryItemConfigs)
      .where(eq(inventoryItemConfigs.organizationId, orgId)),
    mrLineIds.length > 0
      ? tx
          .select({
            line: materialRequestLines,
            mrStatus: materialRequests.status,
            requestNumber: materialRequests.requestNumber,
          })
          .from(materialRequestLines)
          .innerJoin(
            materialRequests,
            eq(materialRequests.id, materialRequestLines.materialRequestId),
          )
          .where(
            and(
              eq(materialRequestLines.organizationId, orgId),
              inArray(materialRequestLines.id, mrLineIds),
            ),
          )
          .for('update')
      : Promise.resolve([]),
  ]);

  const partMap = new Map(partRows.map((p) => [p.id, p]));
  const rmsMap = new Map(rmsRows.map((r) => [r.sizeId, r]));
  const invCfgMap = new Map(invCfgs.map((c) => [c.itemKey, c.id]));
  const mrLineMap = new Map(mrLineRows.map((r) => [r.line.id, r]));

  // Check already ordered quantities against active (non-CANCELLED, non-REJECTED) POs
  const alreadyOrderedByMrLine = new Map<string, bigint>();
  if (mrLineIds.length > 0) {
    const activePoLines = await tx
      .select({
        poId: purchaseOrderLines.purchaseOrderId,
        mrLineId: purchaseOrderLines.materialRequestLineId,
        orderedQty: purchaseOrderLines.orderedQty,
        cancelledQty: purchaseOrderLines.cancelledQty,
      })
      .from(purchaseOrderLines)
      .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderLines.purchaseOrderId))
      .where(
        and(
          eq(purchaseOrderLines.organizationId, orgId),
          inArray(purchaseOrderLines.materialRequestLineId, mrLineIds),
          notInArray(purchaseOrders.status, ['CANCELLED', 'REJECTED']),
        ),
      );
    for (const apl of activePoLines) {
      if (!apl.mrLineId) continue;
      if (excludePoId && apl.poId === excludePoId) continue;
      const net4 = parseQty4(apl.orderedQty) - parseQty4(apl.cancelledQty);
      if (net4 > 0n) {
        alreadyOrderedByMrLine.set(
          apl.mrLineId,
          (alreadyOrderedByMrLine.get(apl.mrLineId) ?? 0n) + net4,
        );
      }
    }
  }

  // Track cumulative ordered within this same PO payload per MR line
  const batchOrderedByMrLine = new Map<string, bigint>();
  const commercials = [];
  const lineValues = [];

  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i]!;
    const comm = computePoLineCommercials({
      orderedQty: l.orderedQty,
      unitPrice: l.unitPrice,
      discountPct: l.discountPct,
      taxPct: l.taxPct,
    });
    if (comm.orderedQty4 <= 0n) {
      throw ApiError.badRequest(`Line ${i + 1}: orderedQty must be greater than zero`);
    }
    commercials.push(comm);

    let itemKey = '';
    let itemCodeSnapshot = '';
    let itemNameSnapshot = '';
    let partId: string | null = null;
    let rawMaterialId: string | null = null;
    let rawMaterialSizeId: string | null = null;

    if (l.itemKind === 'PART') {
      const p = partMap.get(l.partId!);
      if (!p || !p.isActive) {
        throw ApiError.badRequest(`Line ${i + 1}: referenced part not found or inactive`);
      }
      itemKey = `PART:${p.id}`;
      itemCodeSnapshot = p.partNumber;
      itemNameSnapshot = p.partDescription;
      partId = p.id;
    } else {
      const r = rmsMap.get(l.rawMaterialSizeId!);
      if (!r || r.rawMaterialId !== l.rawMaterialId) {
        throw ApiError.badRequest(
          `Line ${i + 1}: rawMaterialSizeId does not belong to rawMaterialId`,
        );
      }
      itemKey = `RMS:${r.sizeId}`;
      itemCodeSnapshot = r.materialGrade;
      itemNameSnapshot = `${r.materialGrade} ${r.sizeLabel}`.trim();
      rawMaterialId = r.rawMaterialId;
      rawMaterialSizeId = r.sizeId;
    }

    let resolvedMrId: string | null = l.materialRequestId ?? null;
    if (l.materialRequestLineId) {
      const mrEntry = mrLineMap.get(l.materialRequestLineId);
      if (!mrEntry) {
        throw ApiError.badRequest(
          `Line ${i + 1}: referenced Material Request line not found in this organization`,
        );
      }
      if (
        mrEntry.mrStatus !== 'APPROVED' &&
        mrEntry.mrStatus !== 'PARTIALLY_APPROVED' &&
        mrEntry.mrStatus !== 'PARTIALLY_FULFILLED'
      ) {
        throw ApiError.conflict(
          `Material Request ${mrEntry.requestNumber} is in status ${mrEntry.mrStatus} and cannot be procured`,
        );
      }
      if (mrEntry.line.itemKey !== itemKey) {
        throw ApiError.badRequest(
          `Line ${i + 1}: item does not match referenced Material Request line (${mrEntry.line.itemCodeSnapshot})`,
        );
      }
      const approved4 = parseQty4(mrEntry.line.approvedQty);
      const already4 = alreadyOrderedByMrLine.get(l.materialRequestLineId) ?? 0n;
      const batch4 = (batchOrderedByMrLine.get(l.materialRequestLineId) ?? 0n) + comm.orderedQty4;
      if (already4 + batch4 > approved4) {
        const remaining4 = approved4 > already4 ? approved4 - already4 : 0n;
        throw ApiError.conflict(
          `Line ${i + 1}: ordered quantity exceeds remaining approved MR quantity (${formatQty4(remaining4)}) for ${mrEntry.requestNumber}`,
        );
      }
      batchOrderedByMrLine.set(l.materialRequestLineId, batch4);
      resolvedMrId = mrEntry.line.materialRequestId;
    }

    lineValues.push({
      lineNumber: i + 1,
      itemKind: l.itemKind,
      itemConfigId: invCfgMap.get(itemKey) ?? null,
      partId,
      rawMaterialId,
      rawMaterialSizeId,
      itemKey,
      itemCodeSnapshot,
      itemNameSnapshot,
      uom: l.uom.trim().toUpperCase(),
      materialRequestId: resolvedMrId,
      materialRequestLineId: l.materialRequestLineId ?? null,
      orderedQty: comm.formatted.orderedQty,
      unitPrice: comm.formatted.unitPrice,
      discountPct: comm.formatted.discountPct,
      taxPct: comm.formatted.taxPct,
      lineSubtotal: comm.formatted.lineSubtotal,
      lineDiscount: comm.formatted.lineDiscount,
      lineTaxable: comm.formatted.lineTaxable,
      lineTax: comm.formatted.lineTax,
      lineTotal: comm.formatted.lineTotal,
      requiresIncomingQc: l.requiresIncomingQc ?? true,
      expectedDeliveryDate: l.expectedDeliveryDate ?? null,
      remarks: l.remarks?.trim() || null,
    });
  }

  return { lineValues, commercials };
}

export const procurementService = {
  async getDashboard(actor: ProcurementActorContext) {
    const org = await procurementRepository.resolveOrganizationScope(actor.organizationId);
    const [poCounts, grnCounts, recentPos, recentGrns] = await Promise.all([
      withTransaction((tx) =>
        tx
          .select({ status: purchaseOrders.status, cnt: sql<string>`count(*)::text` })
          .from(purchaseOrders)
          .where(eq(purchaseOrders.organizationId, org.id))
          .groupBy(purchaseOrders.status),
      ),
      withTransaction((tx) =>
        tx
          .select({ status: goodsReceiptNotes.status, cnt: sql<string>`count(*)::text` })
          .from(goodsReceiptNotes)
          .where(eq(goodsReceiptNotes.organizationId, org.id))
          .groupBy(goodsReceiptNotes.status),
      ),
      procurementRepository.listPurchaseOrders(org.id, { page: 1, limit: 6 }),
      procurementRepository.listGrns(org.id, { page: 1, limit: 6 }),
    ]);

    const poByStatus = new Map(poCounts.map((r) => [r.status, Number(r.cnt)]));
    const grnByStatus = new Map(grnCounts.map((r) => [r.status, Number(r.cnt)]));
    return {
      totalPurchaseOrders: poCounts.reduce((s, r) => s + Number(r.cnt), 0),
      draftPoCount: poByStatus.get('DRAFT') ?? 0,
      submittedPoCount: poByStatus.get('SUBMITTED') ?? 0,
      approvedPoCount: poByStatus.get('APPROVED') ?? 0,
      partiallyReceivedPoCount: poByStatus.get('PARTIALLY_RECEIVED') ?? 0,
      fullyReceivedPoCount: poByStatus.get('FULLY_RECEIVED') ?? 0,
      totalGrns: grnCounts.reduce((s, r) => s + Number(r.cnt), 0),
      qcPendingGrnCount: grnByStatus.get('QC_PENDING') ?? 0,
      acceptedGrnCount: grnByStatus.get('ACCEPTED') ?? 0,
      recentPurchaseOrders: recentPos.items,
      recentGrns: recentGrns.items,
      avlIntegrationStatus: 'UNAVAILABLE_USING_ACTIVE_VENDORS',
    };
  },

  async getLookups(actor: ProcurementActorContext) {
    const org = await procurementRepository.resolveOrganizationScope(actor.organizationId);
    return procurementRepository.getLookups(org.id);
  },

  async listPurchaseOrders(actor: ProcurementActorContext, params: ListPurchaseOrdersParams) {
    const org = await procurementRepository.resolveOrganizationScope(actor.organizationId);
    return procurementRepository.listPurchaseOrders(org.id, params);
  },

  async getPurchaseOrderDetail(actor: ProcurementActorContext, id: string) {
    const org = await procurementRepository.resolveOrganizationScope(actor.organizationId);
    const detail = await procurementRepository.getPurchaseOrderDetail(org.id, id);
    if (!detail) throw ApiError.notFound('Purchase order not found');
    return detail;
  },

  async createPurchaseOrder(actor: ProcurementActorContext, input: CreatePurchaseOrderInput) {
    try {
      return await withTransaction(async (tx) => {
        const org = await procurementRepository.resolveOrganizationScope(actor.organizationId, tx);
        if (input.idempotencyKey) {
          await procurementRepository.acquireLock(tx, org.id, `po_idem:${input.idempotencyKey}`);
          const [existing] = await tx
            .select()
            .from(purchaseOrders)
            .where(
              and(
                eq(purchaseOrders.organizationId, org.id),
                eq(purchaseOrders.idempotencyKey, input.idempotencyKey),
              ),
            )
            .limit(1);
          if (existing) {
            const detail = await procurementRepository.getPurchaseOrderDetail(org.id, existing.id, tx);
            return { ...detail!, idempotentHit: true };
          }
        }

        const [vendor] = await tx
          .select()
          .from(vendors)
          .where(eq(vendors.id, input.vendorId))
          .limit(1);
        if (!vendor) throw ApiError.notFound('Vendor not found');
        if (vendor.status !== 'ACTIVE') {
          throw ApiError.conflict(`Vendor ${vendor.vendorCode} is ${vendor.status} and ineligible for POs`);
        }

        const { lineValues, commercials } = await resolvePoLines(tx, org.id, input.lines);
        const totals = computePoTotals(commercials, input.otherChargesAmount ?? '0');
        const poNumber = await allocateProcurementDocNumber('PURCHASE_ORDER', tx);

        const [po] = await tx
          .insert(purchaseOrders)
          .values({
            organizationId: org.id,
            poNumber,
            sourceType: input.sourceType ?? 'MANUAL',
            status: 'DRAFT',
            revisionNumber: 1,
            vendorId: vendor.id,
            vendorCodeSnapshot: vendor.vendorCode,
            vendorNameSnapshot: vendor.displayName,
            vendorGstinSnapshot: vendor.gstin ?? null,
            vendorPanSnapshot: vendor.pan ?? null,
            paymentTermsSnapshot: vendor.paymentTerms ?? null,
            creditPeriodDaysSnapshot: vendor.creditPeriodDays ?? 0,
            currencyCode: vendor.defaultCurrency || 'INR',
            materialRequestId:
              input.materialRequestId ?? lineValues.find((l) => l.materialRequestId)?.materialRequestId ?? null,
            orderDate: input.orderDate,
            expectedDeliveryDate: input.expectedDeliveryDate ?? null,
            deliveryAddress: input.deliveryAddress?.trim() || null,
            ...totals,
            notes: input.notes?.trim() || null,
            remarks: input.remarks?.trim() || null,
            idempotencyKey: input.idempotencyKey ?? null,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        await tx.insert(purchaseOrderLines).values(
          lineValues.map((l) => ({
            organizationId: org.id,
            purchaseOrderId: po!.id,
            ...l,
          })),
        );

        await recordPoHistory(tx, {
          orgId: org.id,
          purchaseOrderId: po!.id,
          action: 'CREATED',
          fromStatus: null,
          toStatus: 'DRAFT',
          actorUserId: actor.userId,
          notes: input.notes ?? null,
          metadata: { lineCount: lineValues.length, grandTotalAmount: totals.grandTotalAmount },
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PURCHASE_ORDER_CREATED',
            module: 'procurement',
            entityType: 'purchase_order',
            entityId: po!.id,
            updatedValues: { poNumber, vendorId: vendor.id, grandTotalAmount: totals.grandTotalAmount },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        const detail = await procurementRepository.getPurchaseOrderDetail(org.id, po!.id, tx);
        return { ...detail!, idempotentHit: false };
      });
    } catch (err) {
      mapPgError(err);
    }
  },

  async updateDraftPo(
    actor: ProcurementActorContext,
    id: string,
    input: UpdatePurchaseOrderInput,
  ) {
    try {
      return await withTransaction(async (tx) => {
        const org = await procurementRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [po] = await tx
          .select()
          .from(purchaseOrders)
          .where(and(eq(purchaseOrders.organizationId, org.id), eq(purchaseOrders.id, id)))
          .for('update')
          .limit(1);
        if (!po) throw ApiError.notFound('Purchase order not found');
        if (po.status !== 'DRAFT') {
          throw ApiError.conflict(
            `Only DRAFT purchase orders can be edited; approved commercial snapshots are immutable (current: ${po.status})`,
          );
        }

        let totalsPatch = {};
        if (input.lines) {
          const { lineValues, commercials } = await resolvePoLines(tx, org.id, input.lines, po.id);
          await tx
            .delete(purchaseOrderLines)
            .where(eq(purchaseOrderLines.purchaseOrderId, po.id));
          await tx.insert(purchaseOrderLines).values(
            lineValues.map((l) => ({
              organizationId: org.id,
              purchaseOrderId: po.id,
              ...l,
            })),
          );
          totalsPatch = computePoTotals(
            commercials,
            input.otherChargesAmount ?? po.otherChargesAmount,
          );
        } else if (input.otherChargesAmount !== undefined) {
          const existingLines = await tx
            .select()
            .from(purchaseOrderLines)
            .where(eq(purchaseOrderLines.purchaseOrderId, po.id));
          const comms = existingLines.map((l) =>
            computePoLineCommercials({
              orderedQty: l.orderedQty,
              unitPrice: l.unitPrice,
              discountPct: l.discountPct,
              taxPct: l.taxPct,
            }),
          );
          totalsPatch = computePoTotals(comms, input.otherChargesAmount);
        }

        await tx
          .update(purchaseOrders)
          .set({
            ...(input.expectedDeliveryDate !== undefined
              ? { expectedDeliveryDate: input.expectedDeliveryDate }
              : {}),
            ...(input.deliveryAddress !== undefined
              ? { deliveryAddress: input.deliveryAddress?.trim() || null }
              : {}),
            ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
            ...(input.remarks !== undefined ? { remarks: input.remarks?.trim() || null } : {}),
            ...totalsPatch,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(purchaseOrders.id, po.id));

        await recordPoHistory(tx, {
          orgId: org.id,
          purchaseOrderId: po.id,
          action: 'UPDATED',
          fromStatus: 'DRAFT',
          toStatus: 'DRAFT',
          actorUserId: actor.userId,
        });

        return (await procurementRepository.getPurchaseOrderDetail(org.id, po.id, tx))!;
      });
    } catch (err) {
      mapPgError(err);
    }
  },

  async submitPo(actor: ProcurementActorContext, id: string, notes?: string | null) {
    try {
      return await withTransaction(async (tx) => {
        const org = await procurementRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [po] = await tx
          .select()
          .from(purchaseOrders)
          .where(and(eq(purchaseOrders.organizationId, org.id), eq(purchaseOrders.id, id)))
          .for('update')
          .limit(1);
        if (!po) throw ApiError.notFound('Purchase order not found');
        if (po.status !== 'DRAFT') {
          throw ApiError.conflict(`Only DRAFT purchase orders can be submitted (current: ${po.status})`);
        }

        await tx
          .update(purchaseOrders)
          .set({
            status: 'SUBMITTED',
            submittedByUserId: actor.userId,
            submittedAt: new Date(),
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(purchaseOrders.id, po.id));

        await recordPoHistory(tx, {
          orgId: org.id,
          purchaseOrderId: po.id,
          action: 'SUBMITTED',
          fromStatus: 'DRAFT',
          toStatus: 'SUBMITTED',
          actorUserId: actor.userId,
          notes,
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PURCHASE_ORDER_SUBMITTED',
            module: 'procurement',
            entityType: 'purchase_order',
            entityId: po.id,
            updatedValues: { poNumber: po.poNumber, status: 'SUBMITTED' },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return (await procurementRepository.getPurchaseOrderDetail(org.id, po.id, tx))!;
      });
    } catch (err) {
      mapPgError(err);
    }
  },

  async approvePo(actor: ProcurementActorContext, id: string, notes?: string | null) {
    try {
      return await withTransaction(async (tx) => {
        const org = await procurementRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [po] = await tx
          .select()
          .from(purchaseOrders)
          .where(and(eq(purchaseOrders.organizationId, org.id), eq(purchaseOrders.id, id)))
          .for('update')
          .limit(1);
        if (!po) throw ApiError.notFound('Purchase order not found');
        if (po.status !== 'SUBMITTED') {
          throw ApiError.conflict(`Only SUBMITTED purchase orders can be approved (current: ${po.status})`);
        }
        if (
          (po.createdBy === actor.userId || po.submittedByUserId === actor.userId) &&
          !isSuperAdmin(actor)
        ) {
          throw ApiError.forbidden('Separation of duties: you cannot approve your own purchase order');
        }

        await tx
          .update(purchaseOrders)
          .set({
            status: 'APPROVED',
            approvedByUserId: actor.userId,
            approvedAt: new Date(),
            approvalNotes: notes?.trim() || null,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(purchaseOrders.id, po.id));

        await recordPoHistory(tx, {
          orgId: org.id,
          purchaseOrderId: po.id,
          action: 'APPROVED',
          fromStatus: 'SUBMITTED',
          toStatus: 'APPROVED',
          actorUserId: actor.userId,
          notes,
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PURCHASE_ORDER_APPROVED',
            module: 'procurement',
            entityType: 'purchase_order',
            entityId: po.id,
            updatedValues: { poNumber: po.poNumber, status: 'APPROVED' },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return (await procurementRepository.getPurchaseOrderDetail(org.id, po.id, tx))!;
      });
    } catch (err) {
      mapPgError(err);
    }
  },

  async rejectPo(actor: ProcurementActorContext, id: string, reason: string) {
    try {
      return await withTransaction(async (tx) => {
        const org = await procurementRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [po] = await tx
          .select()
          .from(purchaseOrders)
          .where(and(eq(purchaseOrders.organizationId, org.id), eq(purchaseOrders.id, id)))
          .for('update')
          .limit(1);
        if (!po) throw ApiError.notFound('Purchase order not found');
        if (po.status !== 'SUBMITTED') {
          throw ApiError.conflict(`Only SUBMITTED purchase orders can be rejected (current: ${po.status})`);
        }
        if (
          (po.createdBy === actor.userId || po.submittedByUserId === actor.userId) &&
          !isSuperAdmin(actor)
        ) {
          throw ApiError.forbidden('Separation of duties: you cannot reject your own purchase order');
        }

        await tx
          .update(purchaseOrders)
          .set({
            status: 'REJECTED',
            rejectedByUserId: actor.userId,
            rejectedAt: new Date(),
            rejectionReason: reason.trim(),
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(purchaseOrders.id, po.id));

        await tx
          .update(purchaseOrderLines)
          .set({ lineStatus: 'CANCELLED', updatedAt: new Date() })
          .where(eq(purchaseOrderLines.purchaseOrderId, po.id));

        await recordPoHistory(tx, {
          orgId: org.id,
          purchaseOrderId: po.id,
          action: 'REJECTED',
          fromStatus: 'SUBMITTED',
          toStatus: 'REJECTED',
          actorUserId: actor.userId,
          notes: reason.trim(),
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PURCHASE_ORDER_REJECTED',
            module: 'procurement',
            entityType: 'purchase_order',
            entityId: po.id,
            updatedValues: { poNumber: po.poNumber, status: 'REJECTED', reason },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return (await procurementRepository.getPurchaseOrderDetail(org.id, po.id, tx))!;
      });
    } catch (err) {
      mapPgError(err);
    }
  },

  async cancelPo(actor: ProcurementActorContext, id: string, reason: string) {
    try {
      return await withTransaction(async (tx) => {
        const org = await procurementRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [po] = await tx
          .select()
          .from(purchaseOrders)
          .where(and(eq(purchaseOrders.organizationId, org.id), eq(purchaseOrders.id, id)))
          .for('update')
          .limit(1);
        if (!po) throw ApiError.notFound('Purchase order not found');
        if (['FULLY_RECEIVED', 'CLOSED', 'CANCELLED', 'REJECTED'].includes(po.status)) {
          throw ApiError.conflict(`Cannot cancel purchase order in status ${po.status}`);
        }

        const lines = await tx
          .select()
          .from(purchaseOrderLines)
          .where(eq(purchaseOrderLines.purchaseOrderId, po.id))
          .for('update');
        const hasReceipts = lines.some((l) => parseQty4(l.receivedQty) > 0n);
        if (hasReceipts) {
          throw ApiError.conflict(
            'Cannot cancel a purchase order with posted receipts; reverse GRNs or close the PO instead',
          );
        }

        await tx
          .update(purchaseOrders)
          .set({
            status: 'CANCELLED',
            cancelledByUserId: actor.userId,
            cancelledAt: new Date(),
            cancellationReason: reason.trim(),
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(purchaseOrders.id, po.id));

        await tx
          .update(purchaseOrderLines)
          .set({
            lineStatus: 'CANCELLED',
            cancelledQty: sql`${purchaseOrderLines.orderedQty}`,
            updatedAt: new Date(),
          })
          .where(eq(purchaseOrderLines.purchaseOrderId, po.id));

        await recordPoHistory(tx, {
          orgId: org.id,
          purchaseOrderId: po.id,
          action: 'CANCELLED',
          fromStatus: po.status,
          toStatus: 'CANCELLED',
          actorUserId: actor.userId,
          notes: reason.trim(),
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PURCHASE_ORDER_CANCELLED',
            module: 'procurement',
            entityType: 'purchase_order',
            entityId: po.id,
            updatedValues: { poNumber: po.poNumber, status: 'CANCELLED', reason },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return (await procurementRepository.getPurchaseOrderDetail(org.id, po.id, tx))!;
      });
    } catch (err) {
      mapPgError(err);
    }
  },

  async closePo(actor: ProcurementActorContext, id: string, reason: string) {
    try {
      return await withTransaction(async (tx) => {
        const org = await procurementRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [po] = await tx
          .select()
          .from(purchaseOrders)
          .where(and(eq(purchaseOrders.organizationId, org.id), eq(purchaseOrders.id, id)))
          .for('update')
          .limit(1);
        if (!po) throw ApiError.notFound('Purchase order not found');
        if (!['APPROVED', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED'].includes(po.status)) {
          throw ApiError.conflict(`Cannot close purchase order in status ${po.status}`);
        }

        await tx
          .update(purchaseOrders)
          .set({
            status: 'CLOSED',
            closedByUserId: actor.userId,
            closedAt: new Date(),
            closureReason: reason.trim(),
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(purchaseOrders.id, po.id));

        await recordPoHistory(tx, {
          orgId: org.id,
          purchaseOrderId: po.id,
          action: 'CLOSED',
          fromStatus: po.status,
          toStatus: 'CLOSED',
          actorUserId: actor.userId,
          notes: reason.trim(),
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PURCHASE_ORDER_CLOSED',
            module: 'procurement',
            entityType: 'purchase_order',
            entityId: po.id,
            updatedValues: { poNumber: po.poNumber, status: 'CLOSED', reason },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return (await procurementRepository.getPurchaseOrderDetail(org.id, po.id, tx))!;
      });
    } catch (err) {
      mapPgError(err);
    }
  },

  async listGrns(actor: ProcurementActorContext, params: ListGrnsParams) {
    const org = await procurementRepository.resolveOrganizationScope(actor.organizationId);
    return procurementRepository.listGrns(org.id, params);
  },

  async getGrnDetail(actor: ProcurementActorContext, id: string) {
    const org = await procurementRepository.resolveOrganizationScope(actor.organizationId);
    const detail = await procurementRepository.getGrnDetail(org.id, id);
    if (!detail) throw ApiError.notFound('GRN not found');
    return detail;
  },

  async createGrn(actor: ProcurementActorContext, input: CreateGrnInput) {
    try {
      // Phase 1: Atomically lock PO, validate remaining receivable qty, create GRN + update PO lines
      const created = await withTransaction(async (tx) => {
        const org = await procurementRepository.resolveOrganizationScope(actor.organizationId, tx);
        if (input.idempotencyKey) {
          await procurementRepository.acquireLock(tx, org.id, `grn_idem:${input.idempotencyKey}`);
          const [existing] = await tx
            .select()
            .from(goodsReceiptNotes)
            .where(
              and(
                eq(goodsReceiptNotes.organizationId, org.id),
                eq(goodsReceiptNotes.idempotencyKey, input.idempotencyKey),
              ),
            )
            .limit(1);
          if (existing) {
            const detail = await procurementRepository.getGrnDetail(org.id, existing.id, tx);
            return { ...detail!, idempotentHit: true };
          }
        }

        await procurementRepository.acquireLock(tx, org.id, `po:${input.purchaseOrderId}`);
        const [po] = await tx
          .select()
          .from(purchaseOrders)
          .where(
            and(
              eq(purchaseOrders.organizationId, org.id),
              eq(purchaseOrders.id, input.purchaseOrderId),
            ),
          )
          .for('update')
          .limit(1);
        if (!po) throw ApiError.notFound('Purchase order not found');
        if (po.status !== 'APPROVED' && po.status !== 'PARTIALLY_RECEIVED') {
          throw ApiError.conflict(
            `Cannot receive goods against PO ${po.poNumber} in status ${po.status}`,
          );
        }

        const uniqueLineIds = new Set(input.lines.map((l) => l.purchaseOrderLineId));
        if (uniqueLineIds.size !== input.lines.length) {
          throw ApiError.badRequest('Duplicate purchaseOrderLineId entries in GRN lines are not allowed');
        }

        const poLines = await tx
          .select()
          .from(purchaseOrderLines)
          .where(eq(purchaseOrderLines.purchaseOrderId, po.id))
          .for('update');
        const poLineMap = new Map(poLines.map((l) => [l.id, l]));

        const grnNumber = await allocateProcurementDocNumber('GOODS_RECEIPT_NOTE', tx);
        const [grn] = await tx
          .insert(goodsReceiptNotes)
          .values({
            organizationId: org.id,
            grnNumber,
            purchaseOrderId: po.id,
            vendorId: po.vendorId,
            vendorCodeSnapshot: po.vendorCodeSnapshot,
            vendorNameSnapshot: po.vendorNameSnapshot,
            status: 'QC_PENDING',
            qcOverallStatus: 'PENDING_QC',
            receivedDate: input.receivedDate,
            challanNumber: input.challanNumber?.trim() || null,
            challanDate: input.challanDate ?? null,
            vehicleNumber: input.vehicleNumber?.trim() || null,
            supplierInvoiceNumber: input.supplierInvoiceNumber?.trim() || null,
            supplierInvoiceDate: input.supplierInvoiceDate ?? null,
            idempotencyKey: input.idempotencyKey ?? null,
            notes: input.notes?.trim() || null,
            receivedByUserId: actor.userId,
          })
          .returning();

        const grnLineInserts = [];
        const invLines: Array<{
          grnLineIndex: number;
          itemConfigId: string;
          stockStage: 'RAW_MATERIAL' | 'BOUGHT_OUT';
          enteredUom: string;
          enteredQty: string;
          unitCostInr: string;
          requiresQc: boolean;
          supplierBatchNumber?: string | null;
          heatNumber?: string | null;
          storageBinRef?: string | null;
          expiryDate?: string | null;
          notes?: string | null;
        }> = [];

        for (let i = 0; i < input.lines.length; i += 1) {
          const gl = input.lines[i]!;
          const poLine = poLineMap.get(gl.purchaseOrderLineId);
          if (!poLine) {
            throw ApiError.badRequest(`PO line ${gl.purchaseOrderLineId} not found on PO ${po.poNumber}`);
          }
          if (poLine.lineStatus === 'CANCELLED') {
            throw ApiError.conflict(`PO line ${poLine.lineNumber} is cancelled`);
          }
          const ord4 = parseQty4(poLine.orderedQty);
          const prevRec4 = parseQty4(poLine.receivedQty);
          const canc4 = parseQty4(poLine.cancelledQty);
          const newRec4 = parseQty4(gl.receivedQty, 'receivedQty');
          const remaining4 = ord4 - prevRec4 - canc4;
          if (newRec4 > remaining4) {
            throw ApiError.conflict(
              `GRN qty (${formatQty4(newRec4)}) exceeds remaining receivable qty (${formatQty4(remaining4 > 0n ? remaining4 : 0n)}) on PO line ${poLine.lineNumber}`,
            );
          }

          const nextRec4 = prevRec4 + newRec4;
          const nextLineStatus: PurchaseOrderLineStatus =
            nextRec4 + canc4 >= ord4 ? 'FULLY_RECEIVED' : 'PARTIALLY_RECEIVED';

          await tx
            .update(purchaseOrderLines)
            .set({
              receivedQty: formatQty4(nextRec4),
              lineStatus: nextLineStatus,
              updatedAt: new Date(),
            })
            .where(eq(purchaseOrderLines.id, poLine.id));

          grnLineInserts.push({
            organizationId: org.id,
            grnId: grn!.id,
            lineNumber: i + 1,
            purchaseOrderLineId: poLine.id,
            itemKind: poLine.itemKind,
            itemConfigId: poLine.itemConfigId,
            itemKey: poLine.itemKey,
            itemCodeSnapshot: poLine.itemCodeSnapshot,
            itemNameSnapshot: poLine.itemNameSnapshot,
            uom: poLine.uom,
            receivedQty: formatQty4(newRec4),
            quarantinedQty: formatQty4(newRec4),
            unitCostSnapshot: poLine.unitPrice,
            supplierBatchNumber: gl.supplierBatchNumber?.trim() || null,
            heatNumber: gl.heatNumber?.trim() || null,
            storageBinRef: gl.storageBinRef?.trim() || null,
            expiryDate: gl.expiryDate ?? null,
            qcStatus: 'PENDING_QC' as const,
            remarks: gl.remarks?.trim() || null,
          });

          // Queue authoritative Module 13 Inventory receipt (always requiresQc: true so stock stays quarantined)
          if (poLine.itemConfigId) {
            invLines.push({
              grnLineIndex: i,
              itemConfigId: poLine.itemConfigId,
              stockStage: poLine.itemKind === 'RAW_MATERIAL_SIZE' ? 'RAW_MATERIAL' : 'BOUGHT_OUT',
              enteredUom: poLine.uom,
              enteredQty: formatQty4(newRec4),
              unitCostInr: poLine.unitPrice,
              requiresQc: true,
              supplierBatchNumber: gl.supplierBatchNumber?.trim() || null,
              heatNumber: gl.heatNumber?.trim() || null,
              storageBinRef: gl.storageBinRef?.trim() || null,
              expiryDate: gl.expiryDate ?? null,
              notes: `GRN ${grnNumber} / PO ${po.poNumber}`,
            });
          }
        }

        const insertedGrnLines = await tx
          .insert(goodsReceiptNoteLines)
          .values(grnLineInserts)
          .returning();

        // Update PO header status
        const refreshedPoLines = await tx
          .select()
          .from(purchaseOrderLines)
          .where(eq(purchaseOrderLines.purchaseOrderId, po.id));
        const allDone = refreshedPoLines.every(
          (l) => parseQty4(l.receivedQty) + parseQty4(l.cancelledQty) >= parseQty4(l.orderedQty),
        );
        const nextPoStatus: PurchaseOrderStatus = allDone
          ? 'FULLY_RECEIVED'
          : 'PARTIALLY_RECEIVED';

        await tx
          .update(purchaseOrders)
          .set({
            status: nextPoStatus,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(purchaseOrders.id, po.id));

        await recordPoHistory(tx, {
          orgId: org.id,
          purchaseOrderId: po.id,
          action: 'GRN_CREATED',
          fromStatus: po.status,
          toStatus: nextPoStatus,
          actorUserId: actor.userId,
          notes: `GRN ${grnNumber} posted`,
          metadata: { grnId: grn!.id, grnNumber, lineCount: insertedGrnLines.length },
        });

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'GRN_CREATED',
            module: 'procurement',
            entityType: 'goods_receipt_note',
            entityId: grn!.id,
            updatedValues: { grnNumber, poNumber: po.poNumber, lineCount: insertedGrnLines.length },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        const invPayload =
          invLines.length > 0
            ? {
                receiptType: 'PURCHASE_GRN_REF' as const,
                vendorId: po.vendorId,
                sourceReference: grnNumber,
                externalSourceId: grn!.id,
                idempotencyKey: `grn-inv:${grn!.id}`,
                notes: `Incoming receipt from GRN ${grnNumber} (PO ${po.poNumber}) — held in PENDING_QC`,
                lines: invLines.map(({ grnLineIndex: _idx, ...rest }) => rest),
              }
            : null;

        // M15-01: Execute Module 13 Inventory receipt INSIDE the exact same database transaction.
        // Any failure rolls back GRN, GRN lines, PO receivedQty, PO status, PO history, and audit log.
        if (invPayload) {
          const invRes = await inventoryCoreService.createReceipt(
            {
              userId: actor.userId,
              organizationId: actor.organizationId,
              roleCodes: actor.roleCodes,
              permissions: actor.permissions,
              ipAddress: actor.ipAddress,
              userAgent: actor.userAgent,
            },
            invPayload,
            { tx },
          );

          // M15-07: Validate line & lot counts match before persisting cross-module links
          if (
            invRes.lines.length !== invLines.length ||
            invRes.lots.length !== invLines.length
          ) {
            throw new ApiError(
              500,
              `Inventory receipt line/lot count mismatch for GRN ${grnNumber} (expected ${invLines.length}, got ${invRes.lines.length}/${invRes.lots.length})`,
            );
          }

          await tx
            .update(goodsReceiptNotes)
            .set({ inventoryReceiptId: invRes.receipt.id, updatedAt: new Date() })
            .where(eq(goodsReceiptNotes.id, grn!.id));

          for (let j = 0; j < invLines.length; j += 1) {
            const grnLineIdx = invLines[j]!.grnLineIndex;
            const grnLine = insertedGrnLines[grnLineIdx];
            const invLine = invRes.lines[j];
            const invLot = invRes.lots[j];
            if (grnLine && invLine && invLot) {
              await tx
                .update(goodsReceiptNoteLines)
                .set({
                  inventoryReceiptLineId: invLine.id,
                  inventoryLotId: invLot.id,
                  updatedAt: new Date(),
                })
                .where(eq(goodsReceiptNoteLines.id, grnLine.id));
            }
          }
        }

        const finalDetail = await procurementRepository.getGrnDetail(org.id, grn!.id, tx);
        return { ...finalDetail!, idempotentHit: false };
      });

      return created;
    } catch (err) {
      mapPgError(err);
    }
  },

  async recordGrnQcResult(
    actor: ProcurementActorContext,
    id: string,
    input: RecordGrnQcResultInput,
  ) {
    try {
      return await withTransaction(async (tx) => {
        const org = await procurementRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [grn] = await tx
          .select()
          .from(goodsReceiptNotes)
          .where(and(eq(goodsReceiptNotes.organizationId, org.id), eq(goodsReceiptNotes.id, id)))
          .for('update')
          .limit(1);
        if (!grn) throw ApiError.notFound('GRN not found');
        if (grn.status === 'REVERSED') {
          throw ApiError.conflict('Cannot record QC result on a REVERSED GRN');
        }

        const lines = await tx
          .select()
          .from(goodsReceiptNoteLines)
          .where(eq(goodsReceiptNoteLines.grnId, grn.id))
          .for('update');
        const lineMap = new Map(lines.map((l) => [l.id, l]));

        // M15-04: Reject duplicate grnLineId values in a single submission
        const uniqueGrnLineIds = new Set(input.lines.map((e) => e.grnLineId));
        if (uniqueGrnLineIds.size !== input.lines.length) {
          throw ApiError.badRequest('Duplicate grnLineId entries in QC result payload are not allowed');
        }

        for (const entry of input.lines) {
          const line = lineMap.get(entry.grnLineId);
          if (!line) throw ApiError.badRequest(`GRN line ${entry.grnLineId} not found`);
          if (line.qcStatus !== 'PENDING_QC') {
            throw ApiError.conflict(
              `GRN line ${line.lineNumber} already has finalized QC status (${line.qcStatus})`,
            );
          }

          if (entry.qcInspectionId) {
            const [qi] = await tx
              .select({ id: qualityInspections.id })
              .from(qualityInspections)
              .where(
                and(
                  eq(qualityInspections.organizationId, org.id),
                  eq(qualityInspections.id, entry.qcInspectionId),
                ),
              )
              .limit(1);
            if (!qi) {
              throw ApiError.badRequest(
                `Referenced quality inspection ${entry.qcInspectionId} not found in this organization`,
              );
            }
          }

          const rec4 = parseQty4(line.receivedQty);
          const acc4 = parseQty4(entry.acceptedQty, 'acceptedQty');
          const rej4 = parseQty4(entry.rejectedQty, 'rejectedQty');
          const quar4 = parseQty4(entry.quarantinedQty ?? '0', 'quarantinedQty');
          if (acc4 + rej4 + quar4 !== rec4) {
            throw ApiError.badRequest(
              `Accepted + rejected + quarantined qty (${formatQty4(acc4 + rej4 + quar4)}) must equal received qty (${line.receivedQty}) on line ${line.lineNumber}`,
            );
          }

          let nextQcStatus: GrnQcStatus = 'PENDING_QC';
          if (acc4 === rec4 && rej4 === 0n && quar4 === 0n) {
            nextQcStatus = 'ACCEPTED';
          } else if (rej4 === rec4) {
            nextQcStatus = 'REJECTED';
          } else if (acc4 > 0n) {
            nextQcStatus = 'PARTIALLY_ACCEPTED';
          } else {
            nextQcStatus = 'PENDING_QC';
          }

          // M15-04: Synchronize disposition atomically with authoritative Module 13 lot QC service
          if (line.inventoryLotId && acc4 + rej4 + quar4 > 0n) {
            await inventoryCoreService.applyLotQcDisposition(
              {
                userId: actor.userId,
                organizationId: actor.organizationId,
                roleCodes: actor.roleCodes,
                permissions: actor.permissions,
                ipAddress: actor.ipAddress,
                userAgent: actor.userAgent,
              },
              line.inventoryLotId,
              {
                actionType: 'INITIAL_INSPECTION_DISPOSITION',
                qualityInspectionId: entry.qcInspectionId ?? null,
                acceptedQty: formatQty4(acc4),
                quarantinedQty: formatQty4(quar4),
                rejectedQty: formatQty4(rej4),
                reason:
                  input.notes?.trim() ||
                  entry.remarks?.trim() ||
                  `Incoming QC disposition for GRN ${grn.grnNumber} line ${line.lineNumber}`,
                idempotencyKey: `grn-qc:${line.id}`,
              },
              { tx },
            );
          }

          await tx
            .update(goodsReceiptNoteLines)
            .set({
              acceptedQty: formatQty4(acc4),
              rejectedQty: formatQty4(rej4),
              quarantinedQty: formatQty4(quar4),
              qcStatus: nextQcStatus,
              qcInspectionId: entry.qcInspectionId ?? line.qcInspectionId,
              remarks: entry.remarks?.trim() || line.remarks,
              updatedAt: new Date(),
            })
            .where(eq(goodsReceiptNoteLines.id, line.id));
        }

        const refreshed = await tx
          .select()
          .from(goodsReceiptNoteLines)
          .where(eq(goodsReceiptNoteLines.grnId, grn.id));
        const allAccepted = refreshed.every((l) => l.qcStatus === 'ACCEPTED');
        const allRejected = refreshed.every((l) => l.qcStatus === 'REJECTED');
        const anyAccepted = refreshed.some(
          (l) => l.qcStatus === 'ACCEPTED' || l.qcStatus === 'PARTIALLY_ACCEPTED',
        );

        let nextStatus: GrnStatus = 'QC_PENDING';
        let nextOverall: GrnQcStatus = 'PENDING_QC';
        if (allAccepted) {
          nextStatus = 'ACCEPTED';
          nextOverall = 'ACCEPTED';
        } else if (allRejected) {
          nextStatus = 'REJECTED';
          nextOverall = 'REJECTED';
        } else if (anyAccepted) {
          nextStatus = 'PARTIALLY_ACCEPTED';
          nextOverall = 'PARTIALLY_ACCEPTED';
        }

        await tx
          .update(goodsReceiptNotes)
          .set({
            status: nextStatus,
            qcOverallStatus: nextOverall,
            updatedAt: new Date(),
          })
          .where(eq(goodsReceiptNotes.id, grn.id));

        // M15-07: Record PO history entry for GRN QC disposition
        const [poForHist] = await tx
          .select({ id: purchaseOrders.id, status: purchaseOrders.status })
          .from(purchaseOrders)
          .where(eq(purchaseOrders.id, grn.purchaseOrderId))
          .limit(1);
        if (poForHist) {
          await recordPoHistory(tx, {
            orgId: org.id,
            purchaseOrderId: poForHist.id,
            action: 'GRN_QC_RECORDED',
            fromStatus: poForHist.status,
            toStatus: poForHist.status,
            actorUserId: actor.userId,
            notes: `GRN ${grn.grnNumber} QC status updated to ${nextStatus}`,
            metadata: { grnId: grn.id, grnNumber: grn.grnNumber, qcStatus: nextStatus },
          });
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'GRN_QC_RESULT_RECORDED',
            module: 'procurement',
            entityType: 'goods_receipt_note',
            entityId: grn.id,
            updatedValues: { grnNumber: grn.grnNumber, status: nextStatus },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return (await procurementRepository.getGrnDetail(org.id, grn.id, tx))!;
      });
    } catch (err) {
      mapPgError(err);
    }
  },

  async reverseGrn(actor: ProcurementActorContext, id: string, reason: string) {
    try {
      return await withTransaction(async (tx) => {
        const org = await procurementRepository.resolveOrganizationScope(actor.organizationId, tx);
        const [grn] = await tx
          .select()
          .from(goodsReceiptNotes)
          .where(and(eq(goodsReceiptNotes.organizationId, org.id), eq(goodsReceiptNotes.id, id)))
          .for('update')
          .limit(1);
        if (!grn) throw ApiError.notFound('GRN not found');
        if (grn.status === 'REVERSED') {
          throw ApiError.conflict(`GRN ${grn.grnNumber} is already reversed`);
        }

        await procurementRepository.acquireLock(tx, org.id, `po:${grn.purchaseOrderId}`);
        const [po] = await tx
          .select()
          .from(purchaseOrders)
          .where(eq(purchaseOrders.id, grn.purchaseOrderId))
          .for('update')
          .limit(1);
        const grnLines = await tx
          .select()
          .from(goodsReceiptNoteLines)
          .where(eq(goodsReceiptNoteLines.grnId, grn.id))
          .for('update');

        // M15-02: Atomically reverse linked Module 13 Inventory receipt BEFORE restoring PO quantities
        if (grn.inventoryReceiptId) {
          const [invRcpt] = await tx
            .select()
            .from(inventoryReceipts)
            .where(
              and(
                eq(inventoryReceipts.organizationId, org.id),
                eq(inventoryReceipts.id, grn.inventoryReceiptId),
              ),
            )
            .for('update')
            .limit(1);

          if (!invRcpt) {
            throw ApiError.conflict(
              `Linked inventory receipt ${grn.inventoryReceiptId} is missing; cannot reverse GRN safely`,
            );
          }

          if (invRcpt.status !== 'REVERSED') {
            const invLines = await tx
              .select()
              .from(inventoryReceiptLines)
              .where(eq(inventoryReceiptLines.receiptId, invRcpt.id))
              .for('update');
            const reversibleLines = invLines
              .map((il) => {
                const rem4 = parseQty4(il.baseQty) - parseQty4(il.reversedQty);
                return rem4 > 0n ? { receiptLineId: il.id, reverseQty: formatQty4(rem4) } : null;
              })
              .filter((x): x is { receiptLineId: string; reverseQty: string } => x !== null);

            if (reversibleLines.length > 0) {
              await inventoryCoreService.reverseReceipt(
                {
                  userId: actor.userId,
                  organizationId: actor.organizationId,
                  roleCodes: actor.roleCodes,
                  permissions: actor.permissions,
                  ipAddress: actor.ipAddress,
                  userAgent: actor.userAgent,
                },
                invRcpt.id,
                {
                  reason: `GRN ${grn.grnNumber} reversed: ${reason.trim()}`,
                  idempotencyKey: `grn-rev:${grn.id}`,
                  lines: reversibleLines,
                },
                { tx },
              );
            }
          }
        }

        for (const gl of grnLines) {
          const [poLine] = await tx
            .select()
            .from(purchaseOrderLines)
            .where(eq(purchaseOrderLines.id, gl.purchaseOrderLineId))
            .for('update')
            .limit(1);
          if (!poLine) continue;
          const prevRec4 = parseQty4(poLine.receivedQty);
          const rev4 = parseQty4(gl.receivedQty);
          const nextRec4 = prevRec4 > rev4 ? prevRec4 - rev4 : 0n;
          const nextLineStatus: PurchaseOrderLineStatus =
            nextRec4 === 0n ? 'OPEN' : 'PARTIALLY_RECEIVED';

          await tx
            .update(purchaseOrderLines)
            .set({
              receivedQty: formatQty4(nextRec4),
              lineStatus: nextLineStatus,
              updatedAt: new Date(),
            })
            .where(eq(purchaseOrderLines.id, poLine.id));
        }

        await tx
          .update(goodsReceiptNotes)
          .set({
            status: 'REVERSED',
            reversedByUserId: actor.userId,
            reversedAt: new Date(),
            reversalReason: reason.trim(),
            updatedAt: new Date(),
          })
          .where(eq(goodsReceiptNotes.id, grn.id));

        if (po) {
          const refreshedPoLines = await tx
            .select()
            .from(purchaseOrderLines)
            .where(eq(purchaseOrderLines.purchaseOrderId, po.id));
          const anyRec = refreshedPoLines.some((l) => parseQty4(l.receivedQty) > 0n);
          const nextPoStatus: PurchaseOrderStatus = anyRec ? 'PARTIALLY_RECEIVED' : 'APPROVED';
          await tx
            .update(purchaseOrders)
            .set({ status: nextPoStatus, updatedBy: actor.userId, updatedAt: new Date() })
            .where(eq(purchaseOrders.id, po.id));

          await recordPoHistory(tx, {
            orgId: org.id,
            purchaseOrderId: po.id,
            action: 'GRN_REVERSED',
            fromStatus: po.status,
            toStatus: nextPoStatus,
            actorUserId: actor.userId,
            notes: `GRN ${grn.grnNumber} reversed: ${reason.trim()}`,
            metadata: { grnId: grn.id, grnNumber: grn.grnNumber, inventoryReceiptId: grn.inventoryReceiptId },
          });
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'GRN_REVERSED',
            module: 'procurement',
            entityType: 'goods_receipt_note',
            entityId: grn.id,
            updatedValues: {
              grnNumber: grn.grnNumber,
              status: 'REVERSED',
              reason,
              inventoryReceiptId: grn.inventoryReceiptId,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent ?? null,
          },
          tx,
        );

        return (await procurementRepository.getGrnDetail(org.id, grn.id, tx))!;
      });
    } catch (err) {
      mapPgError(err);
    }
  },
};
