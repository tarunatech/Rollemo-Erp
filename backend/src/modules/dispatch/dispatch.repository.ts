import { and, desc, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import {
  deliveryChallanHistory,
  deliveryChallanLines,
  deliveryChallanLotAllocations,
  deliveryChallans,
  inventoryItemConfigs,
  inventoryLots,
  organizations,
  parts,
  qcFinishedGoodsEligibility,
  qcProductionWorkOrders,
  rawMaterials,
  salesInvoiceLines,
  salesInvoices,
  salesOrderDeliverySchedules,
  salesOrderHeaders,
  salesOrderItems,
} from '../../database/schema/index.js';
import { ApiError } from '../../utils/ApiError.js';

export const dispatchRepository = {
  async resolveOrganizationScope(organizationId?: string | null, exec: DbExecutor = getDb()) {
    if (organizationId) {
      const [org] = await exec
        .select()
        .from(organizations)
        .where(and(eq(organizations.id, organizationId), eq(organizations.isActive, true)))
        .limit(1);
      if (!org) throw ApiError.notFound('Organization not found or inactive');
      return org;
    }
    const [org] = await exec
      .select()
      .from(organizations)
      .where(eq(organizations.isActive, true))
      .limit(1);
    if (!org) throw ApiError.notFound('Active organization profile not found');
    return org;
  },

  async acquireAdvisoryLock(lockKey: string, exec: DbExecutor): Promise<void> {
    await exec.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);
  },

  async getLookups(organizationId: string, exec: DbExecutor = getDb()) {
    const [salesOrders, itemConfigs, eligibleLots, qcEligibilities] = await Promise.all([
      exec
        .select({
          id: salesOrderHeaders.id,
          salesOrderNumber: salesOrderHeaders.salesOrderNumber,
          customerId: salesOrderHeaders.customerId,
          customerName: salesOrderHeaders.customerNameSnapshot,
          status: salesOrderHeaders.status,
          orderDate: salesOrderHeaders.orderDate,
        })
        .from(salesOrderHeaders)
        .where(
          and(
            eq(salesOrderHeaders.organizationId, organizationId),
            inArray(salesOrderHeaders.status, ['CONFIRMED', 'PARTIALLY_COMPLETED']),
          ),
        )
        .orderBy(desc(salesOrderHeaders.createdAt))
        .limit(100),
      exec
        .select({
          id: inventoryItemConfigs.id,
          itemKey: inventoryItemConfigs.itemKey,
          itemCodeSnapshot: sql<string>`coalesce(${parts.partNumber}, ${rawMaterials.materialGrade}, ${inventoryItemConfigs.itemKey})`,
          itemNameSnapshot: sql<string>`coalesce(${parts.partDescription}, ${rawMaterials.description}, ${inventoryItemConfigs.itemKey})`,
          baseUom: inventoryItemConfigs.baseUom,
        })
        .from(inventoryItemConfigs)
        .leftJoin(parts, eq(inventoryItemConfigs.partId, parts.id))
        .leftJoin(rawMaterials, eq(inventoryItemConfigs.rawMaterialId, rawMaterials.id))
        .where(
          and(
            eq(inventoryItemConfigs.organizationId, organizationId),
            eq(inventoryItemConfigs.isActive, true),
            eq(inventoryItemConfigs.isInventoryManaged, true),
          ),
        )
        .orderBy(inventoryItemConfigs.itemKey)
        .limit(200),
      exec
        .select({
          id: inventoryLots.id,
          itemConfigId: inventoryLots.itemConfigId,
          lotNumber: inventoryLots.lotNumber,
          stockStage: inventoryLots.stockStage,
          availableQty: inventoryLots.availableQty,
          qualityStatus: inventoryLots.qualityStatus,
          hasQcHold: inventoryLots.hasQcHold,
          hasExpiryHold: inventoryLots.hasExpiryHold,
          receivedAt: inventoryLots.receivedAt,
        })
        .from(inventoryLots)
        .where(
          and(
            eq(inventoryLots.organizationId, organizationId),
            eq(inventoryLots.stockStage, 'FINISHED_GOOD'),
            sql`${inventoryLots.availableQty} > 0`,
            eq(inventoryLots.hasQcHold, false),
            eq(inventoryLots.hasExpiryHold, false),
            inArray(inventoryLots.qualityStatus, ['ACCEPTED', 'PARTIALLY_ACCEPTED']),
          ),
        )
        .orderBy(inventoryLots.receivedAt, inventoryLots.lotNumber)
        .limit(300),
      exec
        .select({
          id: qcFinishedGoodsEligibility.id,
          workOrderId: qcFinishedGoodsEligibility.workOrderId,
          inventoryLotId: qcFinishedGoodsEligibility.inventoryLotId,
          workOrderNumber: qcProductionWorkOrders.workOrderNumber,
          eligibleQty: qcFinishedGoodsEligibility.eligibleQty,
          dispatchedQty: qcFinishedGoodsEligibility.dispatchedQty,
          status: qcFinishedGoodsEligibility.status,
          verifiedAt: qcFinishedGoodsEligibility.verifiedAt,
        })
        .from(qcFinishedGoodsEligibility)
        .innerJoin(
          qcProductionWorkOrders,
          eq(qcProductionWorkOrders.id, qcFinishedGoodsEligibility.workOrderId),
        )
        .where(
          and(
            eq(qcFinishedGoodsEligibility.organizationId, organizationId),
            eq(qcFinishedGoodsEligibility.status, 'ELIGIBLE'),
            sql`${qcFinishedGoodsEligibility.eligibleQty} > ${qcFinishedGoodsEligibility.dispatchedQty}`,
          ),
        )
        .orderBy(desc(qcFinishedGoodsEligibility.verifiedAt))
        .limit(200),
    ]);

    return { salesOrders, itemConfigs, eligibleLots, qcEligibilities };
  },

  async getSalesOrderForDispatch(organizationId: string, salesOrderId: string, exec: DbExecutor = getDb()) {
    const [header] = await exec
      .select()
      .from(salesOrderHeaders)
      .where(and(eq(salesOrderHeaders.organizationId, organizationId), eq(salesOrderHeaders.id, salesOrderId)))
      .limit(1);
    if (!header) return null;
    const [items, schedules] = await Promise.all([
      exec
        .select()
        .from(salesOrderItems)
        .where(eq(salesOrderItems.salesOrderId, header.id))
        .orderBy(salesOrderItems.lineNumber),
      exec
        .select()
        .from(salesOrderDeliverySchedules)
        .where(eq(salesOrderDeliverySchedules.salesOrderId, header.id))
        .orderBy(salesOrderDeliverySchedules.scheduleNumber),
    ]);
    return { header, items, schedules };
  },

  async getOpenChallanQtyBySoItems(
    organizationId: string,
    salesOrderItemIds: string[],
    excludeChallanId: string | null,
    exec: DbExecutor,
  ): Promise<Map<string, string>> {
    if (salesOrderItemIds.length === 0) return new Map();
    const conds = [
      eq(deliveryChallanLines.organizationId, organizationId),
      inArray(deliveryChallanLines.salesOrderItemId, salesOrderItemIds),
      ne(deliveryChallans.status, 'CANCELLED'),
    ];
    if (excludeChallanId) conds.push(ne(deliveryChallans.id, excludeChallanId));
    const rows = await exec
      .select({
        salesOrderItemId: deliveryChallanLines.salesOrderItemId,
        qty: sql<string>`COALESCE(SUM(${deliveryChallanLines.dispatchedQty}), 0)::text`,
      })
      .from(deliveryChallanLines)
      .innerJoin(deliveryChallans, eq(deliveryChallans.id, deliveryChallanLines.deliveryChallanId))
      .where(and(...conds))
      .groupBy(deliveryChallanLines.salesOrderItemId);
    return new Map(rows.map((r) => [r.salesOrderItemId, r.qty]));
  },

  async findChallanById(organizationId: string, id: string, exec: DbExecutor = getDb()) {
    const [header] = await exec
      .select()
      .from(deliveryChallans)
      .where(and(eq(deliveryChallans.organizationId, organizationId), eq(deliveryChallans.id, id)))
      .limit(1);
    if (!header) return null;

    const [so] = await exec
      .select({
        salesOrderNumber: salesOrderHeaders.salesOrderNumber,
        customerNameSnapshot: salesOrderHeaders.customerNameSnapshot,
      })
      .from(salesOrderHeaders)
      .where(eq(salesOrderHeaders.id, header.salesOrderId))
      .limit(1);

    const lines = await exec
      .select()
      .from(deliveryChallanLines)
      .where(eq(deliveryChallanLines.deliveryChallanId, id))
      .orderBy(deliveryChallanLines.lineNumber);

    const lineIds = lines.map((l) => l.id);
    const [lotAllocations, history] = await Promise.all([
      lineIds.length > 0
        ? exec
            .select()
            .from(deliveryChallanLotAllocations)
            .where(inArray(deliveryChallanLotAllocations.deliveryChallanLineId, lineIds))
        : Promise.resolve([]),
      exec
        .select()
        .from(deliveryChallanHistory)
        .where(
          and(
            eq(deliveryChallanHistory.organizationId, organizationId),
            eq(deliveryChallanHistory.deliveryChallanId, id),
          ),
        )
        .orderBy(desc(deliveryChallanHistory.createdAt)),
    ]);

    return {
      header: {
        ...header,
        salesOrderNumber: so?.salesOrderNumber ?? '',
        customerNameSnapshot: so?.customerNameSnapshot ?? '',
      },
      lines,
      lotAllocations,
      history,
    };
  },

  async listChallans(
    organizationId: string,
    params: { page: number; limit: number; status?: string; search?: string; salesOrderId?: string },
    exec: DbExecutor = getDb(),
  ) {
    const conds = [eq(deliveryChallans.organizationId, organizationId)];
    if (params.status) {
      conds.push(eq(deliveryChallans.status, params.status as typeof deliveryChallans.$inferSelect.status));
    }
    if (params.salesOrderId) {
      conds.push(eq(deliveryChallans.salesOrderId, params.salesOrderId));
    }
    if (params.search) {
      const q = `%${params.search}%`;
      conds.push(
        or(
          ilike(deliveryChallans.challanNumber, q),
          ilike(salesOrderHeaders.salesOrderNumber, q),
          ilike(salesOrderHeaders.customerNameSnapshot, q),
        )!,
      );
    }
    const offset = (params.page - 1) * params.limit;
    const [items, countRes] = await Promise.all([
      exec
        .select({
          challan: deliveryChallans,
          salesOrderNumber: salesOrderHeaders.salesOrderNumber,
          customerNameSnapshot: salesOrderHeaders.customerNameSnapshot,
        })
        .from(deliveryChallans)
        .innerJoin(salesOrderHeaders, eq(salesOrderHeaders.id, deliveryChallans.salesOrderId))
        .where(and(...conds))
        .orderBy(desc(deliveryChallans.createdAt))
        .limit(params.limit)
        .offset(offset),
      exec
        .select({ total: sql<number>`COUNT(*)::int` })
        .from(deliveryChallans)
        .innerJoin(salesOrderHeaders, eq(salesOrderHeaders.id, deliveryChallans.salesOrderId))
        .where(and(...conds)),
    ]);

    return {
      items: items.map((r) => ({
        ...r.challan,
        salesOrderNumber: r.salesOrderNumber,
        customerNameSnapshot: r.customerNameSnapshot,
      })),
      total: countRes[0]?.total ?? 0,
    };
  },

  async hasActiveLinkedInvoices(
    organizationId: string,
    deliveryChallanId: string,
    lineIds: string[],
    exec: DbExecutor,
  ): Promise<boolean> {
    const [hdrMatch] = await exec
      .select({ id: salesInvoices.id })
      .from(salesInvoices)
      .where(
        and(
          eq(salesInvoices.organizationId, organizationId),
          eq(salesInvoices.dispatchChallanId, deliveryChallanId),
          ne(salesInvoices.status, 'CANCELLED'),
        ),
      )
      .limit(1);
    if (hdrMatch) return true;

    if (lineIds.length === 0) return false;
    const [lineMatch] = await exec
      .select({ id: salesInvoiceLines.id })
      .from(salesInvoiceLines)
      .innerJoin(salesInvoices, eq(salesInvoices.id, salesInvoiceLines.salesInvoiceId))
      .where(
        and(
          eq(salesInvoiceLines.organizationId, organizationId),
          inArray(salesInvoiceLines.dispatchChallanLineId, lineIds),
          ne(salesInvoices.status, 'CANCELLED'),
        ),
      )
      .limit(1);
    return Boolean(lineMatch);
  },

  async appendHistory(row: typeof deliveryChallanHistory.$inferInsert, exec: DbExecutor) {
    const [inserted] = await exec.insert(deliveryChallanHistory).values(row).returning();
    return inserted;
  },
};
