import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { procurementService } from './procurement.service.js';
import type {
  ListGrnsParams,
  ListPurchaseOrdersParams,
  ProcurementActorContext,
} from './procurement.types.js';

function actorFrom(req: Request): ProcurementActorContext {
  if (!req.user) throw ApiError.unauthorized();
  return {
    userId: req.user.id,
    organizationId: (req.user as { organizationId?: string | null }).organizationId ?? null,
    roleCodes: req.user.roles.map((r) => r.code),
    permissions: req.user.permissions,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export const procurementController = {
  getDashboard: asyncHandler(async (req: Request, res: Response) => {
    const data = await procurementService.getDashboard(actorFrom(req));
    res.status(200).json({ success: true, data, message: 'Procurement dashboard loaded.' });
  }),

  getLookups: asyncHandler(async (req: Request, res: Response) => {
    const data = await procurementService.getLookups(actorFrom(req));
    res.status(200).json({ success: true, data, message: 'Procurement lookups loaded.' });
  }),

  listPurchaseOrders: asyncHandler(async (req: Request, res: Response) => {
    const result = await procurementService.listPurchaseOrders(
      actorFrom(req),
      req.query as unknown as ListPurchaseOrdersParams,
    );
    res.status(200).json({
      success: true,
      data: result.items,
      meta: result.pagination,
      message: 'Purchase orders fetched.',
    });
  }),

  getPurchaseOrderDetail: asyncHandler(async (req: Request, res: Response) => {
    const data = await procurementService.getPurchaseOrderDetail(
      actorFrom(req),
      String(req.params.id),
    );
    res.status(200).json({ success: true, data, message: 'Purchase order detail fetched.' });
  }),

  createPurchaseOrder: asyncHandler(async (req: Request, res: Response) => {
    const result = await procurementService.createPurchaseOrder(actorFrom(req), req.body);
    res.status(result.idempotentHit ? 200 : 201).json({
      success: true,
      data: result,
      message: result.idempotentHit
        ? 'Purchase order retrieved from idempotency key.'
        : 'Purchase order created.',
    });
  }),

  updateDraftPo: asyncHandler(async (req: Request, res: Response) => {
    const data = await procurementService.updateDraftPo(
      actorFrom(req),
      String(req.params.id),
      req.body,
    );
    res.status(200).json({ success: true, data, message: 'Purchase order updated.' });
  }),

  submitPo: asyncHandler(async (req: Request, res: Response) => {
    const data = await procurementService.submitPo(
      actorFrom(req),
      String(req.params.id),
      req.body.notes,
    );
    res.status(200).json({ success: true, data, message: 'Purchase order submitted for approval.' });
  }),

  approvePo: asyncHandler(async (req: Request, res: Response) => {
    const data = await procurementService.approvePo(
      actorFrom(req),
      String(req.params.id),
      req.body.notes,
    );
    res.status(200).json({ success: true, data, message: 'Purchase order approved.' });
  }),

  rejectPo: asyncHandler(async (req: Request, res: Response) => {
    const data = await procurementService.rejectPo(
      actorFrom(req),
      String(req.params.id),
      req.body.reason,
    );
    res.status(200).json({ success: true, data, message: 'Purchase order rejected.' });
  }),

  cancelPo: asyncHandler(async (req: Request, res: Response) => {
    const data = await procurementService.cancelPo(
      actorFrom(req),
      String(req.params.id),
      req.body.reason,
    );
    res.status(200).json({ success: true, data, message: 'Purchase order cancelled.' });
  }),

  closePo: asyncHandler(async (req: Request, res: Response) => {
    const data = await procurementService.closePo(
      actorFrom(req),
      String(req.params.id),
      req.body.reason,
    );
    res.status(200).json({ success: true, data, message: 'Purchase order closed.' });
  }),

  listGrns: asyncHandler(async (req: Request, res: Response) => {
    const result = await procurementService.listGrns(
      actorFrom(req),
      req.query as unknown as ListGrnsParams,
    );
    res.status(200).json({
      success: true,
      data: result.items,
      meta: result.pagination,
      message: 'Goods receipt notes fetched.',
    });
  }),

  getGrnDetail: asyncHandler(async (req: Request, res: Response) => {
    const data = await procurementService.getGrnDetail(actorFrom(req), String(req.params.id));
    res.status(200).json({ success: true, data, message: 'GRN detail fetched.' });
  }),

  createGrn: asyncHandler(async (req: Request, res: Response) => {
    const result = await procurementService.createGrn(actorFrom(req), req.body);
    res.status(result.idempotentHit ? 200 : 201).json({
      success: true,
      data: result,
      message: result.idempotentHit ? 'GRN retrieved from idempotency key.' : 'GRN created.',
    });
  }),

  recordGrnQcResult: asyncHandler(async (req: Request, res: Response) => {
    const data = await procurementService.recordGrnQcResult(
      actorFrom(req),
      String(req.params.id),
      req.body,
    );
    res.status(200).json({ success: true, data, message: 'GRN QC result recorded.' });
  }),

  reverseGrn: asyncHandler(async (req: Request, res: Response) => {
    const data = await procurementService.reverseGrn(
      actorFrom(req),
      String(req.params.id),
      req.body.reason,
    );
    res.status(200).json({ success: true, data, message: 'GRN reversed.' });
  }),
};
