import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import type { ActorContext } from '../organization/organization.service.js';
import { costingService, type CostingService } from './costing.service.js';
import type {
  AssignCostingSheetInput,
  CreateCostingSheetInput,
  CreateMaterialItemInput,
  CreateProcessOpInput,
  CreateQuantityBreakInput,
  CreateToolingChargeInput,
  ListCostingSheetsQuery,
  OptionalNoteCostingInput,
  ReasonRequiredCostingInput,
  ReviseCostingSheetInput,
  UpdateCostingSheetInput,
  UpdateMaterialItemInput,
  UpdateProcessOpInput,
  UpdateQuantityBreakInput,
  UpdateToolingChargeInput,
} from './costing.validation.js';

function getActor(req: Request): ActorContext {
  if (!req.user) {
    throw ApiError.unauthorized();
  }
  return {
    userId: req.user.id,
    isSuperAdmin: req.user.roles.some((role) => role.code === 'SUPER_ADMIN'),
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

function getValidatedQuery<T>(req: Request, res: Response): T {
  return (res.locals.validatedQuery ?? req.query) as unknown as T;
}

export function createCostingController(service: CostingService = costingService) {
  return {
    listCostingSheets: asyncHandler(async (req: Request, res: Response) => {
      const query = getValidatedQuery<ListCostingSheetsQuery>(req, res);
      const data = await service.listCostingSheets(query);
      res.status(200).json({ success: true, data });
    }),

    getCostingSheetById: asyncHandler(async (req: Request, res: Response) => {
      const { costingSheetId } = req.params as { costingSheetId: string };
      const data = await service.getCostingSheetById(costingSheetId);
      res.status(200).json({ success: true, data });
    }),

    listRfqItemCostingSheets: asyncHandler(async (req: Request, res: Response) => {
      const { rfqItemId } = req.params as { rfqItemId: string };
      const data = await service.listRfqItemCostingSheets(rfqItemId);
      res.status(200).json({ success: true, data });
    }),

    getRfqCostingSummary: asyncHandler(async (req: Request, res: Response) => {
      const { rfqId } = req.params as { rfqId: string };
      const data = await service.getRfqCostingSummary(rfqId);
      res.status(200).json({ success: true, data });
    }),

    createCostingSheet: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { rfqItemId } = req.params as { rfqItemId: string };
      const input = req.body as CreateCostingSheetInput;
      const data = await service.createCostingSheet(rfqItemId, input, actor);
      res.status(201).json({ success: true, data });
    }),

    reviseCostingSheet: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId } = req.params as { costingSheetId: string };
      const input = req.body as ReviseCostingSheetInput;
      const data = await service.reviseCostingSheet(costingSheetId, input, actor);
      res.status(201).json({ success: true, data });
    }),

    updateCostingSheetHeader: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId } = req.params as { costingSheetId: string };
      const input = req.body as UpdateCostingSheetInput;
      const data = await service.updateCostingSheetHeader(costingSheetId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    assignCostingSheet: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId } = req.params as { costingSheetId: string };
      const input = req.body as AssignCostingSheetInput;
      const data = await service.assignCostingSheet(costingSheetId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    calculateCostingSheet: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId } = req.params as { costingSheetId: string };
      const data = await service.calculateCostingSheet(costingSheetId, actor);
      res.status(200).json({ success: true, data });
    }),

    submitCostingSheet: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId } = req.params as { costingSheetId: string };
      const input = (req.body ?? {}) as OptionalNoteCostingInput;
      const data = await service.submitCostingSheet(costingSheetId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    approveCostingSheet: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId } = req.params as { costingSheetId: string };
      const input = (req.body ?? {}) as OptionalNoteCostingInput;
      const data = await service.approveCostingSheet(costingSheetId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    rejectCostingSheet: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId } = req.params as { costingSheetId: string };
      const input = req.body as ReasonRequiredCostingInput;
      const data = await service.rejectCostingSheet(costingSheetId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    cancelCostingSheet: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId } = req.params as { costingSheetId: string };
      const input = req.body as ReasonRequiredCostingInput;
      const data = await service.cancelCostingSheet(costingSheetId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    acknowledgeEngineeringInvalidation: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId, invalidationId } = req.params as {
        costingSheetId: string;
        invalidationId: string;
      };
      const data = await service.acknowledgeEngineeringInvalidation(
        costingSheetId,
        invalidationId,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    addMaterialItem: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId } = req.params as { costingSheetId: string };
      const input = req.body as CreateMaterialItemInput;
      const data = await service.addMaterialItem(costingSheetId, input, actor);
      res.status(201).json({ success: true, data });
    }),

    updateMaterialItem: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId, materialItemId } = req.params as {
        costingSheetId: string;
        materialItemId: string;
      };
      const input = req.body as UpdateMaterialItemInput;
      const data = await service.updateMaterialItem(costingSheetId, materialItemId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    deleteMaterialItem: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId, materialItemId } = req.params as {
        costingSheetId: string;
        materialItemId: string;
      };
      const data = await service.deleteMaterialItem(costingSheetId, materialItemId, actor);
      res.status(200).json({ success: true, data });
    }),

    addProcessOperation: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId } = req.params as { costingSheetId: string };
      const input = req.body as CreateProcessOpInput;
      const data = await service.addProcessOperation(costingSheetId, input, actor);
      res.status(201).json({ success: true, data });
    }),

    updateProcessOperation: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId, operationId } = req.params as {
        costingSheetId: string;
        operationId: string;
      };
      const input = req.body as UpdateProcessOpInput;
      const data = await service.updateProcessOperation(
        costingSheetId,
        operationId,
        input,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    deleteProcessOperation: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId, operationId } = req.params as {
        costingSheetId: string;
        operationId: string;
      };
      const data = await service.deleteProcessOperation(costingSheetId, operationId, actor);
      res.status(200).json({ success: true, data });
    }),

    addToolingOrCharge: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId } = req.params as { costingSheetId: string };
      const input = req.body as CreateToolingChargeInput;
      const data = await service.addToolingOrCharge(costingSheetId, input, actor);
      res.status(201).json({ success: true, data });
    }),

    updateToolingOrCharge: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId, chargeId } = req.params as {
        costingSheetId: string;
        chargeId: string;
      };
      const input = req.body as UpdateToolingChargeInput;
      const data = await service.updateToolingOrCharge(costingSheetId, chargeId, input, actor);
      res.status(200).json({ success: true, data });
    }),

    deleteToolingOrCharge: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId, chargeId } = req.params as {
        costingSheetId: string;
        chargeId: string;
      };
      const data = await service.deleteToolingOrCharge(costingSheetId, chargeId, actor);
      res.status(200).json({ success: true, data });
    }),

    addQuantityBreak: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId } = req.params as { costingSheetId: string };
      const input = req.body as CreateQuantityBreakInput;
      const data = await service.addQuantityBreak(costingSheetId, input, actor);
      res.status(201).json({ success: true, data });
    }),

    updateQuantityBreak: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId, quantityBreakId } = req.params as {
        costingSheetId: string;
        quantityBreakId: string;
      };
      const input = req.body as UpdateQuantityBreakInput;
      const data = await service.updateQuantityBreak(
        costingSheetId,
        quantityBreakId,
        input,
        actor,
      );
      res.status(200).json({ success: true, data });
    }),

    deleteQuantityBreak: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const { costingSheetId, quantityBreakId } = req.params as {
        costingSheetId: string;
        quantityBreakId: string;
      };
      const data = await service.deleteQuantityBreak(costingSheetId, quantityBreakId, actor);
      res.status(200).json({ success: true, data });
    }),
  };
}

export const costingController = createCostingController();
