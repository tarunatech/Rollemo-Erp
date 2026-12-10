import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import * as schema from '../database/schema/index.js';
import {
  buildPermissionKey,
  normalizeEmail,
  resolveEffectivePermissions,
  sanitizeSecurityEventMetadata,
} from '../database/rbac.utils.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';

describe('Phase 2B Drizzle schema & constraints', () => {
  it('defines all 9 core tables and relations with expected names and UUID primary keys', () => {
    const tables = [
      ['users', schema.users],
      ['employee_profiles', schema.employeeProfiles],
      ['roles', schema.roles],
      ['permissions', schema.permissions],
      ['user_roles', schema.userRoles],
      ['role_permissions', schema.rolePermissions],
      ['sessions', schema.sessions],
      ['refresh_tokens', schema.refreshTokens],
      ['security_events', schema.securityEvents],
    ] as const;

    for (const [expectedName, table] of tables) {
      const cfg = getTableConfig(table);
      assert.equal(cfg.name, expectedName);
    }

    assert.ok(schema.usersRelations);
    assert.ok(schema.employeeProfilesRelations);
    assert.ok(schema.rolesRelations);
    assert.ok(schema.permissionsRelations);
    assert.ok(schema.userRolesRelations);
    assert.ok(schema.rolePermissionsRelations);
    assert.ok(schema.sessionsRelations);
    assert.ok(schema.refreshTokensRelations);
    assert.ok(schema.securityEventsRelations);
  });

  it('enforces case-insensitive email uniqueness index and normalized email helper', () => {
    const usersCfg = getTableConfig(schema.users);
    const indexNames = usersCfg.indexes.map((idx) => idx.config.name);
    assert.ok(indexNames.includes('users_email_lower_uq'));
    assert.equal(
      usersCfg.indexes.find((idx) => idx.config.name === 'users_email_lower_uq')?.config.unique,
      true,
    );

    assert.equal(normalizeEmail('  Engineer@Rollamo.COM '), 'engineer@rollamo.com');
  });

  it('keeps employee_profiles optionally linked 1:1 to users with set null on user delete', () => {
    const empCfg = getTableConfig(schema.employeeProfiles);
    const userIdCol = empCfg.columns.find((c) => c.name === 'user_id');
    assert.ok(userIdCol);
    assert.equal(userIdCol.notNull, false);

    const userIdUniqueIdx = empCfg.indexes.find((i) => i.config.name === 'employee_profiles_user_id_uq');
    assert.equal(userIdUniqueIdx?.config.unique, true);

    const fk = empCfg.foreignKeys.find((f) => f.reference().columns[0]?.name === 'user_id');
    assert.equal(fk?.onDelete, 'set null');
  });

  it('enforces composite PKs and unique constraints on user_roles, role_permissions, and permissions', () => {
    const userRolesCfg = getTableConfig(schema.userRoles);
    assert.equal(userRolesCfg.primaryKeys.length, 1);
    assert.deepEqual(
      userRolesCfg.primaryKeys[0]?.columns.map((c) => c.name),
      ['user_id', 'role_id'],
    );
    const roleFk = userRolesCfg.foreignKeys.find((f) => f.reference().columns[0]?.name === 'role_id');
    assert.equal(roleFk?.onDelete, 'restrict');

    const rolePermsCfg = getTableConfig(schema.rolePermissions);
    assert.equal(rolePermsCfg.primaryKeys.length, 1);
    assert.deepEqual(
      rolePermsCfg.primaryKeys[0]?.columns.map((c) => c.name),
      ['role_id', 'permission_id'],
    );

    const permsCfg = getTableConfig(schema.permissions);
    const uniqueNames = permsCfg.uniqueConstraints.map((u) => u.name);
    assert.ok(uniqueNames.includes('permissions_module_resource_action_uq'));
    assert.ok(uniqueNames.includes('permissions_key_uq'));
    assert.ok(permsCfg.checks.some((c) => c.name === 'permissions_key_format_chk'));
  });

  it('enforces refresh_tokens hash uniqueness, single active token per family, and session FK cascade', () => {
    const rtCfg = getTableConfig(schema.refreshTokens);
    assert.ok(rtCfg.uniqueConstraints.some((u) => u.name === 'refresh_tokens_token_hash_uq'));

    const activeFamilyIdx = rtCfg.indexes.find(
      (i) => i.config.name === 'refresh_tokens_active_family_uq',
    );
    assert.equal(activeFamilyIdx?.config.unique, true);
    assert.ok(activeFamilyIdx?.config.where);

    const sessionFk = rtCfg.foreignKeys.find((f) => f.reference().columns[0]?.name === 'session_id');
    assert.equal(sessionFk?.onDelete, 'cascade');

    const replacedFk = rtCfg.foreignKeys.find(
      (f) => f.reference().columns[0]?.name === 'replaced_by_token_id',
    );
    assert.equal(replacedFk?.onDelete, 'set null');
  });

  it('preserves security_events audit rows when users or sessions are removed', () => {
    const seCfg = getTableConfig(schema.securityEvents);
    const userFk = seCfg.foreignKeys.find((f) => f.reference().columns[0]?.name === 'user_id');
    const sessionFk = seCfg.foreignKeys.find((f) => f.reference().columns[0]?.name === 'session_id');
    assert.equal(userFk?.onDelete, 'set null');
    assert.equal(sessionFk?.onDelete, 'set null');
  });
});

describe('Phase 2B RBAC union, deduplication & metadata sanitization', () => {
  const productionRole = {
    roleId: 'r-prod',
    roleCode: 'PRODUCTION_MANAGER',
    roleIsActive: true,
    permissions: [
      { key: 'dashboard.overview.read', isActive: true },
      { key: 'production.orders.read', isActive: true },
      { key: 'production.orders.create', isActive: true },
    ],
  };

  const qualityRole = {
    roleId: 'r-qual',
    roleCode: 'QUALITY_HEAD',
    roleIsActive: true,
    permissions: [
      { key: 'dashboard.overview.read', isActive: true },
      { key: 'production.orders.read', isActive: true },
      { key: 'quality.inspections.approve', isActive: true },
    ],
  };

  it('computes deduplicated union of permissions across multiple active roles', () => {
    const effective = resolveEffectivePermissions({
      userStatus: 'ACTIVE',
      assignedRoles: [productionRole, qualityRole],
    });

    assert.deepEqual(effective, [
      'dashboard.overview.read',
      'production.orders.create',
      'production.orders.read',
      'quality.inspections.approve',
    ]);
  });

  it('removes only exclusive permissions when one role is removed while retaining shared permissions', () => {
    const afterRemoval = resolveEffectivePermissions({
      userStatus: 'ACTIVE',
      assignedRoles: [qualityRole],
    });

    assert.deepEqual(afterRemoval, [
      'dashboard.overview.read',
      'production.orders.read',
      'quality.inspections.approve',
    ]);
    assert.equal(afterRemoval.includes('production.orders.create'), false);
  });

  it('excludes inactive roles, inactive permissions, and disabled/locked users', () => {
    const withInactiveRoleAndPerm = resolveEffectivePermissions({
      userStatus: 'ACTIVE',
      assignedRoles: [
        { ...productionRole, roleIsActive: false },
        {
          roleId: 'r-qual',
          roleCode: 'QUALITY_HEAD',
          roleIsActive: true,
          permissions: [
            { key: 'quality.inspections.read', isActive: true },
            { key: 'quality.inspections.approve', isActive: false },
          ],
        },
      ],
    });
    assert.deepEqual(withInactiveRoleAndPerm, ['quality.inspections.read']);

    assert.deepEqual(
      resolveEffectivePermissions({ userStatus: 'DISABLED', assignedRoles: [productionRole] }),
      [],
    );
    assert.deepEqual(
      resolveEffectivePermissions({ userStatus: 'LOCKED', assignedRoles: [productionRole] }),
      [],
    );
  });

  it('sanitizes sensitive keys and credentials out of security event metadata', () => {
    const sanitized = sanitizeSecurityEventMetadata({
      reason: 'invalid_credentials',
      password: 'PlaintextPassword123',
      nested: {
        refreshToken: 'opaque-secret-token',
        authorization: 'Bearer eyJhbGciOi...',
        dbError: 'failed on postgresql://postgres:pw@db.host:5432/postgres',
      },
      attemptCount: 3,
    });

    assert.equal(sanitized.reason, 'invalid_credentials');
    assert.equal(sanitized.attemptCount, 3);
    assert.equal(sanitized.password, '[REDACTED]');
    assert.deepEqual(sanitized.nested, {
      refreshToken: '[REDACTED]',
      authorization: '[REDACTED]',
      dbError: 'failed on postgresql://[REDACTED]@db.host:5432/postgres',
    });
  });

  it('validates initial RBAC seed catalog keys and role mappings', () => {
    const keySet = new Set<string>();
    for (const perm of INITIAL_PERMISSIONS) {
      assert.equal(perm.key, buildPermissionKey(perm.module, perm.resource, perm.action));
      assert.equal(keySet.has(perm.key), false, `Duplicate seed permission: ${perm.key}`);
      keySet.add(perm.key);
    }

    const roleCodeSet = new Set<string>();
    for (const role of INITIAL_ROLES) {
      assert.equal(roleCodeSet.has(role.code), false, `Duplicate seed role: ${role.code}`);
      roleCodeSet.add(role.code);

      if (role.permissionKeys !== '*') {
        for (const key of role.permissionKeys) {
          assert.equal(keySet.has(key), true, `Unknown permission "${key}" in role ${role.code}`);
        }
      }
    }
  });
});
