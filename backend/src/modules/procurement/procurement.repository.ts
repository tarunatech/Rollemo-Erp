import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { db, type DatabaseTransaction } from '../../database/index.js';
import {
  goodsReceiptNoteLines,
  goodsReceiptNotes,
  inventoryItemConfigs,
  materialRequestLines,
  materialRequests,
  organizations,
  parts,
  purchaseOrderHistory,
  purchaseOrderLines,
  purchaseOrders,
  rawMaterialSizes,
  rawMaterials,
  vendors,
} from '../../database/schema/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { documentSequenceService } from '../document-sequences/documentSequence.service.js';
import type { ListGrnsParams, ListPurchaseOrdersParams } from './procurement.types.js';

type DbLike = typeof db | DatabaseTransaction;

export async function allocateProcurementDocNumber(
  docType: 'PURCHASE_ORDER' | 'GOODS_RECEIPT_NOTE',
  tx: DatabaseTransaction,
): Promise<string> {
  const allocated = await documentSequenceService.allocateNextNumber(docType, { tx });
  return allocated.documentNumber;
}

export const procurementRepository = {
  async resolveOrganizationScope(
    preferredOrgId?: string | null,
    tx: DbLike = db,
  ): Promise<{ id: string; timezone: string }> {
    if (preferredOrgId) {
      const [org] = await tx
        .select({ id: organizations.id, timezone: organizations.timezone })
        .from(organizations)
        .where(eq(organizations.id, preferredOrgId))
        .limit(1);
      if (org) return org;
    }
    const [first] = await tx
      .select({ id: organizations.id, timezone: organizations.timezone })
      .from(organizations)
      .where(eq(organizations.isActive, true))
      .limit(1);
    if (!first) throw ApiError.badRequest('No active organization found');
    return first;
  },

  async acquireLock(tx: DatabaseTransaction, orgId: string, scopeKey: string): Promise<void> {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`proc:${orgId}:${scopeKey}`}))`,
    );
  },

  async listPurchaseOrders(orgId: string, params: ListPurchaseOrdersParams) {
    const conds = [eq(purchaseOrders.organizationId, orgId)];
    if (params.status) conds.push(eq(purchaseOrders.status, params.status));
    if (params.vendorId) conds.push(eq(purchaseOrders.vendorId, params.vendorId));
    if (params.sourceType) conds.push(eq(purchaseOrders.sourceType, params.sourceType));
    if (params.search?.trim()) {
      const like = `%${params.search.trim()}%`;
      conds.push(
        or(
          ilike(purchaseOrders.poNumber, like),
          ilike(purchaseOrders.vendorNameSnapshot, like),
          ilike(purchaseOrders.vendorCodeSnapshot, like),
        )!,
      );
    }

    const where = and(...conds);
    const offset = (params.page - 1) * params.limit;
    const [countRows, items] = await Promise.all([
      db.select({ cnt: sql<string>`count(*)::text` }).from(purchaseOrders).where(where),
      db
        .select()
        .from(purchaseOrders)
        .where(where)
        .orderBy(desc(purchaseOrders.createdAt))
        .limit(params.limit)
        .offset(offset),
    ]);

    const total = Number(countRows[0]?.cnt ?? 0);
    return {
      items,
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
      },
    };
  },

  async getPurchaseOrderDetail(orgId: string, id: string, tx: DbLike = db) {
    const [po] = await tx
      .select()
      .from(purchaseOrders)
      .where(and(eq(purchaseOrders.organizationId, orgId), eq(purchaseOrders.id, id)))
      .limit(1);
    if (!po) return null;

    const [lines, history, grns] = await Promise.all([
      tx
        .select()
        .from(purchaseOrderLines)
        .where(eq(purchaseOrderLines.purchaseOrderId, po.id))
        .orderBy(asc(purchaseOrderLines.lineNumber)),
      tx
        .select()
        .from(purchaseOrderHistory)
        .where(eq(purchaseOrderHistory.purchaseOrderId, po.id))
        .orderBy(desc(purchaseOrderHistory.createdAt)),
      tx
        .select()
        .from(goodsReceiptNotes)
        .where(
          and(
            eq(goodsReceiptNotes.organizationId, orgId),
            eq(goodsReceiptNotes.purchaseOrderId, po.id),
          ),
        )
        .orderBy(desc(goodsReceiptNotes.createdAt)),
    ]);

    return { purchaseOrder: po, lines, history, grns };
  },

  async listGrns(orgId: string, params: ListGrnsParams) {
    const conds = [eq(goodsReceiptNotes.organizationId, orgId)];
    if (params.status) conds.push(eq(goodsReceiptNotes.status, params.status));
    if (params.purchaseOrderId) {
      conds.push(eq(goodsReceiptNotes.purchaseOrderId, params.purchaseOrderId));
    }
    if (params.search?.trim()) {
      const like = `%${params.search.trim()}%`;
      conds.push(
        or(
          ilike(goodsReceiptNotes.grnNumber, like),
          ilike(goodsReceiptNotes.vendorNameSnapshot, like),
          ilike(goodsReceiptNotes.challanNumber, like),
          ilike(goodsReceiptNotes.supplierInvoiceNumber, like),
        )!,
      );
    }

    const where = and(...conds);
    const offset = (params.page - 1) * params.limit;
    const [countRows, items] = await Promise.all([
      db.select({ cnt: sql<string>`count(*)::text` }).from(goodsReceiptNotes).where(where),
      db
        .select()
        .from(goodsReceiptNotes)
        .where(where)
        .orderBy(desc(goodsReceiptNotes.createdAt))
        .limit(params.limit)
        .offset(offset),
    ]);

    const total = Number(countRows[0]?.cnt ?? 0);
    return {
      items,
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
      },
    };
  },

  async getGrnDetail(orgId: string, id: string, tx: DbLike = db) {
    const [grn] = await tx
      .select()
      .from(goodsReceiptNotes)
      .where(and(eq(goodsReceiptNotes.organizationId, orgId), eq(goodsReceiptNotes.id, id)))
      .limit(1);
    if (!grn) return null;

    const [lines, poRows] = await Promise.all([
      tx
        .select()
        .from(goodsReceiptNoteLines)
        .where(eq(goodsReceiptNoteLines.grnId, grn.id))
        .orderBy(asc(goodsReceiptNoteLines.lineNumber)),
      tx
        .select({
          id: purchaseOrders.id,
          poNumber: purchaseOrders.poNumber,
          status: purchaseOrders.status,
          vendorNameSnapshot: purchaseOrders.vendorNameSnapshot,
        })
        .from(purchaseOrders)
        .where(eq(purchaseOrders.id, grn.purchaseOrderId))
        .limit(1),
    ]);

    return { grn, lines, purchaseOrder: poRows[0] ?? null };
  },

  async getLookups(orgId: string) {
    const [vendorRows, partRows, rmsRows, mrRows, invCfgRows] = await Promise.all([
      db
        .select({
          id: vendors.id,
          vendorCode: vendors.vendorCode,
          displayName: vendors.displayName,
          gstin: vendors.gstin,
          paymentTerms: vendors.paymentTerms,
          creditPeriodDays: vendors.creditPeriodDays,
          defaultCurrency: vendors.defaultCurrency,
        })
        .from(vendors)
        .where(eq(vendors.status, 'ACTIVE'))
        .orderBy(asc(vendors.displayName))
        .limit(200),
      db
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
      db
        .select({
          rawMaterialSizeId: rawMaterialSizes.id,
          rawMaterialId: rawMaterials.id,
          materialGrade: rawMaterials.materialGrade,
          sizeLabel: rawMaterialSizes.sizeLabel,
          uom: sql<string>`'KG'`,
        })
        .from(rawMaterialSizes)
        .innerJoin(rawMaterials, eq(rawMaterials.id, rawMaterialSizes.rawMaterialId))
        .where(and(eq(rawMaterials.isActive, true), eq(rawMaterialSizes.isActive, true)))
        .orderBy(asc(rawMaterials.materialGrade))
        .limit(200),
      db
        .select({
          id: materialRequests.id,
          requestNumber: materialRequests.requestNumber,
          status: materialRequests.status,
          requestingDepartment: materialRequests.requestingDepartment,
          requiredByDate: materialRequests.requiredByDate,
        })
        .from(materialRequests)
        .where(
          and(
            eq(materialRequests.organizationId, orgId),
            inArray(materialRequests.status, ['APPROVED', 'PARTIALLY_APPROVED', 'PARTIALLY_FULFILLED']),
          ),
        )
        .orderBy(desc(materialRequests.createdAt))
        .limit(50),
      db
        .select({
          id: inventoryItemConfigs.id,
          itemKey: inventoryItemConfigs.itemKey,
        })
        .from(inventoryItemConfigs)
        .where(eq(inventoryItemConfigs.organizationId, orgId)),
    ]);

    const mrIds = mrRows.map((m) => m.id);
    const mrLineRows =
      mrIds.length > 0
        ? await db
            .select()
            .from(materialRequestLines)
            .where(
              and(
                eq(materialRequestLines.organizationId, orgId),
                inArray(materialRequestLines.materialRequestId, mrIds),
                inArray(materialRequestLines.lineStatus, [
                  'APPROVED',
                  'PARTIALLY_APPROVED',
                  'PARTIALLY_FULFILLED',
                ]),
              ),
            )
            .orderBy(asc(materialRequestLines.lineNumber))
        : [];

    const invCfgByKey = new Map(invCfgRows.map((c) => [c.itemKey, c.id]));

    return {
      vendors: vendorRows,
      parts: partRows.map((p) => ({
        ...p,
        itemConfigId: invCfgByKey.get(`PART:${p.id}`) ?? null,
      })),
      rawMaterialSizes: rmsRows.map((r) => ({
        ...r,
        itemConfigId: invCfgByKey.get(`RMS:${r.rawMaterialSizeId}`) ?? null,
      })),
      approvedMaterialRequests: mrRows.map((m) => ({
        ...m,
        lines: mrLineRows.filter((l) => l.materialRequestId === m.id),
      })),
      qcIntegrationStatus: 'LINKABLE_VIA_QUALITY_INSPECTIONS',
      avlIntegrationStatus: 'UNAVAILABLE_USING_ACTIVE_VENDORS',
    };
  },
};
