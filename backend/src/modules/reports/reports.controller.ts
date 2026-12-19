import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { reportsService, type ReportsService } from './reports.service.js';
import type {
  ActiveReportKey,
  ExportFormat,
  ReportActorContext,
  ReportCategoryKey,
} from './reports.types.js';
import {
  normalizeReportFilters,
  type reportBaseQuerySchema,
} from './reports.validation.js';
import type { z } from 'zod';

type ParsedReportQuery = Partial<z.infer<typeof reportBaseQuerySchema>> & {
  format?: ExportFormat;
};

function getActor(req: Request): ReportActorContext {
  if (!req.user) {
    throw ApiError.unauthorized('Authentication is required');
  }
  return {
    userId: req.user.id,
    authenticatedUser: req.user,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createReportsController(service: ReportsService = reportsService) {
  return {
    getCatalog: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.getCatalog(actor);
      res.status(200).json({ success: true, data });
    }),

    getFilterOptions: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const data = await service.getFilterOptions(actor);
      res.status(200).json({ success: true, data });
    }),

    getExecutiveOverview: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const filters = normalizeReportFilters((req.query ?? {}) as ParsedReportQuery);
      const data = await service.getExecutiveOverview(actor, filters);
      res.status(200).json({ success: true, data });
    }),

    getCategorySummary: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { category } = req.params as { category: ReportCategoryKey };
      const filters = normalizeReportFilters((req.query ?? {}) as ParsedReportQuery);
      const data = await service.getCategorySummary(actor, category, filters);
      res.status(200).json({ success: true, data });
    }),

    getReportDetail: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { reportKey } = req.params as { reportKey: ActiveReportKey };
      const filters = normalizeReportFilters((req.query ?? {}) as ParsedReportQuery);
      const data = await service.getReportDetail(actor, reportKey, filters);
      res.status(200).json({ success: true, data });
    }),

    exportReport: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { reportKey } = req.params as { reportKey: ActiveReportKey };
      const rawQuery = (req.query ?? {}) as ParsedReportQuery;
      const format: ExportFormat = rawQuery.format ?? 'csv';
      const filters = normalizeReportFilters(rawQuery);
      const exported = await service.exportReport(actor, reportKey, format, filters);

      res.setHeader('Content-Type', exported.mimeType);
      res.setHeader('Content-Disposition', exported.contentDisposition);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('X-Report-Row-Count', String(exported.rowCount));
      res.setHeader('X-Report-Truncated', exported.truncated ? 'true' : 'false');
      res.status(200).send(exported.buffer);
    }),
  };
}

export const reportsController = createReportsController();
