import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { machineService, type MachineService } from './machines.service.js';
import type { MachineActorContext } from './machines.types.js';
import type {
  ChangeMachineStatusInput,
  CreateMachineInput,
  DeactivateMachineInput,
  ListMachinesQuery,
  UpdateMachineInput,
} from './machines.validation.js';

function getActor(req: Request): MachineActorContext {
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

export function createMachineController(service: MachineService = machineService) {
  return {
    listCategories: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as { includeInactive?: boolean };
      const data = await service.listCategories(Boolean(query?.includeInactive));
      res.status(200).json({ success: true, data });
    }),

    listMachines: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as ListMachinesQuery;
      const result = await service.listMachines(query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    getMachineById: asyncHandler(async (req: Request, res: Response) => {
      const { machineId } = req.params as { machineId: string };
      const data = await service.getMachineById(machineId);
      res.status(200).json({ success: true, data });
    }),

    createMachine: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const input = req.body as CreateMachineInput;
      const data = await service.createMachine(input, actor);
      res.status(201).json({ success: true, data });
    }),

    updateMachine: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { machineId } = req.params as { machineId: string };
      const input = req.body as UpdateMachineInput;
      const data = await service.updateMachine(machineId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    changeStatus: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { machineId } = req.params as { machineId: string };
      const input = req.body as ChangeMachineStatusInput;
      const data = await service.changeMachineStatus(machineId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    deactivate: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { machineId } = req.params as { machineId: string };
      const input = req.body as DeactivateMachineInput;
      const data = await service.deactivateMachine(machineId, input, actor);
      res.status(200).json({ success: true, data });
    }),
  };
}

export const machineController = createMachineController();
