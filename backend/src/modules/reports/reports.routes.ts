import { Router, type RequestHandler } from 'express';
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
} from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { createReportsController, reportsController } from './reports.controller.js';
import {
  categorySummaryValidation,
  executiveOverviewValidation,
  reportDetailValidation,
  reportExportValidation,
} from './reports.validation.js';

const ANY_REPORT_READ_PERMISSIONS = [
  'reports.analytics.read',
  'reports.executive.read',
  'reports.sales.read',
  'reports.costing.read',
  'reports.engineering.read',
  'reports.production.read',
  'reports.machines.read',
  'reports.quality.read',
  'reports.procurement.read',
  'reports.inventory.read',
  'reports.finance.read',
  'reports.people.read',
] as const;

export interface ReportsRouteDependencies {
  authMiddleware?: RequestHandler;
  permissionMiddleware?: typeof requirePermission;
  anyPermissionMiddleware?: typeof requireAnyPermission;
  controller?: ReturnType<typeof createReportsController>;
}

export function createReportsRoutes(deps: ReportsRouteDependencies = {}): Router {
  const router = Router();
  const auth = deps.authMiddleware ?? requireAuth;
  const permission = deps.permissionMiddleware ?? requirePermission;
  const anyPermission = deps.anyPermissionMiddleware ?? requireAnyPermission;
  const controller = deps.controller ?? reportsController;

  router.use(auth);

  router.get(
    '/catalog',
    anyPermission([...ANY_REPORT_READ_PERMISSIONS]),
    controller.getCatalog,
  );

  router.get(
    '/filter-options',
    anyPermission([...ANY_REPORT_READ_PERMISSIONS]),
    controller.getFilterOptions,
  );

  router.get(
    '/executive',
    permission('reports.executive.read'),
    validateRequest(executiveOverviewValidation),
    controller.getExecutiveOverview,
  );

  router.get(
    '/categories/:category',
    anyPermission([...ANY_REPORT_READ_PERMISSIONS]),
    validateRequest(categorySummaryValidation),
    controller.getCategorySummary,
  );

  router.get(
    '/views/:reportKey/export',
    permission('reports.analytics.export'),
    validateRequest(reportExportValidation),
    controller.exportReport,
  );

  router.get(
    '/views/:reportKey',
    anyPermission([...ANY_REPORT_READ_PERMISSIONS]),
    validateRequest(reportDetailValidation),
    controller.getReportDetail,
  );

  return router;
}

export const reportsRoutes = createReportsRoutes();
