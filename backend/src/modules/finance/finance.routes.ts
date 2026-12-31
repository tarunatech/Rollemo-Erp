import { Router } from 'express';
import {
  requireAnyPermission,
  requireAuth,
} from '../../middleware/auth.middleware.js';
import { requireCsrf } from '../../middleware/csrf.middleware.js';
import { financeController } from './finance.controller.js';

export function createFinanceRoutes(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/dashboard',
    requireAnyPermission([
      'finance.invoices.read',
      'finance.sales_invoices.read',
      'finance.purchase_invoices.read',
      'finance.receivables.read',
      'finance.payables.read',
    ]),
    financeController.getDashboard,
  );
  router.get(
    '/lookups',
    requireAnyPermission([
      'finance.invoices.read',
      'finance.sales_invoices.read',
      'finance.purchase_invoices.read',
    ]),
    financeController.getLookups,
  );
  router.get(
    '/sales-orders/:id/eligible-lines',
    requireAnyPermission(['finance.sales_invoices.read', 'finance.invoices.read']),
    financeController.getEligibleSalesOrderLines,
  );
  router.get(
    '/purchase-orders/:id/eligible-lines',
    requireAnyPermission(['finance.purchase_invoices.read', 'finance.invoices.read']),
    financeController.getEligiblePurchaseOrderLines,
  );

  // Sales Invoices
  router.get(
    '/sales-invoices',
    requireAnyPermission(['finance.sales_invoices.read', 'finance.invoices.read']),
    financeController.listSalesInvoices,
  );
  router.get(
    '/sales-invoices/:id',
    requireAnyPermission(['finance.sales_invoices.read', 'finance.invoices.read']),
    financeController.getSalesInvoiceById,
  );
  router.post(
    '/sales-invoices',
    requireCsrf,
    requireAnyPermission(['finance.sales_invoices.create', 'finance.invoices.create']),
    financeController.createSalesInvoice,
  );
  router.patch(
    '/sales-invoices/:id',
    requireCsrf,
    requireAnyPermission(['finance.sales_invoices.update', 'finance.invoices.create']),
    financeController.updateDraftSalesInvoice,
  );
  router.post(
    '/sales-invoices/:id/send',
    requireCsrf,
    requireAnyPermission(['finance.sales_invoices.send', 'finance.invoices.approve']),
    financeController.sendSalesInvoice,
  );
  router.post(
    '/sales-invoices/:id/cancel',
    requireCsrf,
    requireAnyPermission(['finance.sales_invoices.cancel', 'finance.invoices.approve']),
    financeController.cancelSalesInvoice,
  );
  router.get(
    '/sales-invoices/:id/pdf',
    requireAnyPermission(['finance.sales_invoices.pdf', 'finance.sales_invoices.read', 'finance.invoices.read']),
    financeController.getSalesInvoicePdf,
  );

  // Purchase Invoices
  router.get(
    '/purchase-invoices',
    requireAnyPermission(['finance.purchase_invoices.read', 'finance.invoices.read']),
    financeController.listPurchaseInvoices,
  );
  router.get(
    '/purchase-invoices/:id',
    requireAnyPermission(['finance.purchase_invoices.read', 'finance.invoices.read']),
    financeController.getPurchaseInvoiceById,
  );
  router.post(
    '/purchase-invoices',
    requireCsrf,
    requireAnyPermission(['finance.purchase_invoices.create', 'finance.invoices.create']),
    financeController.createPurchaseInvoice,
  );
  router.patch(
    '/purchase-invoices/:id',
    requireCsrf,
    requireAnyPermission(['finance.purchase_invoices.update', 'finance.invoices.create']),
    financeController.updateDraftPurchaseInvoice,
  );
  router.post(
    '/purchase-invoices/:id/submit',
    requireCsrf,
    requireAnyPermission(['finance.purchase_invoices.submit', 'finance.invoices.create']),
    financeController.submitPurchaseInvoice,
  );
  router.post(
    '/purchase-invoices/:id/approve',
    requireCsrf,
    requireAnyPermission(['finance.purchase_invoices.approve', 'finance.invoices.approve']),
    financeController.approvePurchaseInvoice,
  );
  router.post(
    '/purchase-invoices/:id/cancel',
    requireCsrf,
    requireAnyPermission(['finance.purchase_invoices.cancel', 'finance.invoices.approve']),
    financeController.cancelPurchaseInvoice,
  );
  router.get(
    '/purchase-invoices/:id/pdf',
    requireAnyPermission(['finance.purchase_invoices.read', 'finance.invoices.read']),
    financeController.getPurchaseInvoicePdf,
  );

  // Payments & Allocations
  router.get(
    '/sales-payments',
    requireAnyPermission(['finance.sales_payments.read', 'finance.invoices.read']),
    financeController.listSalesPayments,
  );
  router.post(
    '/sales-payments',
    requireCsrf,
    requireAnyPermission(['finance.sales_payments.create', 'finance.invoices.approve']),
    financeController.recordSalesPayment,
  );
  router.post(
    '/sales-payments/:id/reverse',
    requireCsrf,
    requireAnyPermission(['finance.sales_payments.reverse', 'finance.invoices.approve']),
    financeController.reverseSalesPayment,
  );
  router.get(
    '/vendor-payments',
    requireAnyPermission(['finance.vendor_payments.read', 'finance.invoices.read']),
    financeController.listVendorPayments,
  );
  router.post(
    '/vendor-payments',
    requireCsrf,
    requireAnyPermission(['finance.vendor_payments.create', 'finance.invoices.approve']),
    financeController.recordVendorPayment,
  );
  router.post(
    '/vendor-payments/:id/reverse',
    requireCsrf,
    requireAnyPermission(['finance.vendor_payments.reverse', 'finance.invoices.approve']),
    financeController.reverseVendorPayment,
  );

  // Receivables & Payables
  router.get(
    '/receivables',
    requireAnyPermission(['finance.receivables.read', 'finance.invoices.read']),
    financeController.getReceivables,
  );
  router.get(
    '/payables',
    requireAnyPermission(['finance.payables.read', 'finance.invoices.read']),
    financeController.getPayables,
  );

  return router;
}

export const financeRoutes = createFinanceRoutes();
