import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import type { ActorContext } from '../organization/organization.service.js';
import { rfqService, type RfqService } from './rfq.service.js';
import type {
  AssignRfqInput,
  CancelRfqItemInput,
  ConvertEnquiryToRfqInput,
  CreateRfqInput,
  CreateRfqItemInput,
  ListRfqActivitiesQuery,
  ListRfqsQuery,
  UpdateRfqInput,
  UpdateRfqItemInput,
  UpdateRfqStatusInput,
} from './rfq.validation.js';

function getActor(req: Request): ActorContext {
  if (!req.user) {
    throw ApiError.unauthorized();
  }
  return {
    userId: req.user.id,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

function getValidatedQuery<T>(req: Request, res: Response): T {
  return (res.locals.validatedQuery ?? req.query) as unknown as T;
}

export function createRfqController(service: RfqService = rfqService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const query = getValidatedQuery<ListRfqsQuery>(req, res);
      const result = await service.listRfqs(query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    getById: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.getRfqById(String(req.params.rfqId));
      res.status(200).json({
        success: true,
        data,
      });
    }),

    create: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const input = req.body as CreateRfqInput;
      const data = await service.createRfq(input, actor);
      res.status(201).json({
        success: true,
        data,
      });
    }),

    convertFromEnquiry: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const enquiryId = String(req.params.enquiryId);
      const input = req.body as ConvertEnquiryToRfqInput;
      const data = await service.convertEnquiryToRfq(enquiryId, input, actor);
      res.status(201).json({
        success: true,
        data,
      });
    }),

    update: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const rfqId = String(req.params.rfqId);
      const input = req.body as UpdateRfqInput;
      const data = await service.updateRfq(rfqId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    assign: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const rfqId = String(req.params.rfqId);
      const input = req.body as AssignRfqInput;
      const data = await service.assignRfq(rfqId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    updateStatus: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const rfqId = String(req.params.rfqId);
      const input = req.body as UpdateRfqStatusInput;
      const data = await service.transitionRfqStatus(rfqId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    listItems: asyncHandler(async (req: Request, res: Response) => {
      const rfqId = String(req.params.rfqId);
      const data = await service.listRfqItems(rfqId);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    createItem: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const rfqId = String(req.params.rfqId);
      const input = req.body as CreateRfqItemInput;
      const data = await service.createRfqItem(rfqId, input, actor);
      res.status(201).json({
        success: true,
        data,
      });
    }),

    updateItem: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const rfqId = String(req.params.rfqId);
      const itemId = String(req.params.itemId);
      const input = req.body as UpdateRfqItemInput;
      const data = await service.updateRfqItem(rfqId, itemId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    cancelItem: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const rfqId = String(req.params.rfqId);
      const itemId = String(req.params.itemId);
      const input = req.body as CancelRfqItemInput;
      const data = await service.cancelRfqItem(rfqId, itemId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    listActivities: asyncHandler(async (req: Request, res: Response) => {
      const rfqId = String(req.params.rfqId);
      const query = getValidatedQuery<ListRfqActivitiesQuery>(req, res);
      const result = await service.listRfqActivities(rfqId, query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),
  };
}

export const rfqController = createRfqController();
