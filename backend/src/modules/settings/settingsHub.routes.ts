import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import type { AuthenticatedUser } from '../../types/api.types.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ApiError } from '../../utils/ApiError.js';
import { rbacAdminRoutes } from '../admin/rbacAdmin.routes.js';
import { rbacAdminService } from '../admin/rbacAdmin.service.js';
import { rbacSyncService } from '../admin/rbacSync.service.js';
import { userAdminRoutes } from '../admin/userAdmin.routes.js';
import { userAdminService } from '../admin/userAdmin.service.js';
import { auditLogRoutes } from '../audit/auditLog.routes.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { documentSequenceRoutes } from '../document-sequences/documentSequence.routes.js';
import { organizationRoutes } from '../organization/organization.routes.js';
import { organizationService } from '../organization/organization.service.js';
import { settingsRoutes } from '../organization/settings.routes.js';
import { settingsService } from '../organization/settings.service.js';

function hasAnyPerm(user: AuthenticatedUser, perms: readonly string[]): boolean {
  if (user.permissions.includes('*') || user.roles.some((r) => r.code === 'SUPER_ADMIN')) {
    return true;
  }
  return perms.some((p) => user.permissions.includes(p));
}

export function createSettingsHubRoutes(): Router {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/overview',
    requireAnyPermission([
      'admin.settings.view',
      'settings.system.read',
      'settings.security.read',
      'admin.organization.view',
      'admin.users.view',
      'settings.users.read',
      'admin.roles.view',
      'settings.roles.read',
      'admin.audit_logs.view',
      'settings.audit.read',
      'settings.rbac.sync',
    ]),
    asyncHandler(async (req, res) => {
      if (!req.user) throw ApiError.unauthorized();
      const user = req.user;

      const canViewOrg = hasAnyPerm(user, ['admin.organization.view', 'settings.system.read']);
      const canViewSettings = hasAnyPerm(user, [
        'admin.settings.view',
        'settings.system.read',
        'settings.security.read',
      ]);
      const canViewUsers = hasAnyPerm(user, ['admin.users.view', 'settings.users.read']);
      const canViewRoles = hasAnyPerm(user, [
        'admin.roles.view',
        'settings.roles.read',
        'settings.permissions.read',
      ]);
      const canViewSync = hasAnyPerm(user, ['settings.rbac.sync', 'settings.permissions.read']);
      const canViewAudit = hasAnyPerm(user, [
        'admin.audit_logs.view',
        'settings.audit.read',
        'settings.audit_sensitive.read',
        'settings.security_events.read',
      ]);

      const [organization, systemInfo, usersRes, rolesList, syncPreview, recentAudit] =
        await Promise.all([
          canViewOrg ? organizationService.getOrganization() : Promise.resolve(null),
          canViewSettings ? settingsService.getSystemInfo() : Promise.resolve(null),
          canViewUsers
            ? userAdminService.listUsers({ page: 1, limit: 1 })
            : Promise.resolve(null),
          canViewRoles ? rbacAdminService.listRoles() : Promise.resolve(null),
          canViewSync ? rbacSyncService.previewSync() : Promise.resolve(null),
          canViewAudit
            ? auditLogService.listUnifiedLedger({ page: 1, limit: 5 }, user)
            : Promise.resolve(null),
        ]);

      res.status(200).json({
        success: true,
        data: {
          organization: organization
            ? {
                name: organization.name,
                legalName: organization.legalName,
                code: organization.code,
                defaultCurrency: organization.defaultCurrency,
                timezone: organization.timezone,
              }
            : null,
          systemInfo,
          counts: {
            totalUsers: usersRes ? usersRes.meta.total : null,
            totalRoles: rolesList ? rolesList.length : null,
            activeRoles: rolesList ? rolesList.filter((r) => r.isActive).length : null,
            totalAuditEntries: recentAudit ? recentAudit.meta.total : null,
          },
          rbacSync: syncPreview
            ? {
                isInSync: syncPreview.isInSync,
                missingPermissionsCount: syncPreview.missingPermissions.length,
                missingRolesCount: syncPreview.missingSystemRoles.length,
                superAdminMissingCount: syncPreview.superAdminMissingPermissionKeys.length,
                catalogPermissionCount: syncPreview.catalogPermissionCount,
                databasePermissionCount: syncPreview.databasePermissionCount,
              }
            : null,
          recentAuditEntries: recentAudit ? recentAudit.items : [],
        },
      });
    }),
  );

  router.use('/config', settingsRoutes);
  router.use('/organization', organizationRoutes);
  router.use('/document-sequences', documentSequenceRoutes);
  router.use('/users', userAdminRoutes);
  router.use('/audit-ledger', auditLogRoutes);
  router.use('/', rbacAdminRoutes);

  return router;
}

export const settingsHubRoutes = createSettingsHubRoutes();
