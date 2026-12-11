import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  rbacAdminService,
  type CreateRoleInput,
  type UpdateRoleInput,
} from './rbacAdmin.service.js';

function getActor(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return {
    userId: req.user.id,
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createRbacAdminController(service = rbacAdminService) {
  return {
    listRoles: asyncHandler(async (_req: Request, res: Response) => {
      const data = await service.listRoles();
      res.status(200).json({ success: true, data });
    }),

    getRoleById: asyncHandler(async (req: Request, res: Response) => {
      const data = await service.getRoleById(String(req.params.roleId));
      res.status(200).json({ success: true, data });
    }),

    createRole: asyncHandler(async (req: Request, res: Response) => {
      const input = req.body as CreateRoleInput;
      const data = await service.createRole(input, getActor(req));
      res.status(201).json({ success: true, data });
    }),

    updateRole: asyncHandler(async (req: Request, res: Response) => {
      const input = req.body as UpdateRoleInput;
      const data = await service.updateRole(String(req.params.roleId), input, getActor(req));
      res.status(200).json({ success: true, data });
    }),

    assignPermissions: asyncHandler(async (req: Request, res: Response) => {
      const { permissionIds } = req.body as { permissionIds: string[] };
      const data = await service.assignPermissions(
        String(req.params.roleId),
        permissionIds,
        getActor(req),
      );
      res.status(200).json({ success: true, data });
    }),

    listPermissions: asyncHandler(async (_req: Request, res: Response) => {
      const data = await service.listPermissions();
      res.status(200).json({ success: true, data });
    }),
  };
}

export const rbacAdminController = createRbacAdminController();
