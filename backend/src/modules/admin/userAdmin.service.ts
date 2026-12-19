import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import type { AuthenticatedUser, UserStatus } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { passwordService } from '../auth/password.service.js';
import { securityEventRepository } from '../auth/repositories/securityEvent.repository.js';
import { userRepository } from '../auth/repositories/user.repository.js';
import { sessionService } from '../auth/session.service.js';
import { notificationService } from '../notifications/notification.service.js';
import type { ActorContext } from '../organization/organization.service.js';
import {
  userAdminRepository,
  type AdminUserListFilters,
  type UserAdminRepositoryContract,
} from './userAdmin.repository.js';

export interface CreateUserAdminInput {
  email: string;
  password: string;
  status?: UserStatus;
  roleIds?: string[];
}

export interface UpdateUserAdminInput {
  email?: string;
  status?: UserStatus;
}

export interface UserAdminServiceDependencies {
  userAdminRepo?: UserAdminRepositoryContract;
  authUserRepo?: typeof userRepository;
  pwdService?: typeof passwordService;
  sessService?: typeof sessionService;
  secEventRepo?: typeof securityEventRepository;
  auditService?: Pick<typeof auditLogService, 'record'>;
  notifyService?: Pick<typeof notificationService, 'createNotification' | 'notifyAdmins'>;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
}

export function createUserAdminService(deps: UserAdminServiceDependencies = {}) {
  const adminRepo = deps.userAdminRepo ?? userAdminRepository;
  const authUserRepo = deps.authUserRepo ?? userRepository;
  const pwd = deps.pwdService ?? passwordService;
  const sess = deps.sessService ?? sessionService;
  const secEvents = deps.secEventRepo ?? securityEventRepository;
  const audit = deps.auditService ?? auditLogService;
  const notify = deps.notifyService ?? notificationService;
  const runTx = deps.runInTransaction ?? withTransaction;

  function assertCanAssignRoles(
    actor: AuthenticatedUser,
    targetRoles: Array<{ id?: string; code: string; isActive: boolean }>,
    rolePermissionsMap?: Map<string, string[]>,
  ): void {
    const actorIsSuperAdmin =
      actor.permissions.includes('*') ||
      actor.roles.some((r) => r.code === 'SUPER_ADMIN');
    if (actorIsSuperAdmin) return;

    const assignsSuperAdmin = targetRoles.some((r) => r.code === 'SUPER_ADMIN');
    if (assignsSuperAdmin) {
      throw ApiError.forbidden('Only Super Admin can assign the SUPER_ADMIN role');
    }

    if (rolePermissionsMap) {
      const heldPermissions = new Set(actor.permissions);
      for (const role of targetRoles) {
        const perms = (role.id ? rolePermissionsMap.get(role.id) : undefined) ?? [];
        for (const permKey of perms) {
          if (!heldPermissions.has(permKey)) {
            throw ApiError.forbidden(
              `Privilege escalation blocked: role "${role.code}" grants permission "${permKey}" which your account does not hold`,
            );
          }
        }
      }
    }
  }

  return {
    async listUsers(filters: AdminUserListFilters) {
      return adminRepo.listUsers(filters);
    },

    async getUserDetails(userId: string) {
      const basic = await adminRepo.findByIdBasic(userId);
      if (!basic) {
        throw ApiError.notFound('User not found');
      }
      const context = await authUserRepo.findAuthoritativeContextById(userId);
      const sessions = await sess.listUserSessions(userId);

      return {
        ...basic,
        employeeProfileId: context?.employeeProfileId ?? null,
        roles: context?.roles ?? [],
        effectivePermissions: context?.permissions ?? [],
        activeSessions: sessions,
      };
    },

    async createUser(
      input: CreateUserAdminInput,
      actorUser: AuthenticatedUser,
      actor: ActorContext,
    ) {
      const existing = await authUserRepo.findByNormalizedEmail(input.email);
      if (existing) {
        throw ApiError.conflict('A user with this email already exists');
      }

      const passwordHash = await pwd.hashPassword(input.password);
      const roleIds = input.roleIds ?? [];

      const created = await runTx(async (tx) => {
        if (roleIds.length > 0) {
          const foundRoles = await adminRepo.findRolesByIds(roleIds, tx);
          if (foundRoles.length !== new Set(roleIds).size) {
            throw ApiError.badRequest('One or more specified roles do not exist');
          }
          const rolePermsMap = adminRepo.findRolePermissionsByRoleIds
            ? await adminRepo.findRolePermissionsByRoleIds(roleIds, tx)
            : undefined;
          assertCanAssignRoles(actorUser, foundRoles, rolePermsMap);
        }

        const user = await adminRepo.createUser(
          {
            email: input.email,
            passwordHash,
            status: input.status ?? 'ACTIVE',
          },
          tx,
        );

        if (roleIds.length > 0) {
          await adminRepo.replaceUserRoles(user.id, roleIds, actor.userId, tx);
        }

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'USER_CREATED',
            module: 'users',
            entityType: 'user',
            entityId: user.id,
            updatedValues: {
              email: user.email,
              status: user.status,
              roleIds,
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return user;
      });

      await notify
        .notifyAdmins({
          category: 'ADMIN',
          title: 'New User Account Created',
          message: `User account ${created.email} was created.`,
          entityType: 'user',
          entityId: created.id,
          excludeUserId: actor.userId,
        })
        .catch(() => {});

      return this.getUserDetails(created.id);
    },

    async updateUser(
      userId: string,
      input: UpdateUserAdminInput & { reason?: string },
      actor: ActorContext,
    ) {
      if (userId === actor.userId && input.status && input.status !== 'ACTIVE') {
        throw ApiError.badRequest('You cannot deactivate or lock your own account');
      }

      const previous = await runTx(async (tx) => {
        const prev = await adminRepo.findByIdBasic(userId, tx);
        if (!prev) {
          throw ApiError.notFound('User not found');
        }

        if (input.email && input.email.toLowerCase() !== prev.email.toLowerCase()) {
          const conflict = await authUserRepo.findByNormalizedEmail(input.email);
          if (conflict && conflict.id !== userId) {
            throw ApiError.conflict('Another user already uses this email');
          }
        }

        if (input.status && input.status !== 'ACTIVE') {
          const otherSuperAdmins = await adminRepo.countActiveSuperAdminsExcluding(userId, tx);
          if (otherSuperAdmins === 0) {
            const context = await authUserRepo.findAuthoritativeContextById(userId);
            if (context?.roles.some((r) => r.code === 'SUPER_ADMIN')) {
              throw ApiError.badRequest('Cannot deactivate the last active Super Admin');
            }
          }
        }

        await adminRepo.updateUser(userId, input, tx);

        if (input.status && input.status !== prev.status) {
          await secEvents.record(
            {
              userId,
              eventType: 'ACCOUNT_STATUS_CHANGED',
              ipAddress: actor.ipAddress,
              userAgent: actor.userAgent,
              metadata: {
                previousStatus: prev.status,
                newStatus: input.status,
                changedBy: actor.userId,
                ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
              },
            },
            tx,
          );
        }

        await audit.record(
          {
            actorUserId: actor.userId,
            action:
              input.status && input.status !== 'ACTIVE' ? 'USER_DEACTIVATED' : 'USER_UPDATED',
            module: 'users',
            entityType: 'user',
            entityId: userId,
            previousValues: { email: prev.email, status: prev.status },
            updatedValues: {
              email: input.email ?? prev.email,
              status: input.status ?? prev.status,
            },
            metadata: input.reason?.trim() ? { reason: input.reason.trim() } : {},
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return prev;
      });

      if (input.status && input.status !== 'ACTIVE') {
        await sess.logoutAll({
          userId,
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
        });
      }

      void previous;
      return this.getUserDetails(userId);
    },

    async assignRoles(
      userId: string,
      roleIds: readonly string[],
      actorUser: AuthenticatedUser,
      actor: ActorContext,
      options: { reason?: string } = {},
    ) {
      const actorIsSuperAdmin =
        actorUser.permissions.includes('*') ||
        actorUser.roles.some((r) => r.code === 'SUPER_ADMIN');

      if (userId === actor.userId && !actorIsSuperAdmin) {
        throw ApiError.forbidden(
          'Privilege escalation blocked: only Super Admin can modify their own role assignments',
        );
      }

      const foundRoles = await runTx(async (tx) => {
        const targetUser = await adminRepo.findByIdBasic(userId, tx);
        if (!targetUser) {
          throw ApiError.notFound('User not found');
        }

        const previousContext = await authUserRepo.findAuthoritativeContextById(userId);
        const resolvedRoles = await adminRepo.findRolesByIds(roleIds, tx);
        if (resolvedRoles.length !== new Set(roleIds).size) {
          throw ApiError.badRequest('One or more specified roles do not exist');
        }

        const rolePermsMap = adminRepo.findRolePermissionsByRoleIds
          ? await adminRepo.findRolePermissionsByRoleIds(roleIds, tx)
          : undefined;
        assertCanAssignRoles(actorUser, resolvedRoles, rolePermsMap);

        const hadSuperAdmin = previousContext?.roles.some((r) => r.code === 'SUPER_ADMIN') ?? false;
        const keepsSuperAdmin = resolvedRoles.some((r) => r.code === 'SUPER_ADMIN' && r.isActive);
        if (hadSuperAdmin && !keepsSuperAdmin) {
          const otherSuperAdmins = await adminRepo.countActiveSuperAdminsExcluding(userId, tx);
          if (otherSuperAdmins === 0) {
            throw ApiError.badRequest('Cannot remove SUPER_ADMIN from the last active Super Admin');
          }
        }

        await adminRepo.replaceUserRoles(userId, roleIds, actor.userId, tx);

        const reason = options.reason?.trim();
        await secEvents.record(
          {
            userId,
            eventType: 'ROLE_ASSIGNED',
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
            metadata: {
              assignedBy: actor.userId,
              roleCodes: resolvedRoles.map((r) => r.code),
              ...(reason ? { reason } : {}),
            },
          },
          tx,
        );

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'USER_ROLES_UPDATED',
            module: 'users',
            entityType: 'user',
            entityId: userId,
            previousValues: {
              roles: previousContext?.roles.map((r) => r.code) ?? [],
            },
            updatedValues: {
              roles: resolvedRoles.map((r) => r.code),
            },
            metadata: reason ? { reason } : {},
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        return resolvedRoles;
      });

      await notify
        .createNotification({
          recipientUserId: userId,
          category: 'SECURITY',
          title: 'Your Roles Were Updated',
          message: `Assigned roles: ${foundRoles.map((r) => r.name).join(', ') || 'None'}.`,
          entityType: 'user',
          entityId: userId,
        })
        .catch(() => {});

      return this.getUserDetails(userId);
    },

    async listUserSessions(userId: string) {
      const user = await adminRepo.findByIdBasic(userId);
      if (!user) {
        throw ApiError.notFound('User not found');
      }
      return sess.listUserSessions(userId);
    },

    async revokeUserSession(
      userId: string,
      sessionId: string,
      actor: ActorContext,
    ) {
      await sess.revokeIndividualSession({
        userId,
        sessionId,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });

      await audit.record({
        actorUserId: actor.userId,
        action: 'USER_SESSION_REVOKED',
        module: 'users',
        entityType: 'session',
        entityId: sessionId,
        metadata: { targetUserId: userId },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });

      return { revoked: true };
    },

    async resetPassword(
      userId: string,
      newPassword: string,
      actor: ActorContext,
      options: { reason?: string } = {},
    ) {
      const user = await adminRepo.findByIdBasic(userId);
      if (!user) {
        throw ApiError.notFound('User not found');
      }

      const passwordHash = await pwd.hashPassword(newPassword);

      await runTx(async (tx) => {
        await authUserRepo.updatePasswordHash(userId, passwordHash, new Date(), tx);

        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'USER_PASSWORD_RESET',
            module: 'users',
            entityType: 'user',
            entityId: userId,
            metadata: {
              targetEmail: user.email,
              ...(options.reason?.trim() ? { reason: options.reason.trim() } : {}),
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );
      });

      await sess.logoutAll({
        userId,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });

      await notify
        .createNotification({
          recipientUserId: userId,
          category: 'SECURITY',
          title: 'Password Reset by Administrator',
          message: 'Your account password was reset by an administrator. Please sign in again.',
          entityType: 'user',
          entityId: userId,
        })
        .catch(() => {});

      return { reset: true };
    },
  };
}

export const userAdminService = createUserAdminService();
