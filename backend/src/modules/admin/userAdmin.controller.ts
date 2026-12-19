import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import type { AdminUserListFilters } from './userAdmin.repository.js';
import {
  userAdminService,
  type CreateUserAdminInput,
  type UpdateUserAdminInput,
} from './userAdmin.service.js';

function getActorContext(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return {
    userId: req.user.id,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createUserAdminController(service = userAdminService) {
  return {
    list: asyncHandler(async (req: Request, res: Response) => {
      const query = req.query as unknown as AdminUserListFilters;
      const result = await service.listUsers(query);
      res.status(200).json({
        success: true,
        data: result.items,
        meta: result.meta,
      });
    }),

    getById: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.getUserDetails(String(req.params.userId));
      res.status(200).json({
        success: true,
        data,
      });
    }),

    create: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const input = req.body as CreateUserAdminInput;
      const data = await service.createUser(input, req.user, getActorContext(req));
      res.status(201).json({
        success: true,
        data,
      });
    }),

    update: asyncHandler(async (req: Request, res: Response) => {
      const input = req.body as UpdateUserAdminInput & { reason?: string };
      const data = await service.updateUser(
        String(req.params.userId),
        input,
        getActorContext(req),
      );
      res.status(200).json({
        success: true,
        data,
      });
    }),

    assignRoles: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const { roleIds, reason } = req.body as { roleIds: string[]; reason?: string };
      const data = await service.assignRoles(
        String(req.params.userId),
        roleIds,
        req.user,
        getActorContext(req),
        { reason },
      );
      res.status(200).json({
        success: true,
        data,
      });
    }),

    listSessions: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.listUserSessions(String(req.params.userId));
      res.status(200).json({
        success: true,
        data,
      });
    }),

    revokeSession: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.revokeUserSession(
        String(req.params.userId),
        String(req.params.sessionId),
        getActorContext(req),
      );
      res.status(200).json({
        success: true,
        data,
      });
    }),

    resetPassword: asyncHandler(async (req: Request, res: Response) => {
      const { newPassword, reason } = req.body as { newPassword: string; reason?: string };
      const data = await service.resetPassword(
        String(req.params.userId),
        newPassword,
        getActorContext(req),
        { reason },
      );
      res.status(200).json({
        success: true,
        data,
      });
    }),
  };
}

export const userAdminController = createUserAdminController();
