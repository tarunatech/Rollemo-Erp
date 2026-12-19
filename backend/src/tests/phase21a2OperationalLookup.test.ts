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
const TEST_PASSWORD = 'Rollamo#Phase21A2!2026';

async function findFreeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed allocating port')));
        return;
      }
      const port = addr.port;
      srv.close((err) => (err ? reject(err) : resolve(port)));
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
  assert.equal(res.status, 200);
  const cookies = parseSetCookies(res);
  const json = (await res.json()) as { data: { accessToken: string } };
  return {
    accessToken: json.data.accessToken,
    csrfCookie: cookies.rollamo_csrf!,
    refreshCookie: cookies.rollamo_rt!,
  };
}

function authHeaders(
  session: HttpSession,
  opts: { withCsrf?: boolean; json?: boolean } = {},
): Record<string, string> {
  return {
    Authorization: `Bearer ${session.accessToken}`,
    Origin: TEST_ORIGIN,
    Cookie: `rollamo_rt=${encodeURIComponent(session.refreshCookie)}; rollamo_csrf=${encodeURIComponent(session.csrfCookie)}`,
    ...(opts.withCsrf ? { 'X-CSRF-Token': session.csrfCookie } : {}),
    ...(opts.json ? { 'Content-Type': 'application/json' } : {}),
  };
}

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p21a2-pg-'));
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

  const dbPerms = await db.select().from(schema.permissions);
  const permIdByKey = new Map(dbPerms.map((p) => [p.key, p.id]));

  for (const roleDef of INITIAL_ROLES) {
    const [role] = await db
      .insert(schema.roles)
      .values({
        code: roleDef.code,
        name: roleDef.name,
        description: roleDef.description,
        isSystem: roleDef.isSystem,
        isActive: true,
      })
      .onConflictDoNothing()
      .returning();
    if (role) {
      const targetKeys =
        roleDef.permissionKeys === '*' ? [...permIdByKey.keys()] : roleDef.permissionKeys;
      await db
        .insert(schema.rolePermissions)
        .values(targetKeys.map((k) => ({ roleId: role.id, permissionId: permIdByKey.get(k)! })))
        .onConflictDoNothing();
    }
  }

  await db
    .insert(schema.documentSequences)
    .values([
      {
        documentType: 'MAINTENANCE_ORDER',
        prefix: 'MNT',
        padding: 6,
        resetCycle: 'CALENDAR_YEAR',
        currentPeriod: String(new Date().getUTCFullYear()),
        nextNumber: 1,
        isActive: true,
      },
    ])
    .onConflictDoNothing();

  process.env.NODE_ENV = 'test';
  process.env.API_PREFIX = '/api/v1';
  process.env.DATABASE_URL = pgUrl;
  process.env.MIGRATION_DATABASE_URL = pgUrl;
  process.env.DB_SSL_MODE = 'disable';
  process.env.FRONTEND_URL = TEST_ORIGIN;
  process.env.CORS_ORIGINS = TEST_ORIGIN;
  process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.COOKIE_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.COOKIE_SECURE = 'false';
  process.env.LOG_LEVEL = 'error';

  const { createApp } = await import('../app.js');
  const { closeDatabasePool } = await import('../database/connection.js');

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');

  ctx = {
    pgDir,
    pool,
    db,
    server,
    closeAppPool: closeDatabasePool,
    baseUrl: `http://127.0.0.1:${addr.port}`,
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
    // ignore stop failure on teardown
  }
  await fs.rm(path.dirname(ctx.pgDir), { recursive: true, force: true }).catch(() => {});
});

async function createUserWithRole(
  db: NodePgDatabase<typeof schema>,
  email: string,
  roleCode: string,
): Promise<string> {
  const hash = await argon2.hash(TEST_PASSWORD, { type: argon2.argon2id });
  const [user] = await db
    .insert(schema.users)
    .values({ email, passwordHash: hash, status: 'ACTIVE' })
    .returning();
  const [role] = await db
    .select()
    .from(schema.roles)
    .where(eq(schema.roles.code, roleCode))
    .limit(1);
  assert.ok(user && role);
  await db.insert(schema.userRoles).values({ userId: user.id, roleId: role.id });
  return user.id;
}

describe('Phase 21A.2 — Scoped Operational Employee Lookup & Maintenance Assignment', () => {
  it('verifies RBAC catalog grants people.operational_directory.read strictly to SUPER_ADMIN and PRODUCTION_MANAGER', () => {
    const perm = INITIAL_PERMISSIONS.find((p) => p.key === 'people.operational_directory.read');
    assert.ok(perm);
    const pmRole = INITIAL_ROLES.find((r) => r.code === 'PRODUCTION_MANAGER');
    const techRole = INITIAL_ROLES.find((r) => r.code === 'MAINTENANCE_TECHNICIAN');
    const opRole = INITIAL_ROLES.find((r) => r.code === 'OPERATOR');
    const qaRole = INITIAL_ROLES.find((r) => r.code === 'QUALITY_HEAD');

    assert.ok(Array.isArray(pmRole?.permissionKeys) && pmRole.permissionKeys.includes('people.operational_directory.read'));
    assert.ok(Array.isArray(pmRole?.permissionKeys) && !pmRole.permissionKeys.includes('employees.profiles.read'));
    assert.ok(Array.isArray(pmRole?.permissionKeys) && !pmRole.permissionKeys.includes('admin.employees.view'));
    assert.ok(Array.isArray(techRole?.permissionKeys) && !techRole.permissionKeys.includes('people.operational_directory.read'));
    assert.ok(Array.isArray(opRole?.permissionKeys) && !opRole.permissionKeys.includes('people.operational_directory.read'));
    assert.ok(Array.isArray(qaRole?.permissionKeys) && !qaRole.permissionKeys.includes('people.operational_directory.read'));
  });

  it('strips HR-sensitive fields via toOperationalEmployeeAllowlist projection', async () => {
    const { toOperationalEmployeeAllowlist } = await import('../modules/people/index.js');
    const projected = toOperationalEmployeeAllowlist({
      id: 'emp-1',
      employeeCode: 'EMP-001',
      firstName: 'Ramesh',
      lastName: 'Nair',
      designation: 'Technician',
      department: 'Maintenance',
      employmentStatus: 'ACTIVE',
      isActive: true,
      phone: '+91 9999999999',
      email: 'private@rollamo.in',
      userId: 'user-123',
      linkedUser: { id: 'user-123', email: 'u@rollamo.in', status: 'ACTIVE' },
    } as never);
    assert.deepEqual(Object.keys(projected).sort(), [
      'department',
      'designation',
      'employeeCode',
      'employmentStatus',
      'firstName',
      'id',
      'isActive',
      'lastName',
    ]);
  });

  it('enforces operational lookup RBAC, PII exclusion, eligibility filtering, search, pagination, and Maintenance assignment in isolated PostgreSQL', async () => {
    assert.ok(ctx);

    const saId = await createUserWithRole(ctx.db, 'sa.21a2@rollamo.test', 'SUPER_ADMIN');
    await createUserWithRole(ctx.db, 'pm.21a2@rollamo.test', 'PRODUCTION_MANAGER');
    const techUserId = await createUserWithRole(ctx.db, 'tech.21a2@rollamo.test', 'MAINTENANCE_TECHNICIAN');
    await createUserWithRole(ctx.db, 'op.21a2@rollamo.test', 'OPERATOR');
    await createUserWithRole(ctx.db, 'emp.21a2@rollamo.test', 'EMPLOYEE');

    const [activeTech, activeToolmaker, onLeaveEmp, inactiveEmp, terminatedEmp, activeFlagFalseEmp] = await ctx.db
      .insert(schema.employeeProfiles)
      .values([
        {
          employeeCode: 'EMP-OPS-01',
          firstName: 'Ramesh',
          lastName: 'Nair',
          designation: 'Senior Millwright',
          department: 'Maintenance',
          phone: '+91-98000-00001',
          email: 'ramesh.private@rollamo.in',
          employmentStatus: 'ACTIVE',
          isActive: true,
          userId: techUserId,
        },
        {
          employeeCode: 'EMP-OPS-02',
          firstName: 'Kiran',
          lastName: 'Patel',
          designation: 'PLC Engineer',
          department: 'Automation',
          phone: '+91-98000-00002',
          email: 'kiran.private@rollamo.in',
          employmentStatus: 'ACTIVE',
          isActive: true,
        },
        {
          employeeCode: 'EMP-LEAVE-03',
          firstName: 'Asha',
          lastName: 'Desai',
          department: 'Maintenance',
          phone: '+91-98000-00003',
          employmentStatus: 'ON_LEAVE',
          isActive: false,
        },
        {
          employeeCode: 'EMP-INACT-04',
          firstName: 'Vikram',
          lastName: 'Shah',
          department: 'Maintenance',
          employmentStatus: 'INACTIVE',
          isActive: false,
        },
        {
          employeeCode: 'EMP-TERM-05',
          firstName: 'Deepak',
          lastName: 'Joshi',
          department: 'Maintenance',
          employmentStatus: 'TERMINATED',
          isActive: false,
        },
        {
          employeeCode: 'EMP-FLAG-06',
          firstName: 'Hidden',
          lastName: 'Inactive',
          department: 'Maintenance',
          employmentStatus: 'ACTIVE',
          isActive: false,
        },
      ])
      .returning();

    const saSession = await loginSession(ctx.baseUrl, 'sa.21a2@rollamo.test', TEST_PASSWORD);
    const pmSession = await loginSession(ctx.baseUrl, 'pm.21a2@rollamo.test', TEST_PASSWORD);
    const techSession = await loginSession(ctx.baseUrl, 'tech.21a2@rollamo.test', TEST_PASSWORD);
    const opSession = await loginSession(ctx.baseUrl, 'op.21a2@rollamo.test', TEST_PASSWORD);
    const empSession = await loginSession(ctx.baseUrl, 'emp.21a2@rollamo.test', TEST_PASSWORD);

    // 1) Unauthorized access checks -> 401/403
    assert.equal((await fetch(`${ctx.baseUrl}/api/v1/people/operational-employees`)).status, 401);
    for (const s of [techSession, opSession, empSession]) {
      assert.equal(
        (await fetch(`${ctx.baseUrl}/api/v1/people/operational-employees`, { headers: authHeaders(s) })).status,
        403,
      );
    }

    // 2) PRODUCTION_MANAGER can read /operational-employees (200), but STILL denied on HR directories (403)
    assert.equal(
      (await fetch(`${ctx.baseUrl}/api/v1/people/employees`, { headers: authHeaders(pmSession) })).status,
      403,
    );
    assert.equal(
      (await fetch(`${ctx.baseUrl}/api/v1/admin/employees`, { headers: authHeaders(pmSession) })).status,
      403,
    );

    const pmLookupRes = await fetch(`${ctx.baseUrl}/api/v1/people/operational-employees`, {
      headers: authHeaders(pmSession),
    });
    assert.equal(pmLookupRes.status, 200);
    const pmLookupJson = (await pmLookupRes.json()) as {
      data: Array<Record<string, unknown>>;
      meta: { total: number; page: number; limit: number };
    };

    // Only ACTIVE & isActive=true records returned (ON_LEAVE, INACTIVE, TERMINATED, isActive=false excluded)
    assert.equal(pmLookupJson.meta.total, 2);
    assert.deepEqual(
      pmLookupJson.data.map((r) => r.employeeCode),
      ['EMP-OPS-01', 'EMP-OPS-02'],
    );
    for (const row of pmLookupJson.data) {
      assert.deepEqual(Object.keys(row).sort(), [
        'department',
        'designation',
        'employeeCode',
        'employmentStatus',
        'firstName',
        'id',
        'isActive',
        'lastName',
      ]);
      assert.equal('phone' in row, false);
      assert.equal('email' in row, false);
      assert.equal('userId' in row, false);
      assert.equal('linkedUser' in row, false);
    }

    // Reject arbitrary HR query parameters -> 400
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/operational-employees?linkedOnly=true`, {
          headers: authHeaders(pmSession),
        })
      ).status,
      400,
    );

    // 3) Search by employeeCode, firstName, lastName + department filter + pagination
    const byCode = await fetch(`${ctx.baseUrl}/api/v1/people/operational-employees?search=OPS-02`, {
      headers: authHeaders(pmSession),
    });
    assert.equal(byCode.status, 200);
    const byCodeJson = (await byCode.json()) as { data: Array<{ id: string }>; meta: { total: number } };
    assert.equal(byCodeJson.meta.total, 1);
    assert.equal(byCodeJson.data[0]?.id, activeToolmaker!.id);

    const byName = await fetch(`${ctx.baseUrl}/api/v1/people/operational-employees?search=Ramesh`, {
      headers: authHeaders(saSession),
    });
    assert.equal(byName.status, 200);
    const byNameJson = (await byName.json()) as { data: Array<{ id: string }> };
    assert.equal(byNameJson.data[0]?.id, activeTech!.id);

    const byDept = await fetch(
      `${ctx.baseUrl}/api/v1/people/operational-employees?department=Automation`,
      { headers: authHeaders(pmSession) },
    );
    assert.equal(byDept.status, 200);
    const byDeptJson = (await byDept.json()) as { data: Array<{ id: string }> };
    assert.equal(byDeptJson.data.length, 1);
    assert.equal(byDeptJson.data[0]?.id, activeToolmaker!.id);

    const page1 = await fetch(`${ctx.baseUrl}/api/v1/people/operational-employees?page=1&limit=1`, {
      headers: authHeaders(pmSession),
    });
    assert.equal(page1.status, 200);
    const page1Json = (await page1.json()) as {
      data: Array<{ employeeCode: string }>;
      meta: { total: number; totalPages: number };
    };
    assert.equal(page1Json.data.length, 1);
    assert.equal(page1Json.meta.total, 2);
    assert.equal(page1Json.meta.totalPages, 2);

    // 4) Integration with Maintenance Order assignment + authoritative backend check on deactivated employee
    const catRes = await fetch(`${ctx.baseUrl}/api/v1/machines/categories`, {
      headers: authHeaders(pmSession),
    });
    const catId = ((await catRes.json()) as { data: Array<{ id: string }> }).data[0]!.id;
    const mRes = await fetch(`${ctx.baseUrl}/api/v1/machines`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        machineCode: 'CNC-21A2-01',
        machineName: 'Haas VF-3SS',
        categoryId: catId,
      }),
    });
    assert.equal(mRes.status, 201);
    const machineId = ((await mRes.json()) as { data: { id: string } }).data.id;

    const orderRes = await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        machineId,
        severity: 'HIGH',
        title: 'Tool changer arm alignment fault',
      }),
    });
    assert.equal(orderRes.status, 201);
    const orderId = ((await orderRes.json()) as { data: { id: string } }).data.id;

    // Ineligible employees rejected by backend assignment check
    for (const badId of [onLeaveEmp!.id, inactiveEmp!.id, terminatedEmp!.id, activeFlagFalseEmp!.id]) {
      const failAssign: Response = await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${orderId}/assign`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ assignedEmployeeId: badId }),
      });
      assert.equal(failAssign.status, 409);
    }
    const missingEmpRes = await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${orderId}/assign`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ assignedEmployeeId: crypto.randomUUID() }),
    });
    assert.equal(missingEmpRes.status, 400);

    // Valid operational lookup selection succeeds
    const assignOk = await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${orderId}/assign`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ assignedEmployeeId: activeToolmaker!.id }),
    });
    assert.equal(assignOk.status, 200);
    const assignOkJson = (await assignOk.json()) as {
      data: { assignedEmployeeId: string; status: string };
    };
    assert.equal(assignOkJson.data.assignedEmployeeId, activeToolmaker!.id);
    assert.equal(assignOkJson.data.status, 'ASSIGNED');

    // If employee becomes inactive after being viewed, backend rejects new assignment
    await ctx.db
      .update(schema.employeeProfiles)
      .set({ employmentStatus: 'INACTIVE', isActive: false })
      .where(eq(schema.employeeProfiles.id, activeTech!.id));

    const staleReassign = await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${orderId}/assign`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ assignedEmployeeId: activeTech!.id }),
    });
    assert.equal(staleReassign.status, 409);
    assert.ok(saId);
  });
});
