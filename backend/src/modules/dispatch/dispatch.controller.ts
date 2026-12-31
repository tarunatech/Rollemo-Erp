import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { dispatchService } from './dispatch.service.js';
import type { DispatchActorContext } from './dispatch.types.js';
import { listChallansQuerySchema } from './dispatch.validation.js';

function getActor(req: Request): DispatchActorContext {
  if (!req.user) throw ApiError.unauthorized('Authentication required');
  return {
    userId: req.user.id,
    organizationId: (req.user as { organizationId?: string | null }).organizationId ?? null,
    permissions: req.user.permissions,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'] ?? null,
  };
}

export const dispatchController = {
  getLookups: asyncHandler(async (req: Request, res: Response) => {
    const data = await dispatchService.getLookups(getActor(req));
    res.json({ success: true, data });
  }),

  getSalesOrderForDispatch: asyncHandler(async (req: Request, res: Response) => {
    const data = await dispatchService.getSalesOrderForDispatch(
      getActor(req),
      String(req.params.salesOrderId),
    );
    res.json({ success: true, data });
  }),

  listChallans: asyncHandler(async (req: Request, res: Response) => {
    const q = listChallansQuerySchema.parse(req.query);
    const result = await dispatchService.listChallans(getActor(req), q);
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

  getChallanById: asyncHandler(async (req: Request, res: Response) => {
    const data = await dispatchService.getChallanById(getActor(req), String(req.params.id));
    res.json({ success: true, data });
  }),

  createDraftChallan: asyncHandler(async (req: Request, res: Response) => {
    const data = await dispatchService.createDraftChallan(getActor(req), req.body);
    res.status(201).json({ success: true, data });
  }),

  updateDraftChallan: asyncHandler(async (req: Request, res: Response) => {
    const data = await dispatchService.updateDraftChallan(
      getActor(req),
      String(req.params.id),
      req.body,
    );
    res.json({ success: true, data });
  }),

  finalizeDispatch: asyncHandler(async (req: Request, res: Response) => {
    const data = await dispatchService.finalizeDispatch(getActor(req), String(req.params.id));
    res.json({ success: true, data });
  }),

  confirmDelivery: asyncHandler(async (req: Request, res: Response) => {
    const data = await dispatchService.confirmDelivery(
      getActor(req),
      String(req.params.id),
      req.body,
    );
    res.json({ success: true, data });
  }),

  cancelChallan: asyncHandler(async (req: Request, res: Response) => {
    const data = await dispatchService.cancelChallan(
      getActor(req),
      String(req.params.id),
      req.body,
    );
    res.json({ success: true, data });
  }),

  getChallanPdf: asyncHandler(async (req: Request, res: Response) => {
    const { filename, buffer } = await dispatchService.getChallanPdf(
      getActor(req),
      String(req.params.id),
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  }),
};
