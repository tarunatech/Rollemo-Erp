import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { shiftService, type ShiftService } from './shifts.service.js';
import type { ShiftActorContext } from './shifts.types.js';
import type {
  ActivateShiftInput,
  CreateShiftInput,
  DeactivateShiftInput,
  ListShiftsQuery,
  UpdateShiftInput,
} from './shifts.validation.js';

function getActor(req: Request): ShiftActorContext {
  if (!req.user) {
    throw ApiError.unauthorized();
  }
  return {
    userId: req.user.id,
    authenticatedUser: req.user,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createShiftController(service: ShiftService = shiftService) {
  return {
    listShifts: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const query = req.query as unknown as ListShiftsQuery;
      const result = await service.listShifts(query, actor);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    getShiftById: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { shiftId } = req.params as { shiftId: string };
      const data = await service.getShiftById(shiftId, actor);
      res.status(200).json({ success: true, data });
    }),

    listShiftRevisions: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { shiftId } = req.params as { shiftId: string };
      const data = await service.listShiftRevisions(shiftId, actor);
      res.status(200).json({ success: true, data });
    }),

    createShift: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const input = req.body as CreateShiftInput;
      const data = await service.createShift(input, actor);
      res.status(201).json({ success: true, data });
    }),

    updateShift: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { shiftId } = req.params as { shiftId: string };
      const input = req.body as UpdateShiftInput;
      const data = await service.updateShift(shiftId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    activateShift: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { shiftId } = req.params as { shiftId: string };
      const input = req.body as ActivateShiftInput;
      const data = await service.activateShift(shiftId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    deactivateShift: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { shiftId } = req.params as { shiftId: string };
      const input = req.body as DeactivateShiftInput;
      const data = await service.deactivateShift(shiftId, input, actor);
      res.status(200).json({ success: true, data });
    }),
  };
}

export const shiftController = createShiftController();
