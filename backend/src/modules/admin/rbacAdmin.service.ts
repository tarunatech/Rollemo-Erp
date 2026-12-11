import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { securityEventRepository } from '../auth/repositories/securityEvent.repository.js';
import { notificationService } from '../notifications/notification.service.js';
import type { ActorContext } from '../organization/organization.service.js';
import {
  rbacAdminRepository,
  type RbacAdminRepositoryContract,
} from './rbacAdmin.repository.js';

const CRITICAL_SUPER_ADMIN_PERMISSIONS = [
  'admin.roles.view',
  'admin.roles.manage',
  'admin.users.view',
] as const;

export interface CreateRoleInput {
  code: string;
  name: string;
  description?: string | null;
  isActive?: boolean;
  permissionIds?: string[];
}

export interface UpdateRoleInput {
  name?: string;
  description?: string | null;
  isActive?: boolean;
}

export interface RbacAdminServiceDependencies {
  rbacRepo?: RbacAdminRepositoryContract;
  secEventRepo?: typeof securityEventRepository;
  auditService?: Pick<typeof auditLogService, 'record'>;
  notifyService?: Pick<typeof notificationService, 'notifyAdmins'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

export function createRbacAdminService(deps: RbacAdminServiceDependencies = {}) {
  const repo = deps.rbacRepo ?? rbacAdminRepository;
  const secEvents = deps.secEventRepo ?? securityEventRepository;
  const audit = deps.auditService ?? auditLogService;
  const notify = deps.notifyService ?? notificationService;
  const runTx = deps.runInTransaction ?? withTransaction;

  return {
    async listRoles() {
      return repo.listRoles();
    },

    async getRoleById(roleId: string) {
      const role = await repo.findRoleById(roleId);
      if (!role) {
        throw ApiError.notFound('Role not found');
      }
      return role;
    },

    async listPermissions() {
      return repo.listPermissions();
    },

    async createRole(input: CreateRoleInput, actor: ActorContext) {
      const createdId = await runTx(async (tx) => {
        const existing = await repo.findRoleByCode(input.code, tx);
        if (existing) {
          throw ApiError.conflict(`Role code "${input.code}" already exists`);
        }

        const permissionIds = input.permissionIds ?? [];
        if (permissionIds.length > 0) {
          const foundPerms = await repo.findPermissionsByIds(permissionIds, tx);
          if (foundPerms.length !== new Set(permissionIds).size) {
            throw ApiError.badRequest('One or more specified permissions do not exist');
          }
        }

        const created = await repo.createRole(input, tx);
        if (permissionIds.length > 0) {
          await repo.replaceRolePermissions(created.id, permissionIds, tx);
        }

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'ROLE_CREATED',
            module: 'roles',
            entityType: 'role',
            entityId: created.id,
            updatedValues: {
              code: created.code,
              name: created.name,
              isActive: created.isActive,
              permissionCount: permissionIds.length,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return created.id;
      });

      return this.getRoleById(createdId);
    },

    async updateRole(roleId: string, input: UpdateRoleInput, actor: ActorContext) {
      await runTx(async (tx) => {
        const previous = await repo.findRoleById(roleId, tx);
        if (!previous) {
          throw ApiError.notFound('Role not found');
        }

        if (previous.code === 'SUPER_ADMIN' && input.isActive === false) {
          throw ApiError.badRequest('SUPER_ADMIN system role cannot be deactivated');
        }

        const updated = await repo.updateRole(roleId, input, tx);

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'ROLE_UPDATED',
            module: 'roles',
            entityType: 'role',
            entityId: roleId,
            previousValues: {
              name: previous.name,
              description: previous.description,
              isActive: previous.isActive,
            },
            updatedValues: {
              name: updated?.name,
              description: updated?.description,
              isActive: updated?.isActive,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
      });

      return this.getRoleById(roleId);
    },

    async assignPermissions(
      roleId: string,
      permissionIds: readonly string[],
      actor: ActorContext,
    ) {
      const role = await repo.findRoleById(roleId);
      if (!role) {
        throw ApiError.notFound('Role not found');
      }

      const foundPerms = await repo.findPermissionsByIds(permissionIds);
      if (foundPerms.length !== new Set(permissionIds).size) {
        throw ApiError.badRequest('One or more specified permissions do not exist');
      }

      if (role.code === 'SUPER_ADMIN') {
        const assignedKeys = new Set(foundPerms.map((p) => p.key));
        for (const criticalKey of CRITICAL_SUPER_ADMIN_PERMISSIONS) {
          if (!assignedKeys.has(criticalKey)) {
            throw ApiError.badRequest(
              `Cannot remove critical system permission "${criticalKey}" from SUPER_ADMIN`,
            );
          }
        }
      }

      await runTx(async (tx) => {
        await repo.replaceRolePermissions(roleId, permissionIds, tx);

        await secEvents.record(
          {
            userId: actor.userId,
            eventType: 'PERMISSION_CHANGED',
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
            metadata: {
              roleId,
              roleCode: role.code,
              permissionKeys: foundPerms.map((p) => p.key),
            },
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'ROLE_PERMISSIONS_UPDATED',
            module: 'roles',
            entityType: 'role',
            entityId: roleId,
            previousValues: { permissions: role.permissions.map((p) => p.key) },
            updatedValues: { permissions: foundPerms.map((p) => p.key) },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
      });

      await notify
        .notifyAdmins({
          category: 'SECURITY',
          title: 'Role Permissions Modified',
          message: `Permissions for role ${role.name} (${role.code}) were updated.`,
          entityType: 'role',
          entityId: roleId,
          excludeUserId: actor.userId,
        })
        .catch(() => {});

      return this.getRoleById(roleId);
    },
  };
}

export const rbacAdminService = createRbacAdminService();
