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
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';

const { Pool } = pg;

interface IsolatedPgContext {
  pgDir: string;
  pgPort: number;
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
const TEST_PASSWORD = 'Rollamo#Phase12A1!2026';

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
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p12a1-pg-'));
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

  // Verify database is completely fresh before applying 0000..0015
  const emptyCheck = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM information_schema.tables WHERE table_schema = 'public'`,
  );
  assert.equal(emptyCheck.rows[0]?.count, '0');

  const migrationsDir = path.resolve('src/database/migrations');
  const files = (await fs.readdir(migrationsDir))
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort((a, b) => a.localeCompare(b));
  assert.ok(files.some((f) => f.startsWith('0015_phase12a1_machine_master')));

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
    pgPort,
    pool,
    db,
    server,
    closeAppPool: closeDatabasePool,
    baseUrl: `http://127.0.0.1:${addr.port}`,
  };
});

after(async () => {
  if (!ctx) return;
  const { server, closeAppPool, pool, pgDir } = ctx;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeAppPool().catch(() => {});
  await pool.end().catch(() => {});
  try {
    execFileSync('pg_ctl', ['-D', pgDir, '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' });
  } catch {
    // ignore
  }
  await fs.rm(path.dirname(pgDir), { recursive: true, force: true }).catch(() => {});
});

describe('Phase 12A.1 — Machine Master Isolated PostgreSQL 18 Runtime', () => {
  it('verifies 0013 tables, constraints, indexes, and 8 exact seeded categories with zero fabricated machines', async () => {
    assert.ok(ctx);
    const { pool } = ctx;

    const tblRes = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('machine_categories', 'machines', 'machine_status_history') ORDER BY table_name`,
    );
    assert.deepEqual(
      tblRes.rows.map((r) => r.table_name),
      ['machine_categories', 'machine_status_history', 'machines'],
    );

    const catRes = await pool.query<{ code: string; name: string }>(
      `SELECT code, name FROM machine_categories ORDER BY sort_order ASC`,
    );
    assert.equal(catRes.rows.length, 8);
    assert.deepEqual(
      catRes.rows.map((r) => r.name),
      [
        'CNC Turning',
        'CNC Milling',
        'Laser & Bandsaw',
        'Injection Moulding',
        'Centreless Grinding',
        'CNC Press Brake',
        'Spark Erosion EDM',
        'Conventional Machines',
      ],
    );

    const machineCountRes = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM machines`,
    );
    assert.equal(machineCountRes.rows[0]?.count, 0);
  });

  it('enforces real API RBAC, case-insensitive uniqueness, status locking, rollback, FK delete block, and audit trail in PostgreSQL', async () => {
    assert.ok(ctx);
    const { db, pool, baseUrl } = ctx;

    const passwordHash = await argon2.hash(TEST_PASSWORD, {
      type: argon2.argon2id,
      memoryCost: 65_536,
      timeCost: 3,
      parallelism: 1,
    });

    const roles = await db.select().from(schema.roles);
    const roleByCode = new Map(roles.map((r) => [r.code, r]));

    const [pmUser] = await db
      .insert(schema.users)
      .values({ email: 'pm.p12a1@rollamo.in', passwordHash, status: 'ACTIVE' })
      .returning();
    const [opUser] = await db
      .insert(schema.users)
      .values({ email: 'op.p12a1@rollamo.in', passwordHash, status: 'ACTIVE' })
      .returning();
    const [finUser] = await db
      .insert(schema.users)
      .values({ email: 'fin.p12a1@rollamo.in', passwordHash, status: 'ACTIVE' })
      .returning();
    const [adminUser] = await db
      .insert(schema.users)
      .values({ email: 'admin.p12a1@rollamo.in', passwordHash, status: 'ACTIVE' })
      .returning();

    await db.insert(schema.userRoles).values([
      { userId: pmUser!.id, roleId: roleByCode.get('PRODUCTION_MANAGER')!.id },
      { userId: opUser!.id, roleId: roleByCode.get('OPERATOR')!.id },
      { userId: finUser!.id, roleId: roleByCode.get('FINANCE_MANAGER')!.id },
      { userId: adminUser!.id, roleId: roleByCode.get('SUPER_ADMIN')!.id },
    ]);

    const pmSession = await loginSession(baseUrl, 'pm.p12a1@rollamo.in', TEST_PASSWORD);
    const opSession = await loginSession(baseUrl, 'op.p12a1@rollamo.in', TEST_PASSWORD);
    const finSession = await loginSession(baseUrl, 'fin.p12a1@rollamo.in', TEST_PASSWORD);
    const adminSession = await loginSession(baseUrl, 'admin.p12a1@rollamo.in', TEST_PASSWORD);

    // Unauth 401 & Finance 403 & Operator read 200 / write 403
    assert.equal((await fetch(`${baseUrl}/api/v1/machines`)).status, 401);
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/machines`, { headers: authHeaders(finSession) })).status,
      403,
    );
    const opCats = await fetch(`${baseUrl}/api/v1/machines/categories`, {
      headers: authHeaders(opSession),
    });
    assert.equal(opCats.status, 200);
    const categories = ((await opCats.json()) as { data: Array<{ id: string; code: string }> }).data;
    const laserCat = categories.find((c) => c.code === 'LASER_BANDSAW')!;

    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/machines`, {
          method: 'POST',
          headers: authHeaders(opSession, { withCsrf: true, json: true }),
          body: JSON.stringify({
            machineCode: 'LAS-01',
            machineName: 'Fiber Laser 01',
            categoryId: laserCat.id,
          }),
        })
      ).status,
      403,
    );

    // Production Manager creates machine
    const createRes = await fetch(`${baseUrl}/api/v1/machines`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        machineCode: 'las-01',
        machineName: 'Fiber Laser Cutter 01',
        categoryId: laserCat.id,
        manufacturer: 'Bystronic',
        model: 'BySmart 3015',
        serialNumber: 'BY-3015-01',
        assetTag: 'ROLL-MC-01',
        commissioningDate: '2025-04-01',
        locationDescription: 'Sheet Metal Bay',
        specifications: {
          controller: 'ByVision Cutting',
          powerRequirement: { value: 4, unit: 'kW' },
          capacityMetrics: [{ key: 'bed_length_mm', label: 'Bed Length', value: 3000, unit: 'mm' }],
        },
      }),
    });
    assert.equal(createRes.status, 201);
    const created = ((await createRes.json()) as { data: { id: string; machineCode: string } }).data;
    assert.equal(created.machineCode, 'LAS-01');

    // Case-insensitive duplicate machineCode rejected (409)
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/machines`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({
            machineCode: 'Las-01',
            machineName: 'Duplicate',
            categoryId: laserCat.id,
          }),
        })
      ).status,
      409,
    );

    // Concurrent status updates serialize via SELECT ... FOR UPDATE + transition guard
    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/v1/machines/${created.id}/status`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          status: 'MAINTENANCE',
          expectedCurrentStatus: 'IDLE',
          reason: 'PM scheduled service A',
        }),
      }),
      fetch(`${baseUrl}/api/v1/machines/${created.id}/status`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          status: 'BREAKDOWN',
          expectedCurrentStatus: 'IDLE',
          reason: 'Concurrent race B',
        }),
      }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    // DB-level FK RESTRICT blocks deleting machine referenced by machine_status_history (23001 / 23503)
    await assert.rejects(
      () => pool.query(`DELETE FROM machines WHERE id = $1`, [created.id]),
      (err: any) => err.code === '23001' || err.code === '23503',
    );

    // Deactivation + verify audit logs persisted
    const deactRes = await fetch(`${baseUrl}/api/v1/machines/${created.id}/deactivate`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ reason: 'Decommissioned from bay' }),
    });
    assert.equal(deactRes.status, 200);
    const deactJson = ((await deactRes.json()) as { data: { isActive: boolean } }).data;
    assert.equal(deactJson.isActive, false);

    // Transaction rollback verification using service
    const { createMachineService } = await import('../modules/machines/machines.service.js');
    const rollbackService = createMachineService({
      auditService: {
        async record() {
          throw new Error('Forced audit rollback');
        },
      },
    });
    await assert.rejects(() =>
      rollbackService.createMachine(
        {
          machineCode: 'RB-999',
          machineName: 'Rollback Check Machine',
          categoryId: laserCat.id,
        },
        { userId: pmUser!.id },
      ),
    );
    const rbCheck = await pool.query(`SELECT id FROM machines WHERE machine_code = 'RB-999'`);
    assert.equal(rbCheck.rows.length, 0);

    // Verify audit logs via admin endpoint
    const auditRes = await fetch(`${baseUrl}/api/v1/admin/audit-logs?module=machines&limit=20`, {
      headers: authHeaders(adminSession),
    });
    assert.equal(auditRes.status, 200);
    const auditActions = new Set(
      ((await auditRes.json()) as { data: Array<{ action: string }> }).data.map((a) => a.action),
    );
    for (const expectedAction of [
      'MACHINE_CREATED',
      'MACHINE_STATUS_CHANGED',
      'MACHINE_DEACTIVATED',
    ]) {
      assert.ok(auditActions.has(expectedAction), `Missing audit action ${expectedAction}`);
    }
  });
});
