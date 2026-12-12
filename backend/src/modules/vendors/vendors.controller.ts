import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import type { VendorListFilters, VendorStatus } from './vendors.repository.js';
import {
  vendorService,
  type CreateBankAccountInput,
  type CreateVendorAddressInput,
  type CreateVendorContactInput,
  type CreateVendorInput,
  type UpdateVendorInput,
} from './vendors.service.js';

function getActor(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return {
    userId: req.user.id,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createVendorController(service = vendorService) {
  return {
    listCategories: asyncHandler(async (_req: Request, res: Response) => {
      const data = await service.listCategories();
      res.status(200).json({ success: true, data });
    }),

    createCategory: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.createCategory(
        req.body as { code: string; name: string; description?: string | null },
        getActor(req),
      );
      res.status(201).json({ success: true, data });
    }),

    updateCategory: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.updateCategory(
        String(req.params.categoryId),
        req.body as { name?: string; description?: string | null; isActive?: boolean },
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),

    listVendors: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as VendorListFilters;
      const result = await service.listVendors(query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    getVendorById: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const data = await service.getVendorById(String(req.params.vendorId), req.user);
      res.status(200).json({ success: true, data });
    }),

    createVendor: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const data = await service.createVendor(
        req.body as CreateVendorInput,
        req.user,
        getActor(req),
      );
      res.status(201).json({ success: true, data });
    }),

    updateVendor: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const data = await service.updateVendor(
        String(req.params.vendorId),
        req.body as UpdateVendorInput,
        req.user,
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),

    updateStatus: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const { status, reason } = req.body as { status: VendorStatus; reason?: string | null };
      const data = await service.updateVendorStatus(
        String(req.params.vendorId),
        status,
        reason,
        req.user,
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),

    addContact: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.addContact(
        String(req.params.vendorId),
        req.body as CreateVendorContactInput,
        getActor(req),
      );
      res.status(201).json({ success: true, data });
    }),

    updateContact: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.updateContact(
        String(req.params.vendorId),
        String(req.params.contactId),
        req.body as Partial<CreateVendorContactInput>,
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),

    deleteContact: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.deleteContact(
        String(req.params.vendorId),
        String(req.params.contactId),
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),

    addAddress: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.addAddress(
        String(req.params.vendorId),
        req.body as CreateVendorAddressInput,
        getActor(req),
      );
      res.status(201).json({ success: true, data });
    }),

    updateAddress: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.updateAddress(
        String(req.params.vendorId),
        String(req.params.addressId),
        req.body as Partial<CreateVendorAddressInput>,
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),

    deleteAddress: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.deleteAddress(
        String(req.params.vendorId),
        String(req.params.addressId),
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),

    addBankAccount: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.addBankAccount(
        String(req.params.vendorId),
        req.body as CreateBankAccountInput,
        getActor(req),
      );
      res.status(201).json({ success: true, data });
    }),

    deleteBankAccount: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.deleteBankAccount(
        String(req.params.vendorId),
        String(req.params.bankAccountId),
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),

    uploadDocument: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.uploadDocument(
        String(req.params.vendorId),
        req.body as {
          documentCategory: string;
          fileName: string;
          mimeType: string;
          contentBase64: string;
        },
        getActor(req),
      );
      res.status(201).json({ success: true, data });
    }),

    deleteDocument: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.deleteDocument(
        String(req.params.vendorId),
        String(req.params.documentId),
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),
  };
}

export const vendorController = createVendorController();
