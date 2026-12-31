import { and, desc, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import {
  customers,
  financeInvoiceHistory,
  goodsReceiptNoteLines,
  goodsReceiptNotes,
  organizations,
  organizationSettings,
  purchaseInvoiceLines,
  purchaseInvoices,
  purchaseOrderLines,
  purchaseOrders,
  salesInvoiceLines,
  salesInvoices,
  salesOrderHeaders,
  salesOrderItems,
  salesPaymentAllocations,
  salesPayments,
  vendorAddresses,
  vendorPaymentAllocations,
  vendorPayments,
  vendors,
} from '../../database/schema/index.js';
import { ApiError } from '../../utils/ApiError.js';
import type { FinanceBankDetailsSnapshot } from '../../database/schema/finance.schema.js';

export const financeRepository = {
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

  async getOrganizationBankDetails(
    _organizationId: string,
    exec: DbExecutor = getDb(),
  ): Promise<FinanceBankDetailsSnapshot | null> {
    const rows = await exec
      .select({ key: organizationSettings.key, value: organizationSettings.value })
      .from(organizationSettings)
      .where(ilike(organizationSettings.key, 'finance.bank_%'));
    if (rows.length === 0) return null;
    const map = new Map(rows.map((r) => [r.key, r.value == null ? null : String(r.value)]));
    return {
      bankName: map.get('finance.bank_name') ?? null,
      accountName: map.get('finance.bank_account_name') ?? null,
      accountNumber: map.get('finance.bank_account_number') ?? null,
      ifscCode: map.get('finance.bank_ifsc_code') ?? null,
      branchName: map.get('finance.bank_branch_name') ?? null,
      swiftCode: map.get('finance.bank_swift_code') ?? null,
    };
  },

  async acquireAdvisoryLock(lockKey: string, exec: DbExecutor): Promise<void> {
    await exec.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);
  },

  async setPaymentAllocationContext(exec: DbExecutor): Promise<void> {
    await exec.execute(sql`SELECT set_config('rollamo.fin_payment_ctx', 'PAYMENT_ALLOCATION', true)`);
  },

  async getLookups(organizationId: string, exec: DbExecutor = getDb()) {
    const [sos, pos, grns, custs, vends] = await Promise.all([
      exec
        .select({
          id: salesOrderHeaders.id,
          salesOrderNumber: salesOrderHeaders.salesOrderNumber,
          customerId: salesOrderHeaders.customerId,
          customerName: salesOrderHeaders.customerNameSnapshot,
          currencyCode: salesOrderHeaders.currencyCode,
          placeOfSupplyState: salesOrderHeaders.placeOfSupplyState,
          status: salesOrderHeaders.status,
          grandTotal: salesOrderHeaders.grandTotal,
        })
        .from(salesOrderHeaders)
        .where(
          and(
            eq(salesOrderHeaders.organizationId, organizationId),
            inArray(salesOrderHeaders.status, ['CONFIRMED', 'PARTIALLY_COMPLETED', 'COMPLETED']),
          ),
        )
        .orderBy(desc(salesOrderHeaders.createdAt))
        .limit(100),
      exec
        .select({
          id: purchaseOrders.id,
          poNumber: purchaseOrders.poNumber,
          vendorId: purchaseOrders.vendorId,
          vendorName: purchaseOrders.vendorNameSnapshot,
          currencyCode: purchaseOrders.currencyCode,
          status: purchaseOrders.status,
          grandTotal: purchaseOrders.grandTotalAmount,
        })
        .from(purchaseOrders)
        .where(
          and(
            eq(purchaseOrders.organizationId, organizationId),
            inArray(purchaseOrders.status, ['APPROVED', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED', 'CLOSED']),
          ),
        )
        .orderBy(desc(purchaseOrders.createdAt))
        .limit(100),
      exec
        .select({
          id: goodsReceiptNotes.id,
          grnNumber: goodsReceiptNotes.grnNumber,
          purchaseOrderId: goodsReceiptNotes.purchaseOrderId,
          vendorId: goodsReceiptNotes.vendorId,
          status: goodsReceiptNotes.status,
          qcOverallStatus: goodsReceiptNotes.qcOverallStatus,
          receivedDate: goodsReceiptNotes.receivedDate,
        })
        .from(goodsReceiptNotes)
        .where(
          and(
            eq(goodsReceiptNotes.organizationId, organizationId),
            inArray(goodsReceiptNotes.status, ['PARTIALLY_ACCEPTED', 'ACCEPTED']),
          ),
        )
        .orderBy(desc(goodsReceiptNotes.createdAt))
        .limit(100),
      exec
        .select({
          id: customers.id,
          customerCode: customers.customerCode,
          legalName: customers.legalName,
          gstin: customers.gstin,
          state: customers.billingState,
        })
        .from(customers)
        .where(eq(customers.isActive, true))
        .orderBy(customers.legalName)
        .limit(200),
      exec
        .select({
          id: vendors.id,
          vendorCode: vendors.vendorCode,
          displayName: vendors.displayName,
          gstin: vendors.gstin,
        })
        .from(vendors)
        .where(eq(vendors.status, 'ACTIVE'))
        .orderBy(vendors.displayName)
        .limit(200),
    ]);
    return { salesOrders: sos, purchaseOrders: pos, grns, customers: custs, vendors: vends };
  },

  async findSalesOrderForInvoice(organizationId: string, salesOrderId: string, exec: DbExecutor) {
    const [so] = await exec
      .select()
      .from(salesOrderHeaders)
      .where(and(eq(salesOrderHeaders.organizationId, organizationId), eq(salesOrderHeaders.id, salesOrderId)))
      .limit(1);
    if (!so) return null;
    const items = await exec
      .select()
      .from(salesOrderItems)
      .where(eq(salesOrderItems.salesOrderId, so.id));
    return { header: so, items };
  },

  async getInvoicedQtyBySalesOrderItems(
    organizationId: string,
    salesOrderItemIds: string[],
    excludeInvoiceId: string | null,
    exec: DbExecutor,
  ): Promise<Map<string, string>> {
    if (salesOrderItemIds.length === 0) return new Map();
    const conds = [
      eq(salesInvoiceLines.organizationId, organizationId),
      inArray(salesInvoiceLines.salesOrderItemId, salesOrderItemIds),
      ne(salesInvoices.status, 'CANCELLED'),
    ];
    if (excludeInvoiceId) conds.push(ne(salesInvoices.id, excludeInvoiceId));
    const rows = await exec
      .select({
        salesOrderItemId: salesInvoiceLines.salesOrderItemId,
        qty: sql<string>`COALESCE(SUM(${salesInvoiceLines.quantity}), 0)::text`,
      })
      .from(salesInvoiceLines)
      .innerJoin(salesInvoices, eq(salesInvoices.id, salesInvoiceLines.salesInvoiceId))
      .where(and(...conds))
      .groupBy(salesInvoiceLines.salesOrderItemId);
    return new Map(rows.map((r) => [r.salesOrderItemId, r.qty]));
  },

  async findSalesInvoiceById(organizationId: string, id: string, exec: DbExecutor = getDb()) {
    const [header] = await exec
      .select()
      .from(salesInvoices)
      .where(and(eq(salesInvoices.organizationId, organizationId), eq(salesInvoices.id, id)))
      .limit(1);
    if (!header) return null;
    const [lines, history, allocations] = await Promise.all([
      exec
        .select()
        .from(salesInvoiceLines)
        .where(eq(salesInvoiceLines.salesInvoiceId, id))
        .orderBy(salesInvoiceLines.lineNumber),
      exec
        .select()
        .from(financeInvoiceHistory)
        .where(and(eq(financeInvoiceHistory.invoiceScope, 'SALES'), eq(financeInvoiceHistory.invoiceId, id)))
        .orderBy(desc(financeInvoiceHistory.createdAt)),
      exec
        .select({
          id: salesPaymentAllocations.id,
          salesPaymentId: salesPaymentAllocations.salesPaymentId,
          allocatedAmount: salesPaymentAllocations.allocatedAmount,
          paymentNumber: salesPayments.paymentNumber,
          paymentDate: salesPayments.paymentDate,
          paymentMethod: salesPayments.paymentMethod,
          referenceNumber: salesPayments.referenceNumber,
        })
        .from(salesPaymentAllocations)
        .innerJoin(salesPayments, eq(salesPayments.id, salesPaymentAllocations.salesPaymentId))
        .where(eq(salesPaymentAllocations.salesInvoiceId, id))
        .orderBy(desc(salesPaymentAllocations.createdAt)),
    ]);
    return { header, lines, history, allocations };
  },

  async listSalesInvoices(
    organizationId: string,
    params: { page: number; limit: number; status?: string; search?: string },
    exec: DbExecutor = getDb(),
  ) {
    const conds = [eq(salesInvoices.organizationId, organizationId)];
    if (params.status) conds.push(eq(salesInvoices.status, params.status as typeof salesInvoices.$inferSelect.status));
    if (params.search) {
      const q = `%${params.search}%`;
      conds.push(or(ilike(salesInvoices.invoiceNumber, q), ilike(salesInvoices.customerNameSnapshot, q))!);
    }
    const offset = (params.page - 1) * params.limit;
    const [items, countRes] = await Promise.all([
      exec
        .select()
        .from(salesInvoices)
        .where(and(...conds))
        .orderBy(desc(salesInvoices.createdAt))
        .limit(params.limit)
        .offset(offset),
      exec
        .select({ total: sql<number>`COUNT(*)::int` })
        .from(salesInvoices)
        .where(and(...conds)),
    ]);
    return { items, total: countRes[0]?.total ?? 0 };
  },

  async findPurchaseSourceForInvoice(
    organizationId: string,
    vendorId: string | null,
    purchaseOrderId: string,
    exec: DbExecutor,
  ) {
    const [vendorRows, vendorAddrRows, [po], poLines, grns, grnLines] = await Promise.all([
      vendorId
        ? exec.select().from(vendors).where(eq(vendors.id, vendorId)).limit(1)
        : Promise.resolve([]),
      vendorId
        ? exec
            .select({ state: vendorAddresses.state })
            .from(vendorAddresses)
            .where(eq(vendorAddresses.vendorId, vendorId))
            .limit(1)
        : Promise.resolve([]),
      exec
        .select()
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.organizationId, organizationId), eq(purchaseOrders.id, purchaseOrderId)))
        .limit(1),
      exec
        .select()
        .from(purchaseOrderLines)
        .where(and(eq(purchaseOrderLines.organizationId, organizationId), eq(purchaseOrderLines.purchaseOrderId, purchaseOrderId))),
      exec
        .select()
        .from(goodsReceiptNotes)
        .where(
          and(
            eq(goodsReceiptNotes.organizationId, organizationId),
            eq(goodsReceiptNotes.purchaseOrderId, purchaseOrderId),
          ),
        ),
      exec
        .select({
          grnLine: goodsReceiptNoteLines,
          grnId: goodsReceiptNotes.id,
          grnStatus: goodsReceiptNotes.status,
          grnNumber: goodsReceiptNotes.grnNumber,
          grnVendorId: goodsReceiptNotes.vendorId,
        })
        .from(goodsReceiptNoteLines)
        .innerJoin(goodsReceiptNotes, eq(goodsReceiptNotes.id, goodsReceiptNoteLines.grnId))
        .where(
          and(
            eq(goodsReceiptNoteLines.organizationId, organizationId),
            eq(goodsReceiptNotes.purchaseOrderId, purchaseOrderId),
          ),
        ),
    ]);
    return {
      vendor: vendorRows[0] ?? null,
      vendorState: vendorAddrRows[0]?.state ?? null,
      po: po ?? null,
      poLines,
      grns,
      grnLines,
    };
  },

  async getInvoicedQtyByGrnLines(
    organizationId: string,
    grnLineIds: string[],
    excludeInvoiceId: string | null,
    exec: DbExecutor,
  ): Promise<Map<string, string>> {
    if (grnLineIds.length === 0) return new Map();
    const conds = [
      eq(purchaseInvoiceLines.organizationId, organizationId),
      inArray(purchaseInvoiceLines.grnLineId, grnLineIds),
      ne(purchaseInvoices.status, 'CANCELLED'),
    ];
    if (excludeInvoiceId) conds.push(ne(purchaseInvoices.id, excludeInvoiceId));
    const rows = await exec
      .select({
        grnLineId: purchaseInvoiceLines.grnLineId,
        qty: sql<string>`COALESCE(SUM(${purchaseInvoiceLines.quantity}), 0)::text`,
      })
      .from(purchaseInvoiceLines)
      .innerJoin(purchaseInvoices, eq(purchaseInvoices.id, purchaseInvoiceLines.purchaseInvoiceId))
      .where(and(...conds))
      .groupBy(purchaseInvoiceLines.grnLineId);
    return new Map(rows.map((r) => [r.grnLineId, r.qty]));
  },

  async findPurchaseInvoiceById(organizationId: string, id: string, exec: DbExecutor = getDb()) {
    const [header] = await exec
      .select()
      .from(purchaseInvoices)
      .where(and(eq(purchaseInvoices.organizationId, organizationId), eq(purchaseInvoices.id, id)))
      .limit(1);
    if (!header) return null;
    const [lines, history, allocations] = await Promise.all([
      exec
        .select()
        .from(purchaseInvoiceLines)
        .where(eq(purchaseInvoiceLines.purchaseInvoiceId, id))
        .orderBy(purchaseInvoiceLines.lineNumber),
      exec
        .select()
        .from(financeInvoiceHistory)
        .where(and(eq(financeInvoiceHistory.invoiceScope, 'PURCHASE'), eq(financeInvoiceHistory.invoiceId, id)))
        .orderBy(desc(financeInvoiceHistory.createdAt)),
      exec
        .select({
          id: vendorPaymentAllocations.id,
          vendorPaymentId: vendorPaymentAllocations.vendorPaymentId,
          allocatedAmount: vendorPaymentAllocations.allocatedAmount,
          paymentNumber: vendorPayments.paymentNumber,
          paymentDate: vendorPayments.paymentDate,
          paymentMethod: vendorPayments.paymentMethod,
          referenceNumber: vendorPayments.referenceNumber,
        })
        .from(vendorPaymentAllocations)
        .innerJoin(vendorPayments, eq(vendorPayments.id, vendorPaymentAllocations.vendorPaymentId))
        .where(eq(vendorPaymentAllocations.purchaseInvoiceId, id))
        .orderBy(desc(vendorPaymentAllocations.createdAt)),
    ]);
    return { header, lines, history, allocations };
  },

  async listPurchaseInvoices(
    organizationId: string,
    params: { page: number; limit: number; status?: string; search?: string },
    exec: DbExecutor = getDb(),
  ) {
    const conds = [eq(purchaseInvoices.organizationId, organizationId)];
    if (params.status) conds.push(eq(purchaseInvoices.status, params.status as typeof purchaseInvoices.$inferSelect.status));
    if (params.search) {
      const q = `%${params.search}%`;
      conds.push(
        or(
          ilike(purchaseInvoices.internalInvoiceNumber, q),
          ilike(purchaseInvoices.vendorInvoiceNumber, q),
          ilike(purchaseInvoices.vendorNameSnapshot, q),
        )!,
      );
    }
    const offset = (params.page - 1) * params.limit;
    const [items, countRes] = await Promise.all([
      exec
        .select()
        .from(purchaseInvoices)
        .where(and(...conds))
        .orderBy(desc(purchaseInvoices.createdAt))
        .limit(params.limit)
        .offset(offset),
      exec
        .select({ total: sql<number>`COUNT(*)::int` })
        .from(purchaseInvoices)
        .where(and(...conds)),
    ]);
    return { items, total: countRes[0]?.total ?? 0 };
  },

  async appendHistory(
    row: typeof financeInvoiceHistory.$inferInsert,
    exec: DbExecutor,
  ) {
    const [inserted] = await exec.insert(financeInvoiceHistory).values(row).returning();
    return inserted;
  },

  async listSalesPayments(organizationId: string, page: number, limit: number, exec: DbExecutor = getDb()) {
    const offset = (page - 1) * limit;
    const [items, countRes] = await Promise.all([
      exec
        .select({
          payment: salesPayments,
          customerName: customers.legalName,
        })
        .from(salesPayments)
        .innerJoin(customers, eq(customers.id, salesPayments.customerId))
        .where(eq(salesPayments.organizationId, organizationId))
        .orderBy(desc(salesPayments.createdAt))
        .limit(limit)
        .offset(offset),
      exec
        .select({ total: sql<number>`COUNT(*)::int` })
        .from(salesPayments)
        .where(eq(salesPayments.organizationId, organizationId)),
    ]);
    return {
      items: items.map((r) => ({ ...r.payment, customerName: r.customerName })),
      total: countRes[0]?.total ?? 0,
    };
  },

  async listVendorPayments(organizationId: string, page: number, limit: number, exec: DbExecutor = getDb()) {
    const offset = (page - 1) * limit;
    const [items, countRes] = await Promise.all([
      exec
        .select({
          payment: vendorPayments,
          vendorName: vendors.displayName,
        })
        .from(vendorPayments)
        .innerJoin(vendors, eq(vendors.id, vendorPayments.vendorId))
        .where(eq(vendorPayments.organizationId, organizationId))
        .orderBy(desc(vendorPayments.createdAt))
        .limit(limit)
        .offset(offset),
      exec
        .select({ total: sql<number>`COUNT(*)::int` })
        .from(vendorPayments)
        .where(eq(vendorPayments.organizationId, organizationId)),
    ]);
    return {
      items: items.map((r) => ({ ...r.payment, vendorName: r.vendorName })),
      total: countRes[0]?.total ?? 0,
    };
  },

  async getReceivables(organizationId: string, exec: DbExecutor = getDb()) {
    return exec
      .select()
      .from(salesInvoices)
      .where(
        and(
          eq(salesInvoices.organizationId, organizationId),
          inArray(salesInvoices.status, ['SENT', 'PARTIALLY_PAID']),
        ),
      )
      .orderBy(salesInvoices.dueDate, desc(salesInvoices.invoiceDate));
  },

  async getPayables(organizationId: string, exec: DbExecutor = getDb()) {
    return exec
      .select()
      .from(purchaseInvoices)
      .where(
        and(
          eq(purchaseInvoices.organizationId, organizationId),
          inArray(purchaseInvoices.status, ['APPROVED', 'PARTIALLY_PAID']),
        ),
      )
      .orderBy(purchaseInvoices.dueDate, desc(purchaseInvoices.vendorInvoiceDate));
  },
};
