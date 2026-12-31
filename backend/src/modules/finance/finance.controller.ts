import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { financeService, type FinanceActorContext } from './finance.service.js';
import { listFinanceQuerySchema } from './finance.validation.js';

function getActor(req: Request): FinanceActorContext {
  if (!req.user) throw ApiError.unauthorized('Authentication required');
  return {
    userId: req.user.id,
    organizationId: (req.user as { organizationId?: string | null }).organizationId ?? null,
    authenticatedUser: req.user,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'] ?? null,
  };
}

export const financeController = {
  getDashboard: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.getDashboard(getActor(req));
    res.json({ success: true, data });
  }),

  getLookups: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.getLookups(getActor(req));
    res.json({ success: true, data });
  }),

  getEligibleSalesOrderLines: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.getEligibleSalesOrderLines(getActor(req), String(req.params.id));
    res.json({ success: true, data });
  }),

  getEligiblePurchaseOrderLines: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.getEligiblePurchaseOrderLines(getActor(req), String(req.params.id));
    res.json({ success: true, data });
  }),

  listSalesInvoices: asyncHandler(async (req: Request, res: Response) => {
    const q = listFinanceQuerySchema.parse(req.query);
    const result = await financeService.listSalesInvoices(getActor(req), q);
    res.json({
      success: true,
      data: result.items,
      meta: {
        page: q.page,
        limit: q.limit,
        total: result.total,
        totalPages: Math.max(1, Math.ceil(result.total / q.limit)),
      },
    });
  }),

  getSalesInvoiceById: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.getSalesInvoiceById(getActor(req), String(req.params.id));
    res.json({ success: true, data });
  }),

  createSalesInvoice: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.createSalesInvoice(getActor(req), req.body);
    res.status(201).json({ success: true, data });
  }),

  updateDraftSalesInvoice: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.updateDraftSalesInvoice(
      getActor(req),
      String(req.params.id),
      req.body,
    );
    res.json({ success: true, data });
  }),

  sendSalesInvoice: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.sendSalesInvoice(getActor(req), String(req.params.id));
    res.json({ success: true, data });
  }),

  cancelSalesInvoice: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.cancelSalesInvoice(
      getActor(req),
      String(req.params.id),
      req.body,
    );
    res.json({ success: true, data });
  }),

  getSalesInvoicePdf: asyncHandler(async (req: Request, res: Response) => {
    const { filename, buffer } = await financeService.getSalesInvoicePdf(
      getActor(req),
      String(req.params.id),
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  }),

  listPurchaseInvoices: asyncHandler(async (req: Request, res: Response) => {
    const q = listFinanceQuerySchema.parse(req.query);
    const result = await financeService.listPurchaseInvoices(getActor(req), q);
    res.json({
      success: true,
      data: result.items,
      meta: {
        page: q.page,
        limit: q.limit,
        total: result.total,
        totalPages: Math.max(1, Math.ceil(result.total / q.limit)),
      },
    });
  }),

  getPurchaseInvoiceById: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.getPurchaseInvoiceById(getActor(req), String(req.params.id));
    res.json({ success: true, data });
  }),

  createPurchaseInvoice: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.createPurchaseInvoice(getActor(req), req.body);
    res.status(201).json({ success: true, data });
  }),

  updateDraftPurchaseInvoice: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.updateDraftPurchaseInvoice(
      getActor(req),
      String(req.params.id),
      req.body,
    );
    res.json({ success: true, data });
  }),

  submitPurchaseInvoice: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.submitPurchaseInvoice(getActor(req), String(req.params.id));
    res.json({ success: true, data });
  }),

  approvePurchaseInvoice: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.approvePurchaseInvoice(
      getActor(req),
      String(req.params.id),
      req.body,
    );
    res.json({ success: true, data });
  }),

  cancelPurchaseInvoice: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.cancelPurchaseInvoice(
      getActor(req),
      String(req.params.id),
      req.body,
    );
    res.json({ success: true, data });
  }),

  getPurchaseInvoicePdf: asyncHandler(async (req: Request, res: Response) => {
    const { filename, buffer } = await financeService.getPurchaseInvoicePdf(
      getActor(req),
      String(req.params.id),
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  }),

  listSalesPayments: asyncHandler(async (req: Request, res: Response) => {
    const q = listFinanceQuerySchema.parse(req.query);
    const result = await financeService.listSalesPayments(getActor(req), q.page, q.limit);
    res.json({
      success: true,
      data: result.items,
      meta: {
        page: q.page,
        limit: q.limit,
        total: result.total,
        totalPages: Math.max(1, Math.ceil(result.total / q.limit)),
      },
    });
  }),

  recordSalesPayment: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.recordSalesPayment(getActor(req), req.body);
    res.status(201).json({ success: true, data });
  }),

  reverseSalesPayment: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.reverseSalesPayment(
      getActor(req),
      String(req.params.id),
      req.body,
    );
    res.json({ success: true, data });
  }),

  listVendorPayments: asyncHandler(async (req: Request, res: Response) => {
    const q = listFinanceQuerySchema.parse(req.query);
    const result = await financeService.listVendorPayments(getActor(req), q.page, q.limit);
    res.json({
      success: true,
      data: result.items,
      meta: {
        page: q.page,
        limit: q.limit,
        total: result.total,
        totalPages: Math.max(1, Math.ceil(result.total / q.limit)),
      },
    });
  }),

  recordVendorPayment: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.recordVendorPayment(getActor(req), req.body);
    res.status(201).json({ success: true, data });
  }),

  reverseVendorPayment: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.reverseVendorPayment(
      getActor(req),
      String(req.params.id),
      req.body,
    );
    res.json({ success: true, data });
  }),

  getReceivables: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.getReceivables(getActor(req));
    res.json({ success: true, data });
  }),

  getPayables: asyncHandler(async (req: Request, res: Response) => {
    const data = await financeService.getPayables(getActor(req));
    res.json({ success: true, data });
  }),
};
