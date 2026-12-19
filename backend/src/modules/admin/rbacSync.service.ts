import { inArray, eq } from 'drizzle-orm';
import { getDb, withTransaction, type DatabaseTransaction } from '../../database/index.js';
import {
  INITIAL_PERMISSIONS,
  INITIAL_ROLES,
  type SeedPermissionDef,
  type SeedRoleDef,
} from '../../database/seeds/rbac.catalog.js';
import { permissions, rolePermissions, roles } from '../../database/schema/index.js';
import { auditLogService } from '../audit/auditLog.service.js';
import { securityEventRepository } from '../auth/repositories/securityEvent.repository.js';
import type { ActorContext } from '../organization/organization.service.js';

export interface RbacSyncPreviewResult {
  catalogPermissionCount: number;
  catalogRoleCount: number;
  databasePermissionCount: number;
  databaseRoleCount: number;
  missingPermissions: Array<{
    key: string;
    module: string;
    resource: string;
    action: string;
    description: string;
  }>;
  reactivatedPermissionKeys: string[];
  missingSystemRoles: Array<{
    code: string;
    name: string;
    isSystem: boolean;
  }>;
  superAdminMissingPermissionKeys: string[];
  preservedCustomRoleCodes: string[];
  isInSync: boolean;
}

export interface RbacSyncExecutionResult {
  alreadyInSync: boolean;
  addedPermissions: string[];
  reactivatedPermissions: string[];
  addedRoles: string[];
  superAdminGrantedPermissions: string[];
  preservedCustomRoleCodes: string[];
  totalCatalogPermissions: number;
  syncedAt: string;
}

export interface RbacSyncServiceDependencies {
  catalogPermissions?: readonly SeedPermissionDef[];
  catalogRoles?: readonly SeedRoleDef[];
  auditService?: Pick<typeof auditLogService, 'record'>;
  secEventRepo?: typeof securityEventRepository;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  getExecutor?: () => ReturnType<typeof getDb>;
}

export function createRbacSyncService(deps: RbacSyncServiceDependencies = {}) {
  const catalogPerms = deps.catalogPermissions ?? INITIAL_PERMISSIONS;
  const catalogRoles = deps.catalogRoles ?? INITIAL_ROLES;
  const audit = deps.auditService ?? auditLogService;
  const secEvents = deps.secEventRepo ?? securityEventRepository;
  const runTx = deps.runInTransaction ?? withTransaction;
  const getExec = deps.getExecutor ?? getDb;

  async function inspectDiff(txOrExec: ReturnType<typeof getDb> | DatabaseTransaction) {
    const existingPermissions = await txOrExec.select().from(permissions);
    const existingRoles = await txOrExec.select().from(roles);

    const permByKey = new Map(existingPermissions.map((p) => [p.key, p]));
    const roleByCode = new Map(existingRoles.map((r) => [r.code, r]));

    const missingPermissions = catalogPerms
      .filter((p) => !permByKey.has(p.key))
      .map((p) => ({
        key: p.key,
        module: p.module,
        resource: p.resource,
        action: p.action,
        description: p.description,
      }));

    const reactivatedPermissionKeys = catalogPerms
      .filter((p) => {
        const existing = permByKey.get(p.key);
        return existing && !existing.isActive;
      })
      .map((p) => p.key);

    const missingSystemRoles = catalogRoles
      .filter((r) => !roleByCode.has(r.code))
      .map((r) => ({
        code: r.code,
        name: r.name,
        isSystem: r.isSystem,
      }));

    const superAdminRole = roleByCode.get('SUPER_ADMIN');
    let superAdminGrantedIds = new Set<string>();
    if (superAdminRole) {
      const saLinks = await txOrExec
        .select({ permissionId: rolePermissions.permissionId })
        .from(rolePermissions)
        .where(eq(rolePermissions.roleId, superAdminRole.id));
      superAdminGrantedIds = new Set(saLinks.map((l) => l.permissionId));
    }

    const superAdminMissingPermissionKeys: string[] = [];
    for (const def of catalogPerms) {
      const dbPerm = permByKey.get(def.key);
      if (!dbPerm || !superAdminRole || !superAdminGrantedIds.has(dbPerm.id)) {
        superAdminMissingPermissionKeys.push(def.key);
      }
    }

    const preservedCustomRoleCodes = existingRoles
      .filter((r) => r.code !== 'SUPER_ADMIN')
      .map((r) => r.code);

    return {
      existingPermissions,
      existingRoles,
      permByKey,
      roleByCode,
      missingPermissions,
      reactivatedPermissionKeys,
      missingSystemRoles,
      superAdminMissingPermissionKeys,
      preservedCustomRoleCodes,
    };
  }

  return {
    async previewSync(): Promise<RbacSyncPreviewResult> {
      const diff = await inspectDiff(getExec());
      const isInSync =
        diff.missingPermissions.length === 0 &&
        diff.reactivatedPermissionKeys.length === 0 &&
        diff.missingSystemRoles.length === 0 &&
        diff.superAdminMissingPermissionKeys.length === 0;

      return {
        catalogPermissionCount: catalogPerms.length,
        catalogRoleCount: catalogRoles.length,
        databasePermissionCount: diff.existingPermissions.length,
        databaseRoleCount: diff.existingRoles.length,
        missingPermissions: diff.missingPermissions,
        reactivatedPermissionKeys: diff.reactivatedPermissionKeys,
        missingSystemRoles: diff.missingSystemRoles,
        superAdminMissingPermissionKeys: diff.superAdminMissingPermissionKeys,
        preservedCustomRoleCodes: diff.preservedCustomRoleCodes,
        isInSync,
      };
    },

    async executeSync(
      actor: ActorContext,
      options: { reason?: string } = {},
    ): Promise<RbacSyncExecutionResult> {
      return runTx(async (tx) => {
        const before = await inspectDiff(tx);
        const addedPermissions: string[] = [];
        const reactivatedPermissions: string[] = [];
        const addedRoles: string[] = [];
        const superAdminGrantedPermissions: string[] = [];

        if (before.missingPermissions.length > 0) {
          await tx
            .insert(permissions)
            .values(
              before.missingPermissions.map((p) => ({
                key: p.key,
                module: p.module,
                resource: p.resource,
                action: p.action,
                description: p.description,
                isActive: true,
              })),
            )
            .onConflictDoNothing({ target: permissions.key });
          addedPermissions.push(...before.missingPermissions.map((p) => p.key));
        }

        if (before.reactivatedPermissionKeys.length > 0) {
          await tx
            .update(permissions)
            .set({ isActive: true })
            .where(inArray(permissions.key, before.reactivatedPermissionKeys));
          reactivatedPermissions.push(...before.reactivatedPermissionKeys);
        }

        // Refresh permissions map after inserts/updates
        const allPerms = await tx.select().from(permissions);
        const permIdByKey = new Map(allPerms.map((p) => [p.key, p.id]));

        // Insert missing catalog roles only; preserve existing non-SUPER_ADMIN role assignments
        for (const roleDef of catalogRoles) {
          if (!before.roleByCode.has(roleDef.code)) {
            const [createdRole] = await tx
              .insert(roles)
              .values({
                code: roleDef.code,
                name: roleDef.name,
                description: roleDef.description,
                isSystem: roleDef.isSystem,
                isActive: true,
              })
              .onConflictDoNothing({ target: roles.code })
              .returning();

            if (createdRole) {
              addedRoles.push(createdRole.code);
              const targetKeys =
                roleDef.permissionKeys === '*'
                  ? catalogPerms.map((p) => p.key)
                  : roleDef.permissionKeys;
              const permIds = targetKeys
                .map((k) => permIdByKey.get(k))
                .filter((id): id is string => Boolean(id));
              if (permIds.length > 0) {
                await tx
                  .insert(rolePermissions)
                  .values(permIds.map((permissionId) => ({ roleId: createdRole.id, permissionId })))
                  .onConflictDoNothing();
              }
            }
          }
        }

        // Ensure SUPER_ADMIN covers every active catalog permission idempotently
        const [superAdmin] = await tx
          .select()
          .from(roles)
          .where(eq(roles.code, 'SUPER_ADMIN'))
          .limit(1);

        if (superAdmin) {
          const currentSaLinks = await tx
            .select({ permissionId: rolePermissions.permissionId })
            .from(rolePermissions)
            .where(eq(rolePermissions.roleId, superAdmin.id));
          const currentSaSet = new Set(currentSaLinks.map((l) => l.permissionId));
          const missingSaLinks: Array<{ roleId: string; permissionId: string }> = [];

          for (const def of catalogPerms) {
            const pid = permIdByKey.get(def.key);
            if (pid && !currentSaSet.has(pid)) {
              missingSaLinks.push({ roleId: superAdmin.id, permissionId: pid });
              superAdminGrantedPermissions.push(def.key);
            }
          }

          if (missingSaLinks.length > 0) {
            await tx.insert(rolePermissions).values(missingSaLinks).onConflictDoNothing();
          }
        }

        const alreadyInSync =
          addedPermissions.length === 0 &&
          reactivatedPermissions.length === 0 &&
          addedRoles.length === 0 &&
          superAdminGrantedPermissions.length === 0;

        const reason = options.reason?.trim();
        await audit.record(
          {
            actorUserId: actor.userId,
            action: 'RBAC_CATALOG_SYNCED',
            module: 'roles',
            entityType: 'rbac_catalog',
            entityId: 'canonical_catalog',
            updatedValues: {
              addedPermissions,
              reactivatedPermissions,
              addedRoles,
              superAdminGrantedPermissions,
              alreadyInSync,
            },
            metadata: {
              preservedCustomRoleCodes: before.preservedCustomRoleCodes,
              totalCatalogPermissions: catalogPerms.length,
              ...(reason ? { reason } : {}),
            },
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
          },
          tx,
        );

        await secEvents.record(
          {
            userId: actor.userId,
            eventType: 'PERMISSION_CHANGED',
            ipAddress: actor.ipAddress,
            userAgent: actor.userAgent,
            metadata: {
              syncAction: 'RBAC_CATALOG_SYNCED',
              addedPermissionsCount: addedPermissions.length,
              superAdminGrantedCount: superAdminGrantedPermissions.length,
              ...(reason ? { reason } : {}),
            },
          },
          tx,
        );

        return {
          alreadyInSync,
          addedPermissions,
          reactivatedPermissions,
          addedRoles,
          superAdminGrantedPermissions,
          preservedCustomRoleCodes: before.preservedCustomRoleCodes,
          totalCatalogPermissions: catalogPerms.length,
          syncedAt: new Date().toISOString(),
        };
      });
    },
  };
}

export const rbacSyncService = createRbacSyncService();
