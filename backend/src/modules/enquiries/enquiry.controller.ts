import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import type { ActorContext } from '../organization/organization.service.js';
import { enquiryService, type EnquiryService } from './enquiry.service.js';
import type {
  AssignEnquiryInput,
  CloseEnquiryInput,
  CreateEnquiryInput,
  ListEnquiriesQuery,
  ListEnquiryActivitiesQuery,
  UpdateEnquiryInput,
  UpdateEnquiryStatusInput,
} from './enquiry.validation.js';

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

export function createEnquiryController(service: EnquiryService = enquiryService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const query = getValidatedQuery<ListEnquiriesQuery>(req, res);
      const result = await service.listEnquiries(query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    getById: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.getEnquiryById(String(req.params.enquiryId));
      res.status(200).json({
        success: true,
        data,
      });
    }),

    create: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const input = req.body as CreateEnquiryInput;
      const data = await service.createEnquiry(input, actor);
      res.status(201).json({
        success: true,
        data,
      });
    }),

    update: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const enquiryId = String(req.params.enquiryId);
      const input = req.body as UpdateEnquiryInput;
      const data = await service.updateEnquiry(enquiryId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    assign: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const enquiryId = String(req.params.enquiryId);
      const input = req.body as AssignEnquiryInput;
      const data = await service.assignEnquiry(enquiryId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    updateStatus: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const enquiryId = String(req.params.enquiryId);
      const input = req.body as UpdateEnquiryStatusInput;
      const data = await service.transitionEnquiryStatus(enquiryId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    close: asyncHandler(async (req: Request, res: Response) => {
      const actor = getActor(req);
      const enquiryId = String(req.params.enquiryId);
      const input = req.body as CloseEnquiryInput;
      const data = await service.closeEnquiry(enquiryId, input, actor);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    listActivities: asyncHandler(async (req: Request, res: Response) => {
      const enquiryId = String(req.params.enquiryId);
      const query = getValidatedQuery<ListEnquiryActivitiesQuery>(req, res);
      const result = await service.listEnquiryActivities(enquiryId, query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),
  };
}

export const enquiryController = createEnquiryController();
