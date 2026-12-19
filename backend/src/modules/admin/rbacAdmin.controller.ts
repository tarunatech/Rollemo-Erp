import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  rbacAdminService,
  type CreateRoleInput,
  type UpdateRoleInput,
} from './rbacAdmin.service.js';
import { rbacSyncService } from './rbacSync.service.js';

function getActor(req: Request) {
  if (!req.user) throw ApiError.unauthorized();
  return {
    userId: req.user.id,
    isSuperAdmin:
      req.user.permissions.includes('*') || req.user.roles.some((r) => r.code === 'SUPER_ADMIN'),
    ipAddress: req.ip ?? null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

export function createRbacAdminController(
  service = rbacAdminService,
  syncService = rbacSyncService,
) {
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
      if (!req.user) throw ApiError.unauthorized();
      const input = req.body as CreateRoleInput;
      const data = await service.createRole(input, getActor(req), {
        actorUser: req.user,
        reason: input.reason,
      });
      res.status(201).json({ success: true, data });
    }),

    updateRole: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const input = req.body as UpdateRoleInput;
      const data = await service.updateRole(String(req.params.roleId), input, getActor(req), {
        actorUser: req.user,
        reason: input.reason,
      });
      res.status(200).json({ success: true, data });
    }),

    assignPermissions: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) throw ApiError.unauthorized();
      const { permissionIds, reason } = req.body as { permissionIds: string[]; reason?: string };
      const data = await service.assignPermissions(
        String(req.params.roleId),
        permissionIds,
        getActor(req),
        {
          actorUser: req.user,
          reason,
        },
      );
      res.status(200).json({ success: true, data });
    }),

    listPermissions: asyncHandler(async (_req: Request, res: Response) => {
      const data = await service.listPermissions();
      res.status(200).json({ success: true, data });
    }),

    previewRbacSync: asyncHandler(async (_req: Request, res: Response) => {
      const data = await syncService.previewSync();
      res.status(200).json({ success: true, data });
    }),

    syncRbacCatalog: asyncHandler(async (req: Request, res: Response) => {
      const reason = (req.body as { reason?: string } | undefined)?.reason;
      const data = await syncService.executeSync(getActor(req), { reason });
      res.status(200).json({ success: true, data });
    }),
  };
}

export const rbacAdminController = createRbacAdminController();
