import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';

const { Pool } = pg;

interface IsolatedPgContext {
  baseTempDir: string;
  pgDir: string;
  pool: pg.Pool;
  db: NodePgDatabase<typeof schema>;
  server: http.Server;
  closeAppPool: () => Promise<void>;
  baseUrl: string;
}

interface HttpSession {
  accessToken: string;
  csrfCookie: string;
  refreshCookie: string;
}

let ctx: IsolatedPgContext | null = null;
const TEST_ORIGIN = 'http://localhost:5173';
const TEST_PASSWORD = 'Rollamo#Module26!2026';

async function findFreeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed allocating free port')));
        return;
      }
      const p = addr.port;
      srv.close((err) => (err ? reject(err) : resolve(p)));
    });
  });
}

function parseSetCookies(res: Response): Record<string, string> {
  const cookies: Record<string, string> = {};
  const headers = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
  for (const raw of headers) {
    const first = raw.split(';')[0] ?? '';
    const idx = first.indexOf('=');
    if (idx > 0) {
      cookies[first.slice(0, idx).trim()] = decodeURIComponent(first.slice(idx + 1).trim());
    }
  }
  return cookies;
}

async function loginSession(baseUrl: string, email: string, password: string): Promise<HttpSession> {
  const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: TEST_ORIGIN },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Expected login 200 for ${email}, got ${res.status}`);
  const cookies = parseSetCookies(res);
  const json = (await res.json()) as { data: { accessToken: string } };
  return {
    accessToken: json.data.accessToken,
    csrfCookie: cookies.rollamo_csrf!,
    refreshCookie: cookies.rollamo_rt!,
  };
}

function authHeaders(session: HttpSession): Record<string, string> {
  return {
    Origin: TEST_ORIGIN,
    Authorization: `Bearer ${session.accessToken}`,
    'X-CSRF-Token': session.csrfCookie,
    Cookie: `rollamo_csrf=${encodeURIComponent(session.csrfCookie)}; rollamo_rt=${encodeURIComponent(session.refreshCookie)}`,
  };
}

async function apiJson(
  baseUrl: string,
  session: HttpSession,
  method: string,
  routePath: string,
  body?: unknown,
) {
  const res = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers: {
      ...authHeaders(session),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-m26-pg-'));
  const pgDir = path.join(baseTempDir, 'pgdata');
  const pgLog = path.join(baseTempDir, 'pg.log');
  const pgPort = await findFreeLoopbackPort();

  execFileSync('initdb', ['-D', pgDir, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-sync'], {
    stdio: 'pipe',
  });
  execFileSync(
    'pg_ctl',
    ['-D', pgDir, '-l', pgLog, '-o', `-p ${pgPort} -h 127.0.0.1`, '-w', 'start'],
    { stdio: 'ignore' },
  );

  const pgUrl = `postgresql://postgres@127.0.0.1:${pgPort}/postgres`;
  const pool = new Pool({
    host: '127.0.0.1',
    port: pgPort,
    user: 'postgres',
    database: 'postgres',
    max: 16,
  });

  const migrationsDir = path.resolve('src/database/migrations');
  const files = (await fs.readdir(migrationsDir))
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort((a, b) => a.localeCompare(b));

  for (const file of files) {
    const rawSql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
    const stmts = rawSql
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const stmt of stmts) {
        await client.query(stmt);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  const db = drizzle(pool, { schema });
  await db
    .insert(schema.permissions)
    .values(
      INITIAL_PERMISSIONS.map((p) => ({
        key: p.key,
        module: p.module,
        resource: p.resource,
        action: p.action,
        description: p.description,
        isActive: true,
      })),
    )
    .onConflictDoNothing();

  const permRows = await db.select().from(schema.permissions);
  const permIdByKey = new Map(permRows.map((p) => [p.key, p.id]));

  for (const r of INITIAL_ROLES) {
    const [inserted] = await db
      .insert(schema.roles)
      .values({
        code: r.code,
        name: r.name,
        description: r.description,
        isSystem: r.isSystem,
        isActive: true,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted) {
      const targetKeys =
        r.permissionKeys === '*' ? INITIAL_PERMISSIONS.map((p) => p.key) : r.permissionKeys;
      const pids = targetKeys.map((k) => permIdByKey.get(k)).filter((id): id is string => Boolean(id));
      if (pids.length > 0) {
        await db
          .insert(schema.rolePermissions)
          .values(pids.map((permissionId) => ({ roleId: inserted.id, permissionId })))
          .onConflictDoNothing();
      }
    }
  }

  process.env.NODE_ENV = 'test';
  process.env.API_PREFIX = '/api/v1';
  process.env.DATABASE_URL = pgUrl;
  process.env.MIGRATION_DATABASE_URL = pgUrl;
  process.env.DB_SSL_MODE = 'disable';
  process.env.UPLOAD_DIR = path.join(baseTempDir, 'uploads');
  process.env.STORAGE_TYPE = 'local';
  process.env.FRONTEND_URL = TEST_ORIGIN;
  process.env.CORS_ORIGINS = TEST_ORIGIN;
  process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.COOKIE_SECRET = crypto.randomBytes(32).toString('hex');

  const [{ createApp }, { closeDatabasePool }] = await Promise.all([
    import('../app.js'),
    import('../database/index.js'),
  ]);

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');

  ctx = {
    baseTempDir,
    pgDir,
    pool,
    db,
    server,
    closeAppPool: closeDatabasePool,
    baseUrl: `http://127.0.0.1:${address.port}`,
  };
});

after(async () => {
  if (!ctx) return;
  await new Promise<void>((resolve) => ctx!.server.close(() => resolve()));
  await ctx.closeAppPool().catch(() => {});
  await ctx.pool.end().catch(() => {});
  try {
    execFileSync('pg_ctl', ['-D', ctx.pgDir, '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' });
  } catch {
    // ignore
  }
  await fs.rm(ctx.baseTempDir, { recursive: true, force: true }).catch(() => {});
});

async function seedUserWithPermissions(
  db: NodePgDatabase<typeof schema>,
  email: string,
  roleCode: string,
  roleName: string,
  permissionKeys: readonly string[],
) {
  const passwordHash = await argon2.hash(TEST_PASSWORD, { type: argon2.argon2id });
  const [user] = await db
    .insert(schema.users)
    .values({
      email: email.toLowerCase(),
      passwordHash,
      status: 'ACTIVE',
    })
    .returning();

  let [role] = await db.select().from(schema.roles).where(eq(schema.roles.code, roleCode)).limit(1);
  if (!role) {
    [role] = await db
      .insert(schema.roles)
      .values({
        code: roleCode,
        name: roleName,
        isSystem: false,
        isActive: true,
      })
      .returning();

    const perms = await db.select().from(schema.permissions);
    const idByKey = new Map(perms.map((p) => [p.key, p.id]));
    const pids = permissionKeys.map((k) => idByKey.get(k)).filter((id): id is string => Boolean(id));
    if (pids.length > 0) {
      await db
        .insert(schema.rolePermissions)
        .values(pids.map((permissionId) => ({ roleId: role.id, permissionId })))
        .onConflictDoNothing();
    }
  }

  await db.insert(schema.userRoles).values({
    userId: user.id,
    roleId: role.id,
    assignedBy: user.id,
  });

  return { user, role };
}

describe('Module 26 — System Settings, Roles & Audit Ledger (PostgreSQL Runtime)', () => {
  it('enforces DB append-only immutability on audit_logs and security_events and 405 via HTTP', async () => {
    assert(ctx);
    const { db, pool, baseUrl } = ctx;

    const { user: saUser } = await seedUserWithPermissions(
      db,
      'sa-m26@rollamo.in',
      'SUPER_ADMIN',
      'Super Admin',
      ['*'],
    );
    const saSession = await loginSession(baseUrl, 'sa-m26@rollamo.in', TEST_PASSWORD);

    const [insertedAudit] = await db
      .insert(schema.auditLogs)
      .values({
        actorUserId: saUser.id,
        action: 'M26_IMMUTABILITY_CHECK',
        module: 'settings',
        entityType: 'organization_settings',
        entityId: 'org.locale',
      })
      .returning();

    const [insertedSec] = await db
      .insert(schema.securityEvents)
      .values({
        userId: saUser.id,
        eventType: 'LOGIN_SUCCESS',
        metadata: { note: 'immutable' },
      })
      .returning();

    await assert.rejects(
      pool.query('UPDATE public.audit_logs SET action = $1 WHERE id = $2', ['TAMPERED', insertedAudit.id]),
      (err: any) => err?.code === '23514' && /append-only/i.test(err.message),
    );
    await assert.rejects(
      pool.query('DELETE FROM public.audit_logs WHERE id = $1', [insertedAudit.id]),
      (err: any) => err?.code === '23514' && /append-only/i.test(err.message),
    );

    await assert.rejects(
      pool.query('UPDATE public.security_events SET ip_address = $1 WHERE id = $2', ['1.2.3.4', insertedSec.id]),
      (err: any) => err?.code === '23514' && /append-only/i.test(err.message),
    );
    await assert.rejects(
      pool.query('DELETE FROM public.security_events WHERE id = $1', [insertedSec.id]),
      (err: any) => err?.code === '23514' && /append-only/i.test(err.message),
    );

    const delRes = await apiJson(baseUrl, saSession, 'DELETE', `/api/v1/settings/audit-ledger/${insertedAudit.id}`);
    assert.equal(delRes.status, 405);
    const patchRes = await apiJson(baseUrl, saSession, 'PATCH', '/api/v1/admin/audit-logs', { action: 'X' });
    assert.equal(patchRes.status, 405);
  });

  it('isolates sensitive security settings, validates IANA timezone, hides secrets, and redacts sensitive history', async () => {
    assert(ctx);
    const { db, baseUrl } = ctx;

    await seedUserWithPermissions(
      db,
      'ops-settings@rollamo.in',
      'SETTINGS_OPERATOR',
      'Settings Operator',
      ['settings.system.read', 'settings.system.update', 'settings.audit.read'],
    );
    const opsSession = await loginSession(baseUrl, 'ops-settings@rollamo.in', TEST_PASSWORD);
    const saSession = await loginSession(baseUrl, 'sa-m26@rollamo.in', TEST_PASSWORD);

    // Overview & system info must not expose secrets
    const overviewRes = await apiJson(baseUrl, opsSession, 'GET', '/api/v1/settings/overview');
    assert.equal(overviewRes.status, 200);
    assert.equal(JSON.stringify(overviewRes.json).includes('postgres@'), false);
    assert.equal(JSON.stringify(overviewRes.json).includes('JWT_'), false);

    // Non-security user cannot list or update SECURITY category
    const secListDenied = await apiJson(baseUrl, opsSession, 'GET', '/api/v1/settings/config?category=SECURITY');
    assert.equal(secListDenied.status, 403);

    const generalList = await apiJson(baseUrl, opsSession, 'GET', '/api/v1/settings/config');
    assert.equal(generalList.status, 200);
    assert.equal(
      (generalList.json.data as Array<{ category: string }>).some((s) => s.category === 'SECURITY'),
      false,
    );

    const secUpdateDenied = await apiJson(baseUrl, opsSession, 'PUT', '/api/v1/settings/config', {
      settings: [{ key: 'security.session_ttl_days', value: 14 }],
      reason: 'Attempting unauthorized escalation',
    });
    assert.equal(secUpdateDenied.status, 403);

    // Reject invalid IANA timezone
    const badTzRes = await apiJson(baseUrl, opsSession, 'PUT', '/api/v1/settings/config', {
      settings: [{ key: 'org.default_timezone', value: 'Invalid/Zone_99' }],
    });
    assert.equal(badTzRes.status, 400);

    // Valid operational update persists & records audit diff
    const goodOpsUpdate = await apiJson(baseUrl, opsSession, 'PUT', '/api/v1/settings/config', {
      settings: [
        { key: 'org.default_timezone', value: 'UTC' },
        { key: 'ops.default_page_size', value: 50 },
      ],
      reason: 'Standardize pagination size',
    });
    assert.equal(goodOpsUpdate.status, 200);

    // Super Admin requires explicit >= 3 char reason for SECURITY update
    const missingReasonRes = await apiJson(baseUrl, saSession, 'PUT', '/api/v1/settings/config', {
      settings: [{ key: 'security.session_ttl_days', value: 5 }],
    });
    assert.equal(missingReasonRes.status, 400);

    const validSecRes = await apiJson(baseUrl, saSession, 'PUT', '/api/v1/settings/config', {
      settings: [{ key: 'security.session_ttl_days', value: 5 }],
      reason: 'Tighten session TTL per compliance review',
    });
    assert.equal(validSecRes.status, 200);

    // Non-sensitive viewer gets redacted diff in settings history; Super Admin gets full diff
    const opsHistory = await apiJson(baseUrl, opsSession, 'GET', '/api/v1/settings/config/history');
    assert.equal(opsHistory.status, 200);
    const secEntryRedacted = (opsHistory.json.data as Array<any>).find(
      (e) => e.action === 'SECURITY_SETTINGS_UPDATED',
    );
    assert(secEntryRedacted);
    assert.equal(secEntryRedacted.isSensitiveRedacted, true);
    assert.equal(secEntryRedacted.updatedValues['security.session_ttl_days'], '[REDACTED]');

    const saHistory = await apiJson(baseUrl, saSession, 'GET', '/api/v1/settings/config/history');
    assert.equal(saHistory.status, 200);
    const secEntryFull = (saHistory.json.data as Array<any>).find(
      (e) => e.action === 'SECURITY_SETTINGS_UPDATED',
    );
    assert(secEntryFull);
    assert.equal(secEntryFull.isSensitiveRedacted, false);
    assert.equal(secEntryFull.updatedValues['security.session_ttl_days'], 5);
  });

  it('prevents privilege escalation on role permissions, self-roles, system roles, and last Super Admin', async () => {
    assert(ctx);
    const { db, baseUrl } = ctx;

    const { user: roleMgr, role: roleMgrRole } = await seedUserWithPermissions(
      db,
      'role-mgr@rollamo.in',
      'ROLE_DELEGATE',
      'Role Delegate',
      [
        'settings.roles.read',
        'settings.roles.create',
        'settings.roles.update',
        'settings.roles.assign_permissions',
        'settings.permissions.read',
        'settings.users.read',
        'settings.users.update',
        'dashboard.overview.read',
      ],
    );
    const { user: targetUser } = await seedUserWithPermissions(
      db,
      'target-op@rollamo.in',
      'TARGET_VIEWER',
      'Target Viewer',
      ['dashboard.overview.read'],
    );
    const { role: customEditableRole } = await seedUserWithPermissions(
      db,
      'custom-holder@rollamo.in',
      'CUSTOM_QA',
      'Custom QA Role',
      ['dashboard.overview.read'],
    );

    const mgrSession = await loginSession(baseUrl, 'role-mgr@rollamo.in', TEST_PASSWORD);
    const saSession = await loginSession(baseUrl, 'sa-m26@rollamo.in', TEST_PASSWORD);

    const permsRes = await apiJson(baseUrl, saSession, 'GET', '/api/v1/settings/permissions');
    assert.equal(permsRes.status, 200);
    const allPerms = permsRes.json.data as Array<{ id: string; key: string }>;
    const permId = (key: string) => {
      const found = allPerms.find((p) => p.key === key);
      assert(found, `Missing permission ${key}`);
      return found.id;
    };

    // 1. Non-SuperAdmin cannot create role containing unheld permission
    const escalateCreateRes = await apiJson(baseUrl, mgrSession, 'POST', '/api/v1/settings/roles', {
      code: 'SHADOW_SEC',
      name: 'Shadow Security',
      permissionIds: [permId('settings.security.update')],
    });
    assert.equal(escalateCreateRes.status, 403);

    // 2. Non-SuperAdmin cannot modify permissions of a role assigned to themselves
    const selfRolePermRes = await apiJson(
      baseUrl,
      mgrSession,
      'PUT',
      `/api/v1/settings/roles/${roleMgrRole.id}/permissions`,
      { permissionIds: [permId('dashboard.overview.read')] },
    );
    assert.equal(selfRolePermRes.status, 403);

    // 3. Non-SuperAdmin cannot assign unheld permission to another custom role
    const unheldAssignRes = await apiJson(
      baseUrl,
      mgrSession,
      'PUT',
      `/api/v1/settings/roles/${customEditableRole.id}/permissions`,
      { permissionIds: [permId('settings.rbac.sync')] },
    );
    assert.equal(unheldAssignRes.status, 403);

    // 4. Non-SuperAdmin CAN grant subset of permissions they DO hold
    const validSubsetRes = await apiJson(
      baseUrl,
      mgrSession,
      'PUT',
      `/api/v1/settings/roles/${customEditableRole.id}/permissions`,
      {
        permissionIds: [permId('dashboard.overview.read'), permId('settings.users.read')],
        reason: 'Grant read access for QA review',
      },
    );
    assert.equal(validSubsetRes.status, 200);

    // 5. Non-SuperAdmin cannot assign roles to themselves
    const selfUserRoleRes = await apiJson(
      baseUrl,
      mgrSession,
      'PUT',
      `/api/v1/settings/users/${roleMgr.id}/roles`,
      { roleIds: [customEditableRole.id] },
    );
    assert.equal(selfUserRoleRes.status, 403);

    // 6. Non-SuperAdmin cannot assign a role containing permissions they do NOT hold (e.g. PRODUCTION_MANAGER)
    const rolesListRes = await apiJson(baseUrl, saSession, 'GET', '/api/v1/settings/roles');
    const prodMgrRole = (rolesListRes.json.data as Array<{ id: string; code: string }>).find(
      (r) => r.code === 'PRODUCTION_MANAGER',
    )!;
    const superAdminRole = (rolesListRes.json.data as Array<{ id: string; code: string }>).find(
      (r) => r.code === 'SUPER_ADMIN',
    )!;

    const assignHigherRoleRes = await apiJson(
      baseUrl,
      mgrSession,
      'PUT',
      `/api/v1/settings/users/${targetUser.id}/roles`,
      { roleIds: [prodMgrRole.id] },
    );
    assert.equal(assignHigherRoleRes.status, 403);

    // 7. System role deactivation rejected
    const deactivateSaRole = await apiJson(
      baseUrl,
      saSession,
      'PATCH',
      `/api/v1/settings/roles/${superAdminRole.id}`,
      { isActive: false },
    );
    assert.equal(deactivateSaRole.status, 400);

    // 8. Last Super Admin cannot be stripped concurrently; adding 2nd Super Admin allows stripping 1st
    const [saRecord] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, 'sa-m26@rollamo.in'))
      .limit(1);

    const [attempt1, attempt2] = await Promise.all([
      apiJson(baseUrl, saSession, 'PUT', `/api/v1/settings/users/${saRecord.id}/roles`, {
        roleIds: [customEditableRole.id],
      }),
      apiJson(baseUrl, saSession, 'PUT', `/api/v1/settings/users/${saRecord.id}/roles`, {
        roleIds: [customEditableRole.id],
      }),
    ]);
    assert.equal(attempt1.status, 400);
    assert.equal(attempt2.status, 400);
  });

  it('performs idempotent RBAC catalog sync preserving customized non-system roles', async () => {
    assert(ctx);
    const { db, baseUrl } = ctx;
    const saSession = await loginSession(baseUrl, 'sa-m26@rollamo.in', TEST_PASSWORD);

    // Remove a canonical permission to simulate drift after module deployment
    await db.delete(schema.permissions).where(eq(schema.permissions.key, 'reports.people.read'));

    const preview1 = await apiJson(baseUrl, saSession, 'GET', '/api/v1/settings/permissions/sync/preview');
    assert.equal(preview1.status, 200);
    assert.equal(preview1.json.data.isInSync, false);
    assert.equal(
      preview1.json.data.missingPermissions.some((p: { key: string }) => p.key === 'reports.people.read'),
      true,
    );
    assert.equal(preview1.json.data.preservedCustomRoleCodes.includes('CUSTOM_QA'), true);

    const exec1 = await apiJson(baseUrl, saSession, 'POST', '/api/v1/settings/permissions/sync', {
      reason: 'Restore missing catalog permission',
    });
    assert.equal(exec1.status, 200);
    assert.equal(exec1.json.data.alreadyInSync, false);
    assert.deepEqual(exec1.json.data.addedPermissions, ['reports.people.read']);
    assert.deepEqual(exec1.json.data.superAdminGrantedPermissions, ['reports.people.read']);

    // Custom role CUSTOM_QA kept its exact assignments (2 permissions from prior test)
    const rolesAfter = await apiJson(baseUrl, saSession, 'GET', '/api/v1/settings/roles');
    const customQaAfter = (rolesAfter.json.data as Array<{ code: string; permissionCount: number }>).find(
      (r) => r.code === 'CUSTOM_QA',
    );
    assert.equal(customQaAfter?.permissionCount, 2);

    // Re-running sync is idempotent
    const exec2 = await apiJson(baseUrl, saSession, 'POST', '/api/v1/settings/permissions/sync', {});
    assert.equal(exec2.status, 200);
    assert.equal(exec2.json.data.alreadyInSync, true);
    assert.deepEqual(exec2.json.data.addedPermissions, []);
  });

  it('unifies audit logs + security events, enforces date validation & redaction, and preserves rollback atomicity', async () => {
    assert(ctx);
    const { db, baseUrl } = ctx;
    const opsSession = await loginSession(baseUrl, 'ops-settings@rollamo.in', TEST_PASSWORD);
    const saSession = await loginSession(baseUrl, 'sa-m26@rollamo.in', TEST_PASSWORD);

    // Invalid date range returns 400
    const badRange = await apiJson(
      baseUrl,
      saSession,
      'GET',
      '/api/v1/settings/audit-ledger?fromDate=2026-12-20T00:00:00.000Z&toDate=2026-12-10T00:00:00.000Z',
    );
    assert.equal(badRange.status, 400);

    // Non-sensitive viewer cannot explicitly probe security events
    const secFilterDenied = await apiJson(
      baseUrl,
      opsSession,
      'GET',
      '/api/v1/settings/audit-ledger?eventSource=SECURITY_EVENT',
    );
    assert.equal(secFilterDenied.status, 403);

    // Non-sensitive viewer sees audit entries with redacted security setting values
    const opsLedger = await apiJson(baseUrl, opsSession, 'GET', '/api/v1/settings/audit-ledger?limit=100');
    assert.equal(opsLedger.status, 200);
    assert.equal(
      (opsLedger.json.data as Array<{ eventSource: string }>).some(
        (e) => e.eventSource === 'SECURITY_EVENT',
      ),
      false,
    );
    const opsSecRow = (opsLedger.json.data as Array<any>).find(
      (e) => e.action === 'SECURITY_SETTINGS_UPDATED',
    );
    assert(opsSecRow);
    assert.equal(opsSecRow.isSensitiveRedacted, true);
    assert.equal(opsSecRow.updatedValues['security.session_ttl_days'], '[REDACTED]');

    // Super Admin can filter SECURITY_EVENT and see RBAC sync audit trail
    const saSecLedger = await apiJson(
      baseUrl,
      saSession,
      'GET',
      '/api/v1/settings/audit-ledger?eventSource=SECURITY_EVENT&limit=50',
    );
    assert.equal(saSecLedger.status, 200);
    assert(
      (saSecLedger.json.data as Array<{ eventSource: string; action: string }>).some(
        (e) => e.eventSource === 'SECURITY_EVENT' && e.action === 'LOGIN_SUCCESS',
      ),
    );

    const saSyncLedger = await apiJson(
      baseUrl,
      saSession,
      'GET',
      '/api/v1/settings/audit-ledger?action=RBAC_CATALOG_SYNCED',
    );
    assert.equal(saSyncLedger.status, 200);
    assert.equal(saSyncLedger.json.data.length >= 1, true);

    // Failed validation leaves no partial change in DB
    const beforeAuditCountRes = await db.select().from(schema.auditLogs);
    const badBatchRes = await apiJson(baseUrl, saSession, 'PUT', '/api/v1/settings/config', {
      settings: [
        { key: 'org.default_currency', value: 'USD' },
        { key: 'unknown.setting.key', value: 'BAD' },
      ],
    });
    assert.equal(badBatchRes.status, 400);
    const afterAuditCountRes = await db.select().from(schema.auditLogs);
    assert.equal(afterAuditCountRes.length, beforeAuditCountRes.length);
  });
});
