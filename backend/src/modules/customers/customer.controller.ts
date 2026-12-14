import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import type {
  CreateCustomerContactInput,
  CreateCustomerInput,
  CustomerContactListFilters,
  CustomerListFilters,
  UpdateCustomerContactInput,
  UpdateCustomerInput,
} from './customer.repository.js';
import { customerService } from './customer.service.js';

function getActor(req: Request) {
  if (!req.user) {
    throw ApiError.unauthorized();
  }
  return {
    userId: req.user.id,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createCustomerController(service = customerService) {
  return {
    listCustomers: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as CustomerListFilters;
      const result = await service.listCustomers(query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    getCustomerById: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.getCustomerById(String(req.params.customerId));
      res.status(200).json({
        success: true,
        data,
      });
    }),

    createCustomer: asyncHandler(async (req: Request, res: Response) => {
      const input = req.body as CreateCustomerInput;
      const data = await service.createCustomer(input, getActor(req));
      res.status(201).json({
        success: true,
        data,
      });
    }),

    updateCustomer: asyncHandler(async (req: Request, res: Response) => {
      const input = req.body as UpdateCustomerInput;
      const data = await service.updateCustomer(
        String(req.params.customerId),
        input,
        getActor(req),
      );
      res.status(200).json({
        success: true,
        data,
      });
    }),

    listContacts: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as CustomerContactListFilters;
      const data = await service.listCustomerContacts(String(req.params.customerId), query);
      res.status(200).json({
        success: true,
        data,
      });
    }),

    getContactById: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.getCustomerContact(
        String(req.params.customerId),
        String(req.params.contactId),
      );
      res.status(200).json({
        success: true,
        data,
      });
    }),

    createContact: asyncHandler(async (req: Request, res: Response) => {
      const input = req.body as CreateCustomerContactInput;
      const data = await service.createCustomerContact(
        String(req.params.customerId),
        input,
        getActor(req),
      );
      res.status(201).json({
        success: true,
        data,
      });
    }),

    updateContact: asyncHandler(async (req: Request, res: Response) => {
      const input = req.body as UpdateCustomerContactInput;
      const data = await service.updateCustomerContact(
        String(req.params.customerId),
        String(req.params.contactId),
        input,
        getActor(req),
      );
      res.status(200).json({
        success: true,
        data,
      });
    }),

    setPrimaryContact: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.setPrimaryContact(
        String(req.params.customerId),
        String(req.params.contactId),
        getActor(req),
      );
      res.status(200).json({
        success: true,
        data,
      });
    }),

    deactivateContact: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.deactivateCustomerContact(
        String(req.params.customerId),
        String(req.params.contactId),
        getActor(req),
      );
      res.status(200).json({
        success: true,
        data,
      });
    }),
  };
}

export const customerController = createCustomerController();
