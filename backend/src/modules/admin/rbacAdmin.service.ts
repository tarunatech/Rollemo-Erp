import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import type { AuthenticatedUser } from '../../types/api.types.js';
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

function isSuperAdminActor(actorUser: AuthenticatedUser): boolean {
  return (
    actorUser.permissions.includes('*') ||
    actorUser.roles.some((r) => r.code === 'SUPER_ADMIN')
  );
}

function assertActorCanManagePermissions(
  actorUser: AuthenticatedUser | undefined,
  requestedPermissionKeys: readonly string[],
  targetRole?: { id: string; code: string; isSystem?: boolean },
): void {
  if (!actorUser) return;
  if (isSuperAdminActor(actorUser)) return;

  if (targetRole?.code === 'SUPER_ADMIN' || targetRole?.isSystem) {
    throw ApiError.forbidden('Only Super Admin can modify system or SUPER_ADMIN role permissions');
  }

  if (targetRole && actorUser.roles.some((r) => r.id === targetRole.id)) {
    throw ApiError.forbidden(
      'Privilege escalation blocked: you cannot modify permissions on a role assigned to your own account',
    );
  }

  const held = new Set(actorUser.permissions);
  for (const key of requestedPermissionKeys) {
    if (!held.has(key)) {
      throw ApiError.forbidden(
        `Privilege escalation blocked: you cannot grant permission "${key}" because your account does not hold it`,
      );
    }
  }
}

export interface CreateRoleInput {
  code: string;
  name: string;
  description?: string | null;
  isActive?: boolean;
  permissionIds?: string[];
  reason?: string;
}

export interface UpdateRoleInput {
  name?: string;
  description?: string | null;
  isActive?: boolean;
  reason?: string;
}

export interface RoleMutationOptions {
  actorUser?: AuthenticatedUser;
  reason?: string;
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

    async createRole(
      input: CreateRoleInput,
      actor: ActorContext,
      options: RoleMutationOptions = {},
    ) {
      const createdId = await runTx(async (tx) => {
        const existing = await repo.findRoleByCode(input.code, tx);
        if (existing) {
          throw ApiError.conflict(`Role code "${input.code}" already exists`);
        }

        const permissionIds = input.permissionIds ?? [];
        let foundPermKeys: string[] = [];
        if (permissionIds.length > 0) {
          const foundPerms = await repo.findPermissionsByIds(permissionIds, tx);
          if (foundPerms.length !== new Set(permissionIds).size) {
            throw ApiError.badRequest('One or more specified permissions do not exist');
          }
          if (foundPerms.some((p) => !p.isActive)) {
            throw ApiError.badRequest('Cannot assign inactive permissions to a role');
          }
          foundPermKeys = foundPerms.map((p) => p.key);
          assertActorCanManagePermissions(options.actorUser, foundPermKeys);
        }

        const created = await repo.createRole(input, tx);
        if (permissionIds.length > 0) {
          await repo.replaceRolePermissions(created.id, permissionIds, tx);
        }

        const reason = options.reason?.trim() || input.reason?.trim();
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
              permissions: foundPermKeys,
            },
            metadata: reason ? { reason } : {},
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return created.id;
      });

      return this.getRoleById(createdId);
    },

    async updateRole(
      roleId: string,
      input: UpdateRoleInput,
      actor: ActorContext,
      options: RoleMutationOptions = {},
    ) {
      await runTx(async (tx) => {
        const previous = await repo.findRoleById(roleId, tx);
        if (!previous) {
          throw ApiError.notFound('Role not found');
        }

        if (previous.code === 'SUPER_ADMIN' && input.isActive === false) {
          throw ApiError.badRequest('SUPER_ADMIN system role cannot be deactivated');
        }

        if (previous.isSystem && input.isActive === false) {
          throw ApiError.badRequest(`System role "${previous.code}" cannot be deactivated`);
        }

        if (options.actorUser && !isSuperAdminActor(options.actorUser)) {
          if (previous.code === 'SUPER_ADMIN' || previous.isSystem) {
            throw ApiError.forbidden('Only Super Admin can modify system roles');
          }
          if (
            input.isActive === false &&
            options.actorUser.roles.some((r) => r.id === previous.id)
          ) {
            throw ApiError.forbidden('You cannot deactivate a role assigned to your own account');
          }
        }

        const updated = await repo.updateRole(roleId, input, tx);
        const reason = options.reason?.trim() || input.reason?.trim();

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
            metadata: reason ? { reason } : {},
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
      options: RoleMutationOptions = {},
    ) {
      let roleCode = '';
      let roleName = '';

      await runTx(async (tx) => {
        const role = await repo.findRoleById(roleId, tx);
        if (!role) {
          throw ApiError.notFound('Role not found');
        }
        roleCode = role.code;
        roleName = role.name;

        const foundPerms = await repo.findPermissionsByIds(permissionIds, tx);
        if (foundPerms.length !== new Set(permissionIds).size) {
          throw ApiError.badRequest('One or more specified permissions do not exist');
        }
        if (foundPerms.some((p) => !p.isActive)) {
          throw ApiError.badRequest('Cannot assign inactive permissions to a role');
        }

        const assignedKeys = foundPerms.map((p) => p.key);
        if (role.code === 'SUPER_ADMIN') {
          const assignedSet = new Set(assignedKeys);
          for (const criticalKey of CRITICAL_SUPER_ADMIN_PERMISSIONS) {
            if (!assignedSet.has(criticalKey)) {
              throw ApiError.badRequest(
                `Cannot remove critical system permission "${criticalKey}" from SUPER_ADMIN`,
              );
            }
          }
        }

        assertActorCanManagePermissions(options.actorUser, assignedKeys, {
          id: role.id,
          code: role.code,
          isSystem: role.isSystem,
        });

        await repo.replaceRolePermissions(roleId, permissionIds, tx);

        const reason = options.reason?.trim();
        await secEvents.record(
          {
            userId: actor.userId,
            eventType: 'PERMISSION_CHANGED',
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
            metadata: {
              roleId,
              roleCode: role.code,
              permissionKeys: assignedKeys,
              ...(reason ? { reason } : {}),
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
            updatedValues: { permissions: assignedKeys },
            metadata: reason ? { reason } : {},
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
          message: `Permissions for role ${roleName} (${roleCode}) were updated.`,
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
