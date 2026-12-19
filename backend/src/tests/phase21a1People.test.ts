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
const TEST_PASSWORD = 'Rollamo#Phase21A1!2026';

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
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p21a1-pg-'));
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
    // ignore stop failure during test cleanup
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

async function createCustomRoleUser(
  db: NodePgDatabase<typeof schema>,
  email: string,
  roleCode: string,
  permKeys: string[],
): Promise<string> {
  const hash = await argon2.hash(TEST_PASSWORD, { type: argon2.argon2id });
  const [user] = await db
    .insert(schema.users)
    .values({ email, passwordHash: hash, status: 'ACTIVE' })
    .returning();
  const [role] = await db
    .insert(schema.roles)
    .values({
      code: roleCode,
      name: roleCode,
      description: 'Scoped test role',
      isSystem: false,
      isActive: true,
    })
    .returning();
  const perms = await db.select().from(schema.permissions);
  const permByKey = new Map(perms.map((p) => [p.key, p.id]));
  assert.ok(user && role);
  await db.insert(schema.userRoles).values({ userId: user.id, roleId: role.id });
  await db.insert(schema.rolePermissions).values(
    permKeys.map((k) => ({ roleId: role.id, permissionId: permByKey.get(k)! })),
  );
  return user.id;
}

describe('Phase 21A.1 — People Directory Foundation & Isolated PostgreSQL Runtime', () => {
  it('enforces unauthenticated, RBAC, CSRF, canonical employee_profiles CRUD, filters, backwards-compatibility with /admin/employees, and audit trail', async () => {
    assert.ok(ctx);

    const saUserId = await createUserWithRole(ctx.db, 'sa.people@rollamo.test', 'SUPER_ADMIN');
    await createUserWithRole(ctx.db, 'pm.people@rollamo.test', 'PRODUCTION_MANAGER');
    const linkedWorkerId = await createUserWithRole(ctx.db, 'worker.people@rollamo.test', 'EMPLOYEE');
    await createCustomRoleUser(ctx.db, 'reader.people@rollamo.test', 'PEOPLE_READ_ONLY', [
      'employees.profiles.read',
    ]);
    await createCustomRoleUser(ctx.db, 'creator.people@rollamo.test', 'PEOPLE_CREATOR_ONLY', [
      'employees.profiles.read',
      'employees.profiles.create',
    ]);

    const saSession = await loginSession(ctx.baseUrl, 'sa.people@rollamo.test', TEST_PASSWORD);
    const pmSession = await loginSession(ctx.baseUrl, 'pm.people@rollamo.test', TEST_PASSWORD);
    const readerSession = await loginSession(ctx.baseUrl, 'reader.people@rollamo.test', TEST_PASSWORD);
    const creatorSession = await loginSession(ctx.baseUrl, 'creator.people@rollamo.test', TEST_PASSWORD);

    // 1) Unauthenticated -> 401
    const unauthRes = await fetch(`${ctx.baseUrl}/api/v1/people/employees`);
    assert.equal(unauthRes.status, 401);

    // 2) PRODUCTION_MANAGER does NOT automatically gain HR employee directory access -> 403
    const pmDeniedRes = await fetch(`${ctx.baseUrl}/api/v1/people/employees`, {
      headers: authHeaders(pmSession),
    });
    assert.equal(pmDeniedRes.status, 403);

    // 3) Read-only user cannot create (403)
    const readerCreateRes = await fetch(`${ctx.baseUrl}/api/v1/people/employees`, {
      method: 'POST',
      headers: authHeaders(readerSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        employeeCode: 'EMP-999',
        firstName: 'Should',
        lastName: 'Fail',
        employmentStatus: 'ACTIVE',
      }),
    });
    assert.equal(readerCreateRes.status, 403);

    // 4) CSRF check on POST /api/v1/people/employees
    const missingCsrfRes = await fetch(`${ctx.baseUrl}/api/v1/people/employees`, {
      method: 'POST',
      headers: authHeaders(saSession, { withCsrf: false, json: true }),
      body: JSON.stringify({
        employeeCode: 'EMP-CSRF',
        firstName: 'Missing',
        lastName: 'Csrf',
        employmentStatus: 'ACTIVE',
      }),
    });
    assert.equal(missingCsrfRes.status, 403);

    // 5) Creator with employees.profiles.create creates EMP-101 via /api/v1/people/employees
    const createRes = await fetch(`${ctx.baseUrl}/api/v1/people/employees`, {
      method: 'POST',
      headers: authHeaders(creatorSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        employeeCode: 'emp-101',
        firstName: 'Ramesh',
        lastName: 'Nair',
        department: 'CNC Turning',
        designation: 'Lead Setter',
        phone: '+91 98000 11223',
        email: 'ramesh.nair@rollamo.in',
        employmentStatus: 'ACTIVE',
        userId: linkedWorkerId,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdJson = (await createRes.json()) as {
      data: { id: string; employeeCode: string; userId: string | null; isActive: boolean };
    };
    const emp1Id = createdJson.data.id;
    assert.equal(createdJson.data.employeeCode, 'EMP-101');
    assert.equal(createdJson.data.userId, linkedWorkerId);
    assert.equal(createdJson.data.isActive, true);

    // Creator without update permission cannot PATCH -> 403
    const creatorPatchRes = await fetch(`${ctx.baseUrl}/api/v1/people/employees/${emp1Id}`, {
      method: 'PATCH',
      headers: authHeaders(creatorSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ designation: 'Unauthorized Update' }),
    });
    assert.equal(creatorPatchRes.status, 403);

    // Duplicate case-insensitive employeeCode -> 409; duplicate linked userId -> 409
    const dupCodeRes = await fetch(`${ctx.baseUrl}/api/v1/people/employees`, {
      method: 'POST',
      headers: authHeaders(saSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        employeeCode: 'EMP-101',
        firstName: 'Duplicate',
        lastName: 'Code',
        employmentStatus: 'ACTIVE',
      }),
    });
    assert.equal(dupCodeRes.status, 409);

    const dupUserRes = await fetch(`${ctx.baseUrl}/api/v1/people/employees`, {
      method: 'POST',
      headers: authHeaders(saSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        employeeCode: 'EMP-102',
        firstName: 'Duplicate',
        lastName: 'User',
        employmentStatus: 'ACTIVE',
        userId: linkedWorkerId,
      }),
    });
    assert.equal(dupUserRes.status, 409);

    // Create second employee without linked user account
    const create2Res = await fetch(`${ctx.baseUrl}/api/v1/people/employees`, {
      method: 'POST',
      headers: authHeaders(saSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        employeeCode: 'EMP-102',
        firstName: 'Suresh',
        lastName: 'Patel',
        department: 'Tool Room',
        designation: 'EDM Operator',
        employmentStatus: 'ON_LEAVE',
      }),
    });
    assert.equal(create2Res.status, 201);
    const emp2Id = ((await create2Res.json()) as { data: { id: string; isActive: boolean } }).data.id;

    // 6) Search, department filter, employmentStatus filter, and pagination
    const deptFilterRes = await fetch(
      `${ctx.baseUrl}/api/v1/people/employees?department=${encodeURIComponent('Tool Room')}&employmentStatus=ON_LEAVE`,
      { headers: authHeaders(readerSession) },
    );
    assert.equal(deptFilterRes.status, 200);
    const deptJson = (await deptFilterRes.json()) as {
      data: Array<{ id: string; employeeCode: string }>;
      meta: { total: number; page: number };
    };
    assert.equal(deptJson.meta.total, 1);
    assert.equal(deptJson.data[0]?.id, emp2Id);

    const pageRes = await fetch(`${ctx.baseUrl}/api/v1/people/employees?page=1&limit=1`, {
      headers: authHeaders(readerSession),
    });
    assert.equal(pageRes.status, 200);
    const pageJson = (await pageRes.json()) as {
      data: Array<{ id: string }>;
      meta: { total: number; totalPages: number };
    };
    assert.equal(pageJson.data.length, 1);
    assert.equal(pageJson.meta.total, 2);
    assert.equal(pageJson.meta.totalPages, 2);

    // 7) Backwards compatibility: /api/v1/admin/employees returns identical canonical records
    const adminCompatRes = await fetch(`${ctx.baseUrl}/api/v1/admin/employees/${emp1Id}`, {
      headers: authHeaders(saSession),
    });
    assert.equal(adminCompatRes.status, 200);
    const peopleDetailRes = await fetch(`${ctx.baseUrl}/api/v1/people/employees/${emp1Id}`, {
      headers: authHeaders(readerSession),
    });
    assert.equal(peopleDetailRes.status, 200);
    assert.deepEqual(await adminCompatRes.json(), await peopleDetailRes.json());

    // 8) Update via /api/v1/people/employees/:id and confirm audit logs recorded
    const patchRes = await fetch(`${ctx.baseUrl}/api/v1/people/employees/${emp2Id}`, {
      method: 'PATCH',
      headers: authHeaders(saSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ employmentStatus: 'ACTIVE', designation: 'Senior EDM Specialist' }),
    });
    assert.equal(patchRes.status, 200);
    const patchJson = (await patchRes.json()) as {
      data: { employmentStatus: string; isActive: boolean; designation: string };
    };
    assert.equal(patchJson.data.employmentStatus, 'ACTIVE');
    assert.equal(patchJson.data.isActive, true);
    assert.equal(patchJson.data.designation, 'Senior EDM Specialist');

    const auditRows = await ctx.db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.module, 'employees'));
    assert.ok(auditRows.some((r) => r.action === 'EMPLOYEE_CREATED' && r.entityId === emp1Id));
    assert.ok(auditRows.some((r) => r.action === 'EMPLOYEE_UPDATED' && r.entityId === emp2Id));
    assert.ok(saUserId);
  });
});
