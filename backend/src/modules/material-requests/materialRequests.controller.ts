import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { materialRequestsService } from './materialRequests.service.js';
import type {
  CreateFromMrpInput,
  CreateMaterialRequestInput,
  FulfillMaterialRequestInput,
  ListMaterialRequestsParams,
  MaterialRequestActorContext,
  ReviewMaterialRequestInput,
  UpdateMaterialRequestInput,
} from './materialRequests.types.js';

function getActor(req: Request): MaterialRequestActorContext {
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

export function createMaterialRequestsController() {
  return {
    getDashboard: asyncHandler(async (req: Request, res: Response) => {
      const data = await materialRequestsService.getDashboard(getActor(req));
      res.status(200).json({ success: true, data });
    }),

    getLookups: asyncHandler(async (req: Request, res: Response) => {
      const data = await materialRequestsService.getLookups(getActor(req));
      res.status(200).json({ success: true, data });
    }),

    list: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as ListMaterialRequestsParams;
      const result = await materialRequestsService.list(getActor(req), q);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    getDetail: asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as { id: string };
      const data = await materialRequestsService.getDetail(getActor(req), id);
      res.status(200).json({ success: true, data });
    }),

    create: asyncHandler(async (req: Request, res: Response) => {
      const data = await materialRequestsService.create(
        getActor(req),
        req.body as CreateMaterialRequestInput,
      );
      res.status(data.idempotentHit ? 200 : 201).json({ success: true, data });
    }),

    createFromMrp: asyncHandler(async (req: Request, res: Response) => {
      const data = await materialRequestsService.createFromMrp(
        getActor(req),
        req.body as CreateFromMrpInput,
      );
      res.status(data.idempotentHit ? 200 : 201).json({ success: true, data });
    }),

    updateDraft: asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as { id: string };
      const data = await materialRequestsService.updateDraft(
        getActor(req),
        id,
        req.body as UpdateMaterialRequestInput,
      );
      res.status(200).json({ success: true, data });
    }),

    submit: asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as { id: string };
      const { notes } = req.body as { notes?: string | null };
      const data = await materialRequestsService.submit(getActor(req), id, notes);
      res.status(200).json({ success: true, data });
    }),

    review: asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as { id: string };
      const data = await materialRequestsService.review(
        getActor(req),
        id,
        req.body as ReviewMaterialRequestInput,
      );
      res.status(200).json({ success: true, data });
    }),

    cancel: asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as { id: string };
      const { reason } = req.body as { reason: string };
      const data = await materialRequestsService.cancel(getActor(req), id, reason);
      res.status(200).json({ success: true, data });
    }),

    fulfill: asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params as { id: string };
      const data = await materialRequestsService.fulfill(
        getActor(req),
        id,
        req.body as FulfillMaterialRequestInput,
      );
      res.status(200).json({ success: true, data });
    }),
  };
}

export const materialRequestsController = createMaterialRequestsController();
