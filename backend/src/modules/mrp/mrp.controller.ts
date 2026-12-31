import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { mrpService } from './mrp.service.js';
import type {
  CreateMrpPlanInput,
  MrpActorContext,
  MrpListPlansParams,
  MrpListShortagesParams,
  RecalculateMrpPlanInput,
} from './mrp.types.js';

function getActor(req: Request): MrpActorContext {
  if (!req.user) {
    throw ApiError.unauthorized();
  }
  return {
    userId: req.user.id,
    organizationId: (req.user as { organizationId?: string | null }).organizationId ?? null,
    roleCodes: req.user.roles.map((r) => r.code),
    permissions: req.user.permissions,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createMrpController() {
  return {
    getDashboard: asyncHandler(async (req: Request, res: Response) => {
      const data = await mrpService.getDashboard(getActor(req));
      res.status(200).json({ success: true, data });
    }),

    getLookups: asyncHandler(async (req: Request, res: Response) => {
      const data = await mrpService.getLookups(getActor(req));
      res.status(200).json({ success: true, data });
    }),

    listPlans: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as MrpListPlansParams;
      const result = await mrpService.listPlans(getActor(req), q);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    createPlan: asyncHandler(async (req: Request, res: Response) => {
      const body = req.body as CreateMrpPlanInput;
      const data = await mrpService.createPlanAndRun(getActor(req), body);
      res.status(data.idempotentHit ? 200 : 201).json({ success: true, data });
    }),

    getPlanDetail: asyncHandler(async (req: Request, res: Response) => {
      const { planId } = req.params as { planId: string };
      const { runId } = req.query as { runId?: string };
      const data = await mrpService.getPlanDetail(getActor(req), planId, runId);
      res.status(200).json({ success: true, data });
    }),

    listPlanRuns: asyncHandler(async (req: Request, res: Response) => {
      const { planId } = req.params as { planId: string };
      const data = await mrpService.listPlanRuns(getActor(req), planId);
      res.status(200).json({ success: true, data });
    }),

    recalculatePlan: asyncHandler(async (req: Request, res: Response) => {
      const { planId } = req.params as { planId: string };
      const body = req.body as RecalculateMrpPlanInput;
      const data = await mrpService.recalculatePlan(getActor(req), planId, body);
      res.status(data.idempotentHit ? 200 : 201).json({ success: true, data });
    }),

    comparePlanRuns: asyncHandler(async (req: Request, res: Response) => {
      const { planId } = req.params as { planId: string };
      const q = req.query as { fromRunId?: string; toRunId?: string };
      const data = await mrpService.comparePlanRuns(getActor(req), planId, q);
      res.status(200).json({ success: true, data });
    }),

    listShortages: asyncHandler(async (req: Request, res: Response) => {
      const q = req.query as unknown as MrpListShortagesParams;
      const result = await mrpService.listShortages(getActor(req), q);
      res.status(200).json({ success: true, data: result.items, meta: result.meta });
    }),

    acknowledgeShortage: asyncHandler(async (req: Request, res: Response) => {
      const { shortageId } = req.params as { shortageId: string };
      const { notes } = req.body as { notes: string };
      const data = await mrpService.acknowledgeShortage(getActor(req), shortageId, notes);
      res.status(200).json({ success: true, data });
    }),
  };
}

export const mrpController = createMrpController();
