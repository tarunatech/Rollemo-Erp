import type { Request, Response } from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { auditLogService } from './auditLog.service.js';
import type { AuditLedgerFilters } from './auditLog.repository.js';

export function createAuditLogController(service = auditLogService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as AuditLedgerFilters;
      const result = await service.listUnifiedLedger(query, req.user);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),
  };
}

export const auditLogController = createAuditLogController();
