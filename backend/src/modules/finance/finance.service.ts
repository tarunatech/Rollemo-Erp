import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DatabaseTransaction, type DbExecutor } from '../../database/index.js';
import {
  customers,
  deliveryChallanLines,
  deliveryChallans,
  purchaseInvoiceLines,
  purchaseInvoices,
  salesInvoiceLines,
  salesInvoices,
  salesPaymentAllocations,
  salesPayments,
  vendorPaymentAllocations,
  vendorPayments,
} from '../../database/schema/index.js';
import type { AuthenticatedUser } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { divHalfUp, formatScaled, parseDecimalScaled } from '../costing/costing.calculator.js';
import { documentSequenceService } from '../document-sequences/documentSequence.service.js';
import { calculateFinanceInvoiceTotals } from './finance.calculator.js';
import { financeRepository } from './finance.repository.js';
import type { SalesInvoiceDispatchEligibilityAdapter } from './finance.types.js';
import {
  approvePurchaseInvoiceBodySchema,
  cancelInvoiceBodySchema,
  createPurchaseInvoiceBodySchema,
  createSalesInvoiceBodySchema,
  recordPaymentBodySchema,
  reversePaymentBodySchema,
  updatePurchaseInvoiceBodySchema,
  updateSalesInvoiceBodySchema,
} from './finance.validation.js';
import { financePdfService } from './financePdf.service.js';

export interface FinanceActorContext {
  userId: string;
  organizationId?: string | null;
  authenticatedUser?: AuthenticatedUser;
  ipAddress?: string | null;
  userAgent?: string | null;
}

const QTY_SCALE_3 = 3;
const QTY_SCALE_4 = 4;
const MONEY_SCALE = 4;
const FX_SCALE = 6;
const FX_DIVISOR = 1_000_000n;

const defaultDispatchEligibilityAdapter: SalesInvoiceDispatchEligibilityAdapter = {
  async getItemEligibility({ organizationId, salesOrderId, salesOrderItemId, dispatchChallanId }) {
    const db = getDb();
    if (dispatchChallanId) {
      const [chLine] = await db
        .select({
          lineId: deliveryChallanLines.id,
          dispatchedQty: deliveryChallanLines.dispatchedQty,
        })
        .from(deliveryChallanLines)
        .innerJoin(deliveryChallans, eq(deliveryChallans.id, deliveryChallanLines.deliveryChallanId))
        .where(
          and(
            eq(deliveryChallans.organizationId, organizationId),
            eq(deliveryChallans.id, dispatchChallanId),
            eq(deliveryChallans.salesOrderId, salesOrderId),
            inArray(deliveryChallans.status, ['DISPATCHED', 'PARTIALLY_DELIVERED', 'DELIVERED']),
            eq(deliveryChallanLines.salesOrderItemId, salesOrderItemId),
          ),
        )
        .limit(1);

      if (!chLine) {
        return {
          salesOrderItemId,
          eligibleQty: '0.000',
          dispatchModuleImplemented: true,
          dispatchChallanId,
          dispatchChallanLineId: null,
        };
      }

      const [invRow] = await db
        .select({
          invoicedQty: sql<string>`COALESCE(SUM(${salesInvoiceLines.quantity}), 0)::text`,
        })
        .from(salesInvoiceLines)
        .innerJoin(salesInvoices, eq(salesInvoices.id, salesInvoiceLines.salesInvoiceId))
        .where(
          and(
            eq(salesInvoiceLines.organizationId, organizationId),
            eq(salesInvoiceLines.dispatchChallanLineId, chLine.lineId),
            ne(salesInvoices.status, 'CANCELLED'),
          ),
        );

      const disp3 = parseDecimalScaled(chLine.dispatchedQty, QTY_SCALE_3, 'dispatchedQty');
      const inv3 = parseDecimalScaled(invRow?.invoicedQty ?? '0.000', QTY_SCALE_3, 'invoicedQty');
      const rem3 = disp3 > inv3 ? disp3 - inv3 : 0n;
      return {
        salesOrderItemId,
        eligibleQty: formatScaled(rem3, QTY_SCALE_3, 3),
        dispatchModuleImplemented: true,
        dispatchChallanId,
        dispatchChallanLineId: chLine.lineId,
      };
    }

    const [dispRow] = await db
      .select({
        dispatchedQty: sql<string>`COALESCE(SUM(${deliveryChallanLines.dispatchedQty}), 0)::text`,
        challanCount: sql<number>`COUNT(*)::int`,
      })
      .from(deliveryChallanLines)
      .innerJoin(deliveryChallans, eq(deliveryChallans.id, deliveryChallanLines.deliveryChallanId))
      .where(
        and(
          eq(deliveryChallans.organizationId, organizationId),
          eq(deliveryChallans.salesOrderId, salesOrderId),
          inArray(deliveryChallans.status, ['DISPATCHED', 'PARTIALLY_DELIVERED', 'DELIVERED']),
          eq(deliveryChallanLines.salesOrderItemId, salesOrderItemId),
        ),
      );

    if (!dispRow || dispRow.challanCount === 0) {
      return null;
    }

    const [invRow] = await db
      .select({
        invoicedQty: sql<string>`COALESCE(SUM(${salesInvoiceLines.quantity}), 0)::text`,
      })
      .from(salesInvoiceLines)
      .innerJoin(salesInvoices, eq(salesInvoices.id, salesInvoiceLines.salesInvoiceId))
      .where(
        and(
          eq(salesInvoiceLines.organizationId, organizationId),
          eq(salesInvoiceLines.salesOrderItemId, salesOrderItemId),
          ne(salesInvoices.status, 'CANCELLED'),
        ),
      );

    const disp3 = parseDecimalScaled(dispRow.dispatchedQty, QTY_SCALE_3, 'dispatchedQty');
    const inv3 = parseDecimalScaled(invRow?.invoicedQty ?? '0.000', QTY_SCALE_3, 'invoicedQty');
    const rem3 = disp3 > inv3 ? disp3 - inv3 : 0n;
    return {
      salesOrderItemId,
      eligibleQty: formatScaled(rem3, QTY_SCALE_3, 3),
      dispatchModuleImplemented: true,
      dispatchChallanId: null,
      dispatchChallanLineId: null,
    };
  },
};

export function createFinanceService(
  deps: {
    dispatchAdapter?: SalesInvoiceDispatchEligibilityAdapter;
    runTx?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  } = {},
) {
  const dispatchAdapter = deps.dispatchAdapter ?? defaultDispatchEligibilityAdapter;
  const runTx = deps.runTx ?? withTransaction;

  async function resolveOrg(actor: FinanceActorContext, tx?: DbExecutor) {
    return financeRepository.resolveOrganizationScope(actor.organizationId ?? null, tx);
  }

  return {
    async getLookups(actor: FinanceActorContext) {
      const org = await resolveOrg(actor);
      return financeRepository.getLookups(org.id);
    },

    async getEligibleSalesOrderLines(actor: FinanceActorContext, salesOrderId: string) {
      const org = await resolveOrg(actor);
      const db = getDb();
      const so = await financeRepository.findSalesOrderForInvoice(org.id, salesOrderId, db);
      if (!so) throw ApiError.notFound('Sales order not found');
      const invoicedMap = await financeRepository.getInvoicedQtyBySalesOrderItems(
        org.id,
        so.items.map((i) => i.id),
        null,
        db,
      );
      const items = so.items.map((i) => {
        const ordered3 = parseDecimalScaled(i.orderedQuantity, QTY_SCALE_3, 'orderedQuantity');
        const already3 = parseDecimalScaled(invoicedMap.get(i.id) ?? '0.000', QTY_SCALE_3, 'alreadyInvoiced');
        const remaining3 = ordered3 > already3 ? ordered3 - already3 : 0n;
        return {
          id: i.id,
          lineNumber: i.lineNumber,
          customerPartNumber: i.customerPartNumber,
          partName: i.partName,
          hsnSacCode: i.hsnSacCode,
          uom: i.uom,
          orderedQuantity: i.orderedQuantity,
          alreadyInvoicedQuantity: formatScaled(already3, QTY_SCALE_3, 3),
          remainingQuantity: formatScaled(remaining3, QTY_SCALE_3, 3),
          unitSellingPrice: i.unitSellingPrice,
          lineDiscountPct: i.lineDiscountPct,
          gstRatePct: i.gstRatePct,
        };
      });
      return {
        salesOrder: {
          id: so.header.id,
          salesOrderNumber: so.header.salesOrderNumber,
          customerId: so.header.customerId,
          customerName: so.header.customerNameSnapshot,
          currencyCode: so.header.currencyCode,
          exchangeRateToInr: so.header.exchangeRateToInr,
          placeOfSupplyState: so.header.placeOfSupplyState,
          status: so.header.status,
        },
        items,
      };
    },

    async getEligiblePurchaseOrderLines(actor: FinanceActorContext, purchaseOrderId: string) {
      const org = await resolveOrg(actor);
      const source = await financeRepository.findPurchaseSourceForInvoice(
        org.id,
        null,
        purchaseOrderId,
        getDb(),
      );
      if (!source.po) throw ApiError.notFound('Purchase order not found');
      const poLineMap = new Map(source.poLines.map((l) => [l.id, l]));
      const invoicedGrnMap = await financeRepository.getInvoicedQtyByGrnLines(
        org.id,
        source.grnLines.map((g) => g.grnLine.id),
        null,
        getDb(),
      );
      const eligibleGrns = source.grns.filter((g) =>
        ['PARTIALLY_ACCEPTED', 'ACCEPTED'].includes(g.status),
      );
      const lines = source.grnLines
        .filter((g) => ['PARTIALLY_ACCEPTED', 'ACCEPTED'].includes(g.grnStatus))
        .map((g) => {
          const poLine = poLineMap.get(g.grnLine.purchaseOrderLineId);
          const accepted4 = parseDecimalScaled(g.grnLine.acceptedQty, QTY_SCALE_4, 'acceptedQty');
          const already4 = parseDecimalScaled(
            invoicedGrnMap.get(g.grnLine.id) ?? '0.0000',
            QTY_SCALE_4,
            'alreadyInvoiced',
          );
          const eligible4 = accepted4 > already4 ? accepted4 - already4 : 0n;
          return {
            grnId: g.grnId,
            grnNumber: g.grnNumber,
            grnStatus: g.grnStatus,
            grnLineId: g.grnLine.id,
            purchaseOrderLineId: g.grnLine.purchaseOrderLineId,
            itemCode: poLine?.itemCodeSnapshot ?? '',
            itemName: poLine?.itemNameSnapshot ?? '',
            uom: poLine?.uom ?? 'NOS',
            poRate: poLine?.unitPrice ?? '0.0000',
            poTaxPct: poLine?.taxPct ?? '0.0000',
            acceptedQty: g.grnLine.acceptedQty,
            alreadyInvoicedQty: formatScaled(already4, QTY_SCALE_4, 4),
            eligibleQty: formatScaled(eligible4, QTY_SCALE_4, 4),
          };
        })
        .filter((l) => parseDecimalScaled(l.eligibleQty, QTY_SCALE_4, 'eligibleQty') > 0n);

      return {
        purchaseOrder: {
          id: source.po.id,
          poNumber: source.po.poNumber,
          vendorId: source.po.vendorId,
          vendorName: source.po.vendorNameSnapshot,
          currencyCode: source.po.currencyCode,
          status: source.po.status,
        },
        grns: eligibleGrns.map((g) => ({
          id: g.id,
          grnNumber: g.grnNumber,
          status: g.status,
          receivedDate: g.receivedDate,
        })),
        lines,
      };
    },

    async getDashboard(actor: FinanceActorContext) {
      const org = await resolveOrg(actor);
      const [receivables, payables] = await Promise.all([
        financeRepository.getReceivables(org.id),
        financeRepository.getPayables(org.id),
      ]);
      let totalReceivablesInr = 0n;
      for (const r of receivables) {
        const out4 = parseDecimalScaled(r.outstandingAmount, MONEY_SCALE, 'outstandingAmount');
        const fx6 = parseDecimalScaled(r.exchangeRateToInr ?? '1.000000', FX_SCALE, 'exchangeRateToInr');
        if (fx6 <= 0n) {
          throw ApiError.conflict(`Invalid exchangeRateToInr on sales invoice ${r.invoiceNumber}`);
        }
        totalReceivablesInr += divHalfUp(out4 * fx6, FX_DIVISOR);
      }
      let totalPayablesInr = 0n;
      for (const p of payables) {
        const out4 = parseDecimalScaled(p.outstandingAmount, MONEY_SCALE, 'outstandingAmount');
        const fx6 = parseDecimalScaled(p.exchangeRateToInr ?? '1.000000', FX_SCALE, 'exchangeRateToInr');
        if (fx6 <= 0n) {
          throw ApiError.conflict(`Invalid exchangeRateToInr on purchase invoice ${p.internalInvoiceNumber}`);
        }
        totalPayablesInr += divHalfUp(out4 * fx6, FX_DIVISOR);
      }
      return {
        openReceivableInvoices: receivables.length,
        totalReceivablesInr: formatScaled(totalReceivablesInr, MONEY_SCALE, 4),
        openPayableInvoices: payables.length,
        totalPayablesInr: formatScaled(totalPayablesInr, MONEY_SCALE, 4),
        dispatchIntegrationStatus: 'DEFERRED_MODULE_20_NOT_IMPLEMENTED',
        customerPortalIntegrationStatus: 'DEFERRED_MODULE_24_NOT_IMPLEMENTED',
      };
    },

    async listSalesInvoices(
      actor: FinanceActorContext,
      params: { page: number; limit: number; status?: string; search?: string },
    ) {
      const org = await resolveOrg(actor);
      return financeRepository.listSalesInvoices(org.id, params);
    },

    async getSalesInvoiceById(actor: FinanceActorContext, id: string) {
      const org = await resolveOrg(actor);
      const detail = await financeRepository.findSalesInvoiceById(org.id, id);
      if (!detail) throw ApiError.notFound('Sales invoice not found');
      return detail;
    },

    async createSalesInvoice(actor: FinanceActorContext, rawBody: unknown) {
      const input = createSalesInvoiceBodySchema.parse(rawBody);
      return runTx(async (tx) => {
        const org = await resolveOrg(actor, tx);
        if (input.idempotencyKey) {
          const [existing] = await tx
            .select({ id: salesInvoices.id })
            .from(salesInvoices)
            .where(
              and(
                eq(salesInvoices.organizationId, org.id),
                eq(salesInvoices.idempotencyKey, input.idempotencyKey),
              ),
            )
            .limit(1);
          if (existing) {
            return (await financeRepository.findSalesInvoiceById(org.id, existing.id, tx))!;
          }
        }

        await financeRepository.acquireAdvisoryLock(`fin-so:${org.id}:${input.salesOrderId}`, tx);

        const so = await financeRepository.findSalesOrderForInvoice(org.id, input.salesOrderId, tx);
        if (!so) throw ApiError.notFound('Sales order not found');
        if (!['CONFIRMED', 'PARTIALLY_COMPLETED', 'COMPLETED'].includes(so.header.status)) {
          throw ApiError.conflict(
            `Sales order ${so.header.salesOrderNumber} must be CONFIRMED, PARTIALLY_COMPLETED, or COMPLETED before invoicing (current: ${so.header.status})`,
          );
        }

        const [customer] = await tx
          .select()
          .from(customers)
          .where(eq(customers.id, so.header.customerId))
          .limit(1);
        if (!customer) throw ApiError.notFound('Customer not found');

        const soItemMap = new Map(so.items.map((i) => [i.id, i]));
        const invoicedQtyMap = await financeRepository.getInvoicedQtyBySalesOrderItems(
          org.id,
          so.items.map((i) => i.id),
          null,
          tx,
        );

        const seenSoItems = new Set<string>();
        const calcLines = [];
        const lineMeta: Array<{ salesOrderItemId: string; dispatchChallanLineId: string | null }> = [];

        for (let idx = 0; idx < input.lines.length; idx++) {
          const reqLine = input.lines[idx]!;
          if (seenSoItems.has(reqLine.salesOrderItemId)) {
            throw ApiError.badRequest('Duplicate salesOrderItemId in invoice lines');
          }
          seenSoItems.add(reqLine.salesOrderItemId);

          const soItem = soItemMap.get(reqLine.salesOrderItemId);
          if (!soItem) {
            throw ApiError.badRequest(`Sales order item ${reqLine.salesOrderItemId} does not belong to this sales order`);
          }

          const dispatchElig = await dispatchAdapter.getItemEligibility({
            organizationId: org.id,
            salesOrderId: so.header.id,
            salesOrderItemId: soItem.id,
            dispatchChallanId: input.dispatchChallanId ?? null,
          });

          const ordered3 = parseDecimalScaled(soItem.orderedQuantity, QTY_SCALE_3, 'orderedQuantity');
          const already3 = parseDecimalScaled(
            invoicedQtyMap.get(soItem.id) ?? '0.000',
            QTY_SCALE_3,
            'alreadyInvoiced',
          );
          const remaining3 = ordered3 > already3 ? ordered3 - already3 : 0n;
          const req3 = parseDecimalScaled(reqLine.quantity, QTY_SCALE_3, 'quantity');

          const effectiveLimit3 = dispatchElig
            ? parseDecimalScaled(dispatchElig.eligibleQty, QTY_SCALE_3, 'dispatchEligibleQty')
            : remaining3;

          if (req3 > effectiveLimit3 || req3 > remaining3) {
            throw ApiError.conflict(
              `Invoiced quantity (${reqLine.quantity}) exceeds eligible uninvoiced quantity (${formatScaled(remaining3, QTY_SCALE_3, 3)}) for ${soItem.partName}`,
            );
          }

          calcLines.push({
            lineNumber: idx + 1,
            description: `${soItem.customerPartNumber} — ${soItem.partName}`,
            hsnSacCode: reqLine.hsnSacCode ?? soItem.hsnSacCode ?? null,
            uom: soItem.uom,
            quantity: reqLine.quantity,
            unitPrice: soItem.unitSellingPrice,
            discountPct: soItem.lineDiscountPct,
            gstRatePct: reqLine.gstRatePct ?? soItem.gstRatePct,
          });
          lineMeta.push({
            salesOrderItemId: soItem.id,
            dispatchChallanLineId: dispatchElig?.dispatchChallanLineId ?? null,
          });
        }

        const currencyCode =
          input.currencyCode?.toUpperCase() ??
          (input.invoiceType === 'EXPORT_COMMERCIAL' ? 'USD' : so.header.currencyCode);
        const exchangeRateToInr =
          input.exchangeRateToInr ??
          (currencyCode === so.header.currencyCode
            ? so.header.exchangeRateToInr
            : currencyCode === 'INR'
              ? '1.000000'
              : null);
        if (!exchangeRateToInr) {
          throw ApiError.badRequest(
            `exchangeRateToInr is required for foreign-currency (${currencyCode}) invoices`,
          );
        }
        const placeOfSupplyState =
          input.placeOfSupplyState ?? so.header.placeOfSupplyState ?? customer.billingState ?? null;

        const calculated = calculateFinanceInvoiceTotals({
          mode: input.invoiceType,
          exportTaxTreatment:
            input.invoiceType === 'EXPORT_COMMERCIAL'
              ? input.exportTaxTreatment ?? 'LUT_ZERO_RATED'
              : null,
          issuerState: org.state ?? null,
          placeOfSupplyState,
          currencyCode,
          exchangeRateToInr,
          lines: calcLines,
        });

        const seq = await documentSequenceService.allocateNextNumber('INVOICE', { tx });
        const bankDetails = await financeRepository.getOrganizationBankDetails(org.id, tx);

        const [created] = await tx
          .insert(salesInvoices)
          .values({
            organizationId: org.id,
            invoiceNumber: seq.documentNumber,
            invoiceType: input.invoiceType,
            exportTaxTreatment:
              input.invoiceType === 'EXPORT_COMMERCIAL'
                ? input.exportTaxTreatment ?? 'LUT_ZERO_RATED'
                : null,
            status: 'DRAFT',
            customerId: so.header.customerId,
            salesOrderId: so.header.id,
            dispatchChallanId: input.dispatchChallanId ?? null,
            dispatchReference: input.dispatchReference ?? null,
            invoiceDate: input.invoiceDate,
            dueDate: input.dueDate ?? null,
            currencyCode: calculated.currencyCode,
            exchangeRateToInr: calculated.exchangeRateToInr,
            placeOfSupplyState,
            gstSupplyType: calculated.gstSupplyType,
            customerNameSnapshot: so.header.customerNameSnapshot,
            customerGstinSnapshot: so.header.customerGstinSnapshot,
            billingAddressSnapshot: so.header.billingAddressSnapshot,
            shippingAddressSnapshot: so.header.shippingAddressSnapshot,
            issuerLegalNameSnapshot: org.legalName,
            issuerGstinSnapshot: org.gstin,
            issuerStateSnapshot: org.state,
            issuerAddressSnapshot: {
              address: org.registeredAddress,
              city: org.city,
              state: org.state,
              country: org.country,
              postalCode: null,
            },
            bankDetailsSnapshot: bankDetails,
            subtotalAmount: calculated.subtotalAmount,
            discountAmount: calculated.discountAmount,
            taxableAmount: calculated.taxableAmount,
            cgstAmount: calculated.cgstAmount,
            sgstAmount: calculated.sgstAmount,
            igstAmount: calculated.igstAmount,
            taxAmount: calculated.taxAmount,
            roundingAdjustment: calculated.roundingAdjustment,
            grandTotal: calculated.grandTotal,
            paidAmount: '0.0000',
            outstandingAmount: calculated.grandTotal,
            calculationHash: calculated.calculationHash,
            idempotencyKey: input.idempotencyKey ?? null,
            notes: input.notes ?? null,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        await tx.insert(salesInvoiceLines).values(
          calculated.lines.map((l, i) => ({
            organizationId: org.id,
            salesInvoiceId: created!.id,
            lineNumber: l.lineNumber,
            salesOrderItemId: lineMeta[i]!.salesOrderItemId,
            dispatchChallanLineId: lineMeta[i]!.dispatchChallanLineId,
            itemDescription: l.description,
            hsnSacCode: l.hsnSacCode,
            uom: l.uom,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            discountPct: l.discountPct,
            discountAmount: l.discountAmount,
            taxableAmount: l.taxableAmount,
            gstRatePct: l.gstRatePct,
            cgstRatePct: l.cgstRatePct,
            sgstRatePct: l.sgstRatePct,
            igstRatePct: l.igstRatePct,
            cgstAmount: l.cgstAmount,
            sgstAmount: l.sgstAmount,
            igstAmount: l.igstAmount,
            taxAmount: l.taxAmount,
            lineTotal: l.lineTotal,
          })),
        );

        await financeRepository.appendHistory(
          {
            organizationId: org.id,
            invoiceScope: 'SALES',
            invoiceId: created!.id,
            fromStatus: null,
            toStatus: 'DRAFT',
            action: 'SALES_INVOICE_CREATED',
            actorUserId: actor.userId,
            notes: `Created from Sales Order ${so.header.salesOrderNumber}`,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'SALES_INVOICE_CREATED',
            module: 'finance',
            entityType: 'sales_invoice',
            entityId: created!.id,
            updatedValues: {
              invoiceNumber: created!.invoiceNumber,
              grandTotal: created!.grandTotal,
              currencyCode: created!.currencyCode,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return (await financeRepository.findSalesInvoiceById(org.id, created!.id, tx))!;
      });
    },

    async updateDraftSalesInvoice(actor: FinanceActorContext, id: string, rawBody: unknown) {
      const input = updateSalesInvoiceBodySchema.parse(rawBody);
      return runTx(async (tx) => {
        const org = await resolveOrg(actor, tx);
        const [locked] = await tx
          .select()
          .from(salesInvoices)
          .where(and(eq(salesInvoices.organizationId, org.id), eq(salesInvoices.id, id)))
          .for('update');
        if (!locked) throw ApiError.notFound('Sales invoice not found');
        if (locked.status !== 'DRAFT') {
          throw ApiError.conflict(`Only DRAFT sales invoices can be edited (current: ${locked.status})`);
        }

        const existingLines = await tx
          .select()
          .from(salesInvoiceLines)
          .where(eq(salesInvoiceLines.salesInvoiceId, id))
          .orderBy(salesInvoiceLines.lineNumber);

        const so = await financeRepository.findSalesOrderForInvoice(org.id, locked.salesOrderId, tx);
        if (!so) throw ApiError.notFound('Sales order not found');
        const soItemMap = new Map(so.items.map((i) => [i.id, i]));

        let nextLines = existingLines.map((l) => ({
          lineNumber: l.lineNumber,
          description: l.itemDescription,
          hsnSacCode: l.hsnSacCode,
          uom: l.uom,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discountPct: l.discountPct,
          gstRatePct: l.gstRatePct,
          salesOrderItemId: l.salesOrderItemId,
          dispatchChallanLineId: l.dispatchChallanLineId,
        }));

        if (input.lines) {
          await financeRepository.acquireAdvisoryLock(`fin-so:${org.id}:${locked.salesOrderId}`, tx);
          const invoicedQtyMap = await financeRepository.getInvoicedQtyBySalesOrderItems(
            org.id,
            so.items.map((i) => i.id),
            locked.id,
            tx,
          );
          nextLines = input.lines.map((reqLine, idx) => {
            const soItem = soItemMap.get(reqLine.salesOrderItemId);
            if (!soItem) {
              throw ApiError.badRequest(`Sales order item ${reqLine.salesOrderItemId} not found`);
            }
            const ordered3 = parseDecimalScaled(soItem.orderedQuantity, QTY_SCALE_3, 'orderedQuantity');
            const already3 = parseDecimalScaled(invoicedQtyMap.get(soItem.id) ?? '0.000', QTY_SCALE_3, 'already');
            const remaining3 = ordered3 > already3 ? ordered3 - already3 : 0n;
            const req3 = parseDecimalScaled(reqLine.quantity, QTY_SCALE_3, 'quantity');
            if (req3 > remaining3) {
              throw ApiError.conflict(`Invoiced quantity exceeds eligible quantity for ${soItem.partName}`);
            }
            return {
              lineNumber: idx + 1,
              description: `${soItem.customerPartNumber} — ${soItem.partName}`,
              hsnSacCode: reqLine.hsnSacCode ?? soItem.hsnSacCode ?? null,
              uom: soItem.uom,
              quantity: reqLine.quantity,
              unitPrice: soItem.unitSellingPrice,
              discountPct: soItem.lineDiscountPct,
              gstRatePct: reqLine.gstRatePct ?? soItem.gstRatePct,
              salesOrderItemId: soItem.id,
              dispatchChallanLineId: null,
            };
          });
        }

        const placeOfSupplyState =
          input.placeOfSupplyState !== undefined ? input.placeOfSupplyState : locked.placeOfSupplyState;
        const calculated = calculateFinanceInvoiceTotals({
          mode: locked.invoiceType,
          exportTaxTreatment:
            locked.invoiceType === 'EXPORT_COMMERCIAL'
              ? input.exportTaxTreatment ?? locked.exportTaxTreatment ?? 'LUT_ZERO_RATED'
              : null,
          issuerState: locked.issuerStateSnapshot,
          placeOfSupplyState,
          currencyCode: locked.currencyCode,
          exchangeRateToInr: input.exchangeRateToInr ?? locked.exchangeRateToInr,
          lines: nextLines,
        });

        await tx
          .update(salesInvoices)
          .set({
            invoiceDate: input.invoiceDate ?? locked.invoiceDate,
            dueDate: input.dueDate !== undefined ? input.dueDate : locked.dueDate,
            dispatchReference:
              input.dispatchReference !== undefined ? input.dispatchReference : locked.dispatchReference,
            placeOfSupplyState,
            gstSupplyType: calculated.gstSupplyType,
            exportTaxTreatment:
              locked.invoiceType === 'EXPORT_COMMERCIAL'
                ? input.exportTaxTreatment ?? locked.exportTaxTreatment ?? 'LUT_ZERO_RATED'
                : null,
            exchangeRateToInr: calculated.exchangeRateToInr,
            subtotalAmount: calculated.subtotalAmount,
            discountAmount: calculated.discountAmount,
            taxableAmount: calculated.taxableAmount,
            cgstAmount: calculated.cgstAmount,
            sgstAmount: calculated.sgstAmount,
            igstAmount: calculated.igstAmount,
            taxAmount: calculated.taxAmount,
            roundingAdjustment: calculated.roundingAdjustment,
            grandTotal: calculated.grandTotal,
            outstandingAmount: calculated.grandTotal,
            calculationHash: calculated.calculationHash,
            notes: input.notes !== undefined ? input.notes : locked.notes,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(salesInvoices.id, id));

        if (input.lines) {
          await tx.delete(salesInvoiceLines).where(eq(salesInvoiceLines.salesInvoiceId, id));
          await tx.insert(salesInvoiceLines).values(
            calculated.lines.map((l, i) => ({
              organizationId: org.id,
              salesInvoiceId: id,
              lineNumber: l.lineNumber,
              salesOrderItemId: nextLines[i]!.salesOrderItemId,
              dispatchChallanLineId: nextLines[i]!.dispatchChallanLineId,
              itemDescription: l.description,
              hsnSacCode: l.hsnSacCode,
              uom: l.uom,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              discountPct: l.discountPct,
              discountAmount: l.discountAmount,
              taxableAmount: l.taxableAmount,
              gstRatePct: l.gstRatePct,
              cgstRatePct: l.cgstRatePct,
              sgstRatePct: l.sgstRatePct,
              igstRatePct: l.igstRatePct,
              cgstAmount: l.cgstAmount,
              sgstAmount: l.sgstAmount,
              igstAmount: l.igstAmount,
              taxAmount: l.taxAmount,
              lineTotal: l.lineTotal,
            })),
          );
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'SALES_INVOICE_UPDATED',
            module: 'finance',
            entityType: 'sales_invoice',
            entityId: id,
            updatedValues: { grandTotal: calculated.grandTotal },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return (await financeRepository.findSalesInvoiceById(org.id, id, tx))!;
      });
    },

    async sendSalesInvoice(actor: FinanceActorContext, id: string) {
      return runTx(async (tx) => {
        const org = await resolveOrg(actor, tx);
        const [locked] = await tx
          .select()
          .from(salesInvoices)
          .where(and(eq(salesInvoices.organizationId, org.id), eq(salesInvoices.id, id)))
          .for('update');
        if (!locked) throw ApiError.notFound('Sales invoice not found');
        if (locked.status !== 'DRAFT') {
          throw ApiError.conflict(`Only DRAFT sales invoices can be sent (current: ${locked.status})`);
        }
        const now = new Date();
        await tx
          .update(salesInvoices)
          .set({ status: 'SENT', sentAt: now, sentBy: actor.userId, updatedBy: actor.userId, updatedAt: now })
          .where(eq(salesInvoices.id, id));

        await financeRepository.appendHistory(
          {
            organizationId: org.id,
            invoiceScope: 'SALES',
            invoiceId: id,
            fromStatus: 'DRAFT',
            toStatus: 'SENT',
            action: 'SALES_INVOICE_SENT',
            actorUserId: actor.userId,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'SALES_INVOICE_SENT',
            module: 'finance',
            entityType: 'sales_invoice',
            entityId: id,
            previousValues: { status: 'DRAFT' },
            updatedValues: { status: 'SENT' },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
        return (await financeRepository.findSalesInvoiceById(org.id, id, tx))!;
      });
    },

    async cancelSalesInvoice(actor: FinanceActorContext, id: string, rawBody: unknown) {
      const input = cancelInvoiceBodySchema.parse(rawBody);
      return runTx(async (tx) => {
        const org = await resolveOrg(actor, tx);
        const [locked] = await tx
          .select()
          .from(salesInvoices)
          .where(and(eq(salesInvoices.organizationId, org.id), eq(salesInvoices.id, id)))
          .for('update');
        if (!locked) throw ApiError.notFound('Sales invoice not found');
        if (!['DRAFT', 'SENT'].includes(locked.status)) {
          throw ApiError.conflict(`Cannot cancel sales invoice in status ${locked.status}`);
        }
        if (parseDecimalScaled(locked.paidAmount, MONEY_SCALE, 'paidAmount') > 0n) {
          throw ApiError.conflict('Cannot cancel a sales invoice with recorded payments');
        }
        const now = new Date();
        await tx
          .update(salesInvoices)
          .set({
            status: 'CANCELLED',
            cancelledAt: now,
            cancelledBy: actor.userId,
            cancellationReason: input.reason,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(salesInvoices.id, id));

        await financeRepository.appendHistory(
          {
            organizationId: org.id,
            invoiceScope: 'SALES',
            invoiceId: id,
            fromStatus: locked.status,
            toStatus: 'CANCELLED',
            action: 'SALES_INVOICE_CANCELLED',
            actorUserId: actor.userId,
            notes: input.reason,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'SALES_INVOICE_CANCELLED',
            module: 'finance',
            entityType: 'sales_invoice',
            entityId: id,
            previousValues: { status: locked.status },
            updatedValues: { status: 'CANCELLED', cancellationReason: input.reason },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
        return (await financeRepository.findSalesInvoiceById(org.id, id, tx))!;
      });
    },

    async getSalesInvoicePdf(actor: FinanceActorContext, id: string) {
      const detail = await this.getSalesInvoiceById(actor, id);
      const buffer = await financePdfService.renderSalesInvoicePdf(detail);
      return {
        filename: `${detail.header.invoiceNumber}.pdf`,
        buffer,
      };
    },

    // =========================================================================
    // MODULE 22B — PURCHASE INVOICING
    // =========================================================================
    async listPurchaseInvoices(
      actor: FinanceActorContext,
      params: { page: number; limit: number; status?: string; search?: string },
    ) {
      const org = await resolveOrg(actor);
      return financeRepository.listPurchaseInvoices(org.id, params);
    },

    async getPurchaseInvoiceById(actor: FinanceActorContext, id: string) {
      const org = await resolveOrg(actor);
      const detail = await financeRepository.findPurchaseInvoiceById(org.id, id);
      if (!detail) throw ApiError.notFound('Purchase invoice not found');
      return detail;
    },

    async createPurchaseInvoice(actor: FinanceActorContext, rawBody: unknown) {
      const input = createPurchaseInvoiceBodySchema.parse(rawBody);
      return runTx(async (tx) => {
        const org = await resolveOrg(actor, tx);
        if (input.idempotencyKey) {
          const [existing] = await tx
            .select({ id: purchaseInvoices.id })
            .from(purchaseInvoices)
            .where(
              and(
                eq(purchaseInvoices.organizationId, org.id),
                eq(purchaseInvoices.idempotencyKey, input.idempotencyKey),
              ),
            )
            .limit(1);
          if (existing) {
            return (await financeRepository.findPurchaseInvoiceById(org.id, existing.id, tx))!;
          }
        }

        await financeRepository.acquireAdvisoryLock(`fin-po:${org.id}:${input.purchaseOrderId}`, tx);

        // Duplicate vendor bill check
        const [dupBill] = await tx
          .select({ id: purchaseInvoices.id })
          .from(purchaseInvoices)
          .where(
            and(
              eq(purchaseInvoices.organizationId, org.id),
              eq(purchaseInvoices.vendorId, input.vendorId),
              ne(purchaseInvoices.status, 'CANCELLED'),
              sql`lower(btrim(${purchaseInvoices.vendorInvoiceNumber})) = lower(btrim(${input.vendorInvoiceNumber}))`,
            ),
          )
          .limit(1);
        if (dupBill) {
          throw ApiError.conflict(
            `Duplicate vendor invoice number "${input.vendorInvoiceNumber}" for this vendor`,
          );
        }

        const source = await financeRepository.findPurchaseSourceForInvoice(
          org.id,
          input.vendorId,
          input.purchaseOrderId,
          tx,
        );
        if (!source.vendor) throw ApiError.notFound('Vendor not found');
        if (!source.po) throw ApiError.notFound('Purchase order not found');
        if (source.po.vendorId !== input.vendorId) {
          throw ApiError.conflict('Purchase order does not belong to the specified vendor');
        }
        if (!['APPROVED', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED', 'CLOSED'].includes(source.po.status)) {
          throw ApiError.conflict(`Purchase order ${source.po.poNumber} is not approved/received`);
        }

        if (input.grnId) {
          const headerGrn = source.grns.find((g) => g.id === input.grnId);
          if (!headerGrn) {
            throw ApiError.badRequest('Specified GRN does not belong to this purchase order and organization');
          }
          if (headerGrn.vendorId !== input.vendorId) {
            throw ApiError.conflict('Specified GRN does not belong to the selected vendor');
          }
          if (!['PARTIALLY_ACCEPTED', 'ACCEPTED'].includes(headerGrn.status)) {
            throw ApiError.conflict(
              `GRN ${headerGrn.grnNumber} must pass QC (ACCEPTED or PARTIALLY_ACCEPTED) before invoicing (current: ${headerGrn.status})`,
            );
          }
        }

        const poLineMap = new Map(source.poLines.map((l) => [l.id, l]));
        const grnLineMap = new Map(source.grnLines.map((g) => [g.grnLine.id, g]));
        const invoicedGrnMap = await financeRepository.getInvoicedQtyByGrnLines(
          org.id,
          source.grnLines.map((g) => g.grnLine.id),
          null,
          tx,
        );

        const seenGrnLines = new Set<string>();
        const calcLines = [];
        const matchMeta: Array<{
          purchaseOrderLineId: string;
          grnLineId: string;
          poRateSnapshot: string;
          grnAcceptedQtySnapshot: string;
          hasRateMismatch: boolean;
          hasQtyMismatch: boolean;
          hasTaxMismatch: boolean;
        }> = [];
        let hasAnyMismatch = false;
        const mismatchReasons: string[] = [];

        for (let idx = 0; idx < input.lines.length; idx++) {
          const reqLine = input.lines[idx]!;
          if (seenGrnLines.has(reqLine.grnLineId)) {
            throw ApiError.badRequest('Duplicate grnLineId in purchase invoice lines');
          }
          seenGrnLines.add(reqLine.grnLineId);

          const poLine = poLineMap.get(reqLine.purchaseOrderLineId);
          if (!poLine) throw ApiError.badRequest(`PO line ${reqLine.purchaseOrderLineId} not found on PO`);
          const grnEntry = grnLineMap.get(reqLine.grnLineId);
          if (!grnEntry) throw ApiError.badRequest(`GRN line ${reqLine.grnLineId} not found for PO`);
          if (grnEntry.grnVendorId !== input.vendorId) {
            throw ApiError.conflict(`GRN ${grnEntry.grnNumber} does not belong to the specified vendor`);
          }
          if (input.grnId && grnEntry.grnId !== input.grnId) {
            throw ApiError.badRequest(`GRN line ${reqLine.grnLineId} does not belong to specified header GRN`);
          }
          if (grnEntry.grnLine.purchaseOrderLineId !== poLine.id) {
            throw ApiError.badRequest('GRN line does not match the specified PO line');
          }
          if (!['PARTIALLY_ACCEPTED', 'ACCEPTED'].includes(grnEntry.grnStatus)) {
            throw ApiError.conflict(
              `GRN ${grnEntry.grnNumber} must pass QC (ACCEPTED or PARTIALLY_ACCEPTED) before invoicing (current: ${grnEntry.grnStatus})`,
            );
          }

          const accepted4 = parseDecimalScaled(grnEntry.grnLine.acceptedQty, QTY_SCALE_4, 'acceptedQty');
          const already4 = parseDecimalScaled(
            invoicedGrnMap.get(grnEntry.grnLine.id) ?? '0.0000',
            QTY_SCALE_4,
            'alreadyInvoiced',
          );
          const eligible4 = accepted4 > already4 ? accepted4 - already4 : 0n;
          const req4 = parseDecimalScaled(reqLine.quantity, QTY_SCALE_4, 'quantity');
          if (req4 > eligible4) {
            throw ApiError.conflict(
              `Invoiced quantity (${reqLine.quantity}) exceeds QC-accepted eligible GRN quantity (${formatScaled(eligible4, QTY_SCALE_4, 4)}) on ${poLine.itemCodeSnapshot}`,
            );
          }

          const poRate4 = parseDecimalScaled(poLine.unitPrice, MONEY_SCALE, 'poUnitPrice');
          const billRate4 = parseDecimalScaled(reqLine.unitRate, MONEY_SCALE, 'unitRate');
          const hasRateMismatch = poRate4 !== billRate4;
          const hasQtyMismatch = false;
          const poTax4 = parseDecimalScaled(poLine.taxPct, MONEY_SCALE, 'poTaxPct');
          const billTax4 = parseDecimalScaled(reqLine.gstRatePct, MONEY_SCALE, 'gstRatePct');
          const hasTaxMismatch = poTax4 !== billTax4;

          if (hasRateMismatch) {
            hasAnyMismatch = true;
            mismatchReasons.push(
              `Line #${idx + 1} (${poLine.itemCodeSnapshot}): rate ${reqLine.unitRate} != PO rate ${poLine.unitPrice}`,
            );
          }
          if (hasTaxMismatch) {
            hasAnyMismatch = true;
            mismatchReasons.push(
              `Line #${idx + 1} (${poLine.itemCodeSnapshot}): GST ${reqLine.gstRatePct}% != PO tax ${poLine.taxPct}%`,
            );
          }

          calcLines.push({
            lineNumber: idx + 1,
            description: `${poLine.itemCodeSnapshot} — ${poLine.itemNameSnapshot}`,
            hsnSacCode: reqLine.hsnSacCode ?? null,
            uom: poLine.uom,
            quantity: reqLine.quantity,
            unitPrice: reqLine.unitRate,
            discountPct: reqLine.discountPct ?? '0.0000',
            gstRatePct: reqLine.gstRatePct,
          });
          matchMeta.push({
            purchaseOrderLineId: poLine.id,
            grnLineId: grnEntry.grnLine.id,
            poRateSnapshot: poLine.unitPrice,
            grnAcceptedQtySnapshot: grnEntry.grnLine.acceptedQty,
            hasRateMismatch,
            hasQtyMismatch,
            hasTaxMismatch,
          });
        }

        const placeOfSupplyState = input.placeOfSupplyState ?? org.state ?? source.vendorState ?? null;
        const calculated = calculateFinanceInvoiceTotals({
          mode: 'DOMESTIC_GST',
          issuerState: source.vendorState ?? org.state ?? null,
          placeOfSupplyState,
          currencyCode: input.currencyCode,
          exchangeRateToInr: input.exchangeRateToInr ?? '1.000000',
          lines: calcLines,
        });

        const seq = await documentSequenceService.allocateNextNumber('PURCHASE_INVOICE', { tx });
        const matchStatus = hasAnyMismatch ? 'MISMATCH_BLOCKED' : 'MATCHED';

        const [created] = await tx
          .insert(purchaseInvoices)
          .values({
            organizationId: org.id,
            internalInvoiceNumber: seq.documentNumber,
            vendorInvoiceNumber: input.vendorInvoiceNumber.trim(),
            vendorInvoiceDate: input.vendorInvoiceDate,
            dueDate: input.dueDate ?? null,
            status: 'DRAFT',
            matchStatus,
            mismatchNotes: mismatchReasons.length > 0 ? mismatchReasons.join('; ') : null,
            vendorId: source.vendor.id,
            purchaseOrderId: source.po.id,
            grnId: input.grnId ?? null,
            vendorCodeSnapshot: source.vendor.vendorCode,
            vendorNameSnapshot: source.vendor.displayName,
            vendorGstinSnapshot: source.vendor.gstin,
            currencyCode: calculated.currencyCode,
            exchangeRateToInr: calculated.exchangeRateToInr,
            placeOfSupplyState,
            gstSupplyType: calculated.gstSupplyType,
            subtotalAmount: calculated.subtotalAmount,
            discountAmount: calculated.discountAmount,
            taxableAmount: calculated.taxableAmount,
            cgstAmount: calculated.cgstAmount,
            sgstAmount: calculated.sgstAmount,
            igstAmount: calculated.igstAmount,
            taxAmount: calculated.taxAmount,
            roundingAdjustment: calculated.roundingAdjustment,
            grandTotal: calculated.grandTotal,
            paidAmount: '0.0000',
            outstandingAmount: calculated.grandTotal,
            calculationHash: calculated.calculationHash,
            supportingDocumentId: input.supportingDocumentId ?? null,
            idempotencyKey: input.idempotencyKey ?? null,
            notes: input.notes ?? null,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          })
          .returning();

        await tx.insert(purchaseInvoiceLines).values(
          calculated.lines.map((l, i) => ({
            organizationId: org.id,
            purchaseInvoiceId: created!.id,
            lineNumber: l.lineNumber,
            purchaseOrderLineId: matchMeta[i]!.purchaseOrderLineId,
            grnLineId: matchMeta[i]!.grnLineId,
            itemDescription: l.description,
            hsnSacCode: l.hsnSacCode,
            uom: l.uom,
            quantity: l.quantity,
            unitRate: l.unitPrice,
            discountPct: l.discountPct,
            discountAmount: l.discountAmount,
            taxableAmount: l.taxableAmount,
            gstRatePct: l.gstRatePct,
            cgstRatePct: l.cgstRatePct,
            sgstRatePct: l.sgstRatePct,
            igstRatePct: l.igstRatePct,
            cgstAmount: l.cgstAmount,
            sgstAmount: l.sgstAmount,
            igstAmount: l.igstAmount,
            taxAmount: l.taxAmount,
            lineTotal: l.lineTotal,
            poRateSnapshot: matchMeta[i]!.poRateSnapshot,
            grnAcceptedQtySnapshot: matchMeta[i]!.grnAcceptedQtySnapshot,
            hasRateMismatch: matchMeta[i]!.hasRateMismatch,
            hasQtyMismatch: matchMeta[i]!.hasQtyMismatch,
            hasTaxMismatch: matchMeta[i]!.hasTaxMismatch,
          })),
        );

        await financeRepository.appendHistory(
          {
            organizationId: org.id,
            invoiceScope: 'PURCHASE',
            invoiceId: created!.id,
            fromStatus: null,
            toStatus: 'DRAFT',
            action: 'PURCHASE_INVOICE_CREATED',
            actorUserId: actor.userId,
            notes: `PO ${source.po.poNumber} | Match: ${matchStatus}`,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PURCHASE_INVOICE_CREATED',
            module: 'finance',
            entityType: 'purchase_invoice',
            entityId: created!.id,
            updatedValues: {
              internalInvoiceNumber: created!.internalInvoiceNumber,
              vendorInvoiceNumber: created!.vendorInvoiceNumber,
              matchStatus,
              grandTotal: created!.grandTotal,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return (await financeRepository.findPurchaseInvoiceById(org.id, created!.id, tx))!;
      });
    },

    async updateDraftPurchaseInvoice(actor: FinanceActorContext, id: string, rawBody: unknown) {
      const input = updatePurchaseInvoiceBodySchema.parse(rawBody);
      return runTx(async (tx) => {
        const org = await resolveOrg(actor, tx);
        const [locked] = await tx
          .select()
          .from(purchaseInvoices)
          .where(and(eq(purchaseInvoices.organizationId, org.id), eq(purchaseInvoices.id, id)))
          .for('update');
        if (!locked) throw ApiError.notFound('Purchase invoice not found');
        if (locked.status !== 'DRAFT') {
          throw ApiError.conflict(`Only DRAFT purchase invoices can be edited (current: ${locked.status})`);
        }

        await financeRepository.acquireAdvisoryLock(`fin-po:${org.id}:${locked.purchaseOrderId}`, tx);

        const nextVendorInvoiceNumber = (input.vendorInvoiceNumber ?? locked.vendorInvoiceNumber).trim();
        const [dupBill] = await tx
          .select({ id: purchaseInvoices.id })
          .from(purchaseInvoices)
          .where(
            and(
              eq(purchaseInvoices.organizationId, org.id),
              eq(purchaseInvoices.vendorId, locked.vendorId),
              ne(purchaseInvoices.id, id),
              ne(purchaseInvoices.status, 'CANCELLED'),
              sql`lower(btrim(${purchaseInvoices.vendorInvoiceNumber})) = lower(btrim(${nextVendorInvoiceNumber}))`,
            ),
          )
          .limit(1);
        if (dupBill) {
          throw ApiError.conflict(
            `Duplicate vendor invoice number "${nextVendorInvoiceNumber}" for this vendor`,
          );
        }

        const source = await financeRepository.findPurchaseSourceForInvoice(
          org.id,
          locked.vendorId,
          locked.purchaseOrderId,
          tx,
        );
        if (!source.po) throw ApiError.notFound('Purchase order not found');

        const nextGrnId = input.grnId !== undefined ? input.grnId : locked.grnId;
        if (nextGrnId) {
          const headerGrn = source.grns.find((g) => g.id === nextGrnId);
          if (!headerGrn) {
            throw ApiError.badRequest('Specified GRN does not belong to this purchase order and organization');
          }
          if (headerGrn.vendorId !== locked.vendorId) {
            throw ApiError.conflict('Specified GRN does not belong to the selected vendor');
          }
          if (!['PARTIALLY_ACCEPTED', 'ACCEPTED'].includes(headerGrn.status)) {
            throw ApiError.conflict(`GRN ${headerGrn.grnNumber} must pass QC before invoicing`);
          }
        }

        const existingLines = await tx
          .select()
          .from(purchaseInvoiceLines)
          .where(eq(purchaseInvoiceLines.purchaseInvoiceId, id))
          .orderBy(purchaseInvoiceLines.lineNumber);

        const linesToProcess =
          input.lines ??
          existingLines.map((l) => ({
            purchaseOrderLineId: l.purchaseOrderLineId,
            grnLineId: l.grnLineId,
            quantity: l.quantity,
            unitRate: l.unitRate,
            discountPct: l.discountPct,
            gstRatePct: l.gstRatePct,
            hsnSacCode: l.hsnSacCode,
          }));

        const poLineMap = new Map(source.poLines.map((l) => [l.id, l]));
        const grnLineMap = new Map(source.grnLines.map((g) => [g.grnLine.id, g]));
        const invoicedGrnMap = await financeRepository.getInvoicedQtyByGrnLines(
          org.id,
          source.grnLines.map((g) => g.grnLine.id),
          id,
          tx,
        );

        const seenGrnLines = new Set<string>();
        const calcLines = [];
        const matchMeta: Array<{
          purchaseOrderLineId: string;
          grnLineId: string;
          poRateSnapshot: string;
          grnAcceptedQtySnapshot: string;
          hasRateMismatch: boolean;
          hasQtyMismatch: boolean;
          hasTaxMismatch: boolean;
        }> = [];
        let hasAnyMismatch = false;
        const mismatchReasons: string[] = [];

        for (let idx = 0; idx < linesToProcess.length; idx++) {
          const reqLine = linesToProcess[idx]!;
          if (seenGrnLines.has(reqLine.grnLineId)) {
            throw ApiError.badRequest('Duplicate grnLineId in purchase invoice lines');
          }
          seenGrnLines.add(reqLine.grnLineId);

          const poLine = poLineMap.get(reqLine.purchaseOrderLineId);
          if (!poLine) throw ApiError.badRequest(`PO line ${reqLine.purchaseOrderLineId} not found on PO`);
          const grnEntry = grnLineMap.get(reqLine.grnLineId);
          if (!grnEntry) throw ApiError.badRequest(`GRN line ${reqLine.grnLineId} not found for PO`);
          if (grnEntry.grnVendorId !== locked.vendorId) {
            throw ApiError.conflict(`GRN ${grnEntry.grnNumber} does not belong to the specified vendor`);
          }
          if (nextGrnId && grnEntry.grnId !== nextGrnId) {
            throw ApiError.badRequest(`GRN line ${reqLine.grnLineId} does not belong to specified header GRN`);
          }
          if (grnEntry.grnLine.purchaseOrderLineId !== poLine.id) {
            throw ApiError.badRequest('GRN line does not match the specified PO line');
          }
          if (!['PARTIALLY_ACCEPTED', 'ACCEPTED'].includes(grnEntry.grnStatus)) {
            throw ApiError.conflict(`GRN ${grnEntry.grnNumber} must pass QC before invoicing`);
          }

          const accepted4 = parseDecimalScaled(grnEntry.grnLine.acceptedQty, QTY_SCALE_4, 'acceptedQty');
          const already4 = parseDecimalScaled(
            invoicedGrnMap.get(grnEntry.grnLine.id) ?? '0.0000',
            QTY_SCALE_4,
            'alreadyInvoiced',
          );
          const eligible4 = accepted4 > already4 ? accepted4 - already4 : 0n;
          const req4 = parseDecimalScaled(reqLine.quantity, QTY_SCALE_4, 'quantity');
          if (req4 > eligible4) {
            throw ApiError.conflict(
              `Invoiced quantity (${reqLine.quantity}) exceeds QC-accepted eligible GRN quantity (${formatScaled(eligible4, QTY_SCALE_4, 4)})`,
            );
          }

          const poRate4 = parseDecimalScaled(poLine.unitPrice, MONEY_SCALE, 'poUnitPrice');
          const billRate4 = parseDecimalScaled(reqLine.unitRate, MONEY_SCALE, 'unitRate');
          const hasRateMismatch = poRate4 !== billRate4;
          const poTax4 = parseDecimalScaled(poLine.taxPct, MONEY_SCALE, 'poTaxPct');
          const billTax4 = parseDecimalScaled(reqLine.gstRatePct, MONEY_SCALE, 'gstRatePct');
          const hasTaxMismatch = poTax4 !== billTax4;

          if (hasRateMismatch) {
            hasAnyMismatch = true;
            mismatchReasons.push(
              `Line #${idx + 1} (${poLine.itemCodeSnapshot}): rate ${reqLine.unitRate} != PO rate ${poLine.unitPrice}`,
            );
          }
          if (hasTaxMismatch) {
            hasAnyMismatch = true;
            mismatchReasons.push(
              `Line #${idx + 1} (${poLine.itemCodeSnapshot}): GST ${reqLine.gstRatePct}% != PO tax ${poLine.taxPct}%`,
            );
          }

          calcLines.push({
            lineNumber: idx + 1,
            description: `${poLine.itemCodeSnapshot} — ${poLine.itemNameSnapshot}`,
            hsnSacCode: reqLine.hsnSacCode ?? null,
            uom: poLine.uom,
            quantity: reqLine.quantity,
            unitPrice: reqLine.unitRate,
            discountPct: reqLine.discountPct ?? '0.0000',
            gstRatePct: reqLine.gstRatePct,
          });
          matchMeta.push({
            purchaseOrderLineId: poLine.id,
            grnLineId: grnEntry.grnLine.id,
            poRateSnapshot: poLine.unitPrice,
            grnAcceptedQtySnapshot: grnEntry.grnLine.acceptedQty,
            hasRateMismatch,
            hasQtyMismatch: false,
            hasTaxMismatch,
          });
        }

        const placeOfSupplyState =
          input.placeOfSupplyState !== undefined ? input.placeOfSupplyState : locked.placeOfSupplyState;
        const currencyCode = (input.currencyCode ?? locked.currencyCode).toUpperCase();
        const exchangeRateToInr = input.exchangeRateToInr ?? locked.exchangeRateToInr;
        const calculated = calculateFinanceInvoiceTotals({
          mode: 'DOMESTIC_GST',
          issuerState: source.vendorState ?? org.state ?? null,
          placeOfSupplyState,
          currencyCode,
          exchangeRateToInr,
          lines: calcLines,
        });

        const matchStatus = hasAnyMismatch ? 'MISMATCH_BLOCKED' : 'MATCHED';
        await tx
          .update(purchaseInvoices)
          .set({
            vendorInvoiceNumber: nextVendorInvoiceNumber,
            vendorInvoiceDate: input.vendorInvoiceDate ?? locked.vendorInvoiceDate,
            dueDate: input.dueDate !== undefined ? input.dueDate : locked.dueDate,
            grnId: nextGrnId,
            matchStatus,
            mismatchNotes: mismatchReasons.length > 0 ? mismatchReasons.join('; ') : null,
            currencyCode: calculated.currencyCode,
            exchangeRateToInr: calculated.exchangeRateToInr,
            placeOfSupplyState,
            gstSupplyType: calculated.gstSupplyType,
            subtotalAmount: calculated.subtotalAmount,
            discountAmount: calculated.discountAmount,
            taxableAmount: calculated.taxableAmount,
            cgstAmount: calculated.cgstAmount,
            sgstAmount: calculated.sgstAmount,
            igstAmount: calculated.igstAmount,
            taxAmount: calculated.taxAmount,
            roundingAdjustment: calculated.roundingAdjustment,
            grandTotal: calculated.grandTotal,
            outstandingAmount: calculated.grandTotal,
            calculationHash: calculated.calculationHash,
            supportingDocumentId:
              input.supportingDocumentId !== undefined
                ? input.supportingDocumentId
                : locked.supportingDocumentId,
            notes: input.notes !== undefined ? input.notes : locked.notes,
            updatedBy: actor.userId,
            updatedAt: new Date(),
          })
          .where(eq(purchaseInvoices.id, id));

        await tx.delete(purchaseInvoiceLines).where(eq(purchaseInvoiceLines.purchaseInvoiceId, id));
        await tx.insert(purchaseInvoiceLines).values(
          calculated.lines.map((l, i) => ({
            organizationId: org.id,
            purchaseInvoiceId: id,
            lineNumber: l.lineNumber,
            purchaseOrderLineId: matchMeta[i]!.purchaseOrderLineId,
            grnLineId: matchMeta[i]!.grnLineId,
            itemDescription: l.description,
            hsnSacCode: l.hsnSacCode,
            uom: l.uom,
            quantity: l.quantity,
            unitRate: l.unitPrice,
            discountPct: l.discountPct,
            discountAmount: l.discountAmount,
            taxableAmount: l.taxableAmount,
            gstRatePct: l.gstRatePct,
            cgstRatePct: l.cgstRatePct,
            sgstRatePct: l.sgstRatePct,
            igstRatePct: l.igstRatePct,
            cgstAmount: l.cgstAmount,
            sgstAmount: l.sgstAmount,
            igstAmount: l.igstAmount,
            taxAmount: l.taxAmount,
            lineTotal: l.lineTotal,
            poRateSnapshot: matchMeta[i]!.poRateSnapshot,
            grnAcceptedQtySnapshot: matchMeta[i]!.grnAcceptedQtySnapshot,
            hasRateMismatch: matchMeta[i]!.hasRateMismatch,
            hasQtyMismatch: matchMeta[i]!.hasQtyMismatch,
            hasTaxMismatch: matchMeta[i]!.hasTaxMismatch,
          })),
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PURCHASE_INVOICE_UPDATED',
            module: 'finance',
            entityType: 'purchase_invoice',
            entityId: id,
            updatedValues: { matchStatus, grandTotal: calculated.grandTotal },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return (await financeRepository.findPurchaseInvoiceById(org.id, id, tx))!;
      });
    },

    async submitPurchaseInvoice(actor: FinanceActorContext, id: string) {
      return runTx(async (tx) => {
        const org = await resolveOrg(actor, tx);
        const [locked] = await tx
          .select()
          .from(purchaseInvoices)
          .where(and(eq(purchaseInvoices.organizationId, org.id), eq(purchaseInvoices.id, id)))
          .for('update');
        if (!locked) throw ApiError.notFound('Purchase invoice not found');
        if (locked.status !== 'DRAFT') {
          throw ApiError.conflict(`Only DRAFT purchase invoices can be submitted (current: ${locked.status})`);
        }
        const now = new Date();
        await tx
          .update(purchaseInvoices)
          .set({
            status: 'SUBMITTED',
            submittedAt: now,
            submittedBy: actor.userId,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(purchaseInvoices.id, id));

        await financeRepository.appendHistory(
          {
            organizationId: org.id,
            invoiceScope: 'PURCHASE',
            invoiceId: id,
            fromStatus: 'DRAFT',
            toStatus: 'SUBMITTED',
            action: 'PURCHASE_INVOICE_SUBMITTED',
            actorUserId: actor.userId,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PURCHASE_INVOICE_SUBMITTED',
            module: 'finance',
            entityType: 'purchase_invoice',
            entityId: id,
            previousValues: { status: 'DRAFT' },
            updatedValues: { status: 'SUBMITTED' },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
        return (await financeRepository.findPurchaseInvoiceById(org.id, id, tx))!;
      });
    },

    async approvePurchaseInvoice(actor: FinanceActorContext, id: string, rawBody: unknown) {
      const input = approvePurchaseInvoiceBodySchema.parse(rawBody ?? {});
      return runTx(async (tx) => {
        const org = await resolveOrg(actor, tx);
        const [locked] = await tx
          .select()
          .from(purchaseInvoices)
          .where(and(eq(purchaseInvoices.organizationId, org.id), eq(purchaseInvoices.id, id)))
          .for('update');
        if (!locked) throw ApiError.notFound('Purchase invoice not found');
        if (locked.status !== 'SUBMITTED') {
          throw ApiError.conflict(`Only SUBMITTED purchase invoices can be approved (current: ${locked.status})`);
        }

        const isSuperAdmin = actor.authenticatedUser?.roles.some((r) => r.code === 'SUPER_ADMIN') ?? false;
        if (!isSuperAdmin && (locked.createdBy === actor.userId || locked.submittedBy === actor.userId)) {
          throw ApiError.forbidden('Separation of duties: creator/submitter cannot approve purchase invoice');
        }

        let nextMatchStatus = locked.matchStatus;
        let varianceApprovedBy = locked.varianceApprovedBy;
        if (locked.matchStatus === 'MISMATCH_BLOCKED') {
          if (!input.overrideMismatch || !input.notes?.trim()) {
            throw ApiError.conflict(
              'Purchase invoice has PO/GRN rate or tax mismatches; explicit variance override with approval notes is required',
            );
          }
          nextMatchStatus = 'VARIANCE_APPROVED';
          varianceApprovedBy = actor.userId;
        }

        const now = new Date();
        await tx
          .update(purchaseInvoices)
          .set({
            status: 'APPROVED',
            matchStatus: nextMatchStatus,
            varianceApprovedBy,
            approvedAt: now,
            approvedBy: actor.userId,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(purchaseInvoices.id, id));

        await financeRepository.appendHistory(
          {
            organizationId: org.id,
            invoiceScope: 'PURCHASE',
            invoiceId: id,
            fromStatus: 'SUBMITTED',
            toStatus: 'APPROVED',
            action:
              nextMatchStatus === 'VARIANCE_APPROVED'
                ? 'PURCHASE_INVOICE_VARIANCE_APPROVED'
                : 'PURCHASE_INVOICE_APPROVED',
            actorUserId: actor.userId,
            notes: input.notes ?? null,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PURCHASE_INVOICE_APPROVED',
            module: 'finance',
            entityType: 'purchase_invoice',
            entityId: id,
            previousValues: { status: 'SUBMITTED', matchStatus: locked.matchStatus },
            updatedValues: { status: 'APPROVED', matchStatus: nextMatchStatus },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
        return (await financeRepository.findPurchaseInvoiceById(org.id, id, tx))!;
      });
    },

    async cancelPurchaseInvoice(actor: FinanceActorContext, id: string, rawBody: unknown) {
      const input = cancelInvoiceBodySchema.parse(rawBody);
      return runTx(async (tx) => {
        const org = await resolveOrg(actor, tx);
        const [locked] = await tx
          .select()
          .from(purchaseInvoices)
          .where(and(eq(purchaseInvoices.organizationId, org.id), eq(purchaseInvoices.id, id)))
          .for('update');
        if (!locked) throw ApiError.notFound('Purchase invoice not found');
        if (!['DRAFT', 'SUBMITTED', 'APPROVED'].includes(locked.status)) {
          throw ApiError.conflict(`Cannot cancel purchase invoice in status ${locked.status}`);
        }
        if (parseDecimalScaled(locked.paidAmount, MONEY_SCALE, 'paidAmount') > 0n) {
          throw ApiError.conflict('Cannot cancel a purchase invoice with recorded payments');
        }
        const now = new Date();
        await tx
          .update(purchaseInvoices)
          .set({
            status: 'CANCELLED',
            cancelledAt: now,
            cancelledBy: actor.userId,
            cancellationReason: input.reason,
            updatedBy: actor.userId,
            updatedAt: now,
          })
          .where(eq(purchaseInvoices.id, id));

        await financeRepository.appendHistory(
          {
            organizationId: org.id,
            invoiceScope: 'PURCHASE',
            invoiceId: id,
            fromStatus: locked.status,
            toStatus: 'CANCELLED',
            action: 'PURCHASE_INVOICE_CANCELLED',
            actorUserId: actor.userId,
            notes: input.reason,
          },
          tx,
        );

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'PURCHASE_INVOICE_CANCELLED',
            module: 'finance',
            entityType: 'purchase_invoice',
            entityId: id,
            previousValues: { status: locked.status },
            updatedValues: { status: 'CANCELLED', cancellationReason: input.reason },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
        return (await financeRepository.findPurchaseInvoiceById(org.id, id, tx))!;
      });
    },

    async getPurchaseInvoicePdf(actor: FinanceActorContext, id: string) {
      const detail = await this.getPurchaseInvoiceById(actor, id);
      const buffer = await financePdfService.renderPurchaseInvoiceRecordPdf(detail);
      return {
        filename: `${detail.header.internalInvoiceNumber}.pdf`,
        buffer,
      };
    },

    // =========================================================================
    // PAYMENTS & ALLOCATIONS
    // =========================================================================
    async listSalesPayments(actor: FinanceActorContext, page: number, limit: number) {
      const org = await resolveOrg(actor);
      return financeRepository.listSalesPayments(org.id, page, limit);
    },

    async listVendorPayments(actor: FinanceActorContext, page: number, limit: number) {
      const org = await resolveOrg(actor);
      return financeRepository.listVendorPayments(org.id, page, limit);
    },

    async getReceivables(actor: FinanceActorContext) {
      const org = await resolveOrg(actor);
      return financeRepository.getReceivables(org.id);
    },

    async getPayables(actor: FinanceActorContext) {
      const org = await resolveOrg(actor);
      return financeRepository.getPayables(org.id);
    },

    async recordSalesPayment(actor: FinanceActorContext, rawBody: unknown) {
      const input = recordPaymentBodySchema.parse(rawBody);
      return runTx(async (tx) => {
        const org = await resolveOrg(actor, tx);
        if (input.idempotencyKey) {
          const [existing] = await tx
            .select()
            .from(salesPayments)
            .where(
              and(
                eq(salesPayments.organizationId, org.id),
                eq(salesPayments.idempotencyKey, input.idempotencyKey),
              ),
            )
            .limit(1);
          if (existing) return existing;
        }

        const refNormalized = input.referenceNumber.trim().toLowerCase();
        await financeRepository.acquireAdvisoryLock(
          `fin-spay:${org.id}:${input.partyId}:${input.paymentMethod}:${refNormalized}`,
          tx,
        );
        const [dupRef] = await tx
          .select({ id: salesPayments.id })
          .from(salesPayments)
          .where(
            and(
              eq(salesPayments.organizationId, org.id),
              eq(salesPayments.customerId, input.partyId),
              eq(salesPayments.paymentMethod, input.paymentMethod),
              eq(salesPayments.status, 'ACTIVE'),
              sql`lower(btrim(${salesPayments.referenceNumber})) = ${refNormalized}`,
            ),
          )
          .limit(1);
        if (dupRef) {
          throw ApiError.conflict(
            `Duplicate active customer payment reference "${input.referenceNumber}" for ${input.paymentMethod}`,
          );
        }

        const total4 = parseDecimalScaled(input.totalAmount, MONEY_SCALE, 'totalAmount');
        let allocSum4 = 0n;
        const seenInv = new Set<string>();
        for (const a of input.allocations) {
          if (seenInv.has(a.invoiceId)) {
            throw ApiError.badRequest('Duplicate invoiceId in payment allocations');
          }
          seenInv.add(a.invoiceId);
          allocSum4 += parseDecimalScaled(a.allocatedAmount, MONEY_SCALE, 'allocatedAmount');
        }
        if (allocSum4 > total4) {
          throw ApiError.badRequest('Total allocated amount exceeds payment totalAmount');
        }

        const sortedIds = [...seenInv].sort();
        const lockedInvoices = await tx
          .select()
          .from(salesInvoices)
          .where(and(eq(salesInvoices.organizationId, org.id), inArray(salesInvoices.id, sortedIds)))
          .orderBy(salesInvoices.id)
          .for('update');
        if (lockedInvoices.length !== sortedIds.length) {
          throw ApiError.notFound('One or more target sales invoices not found');
        }

        const invMap = new Map(lockedInvoices.map((i) => [i.id, i]));
        await financeRepository.setPaymentAllocationContext(tx);

        const seq = await documentSequenceService.allocateNextNumber('CUSTOMER_PAYMENT', { tx });
        const [payment] = await tx
          .insert(salesPayments)
          .values({
            organizationId: org.id,
            paymentNumber: seq.documentNumber,
            customerId: input.partyId,
            paymentDate: input.paymentDate,
            currencyCode: input.currencyCode.toUpperCase(),
            exchangeRateToInr: input.exchangeRateToInr ?? '1.000000',
            totalAmount: input.totalAmount,
            allocatedAmount: formatScaled(allocSum4, MONEY_SCALE, 4),
            paymentMethod: input.paymentMethod,
            referenceNumber: input.referenceNumber,
            bankAccountLabel: input.bankAccountLabel ?? null,
            notes: input.notes ?? null,
            idempotencyKey: input.idempotencyKey ?? null,
            createdBy: actor.userId,
          })
          .returning();

        for (const a of input.allocations) {
          const inv = invMap.get(a.invoiceId)!;
          if (inv.customerId !== input.partyId) {
            throw ApiError.conflict(`Invoice ${inv.invoiceNumber} does not belong to specified customer`);
          }
          if (!['SENT', 'PARTIALLY_PAID'].includes(inv.status)) {
            throw ApiError.conflict(`Invoice ${inv.invoiceNumber} in status ${inv.status} cannot accept payment`);
          }
          const alloc4 = parseDecimalScaled(a.allocatedAmount, MONEY_SCALE, 'allocatedAmount');
          const out4 = parseDecimalScaled(inv.outstandingAmount, MONEY_SCALE, 'outstandingAmount');
          const paid4 = parseDecimalScaled(inv.paidAmount, MONEY_SCALE, 'paidAmount');
          if (alloc4 > out4) {
            throw ApiError.conflict(
              `Allocation (${a.allocatedAmount}) exceeds outstanding balance (${inv.outstandingAmount}) on ${inv.invoiceNumber}`,
            );
          }

          const nextPaid4 = paid4 + alloc4;
          const nextOut4 = out4 - alloc4;
          const nextStatus = nextOut4 === 0n ? 'PAID' : 'PARTIALLY_PAID';

          await tx.insert(salesPaymentAllocations).values({
            organizationId: org.id,
            salesPaymentId: payment!.id,
            salesInvoiceId: inv.id,
            allocatedAmount: a.allocatedAmount,
            createdBy: actor.userId,
          });

          await tx
            .update(salesInvoices)
            .set({
              paidAmount: formatScaled(nextPaid4, MONEY_SCALE, 4),
              outstandingAmount: formatScaled(nextOut4, MONEY_SCALE, 4),
              status: nextStatus,
              updatedBy: actor.userId,
              updatedAt: new Date(),
            })
            .where(eq(salesInvoices.id, inv.id));

          await financeRepository.appendHistory(
            {
              organizationId: org.id,
              invoiceScope: 'SALES',
              invoiceId: inv.id,
              fromStatus: inv.status,
              toStatus: nextStatus,
              action: 'SALES_PAYMENT_ALLOCATED',
              actorUserId: actor.userId,
              notes: `Payment ${payment!.paymentNumber} (${input.paymentMethod} ${input.referenceNumber}): ${a.allocatedAmount}`,
            },
            tx,
          );
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'CUSTOMER_PAYMENT_RECORDED',
            module: 'finance',
            entityType: 'sales_payment',
            entityId: payment!.id,
            updatedValues: {
              paymentNumber: payment!.paymentNumber,
              totalAmount: payment!.totalAmount,
              allocatedAmount: payment!.allocatedAmount,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return payment!;
      });
    },

    async reverseSalesPayment(actor: FinanceActorContext, id: string, rawBody: unknown) {
      const input = reversePaymentBodySchema.parse(rawBody);
      return runTx(async (tx) => {
        const org = await resolveOrg(actor, tx);
        const [lockedPay] = await tx
          .select()
          .from(salesPayments)
          .where(and(eq(salesPayments.organizationId, org.id), eq(salesPayments.id, id)))
          .for('update');
        if (!lockedPay) throw ApiError.notFound('Customer payment not found');
        if (lockedPay.status === 'REVERSED') {
          throw ApiError.conflict(`Customer payment ${lockedPay.paymentNumber} is already reversed`);
        }

        const allocs = await tx
          .select()
          .from(salesPaymentAllocations)
          .where(eq(salesPaymentAllocations.salesPaymentId, id));

        const sortedInvIds = [...new Set(allocs.map((a) => a.salesInvoiceId))].sort();
        const lockedInvoices =
          sortedInvIds.length > 0
            ? await tx
                .select()
                .from(salesInvoices)
                .where(and(eq(salesInvoices.organizationId, org.id), inArray(salesInvoices.id, sortedInvIds)))
                .orderBy(salesInvoices.id)
                .for('update')
            : [];
        const invMap = new Map(lockedInvoices.map((i) => [i.id, i]));

        await financeRepository.setPaymentAllocationContext(tx);
        const now = new Date();
        const [reversedPay] = await tx
          .update(salesPayments)
          .set({
            status: 'REVERSED',
            reversedAt: now,
            reversedBy: actor.userId,
            reversalReason: input.reason,
          })
          .where(eq(salesPayments.id, id))
          .returning();

        for (const a of allocs) {
          const inv = invMap.get(a.salesInvoiceId);
          if (!inv) continue;
          const alloc4 = parseDecimalScaled(a.allocatedAmount, MONEY_SCALE, 'allocatedAmount');
          const paid4 = parseDecimalScaled(inv.paidAmount, MONEY_SCALE, 'paidAmount');
          const out4 = parseDecimalScaled(inv.outstandingAmount, MONEY_SCALE, 'outstandingAmount');
          const nextPaid4 = paid4 > alloc4 ? paid4 - alloc4 : 0n;
          const nextOut4 = out4 + alloc4;
          const nextStatus = nextPaid4 === 0n ? 'SENT' : 'PARTIALLY_PAID';

          await tx
            .update(salesInvoices)
            .set({
              paidAmount: formatScaled(nextPaid4, MONEY_SCALE, 4),
              outstandingAmount: formatScaled(nextOut4, MONEY_SCALE, 4),
              status: nextStatus,
              updatedBy: actor.userId,
              updatedAt: now,
            })
            .where(eq(salesInvoices.id, inv.id));

          await financeRepository.appendHistory(
            {
              organizationId: org.id,
              invoiceScope: 'SALES',
              invoiceId: inv.id,
              fromStatus: inv.status,
              toStatus: nextStatus,
              action: 'SALES_PAYMENT_REVERSED',
              actorUserId: actor.userId,
              notes: `Reversed ${lockedPay.paymentNumber} (${a.allocatedAmount}): ${input.reason}`,
            },
            tx,
          );
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'CUSTOMER_PAYMENT_REVERSED',
            module: 'finance',
            entityType: 'sales_payment',
            entityId: id,
            previousValues: { status: 'ACTIVE' },
            updatedValues: { status: 'REVERSED', reversalReason: input.reason },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return reversedPay!;
      });
    },

    async recordVendorPayment(actor: FinanceActorContext, rawBody: unknown) {
      const input = recordPaymentBodySchema.parse(rawBody);
      return runTx(async (tx) => {
        const org = await resolveOrg(actor, tx);
        if (input.idempotencyKey) {
          const [existing] = await tx
            .select()
            .from(vendorPayments)
            .where(
              and(
                eq(vendorPayments.organizationId, org.id),
                eq(vendorPayments.idempotencyKey, input.idempotencyKey),
              ),
            )
            .limit(1);
          if (existing) return existing;
        }

        const refNormalized = input.referenceNumber.trim().toLowerCase();
        await financeRepository.acquireAdvisoryLock(
          `fin-vpay:${org.id}:${input.partyId}:${input.paymentMethod}:${refNormalized}`,
          tx,
        );
        const [dupRef] = await tx
          .select({ id: vendorPayments.id })
          .from(vendorPayments)
          .where(
            and(
              eq(vendorPayments.organizationId, org.id),
              eq(vendorPayments.vendorId, input.partyId),
              eq(vendorPayments.paymentMethod, input.paymentMethod),
              eq(vendorPayments.status, 'ACTIVE'),
              sql`lower(btrim(${vendorPayments.referenceNumber})) = ${refNormalized}`,
            ),
          )
          .limit(1);
        if (dupRef) {
          throw ApiError.conflict(
            `Duplicate active vendor payment reference "${input.referenceNumber}" for ${input.paymentMethod}`,
          );
        }

        const total4 = parseDecimalScaled(input.totalAmount, MONEY_SCALE, 'totalAmount');
        let allocSum4 = 0n;
        const seenInv = new Set<string>();
        for (const a of input.allocations) {
          if (seenInv.has(a.invoiceId)) {
            throw ApiError.badRequest('Duplicate invoiceId in payment allocations');
          }
          seenInv.add(a.invoiceId);
          allocSum4 += parseDecimalScaled(a.allocatedAmount, MONEY_SCALE, 'allocatedAmount');
        }
        if (allocSum4 > total4) {
          throw ApiError.badRequest('Total allocated amount exceeds payment totalAmount');
        }

        const sortedIds = [...seenInv].sort();
        const lockedInvoices = await tx
          .select()
          .from(purchaseInvoices)
          .where(and(eq(purchaseInvoices.organizationId, org.id), inArray(purchaseInvoices.id, sortedIds)))
          .orderBy(purchaseInvoices.id)
          .for('update');
        if (lockedInvoices.length !== sortedIds.length) {
          throw ApiError.notFound('One or more target purchase invoices not found');
        }

        const invMap = new Map(lockedInvoices.map((i) => [i.id, i]));
        await financeRepository.setPaymentAllocationContext(tx);

        const seq = await documentSequenceService.allocateNextNumber('VENDOR_PAYMENT', { tx });
        const [payment] = await tx
          .insert(vendorPayments)
          .values({
            organizationId: org.id,
            paymentNumber: seq.documentNumber,
            vendorId: input.partyId,
            paymentDate: input.paymentDate,
            currencyCode: input.currencyCode.toUpperCase(),
            exchangeRateToInr: input.exchangeRateToInr ?? '1.000000',
            totalAmount: input.totalAmount,
            allocatedAmount: formatScaled(allocSum4, MONEY_SCALE, 4),
            paymentMethod: input.paymentMethod,
            referenceNumber: input.referenceNumber,
            bankAccountLabel: input.bankAccountLabel ?? null,
            notes: input.notes ?? null,
            idempotencyKey: input.idempotencyKey ?? null,
            createdBy: actor.userId,
          })
          .returning();

        for (const a of input.allocations) {
          const inv = invMap.get(a.invoiceId)!;
          if (inv.vendorId !== input.partyId) {
            throw ApiError.conflict(`Invoice ${inv.internalInvoiceNumber} does not belong to specified vendor`);
          }
          if (!['APPROVED', 'PARTIALLY_PAID'].includes(inv.status)) {
            throw ApiError.conflict(`Invoice ${inv.internalInvoiceNumber} in status ${inv.status} cannot accept payment`);
          }
          const alloc4 = parseDecimalScaled(a.allocatedAmount, MONEY_SCALE, 'allocatedAmount');
          const out4 = parseDecimalScaled(inv.outstandingAmount, MONEY_SCALE, 'outstandingAmount');
          const paid4 = parseDecimalScaled(inv.paidAmount, MONEY_SCALE, 'paidAmount');
          if (alloc4 > out4) {
            throw ApiError.conflict(
              `Allocation (${a.allocatedAmount}) exceeds outstanding balance (${inv.outstandingAmount}) on ${inv.internalInvoiceNumber}`,
            );
          }

          const nextPaid4 = paid4 + alloc4;
          const nextOut4 = out4 - alloc4;
          const nextStatus = nextOut4 === 0n ? 'PAID' : 'PARTIALLY_PAID';

          await tx.insert(vendorPaymentAllocations).values({
            organizationId: org.id,
            vendorPaymentId: payment!.id,
            purchaseInvoiceId: inv.id,
            allocatedAmount: a.allocatedAmount,
            createdBy: actor.userId,
          });

          await tx
            .update(purchaseInvoices)
            .set({
              paidAmount: formatScaled(nextPaid4, MONEY_SCALE, 4),
              outstandingAmount: formatScaled(nextOut4, MONEY_SCALE, 4),
              status: nextStatus,
              updatedBy: actor.userId,
              updatedAt: new Date(),
            })
            .where(eq(purchaseInvoices.id, inv.id));

          await financeRepository.appendHistory(
            {
              organizationId: org.id,
              invoiceScope: 'PURCHASE',
              invoiceId: inv.id,
              fromStatus: inv.status,
              toStatus: nextStatus,
              action: 'VENDOR_PAYMENT_ALLOCATED',
              actorUserId: actor.userId,
              notes: `Payment ${payment!.paymentNumber} (${input.paymentMethod} ${input.referenceNumber}): ${a.allocatedAmount}`,
            },
            tx,
          );
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'VENDOR_PAYMENT_RECORDED',
            module: 'finance',
            entityType: 'vendor_payment',
            entityId: payment!.id,
            updatedValues: {
              paymentNumber: payment!.paymentNumber,
              totalAmount: payment!.totalAmount,
              allocatedAmount: payment!.allocatedAmount,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return payment!;
      });
    },

    async reverseVendorPayment(actor: FinanceActorContext, id: string, rawBody: unknown) {
      const input = reversePaymentBodySchema.parse(rawBody);
      return runTx(async (tx) => {
        const org = await resolveOrg(actor, tx);
        const [lockedPay] = await tx
          .select()
          .from(vendorPayments)
          .where(and(eq(vendorPayments.organizationId, org.id), eq(vendorPayments.id, id)))
          .for('update');
        if (!lockedPay) throw ApiError.notFound('Vendor payment not found');
        if (lockedPay.status === 'REVERSED') {
          throw ApiError.conflict(`Vendor payment ${lockedPay.paymentNumber} is already reversed`);
        }

        const allocs = await tx
          .select()
          .from(vendorPaymentAllocations)
          .where(eq(vendorPaymentAllocations.vendorPaymentId, id));

        const sortedInvIds = [...new Set(allocs.map((a) => a.purchaseInvoiceId))].sort();
        const lockedInvoices =
          sortedInvIds.length > 0
            ? await tx
                .select()
                .from(purchaseInvoices)
                .where(and(eq(purchaseInvoices.organizationId, org.id), inArray(purchaseInvoices.id, sortedInvIds)))
                .orderBy(purchaseInvoices.id)
                .for('update')
            : [];
        const invMap = new Map(lockedInvoices.map((i) => [i.id, i]));

        await financeRepository.setPaymentAllocationContext(tx);
        const now = new Date();
        const [reversedPay] = await tx
          .update(vendorPayments)
          .set({
            status: 'REVERSED',
            reversedAt: now,
            reversedBy: actor.userId,
            reversalReason: input.reason,
          })
          .where(eq(vendorPayments.id, id))
          .returning();

        for (const a of allocs) {
          const inv = invMap.get(a.purchaseInvoiceId);
          if (!inv) continue;
          const alloc4 = parseDecimalScaled(a.allocatedAmount, MONEY_SCALE, 'allocatedAmount');
          const paid4 = parseDecimalScaled(inv.paidAmount, MONEY_SCALE, 'paidAmount');
          const out4 = parseDecimalScaled(inv.outstandingAmount, MONEY_SCALE, 'outstandingAmount');
          const nextPaid4 = paid4 > alloc4 ? paid4 - alloc4 : 0n;
          const nextOut4 = out4 + alloc4;
          const nextStatus = nextPaid4 === 0n ? 'APPROVED' : 'PARTIALLY_PAID';

          await tx
            .update(purchaseInvoices)
            .set({
              paidAmount: formatScaled(nextPaid4, MONEY_SCALE, 4),
              outstandingAmount: formatScaled(nextOut4, MONEY_SCALE, 4),
              status: nextStatus,
              updatedBy: actor.userId,
              updatedAt: now,
            })
            .where(eq(purchaseInvoices.id, inv.id));

          await financeRepository.appendHistory(
            {
              organizationId: org.id,
              invoiceScope: 'PURCHASE',
              invoiceId: inv.id,
              fromStatus: inv.status,
              toStatus: nextStatus,
              action: 'VENDOR_PAYMENT_REVERSED',
              actorUserId: actor.userId,
              notes: `Reversed ${lockedPay.paymentNumber} (${a.allocatedAmount}): ${input.reason}`,
            },
            tx,
          );
        }

        await auditLogService.record(
          {
            actorUserId: actor.userId,
            action: 'VENDOR_PAYMENT_REVERSED',
            module: 'finance',
            entityType: 'vendor_payment',
            entityId: id,
            previousValues: { status: 'ACTIVE' },
            updatedValues: { status: 'REVERSED', reversalReason: input.reason },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return reversedPay!;
      });
    },
  };
}

export const financeService = createFinanceService();
