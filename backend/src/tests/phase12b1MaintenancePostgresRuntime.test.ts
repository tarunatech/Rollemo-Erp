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
import PDFDocument from 'pdfkit';
import * as schema from '../database/schema/index.js';
import { INITIAL_PERMISSIONS, INITIAL_ROLES } from '../database/seeds/rbac.catalog.js';
import { LocalStorageProvider } from '../modules/documents/storage/localStorage.provider.js';

const { Pool } = pg;

interface IsolatedPgContext {
  pgDir: string;
  storageDir: string;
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
const TEST_PASSWORD = 'Rollamo#Phase12B1!2026';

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

async function createUserWithRole(
  db: NodePgDatabase<typeof schema>,
  email: string,
  roleCode: string,
): Promise<string> {
  const pwHash = await argon2.hash(TEST_PASSWORD, { type: argon2.argon2id });
  const [user] = await db
    .insert(schema.users)
    .values({ email, passwordHash: pwHash, status: 'ACTIVE' })
    .returning();
  const [role] = await db
    .select()
    .from(schema.roles)
    .where(eq(schema.roles.code, roleCode))
    .limit(1);
  assert.ok(role, `Role ${roleCode} missing`);
  await db.insert(schema.userRoles).values({ userId: user!.id, roleId: role.id });
  return user!.id;
}

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p12b1-pg-'));
  const pgDir = path.join(baseTempDir, 'pgdata');
  const storageDir = path.join(baseTempDir, 'docvault');
  await fs.mkdir(storageDir, { recursive: true });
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
    max: 20,
  });

  const emptyCheck = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM information_schema.tables WHERE table_schema = 'public'`,
  );
  assert.equal(emptyCheck.rows[0]?.count, '0');

  const migrationsDir = path.resolve('src/database/migrations');
  const files = (await fs.readdir(migrationsDir))
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort((a, b) => a.localeCompare(b));
  assert.ok(files.some((f) => f.startsWith('0016_phase12b1_maintenance')));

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

  const now = new Date();
  await db
    .insert(schema.documentSequences)
    .values([
      { documentType: 'MAINTENANCE_ORDER', prefix: 'MNT', padding: 6, resetCycle: 'CALENDAR_YEAR', currentPeriod: String(now.getUTCFullYear()), nextNumber: 1, isActive: true },
      { documentType: 'RFQ', prefix: 'RFQ', padding: 6, resetCycle: 'CALENDAR_YEAR', currentPeriod: String(now.getUTCFullYear()), nextNumber: 1, isActive: true },
    ])
    .onConflictDoNothing();

  await db.insert(schema.organizations).values({
    name: 'Rollamo Die & Tool',
    legalName: 'Rollamo Die & Tool Pvt. Ltd.',
    code: 'ROLLAMO-ENG',
    timezone: 'Asia/Kolkata',
    defaultCurrency: 'INR',
    isActive: true,
  });

  process.env.NODE_ENV = 'test';
  process.env.API_PREFIX = '/api/v1';
  process.env.DATABASE_URL = pgUrl;
  process.env.MIGRATION_DATABASE_URL = pgUrl;
  process.env.DB_SSL_MODE = 'disable';
  process.env.FILE_STORAGE_PATH = storageDir;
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
    storageDir,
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

describe('Phase 12B.1.1 — Isolated PostgreSQL Maintenance Runtime & Concurrency', () => {
  it('verifies migrations 0000..0014, PM plans, concurrent schedule generation, postponement anchor, and cancellation regeneration', async () => {
    assert.ok(ctx);
    const prodMgrId = await createUserWithRole(ctx.db, 'pm.12b1@rollamo.test', 'PRODUCTION_MANAGER');
    const techUserId = await createUserWithRole(ctx.db, 'tech.12b1@rollamo.test', 'MAINTENANCE_TECHNICIAN');

    await ctx.db.insert(schema.employeeProfiles).values([
      {
        employeeCode: 'EMP-TECH-01',
        firstName: 'Ramesh',
        lastName: 'Nair',
        department: 'Maintenance',
        employmentStatus: 'ACTIVE',
        isActive: true,
        userId: techUserId,
      },
      {
        employeeCode: 'EMP-INACT-02',
        firstName: 'Former',
        lastName: 'Worker',
        department: 'Maintenance',
        employmentStatus: 'TERMINATED',
        isActive: false,
      },
    ]);

    const pmSession = await loginSession(ctx.baseUrl, 'pm.12b1@rollamo.test', TEST_PASSWORD);
    const techSession = await loginSession(ctx.baseUrl, 'tech.12b1@rollamo.test', TEST_PASSWORD);

    const catRes = await fetch(`${ctx.baseUrl}/api/v1/machines/categories`, {
      headers: authHeaders(pmSession),
    });
    assert.equal(catRes.status, 200);
    const catJson = (await catRes.json()) as { data: Array<{ id: string; code: string }> };
    const cncId = catJson.data.find((c) => c.code === 'CNC_TURNING')!.id;

    // Create machine
    const machineRes = await fetch(`${ctx.baseUrl}/api/v1/machines`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        machineCode: 'CNC-12B-01',
        machineName: 'DMG Mori NLX 2500 Test',
        categoryId: cncId,
      }),
    });
    assert.equal(machineRes.status, 201);
    const machineJson = (await machineRes.json()) as { data: { id: string } };
    const machineId = machineJson.data.id;

    // MAINTENANCE_TECHNICIAN cannot create PM plan
    const techPlanRes = await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-plans`, {
      method: 'POST',
      headers: authHeaders(techSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        machineId,
        planCode: 'PM-TECH-FORBID',
        planName: 'Forbidden plan',
        maintenanceCategory: 'GENERAL_PM',
        recurrenceUnit: 'MONTHLY',
        intervalValue: 1,
        anchorDate: '2026-08-01',
      }),
    });
    assert.equal(techPlanRes.status, 403);

    // Production Manager creates PM plan with unset postponement limits
    const planRes = await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-plans`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        machineId,
        planCode: 'PM-NLX-01',
        planName: 'Monthly Turret Alignment Check',
        maintenanceCategory: 'ALIGNMENT',
        recurrenceUnit: 'MONTHLY',
        intervalValue: 1,
        anchorDate: '2026-08-10',
        leadTimeDays: 5,
        requiresVerification: true,
        checklistTemplate: [
          { stepKey: 'turret_runout', label: 'Check turret runout', isRequired: true },
        ],
      }),
    });
    assert.equal(planRes.status, 201);
    const planJson = (await planRes.json()) as { data: { id: string; maxPostponementsPerCycle: number | null } };
    const planId = planJson.data.id;
    assert.equal(planJson.data.maxPostponementsPerCycle, null);

    // Concurrent PM schedule generation produces exactly 1 order in DB
    const concurrentGen = await Promise.all([
      fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-plans/generate-schedules`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ asOfDate: '2026-08-06', planId }),
      }),
      fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-plans/generate-schedules`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ asOfDate: '2026-08-06', planId }),
      }),
    ]);
    for (const r of concurrentGen) assert.equal(r.status, 200);

    const dbOrdersAfterGen = await ctx.db
      .select()
      .from(schema.machineMaintenanceOrders)
      .where(eq(schema.machineMaintenanceOrders.planId, planId));
    assert.equal(dbOrdersAfterGen.length, 1);
    const pmOrderId = dbOrdersAfterGen[0]!.id;

    // Concurrent PM postponement: serialize under FOR UPDATE so only one wins for revisedDueDate '2026-08-18'
    const [postRes1, postRes2] = await Promise.all([
      fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-plans/${planId}/postpone`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          revisedDueDate: '2026-08-18',
          reason: 'Customer urgent order running',
        }),
      }),
      fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-plans/${planId}/postpone`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          revisedDueDate: '2026-08-18',
          reason: 'Parallel duplicate postponement race',
        }),
      }),
    ]);
    const postponeStatuses = [postRes1.status, postRes2.status].sort((a, b) => a - b);
    assert.deepEqual(postponeStatuses, [200, 400]);

    const winnerBody = (postRes1.status === 200 ? await postRes1.json() : await postRes2.json()) as {
      data: { anchorDate: string; nextNominalDate: string; nextDueDate: string; postponements: Array<{ id: string }> };
    };
    assert.equal(winnerBody.data.anchorDate, '2026-08-10');
    assert.equal(winnerBody.data.nextNominalDate, '2026-08-10');
    assert.equal(winnerBody.data.nextDueDate, '2026-08-18');
    assert.equal(winnerBody.data.postponements.length, 1);

    const dbPostponements = await ctx.db
      .select()
      .from(schema.machinePmPostponements)
      .where(eq(schema.machinePmPostponements.planId, planId));
    assert.equal(dbPostponements.length, 1);

    // Partial unique DB constraint rejects raw duplicate active PM occurrence
    await assert.rejects(
      () =>
        ctx!.db.insert(schema.machineMaintenanceOrders).values({
          ticketNumber: 'MNT-DUP-CHECK-01',
          machineId,
          planId,
          maintenanceType: 'PREVENTIVE',
          status: 'SCHEDULED',
          occurrenceKey: `${planId}:2026-08-10`,
          nominalScheduledDate: '2026-08-10',
          title: 'Duplicate occurrence attempt',
          requiresVerification: true,
          reportedByUserId: prodMgrId,
        }),
    );

    // Deactivate PM plan while open ticket still exists; open ticket stays accessible and functional
    const deactPlanRes = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-plans/${planId}/deactivate`,
      {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ reason: 'Retiring this template' }),
      },
    );
    assert.equal(deactPlanRes.status, 200);
    const openOrderCheck = await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${pmOrderId}`, {
      headers: authHeaders(pmSession),
    });
    assert.equal(openOrderCheck.status, 200);

    // Cancel order, confirm DB unique allows regenerating same occurrence if plan active again
    const cancelRes = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${pmOrderId}/cancel`,
      {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ reason: 'Superseded by updated checklist plan' }),
      },
    );
    assert.equal(cancelRes.status, 200);

    // Real PostgreSQL cancelled occurrence regeneration test on an active PM plan
    const plan2Res = await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-plans`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        machineId,
        planCode: 'PM-NLX-REGEN',
        planName: 'Cancelled Occurrence Regen Test Plan',
        maintenanceCategory: 'LUBRICATION',
        recurrenceUnit: 'MONTHLY',
        intervalValue: 1,
        anchorDate: '2026-09-10',
        leadTimeDays: 3,
      }),
    });
    assert.equal(plan2Res.status, 201);
    const plan2Id = ((await plan2Res.json()) as { data: { id: string } }).data.id;

    const firstGen = await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-plans/generate-schedules`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ asOfDate: '2026-09-08', planId: plan2Id }),
    });
    assert.equal(firstGen.status, 200);
    const firstGenJson = (await firstGen.json()) as {
      data: { results: Array<{ orderId?: string }> };
    };
    const origOrderId = firstGenJson.data.results[0]!.orderId!;

    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${origOrderId}/cancel`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ reason: 'Cancel before regeneration test' }),
        })
      ).status,
      200,
    );

    const regenDefaultRes = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-plans/generate-schedules`,
      {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ asOfDate: '2026-09-09', planId: plan2Id }),
      },
    );
    assert.equal(regenDefaultRes.status, 200);
    const regenDefaultJson = (await regenDefaultRes.json()) as {
      data: { results: Array<{ action: string }> };
    };
    assert.equal(regenDefaultJson.data.results[0]?.action, 'SKIPPED_CANCELLED_OCCURRENCE');

    const regenExplicitRes = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-plans/generate-schedules`,
      {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ asOfDate: '2026-09-09', planId: plan2Id, regenerateCancelled: true }),
      },
    );
    assert.equal(regenExplicitRes.status, 200);
    const regenExplicitJson = (await regenExplicitRes.json()) as {
      data: { results: Array<{ action: string; orderId?: string; nominalScheduledDate: string }> };
    };
    assert.equal(regenExplicitJson.data.results[0]?.action, 'CREATED');
    assert.notEqual(regenExplicitJson.data.results[0]?.orderId, origOrderId);
    // Also verify server-side dueDate query filtering in PostgreSQL
    const dueDateFilterRes = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders?dueDate=2026-09-10`,
      { headers: authHeaders(pmSession) },
    );
    assert.equal(dueDateFilterRes.status, 200);
    const dueDateFilterJson = (await dueDateFilterRes.json()) as {
      data: Array<{ id: string; nominalScheduledDate: string | null }>;
      meta: { total: number };
    };
    assert.ok(dueDateFilterJson.data.length >= 1);
    assert.ok(
      dueDateFilterJson.data.every((o) => o.nominalScheduledDate === '2026-09-10'),
    );

    assert.equal(regenExplicitJson.data.results[0]?.nominalScheduledDate, '2026-09-10');
  });

  it('enforces multi-hold lockouts, document authz, critical verification evidence, self-segregation, separate RELEASED->CLOSED, concurrent hold/release, DB actor constraints, and rollbacks', async () => {
    assert.ok(ctx);
    const superAdminId = await createUserWithRole(ctx.db, 'sa.12b1@rollamo.test', 'SUPER_ADMIN');
    const opUserId = await createUserWithRole(ctx.db, 'op.12b1@rollamo.test', 'OPERATOR');
    const op2UserId = await createUserWithRole(ctx.db, 'op2.12b1@rollamo.test', 'OPERATOR');
    const empUserId = await createUserWithRole(ctx.db, 'emp.12b1@rollamo.test', 'EMPLOYEE');
    const qaUserId = await createUserWithRole(ctx.db, 'qa.12b1@rollamo.test', 'QUALITY_HEAD');
    const pm2UserId = await createUserWithRole(ctx.db, 'pm2.12b1@rollamo.test', 'PRODUCTION_MANAGER');

    const activeEmpRows = await ctx.db
      .select()
      .from(schema.employeeProfiles)
      .where(eq(schema.employeeProfiles.employeeCode, 'EMP-TECH-01'));
    const activeEmpId = activeEmpRows[0]!.id;
    const inactiveEmpRows = await ctx.db
      .select()
      .from(schema.employeeProfiles)
      .where(eq(schema.employeeProfiles.employeeCode, 'EMP-INACT-02'));
    const inactiveEmpId = inactiveEmpRows[0]!.id;

    const saSession = await loginSession(ctx.baseUrl, 'sa.12b1@rollamo.test', TEST_PASSWORD);
    const opSession = await loginSession(ctx.baseUrl, 'op.12b1@rollamo.test', TEST_PASSWORD);
    const op2Session = await loginSession(ctx.baseUrl, 'op2.12b1@rollamo.test', TEST_PASSWORD);
    const empSession = await loginSession(ctx.baseUrl, 'emp.12b1@rollamo.test', TEST_PASSWORD);
    const qaSession = await loginSession(ctx.baseUrl, 'qa.12b1@rollamo.test', TEST_PASSWORD);
    const pmSession = await loginSession(ctx.baseUrl, 'pm2.12b1@rollamo.test', TEST_PASSWORD);
    const techUserRows = await ctx.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, 'tech.12b1@rollamo.test'));
    assert.ok(techUserRows[0]);
    const techSession = await loginSession(ctx.baseUrl, 'tech.12b1@rollamo.test', TEST_PASSWORD);

    const catRes = await fetch(`${ctx.baseUrl}/api/v1/machines/categories`, {
      headers: authHeaders(pmSession),
    });
    const catJson = (await catRes.json()) as { data: Array<{ id: string }> };
    const categoryId = catJson.data[0]!.id;

    const mRes = await fetch(`${ctx.baseUrl}/api/v1/machines`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        machineCode: 'MOLD-12B-01',
        machineName: 'Engel Victory 120T Hold Test',
        categoryId,
      }),
    });
    assert.equal(mRes.status, 201);
    const machineId = ((await mRes.json()) as { data: { id: string } }).data.id;

    // Concurrent corrective ticket creation by OPERATOR (who has NO machines.master.update!)
    const [b1Res, b2Res] = await Promise.all([
      fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders`, {
        method: 'POST',
        headers: authHeaders(opSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          machineId,
          severity: 'CRITICAL',
          title: 'Hydraulic manifold leak',
          problemDescription: 'Oil pressure dropping below threshold',
        }),
      }),
      fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders`, {
        method: 'POST',
        headers: authHeaders(opSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          machineId,
          severity: 'HIGH',
          title: 'Safety door interlock switch fault',
        }),
      }),
    ]);
    assert.equal(b1Res.status, 201);
    assert.equal(b2Res.status, 201);

    const ticket1 = ((await b1Res.json()) as { data: { id: string; ticketNumber: string } }).data;
    const ticket2 = ((await b2Res.json()) as { data: { id: string; ticketNumber: string } }).data;
    assert.notEqual(ticket1.ticketNumber, ticket2.ticketNumber);

    // Machine is automatically BREAKDOWN & cannot be deactivated while maintenance orders are open
    const [dbMachineAfter] = await ctx.db
      .select()
      .from(schema.machines)
      .where(eq(schema.machines.id, machineId));
    assert.equal(dbMachineAfter?.status, 'BREAKDOWN');

    const deactBlockedRes = await fetch(`${ctx.baseUrl}/api/v1/machines/${machineId}/deactivate`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ reason: 'Deactivate with open maintenance' }),
    });
    assert.equal(deactBlockedRes.status, 409);

    // Bypass guard rejects direct status changes to IDLE, RUNNING, or RETIRED while open holds exist
    for (const targetStatus of ['IDLE', 'RUNNING', 'RETIRED']) {
      const bypassRes: Response = await fetch(`${ctx.baseUrl}/api/v1/machines/${machineId}/status`, {
        method: 'POST',
        headers: authHeaders(saSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ status: targetStatus, reason: 'Bypass attempt' }),
      });
      assert.equal(bypassRes.status, 409);
    }

    // OPERATOR without machines.maintenance.assign cannot bypass assignment RBAC via POST /maintenance-orders
    const opAssignBypassRes = await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders`, {
      method: 'POST',
      headers: authHeaders(opSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        machineId,
        severity: 'MEDIUM',
        title: 'Unauthorized assign on breakdown create',
        assignedEmployeeId: activeEmpId,
      }),
    });
    assert.equal(opAssignBypassRes.status, 403);

    // Employee assignment validation: reject inactive employee, accept active employee
    const badAssignRes = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/assign`,
      {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ assignedEmployeeId: inactiveEmpId }),
      },
    );
    assert.equal(badAssignRes.status, 409);

    const goodAssignRes = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/assign`,
      {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ assignedEmployeeId: activeEmpId }),
      },
    );
    assert.equal(goodAssignRes.status, 200);

    // Helper to build valid multipart PDF formData
    const pdfBuf = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.text('Rollamo Verification Evidence — Hydraulic pressure 210 bar nominal.');
      doc.end();
    });
    const makePdfForm = (name = 'evidence.pdf') => {
      const fd = new FormData();
      fd.append('file', new Blob([new Uint8Array(pdfBuf)], { type: 'application/pdf' }), name);
      return fd;
    };

    // Document upload RBAC matrix before work completion:
    // 1) Reporter opSession CAN upload BREAKDOWN_PHOTO to own active breakdown (201)
    const opPhotoRes = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/documents?documentKind=BREAKDOWN_PHOTO`,
      { method: 'POST', headers: authHeaders(opSession, { withCsrf: true }), body: makePdfForm('breakdown.pdf') },
    );
    assert.equal(opPhotoRes.status, 201);

    // 2) Different operator op2Session CANNOT upload BREAKDOWN_PHOTO to opSession's order (403)
    const op2PhotoRes = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/documents?documentKind=BREAKDOWN_PHOTO`,
      { method: 'POST', headers: authHeaders(op2Session, { withCsrf: true }), body: makePdfForm('other-op.pdf') },
    );
    assert.equal(op2PhotoRes.status, 403);

    // 3) Operator CANNOT upload VERIFICATION_EVIDENCE or REPAIR_REPORT (403)
    for (const forbiddenKind of ['VERIFICATION_EVIDENCE', 'REPAIR_REPORT']) {
      const res: Response = await fetch(
        `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/documents?documentKind=${forbiddenKind}`,
        { method: 'POST', headers: authHeaders(opSession, { withCsrf: true }), body: makePdfForm(`${forbiddenKind}.pdf`) },
      );
      assert.equal(res.status, 403);
    }

    // 4) Assigned technician CAN upload REPAIR_REPORT (201), CANNOT upload VERIFICATION_EVIDENCE (403/409)
    const techReportRes = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/documents?documentKind=REPAIR_REPORT`,
      { method: 'POST', headers: authHeaders(techSession, { withCsrf: true }), body: makePdfForm('repair.pdf') },
    );
    assert.equal(techReportRes.status, 201);
    const techVerifyUploadRes = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/documents?documentKind=VERIFICATION_EVIDENCE`,
      { method: 'POST', headers: authHeaders(techSession, { withCsrf: true }), body: makePdfForm('tech-verify.pdf') },
    );
    assert.equal(techVerifyUploadRes.status, 403);

    // SUPER_ADMIN starts and completes Ticket 1
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/start`, {
          method: 'POST',
          headers: authHeaders(saSession, { withCsrf: true, json: true }),
          body: JSON.stringify({}),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/complete`, {
          method: 'POST',
          headers: authHeaders(saSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ workNotes: 'Manifold O-ring and pressure valve replaced' }),
        })
      ).status,
      200,
    );

    // Post-completion: reporter opSession can no longer attach BREAKDOWN_PHOTO (409)
    const opPostCompletePhoto = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/documents?documentKind=BREAKDOWN_PHOTO`,
      { method: 'POST', headers: authHeaders(opSession, { withCsrf: true }), body: makePdfForm('late-photo.pdf') },
    );
    assert.equal(opPostCompletePhoto.status, 409);

    // Completer SUPER_ADMIN cannot upload VERIFICATION_EVIDENCE for own completed repair (403 segregation)
    const saVerifyUploadRes = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/documents?documentKind=VERIFICATION_EVIDENCE`,
      { method: 'POST', headers: authHeaders(saSession, { withCsrf: true }), body: makePdfForm('sa-verify.pdf') },
    );
    assert.equal(saVerifyUploadRes.status, 403);

    // CRITICAL verification rejects BREAKDOWN_PHOTO / REPAIR_REPORT alone without VERIFICATION_EVIDENCE (400)
    const critVerifyNoEvidence = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/verify`,
      {
        method: 'POST',
        headers: authHeaders(qaSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ verificationNotes: 'Attempt verify with breakdown photo only' }),
      },
    );
    assert.equal(critVerifyNoEvidence.status, 400);

    // Upload valid independent verification evidence PDF by QUALITY_HEAD to Document Vault
    const uploadRes = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/documents?documentKind=VERIFICATION_EVIDENCE`,
      {
        method: 'POST',
        headers: authHeaders(qaSession, { withCsrf: true }),
        body: makePdfForm('hydraulic-pressure-test.pdf'),
      },
    );
    assert.equal(uploadRes.status, 201);
    const uploadedDoc = ((await uploadRes.json()) as { data: { documentId: string } }).data;

    // Document download authorization:
    // - Authorized maintenance reader receives 200
    // - Cross-order document download (ticket2/documents/ticket1Doc) returns 404
    // - Authenticated EMPLOYEE lacking machines.maintenance.read receives 403
    // - Unauthenticated receives 401
    const dlRes = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/documents/${uploadedDoc.documentId}/download`,
      { headers: authHeaders(opSession) },
    );
    assert.equal(dlRes.status, 200);
    const crossOrderDl = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket2.id}/documents/${uploadedDoc.documentId}/download`,
      { headers: authHeaders(opSession) },
    );
    assert.equal(crossOrderDl.status, 404);
    const forbiddenEmpRead = await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders`, {
      headers: authHeaders(empSession),
    });
    assert.equal(forbiddenEmpRead.status, 403);
    const forbiddenEmpDl = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/documents/${uploadedDoc.documentId}/download`,
      { headers: authHeaders(empSession) },
    );
    assert.equal(forbiddenEmpDl.status, 403);
    const unauthDl = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/documents/${uploadedDoc.documentId}/download`,
    );
    assert.equal(unauthDl.status, 401);

    // DB check constraint & service reject self-verification by SUPER_ADMIN
    const saSelfVerify = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/verify`,
      {
        method: 'POST',
        headers: authHeaders(saSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ verificationNotes: 'Super admin self-verification attempt' }),
      },
    );
    assert.equal(saSelfVerify.status, 403);

    // QUALITY_HEAD verifies Ticket 1; cannot release (403); SUPER_ADMIN completer cannot self-release via HTTP (403)
    const qaVerify = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/verify`,
      {
        method: 'POST',
        headers: authHeaders(qaSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ verificationNotes: 'Hold pressure 210 bar steady for 15 minutes' }),
      },
    );
    assert.equal(qaVerify.status, 200);

    const saSelfRelease = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/release`,
      {
        method: 'POST',
        headers: authHeaders(saSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ releaseNotes: 'Super admin self-release attempt' }),
      },
    );
    assert.equal(saSelfRelease.status, 403);

    // PRODUCTION_MANAGER releases Ticket 1 -> Ticket 1 transitions to RELEASED (not yet CLOSED), Ticket 2 STILL holds machine in BREAKDOWN!
    const releaseT1 = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/release`,
      {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ releaseNotes: 'Hydraulic circuit passed inspection' }),
      },
    );
    assert.equal(releaseT1.status, 200);
    const releaseT1Json = (await releaseT1.json()) as {
      data: { status: string; blockingHoldActive: boolean; releasedAt: string | null; closedAt: string | null };
    };
    assert.equal(releaseT1Json.data.status, 'RELEASED');
    assert.equal(releaseT1Json.data.blockingHoldActive, false);
    assert.ok(releaseT1Json.data.releasedAt);
    assert.equal(releaseT1Json.data.closedAt, null);

    // Cannot upload document to RELEASED ticket (409)
    const releasedUpload = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/documents?documentKind=VERIFICATION_EVIDENCE`,
      { method: 'POST', headers: authHeaders(qaSession, { withCsrf: true }), body: makePdfForm('post-release.pdf') },
    );
    assert.equal(releasedUpload.status, 409);

    // Separate closure operation closes Ticket 1 cleanly (RELEASED -> CLOSED)
    const closeT1 = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/close`,
      {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ closureNotes: 'Hydraulic repair sign-off completed' }),
      },
    );
    assert.equal(closeT1.status, 200);
    const closeT1Json = (await closeT1.json()) as {
      data: { status: string; closedByUserId: string | null; closedAt: string | null; closureNotes: string | null };
    };
    assert.equal(closeT1Json.data.status, 'CLOSED');
    assert.equal(closeT1Json.data.closedByUserId, pm2UserId);
    assert.ok(closeT1Json.data.closedAt);

    // Reopening a CLOSED ticket is rejected (409)
    const reopenAttempt = await fetch(
      `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket1.id}/start`,
      { method: 'POST', headers: authHeaders(pmSession, { withCsrf: true, json: true }), body: JSON.stringify({}) },
    );
    assert.equal(reopenAttempt.status, 409);

    const [mMid] = await ctx.db.select().from(schema.machines).where(eq(schema.machines.id, machineId));
    assert.equal(mMid?.status, 'BREAKDOWN');

    // Now start, complete, upload independent VERIFICATION_EVIDENCE, and verify Ticket 2
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket2.id}/start`, {
          method: 'POST',
          headers: authHeaders(saSession, { withCsrf: true, json: true }),
          body: JSON.stringify({}),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket2.id}/complete`, {
          method: 'POST',
          headers: authHeaders(saSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ workNotes: 'Replaced limit switch' }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(
          `${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket2.id}/documents?documentKind=VERIFICATION_EVIDENCE`,
          { method: 'POST', headers: authHeaders(qaSession, { withCsrf: true }), body: makePdfForm('t2-verify.pdf') },
        )
      ).status,
      201,
    );
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket2.id}/verify`, {
          method: 'POST',
          headers: authHeaders(qaSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ verificationNotes: 'Safety interlock trip confirmed' }),
        })
      ).status,
      200,
    );

    // Race release(Ticket 2) against concurrent direct status change -> machine serialized deterministically!
    const [raceRelease, raceBypass] = await Promise.all([
      fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket2.id}/release`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ releaseNotes: 'All repairs cleared for production' }),
      }),
      fetch(`${ctx.baseUrl}/api/v1/machines/${machineId}/status`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          status: 'RUNNING',
          expectedCurrentStatus: 'BREAKDOWN',
          reason: 'Concurrent start race',
        }),
      }),
    ]);
    assert.equal(raceRelease.status, 200);
    assert.equal(raceBypass.status, 409);

    const [mAfterT2Release] = await ctx.db
      .select()
      .from(schema.machines)
      .where(eq(schema.machines.id, machineId));
    assert.equal(mAfterT2Release?.status, 'IDLE');

    // Close Ticket 2 cleanly before hold-creation-vs-release concurrency test
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket2.id}/close`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ closureNotes: 'Closed after release verification' }),
        })
      ).status,
      200,
    );

    // Genuine PostgreSQL concurrent hold creation vs release race:
    // Create & verify Ticket 3 on machineId, then race release(Ticket 3) against concurrent createCorrectiveOrder(Ticket 4)!
    // Deterministic invariant: regardless of lock acquisition winner, Ticket 4's blocking hold leaves final machine status === BREAKDOWN (NEVER overwritten to IDLE).
    const t3Res = await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders`, {
      method: 'POST',
      headers: authHeaders(opSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ machineId, severity: 'MEDIUM', title: 'Coolant hose clamp loose' }),
    });
    assert.equal(t3Res.status, 201);
    const ticket3Id = ((await t3Res.json()) as { data: { id: string } }).data.id;
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket3Id}/start`, {
          method: 'POST',
          headers: authHeaders(techSession, { withCsrf: true, json: true }),
          body: JSON.stringify({}),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket3Id}/complete`, {
          method: 'POST',
          headers: authHeaders(techSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ workNotes: 'Clamp tightened and pressure tested' }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket3Id}/verify`, {
          method: 'POST',
          headers: authHeaders(qaSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ verificationNotes: 'Verified leak-free' }),
        })
      ).status,
      200,
    );

    const [raceT3Release, raceT4Create] = await Promise.all([
      fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket3Id}/release`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ releaseNotes: 'Release Ticket 3 concurrently with Ticket 4 breakdown' }),
      }),
      fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders`, {
        method: 'POST',
        headers: authHeaders(opSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ machineId, severity: 'HIGH', title: 'Concurrent spindle drive alarm' }),
      }),
    ]);
    assert.equal(raceT3Release.status, 200);
    assert.equal(raceT4Create.status, 201);
    const ticket4Id = ((await raceT4Create.json()) as { data: { id: string } }).data.id;

    // Close Ticket 3 and resolve Ticket 4 so machine returns cleanly to IDLE for rollback test
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket3Id}/close`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({}),
        })
      ).status,
      200,
    );

    const [mMidRace] = await ctx.db.select().from(schema.machines).where(eq(schema.machines.id, machineId));
    assert.equal(mMidRace?.status, 'BREAKDOWN');

    await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket4Id}/start`, {
      method: 'POST',
      headers: authHeaders(techSession, { withCsrf: true, json: true }),
      body: JSON.stringify({}),
    });
    await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket4Id}/complete`, {
      method: 'POST',
      headers: authHeaders(techSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ workNotes: 'Drive alarm cleared' }),
    });
    await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket4Id}/verify`, {
      method: 'POST',
      headers: authHeaders(qaSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ verificationNotes: 'Verified spindle normal' }),
    });
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket4Id}/release`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ releaseNotes: 'Return to IDLE after concurrent breakdown test' }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/machines/maintenance-orders/${ticket4Id}/close`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({}),
        })
      ).status,
      200,
    );

    const [mFinal] = await ctx.db.select().from(schema.machines).where(eq(schema.machines.id, machineId));
    assert.equal(mFinal?.status, 'IDLE');

    // Database completion/verification/release/closure actor & ON DELETE RESTRICT constraints:
    await assert.rejects(() =>
      ctx!.db.insert(schema.machineMaintenanceOrders).values({
        ticketNumber: 'MNT-DBCHK-01',
        machineId,
        maintenanceType: 'CORRECTIVE',
        status: 'WORK_COMPLETED',
        title: 'Null completion actor check',
        requiresVerification: true,
        reportedByUserId: opUserId,
        completedByUserId: null,
        completedAt: null,
      }),
    );
    await assert.rejects(() =>
      ctx!.db.insert(schema.machineMaintenanceOrders).values({
        ticketNumber: 'MNT-DBCHK-02',
        machineId,
        maintenanceType: 'CORRECTIVE',
        status: 'VERIFIED',
        title: 'Null verification actor check',
        requiresVerification: true,
        reportedByUserId: opUserId,
        completedByUserId: superAdminId,
        completedAt: new Date(),
        verifiedByUserId: null,
        verifiedAt: null,
      }),
    );
    await assert.rejects(() =>
      ctx!.db.insert(schema.machineMaintenanceOrders).values({
        ticketNumber: 'MNT-DBCHK-03',
        machineId,
        maintenanceType: 'CORRECTIVE',
        status: 'RELEASED',
        blockingHoldActive: false,
        title: 'Null release actor check',
        requiresVerification: true,
        reportedByUserId: opUserId,
        completedByUserId: superAdminId,
        completedAt: new Date(),
        verifiedByUserId: qaUserId,
        verifiedAt: new Date(),
        releasedByUserId: null,
        releasedAt: null,
      }),
    );
    await assert.rejects(() =>
      ctx!.db.insert(schema.machineMaintenanceOrders).values({
        ticketNumber: 'MNT-DBCHK-04',
        machineId,
        maintenanceType: 'CORRECTIVE',
        status: 'CLOSED',
        blockingHoldActive: false,
        title: 'Null closure actor check',
        requiresVerification: true,
        reportedByUserId: opUserId,
        completedByUserId: superAdminId,
        completedAt: new Date(),
        verifiedByUserId: qaUserId,
        verifiedAt: new Date(),
        releasedByUserId: pm2UserId,
        releasedAt: new Date(),
        closedByUserId: null,
        closedAt: null,
      }),
    );
    // Deleting referenced completion actor user is blocked (ON DELETE RESTRICT), while status=DISABLED works cleanly
    await assert.rejects(() => ctx!.db.delete(schema.users).where(eq(schema.users.id, superAdminId)));

    // Audit failure rollback guarantees zero partial hold or status changes in PostgreSQL
    const { createDocumentSequenceRepository } = await import(
      '../modules/document-sequences/documentSequence.repository.js'
    );
    const { createDocumentSequenceService } = await import(
      '../modules/document-sequences/documentSequence.service.js'
    );
    const { createMachineRepository } = await import(
      '../modules/machines/machines.repository.js'
    );
    const { createMaintenanceRepository } = await import(
      '../modules/machines/maintenance.repository.js'
    );
    const { createMaintenanceService } = await import(
      '../modules/machines/maintenance.service.js'
    );

    const failingAuditSvc = createMaintenanceService({
      maintRepo: createMaintenanceRepository(() => ctx!.db),
      machineRepo: createMachineRepository(),
      auditService: {
        async record() {
          throw new Error('Simulated audit log failure');
        },
      },
      docSequenceService: createDocumentSequenceService({
        sequenceRepo: createDocumentSequenceRepository(() => ctx!.db),
      }),
      defaultStorageProvider: new LocalStorageProvider({
        storageRoot: ctx.storageDir,
        nodeEnv: 'test',
      }),
    });

    await assert.rejects(
      () =>
        failingAuditSvc.createCorrectiveOrder(
          {
            machineId,
            severity: 'MEDIUM',
            title: 'Rollback test ticket',
          },
          { userId: pm2UserId },
        ),
      /Simulated audit log failure/,
    );

    // Status-history failure rollback also leaves hold & machine status clean
    const baseMachineRepo = createMachineRepository();
    const failingHistorySvc = createMaintenanceService({
      maintRepo: createMaintenanceRepository(() => ctx!.db),
      machineRepo: {
        ...baseMachineRepo,
        async appendStatusHistory() {
          throw new Error('Simulated status history failure');
        },
      },
      docSequenceService: createDocumentSequenceService({
        sequenceRepo: createDocumentSequenceRepository(() => ctx!.db),
      }),
      defaultStorageProvider: new LocalStorageProvider({
        storageRoot: ctx.storageDir,
        nodeEnv: 'test',
      }),
    });

    await assert.rejects(
      () =>
        failingHistorySvc.createCorrectiveOrder(
          {
            machineId,
            severity: 'MEDIUM',
            title: 'History rollback ticket',
          },
          { userId: pm2UserId },
        ),
      /Simulated status history failure/,
    );

    const [mAfterRollback] = await ctx.db
      .select()
      .from(schema.machines)
      .where(eq(schema.machines.id, machineId));
    assert.equal(mAfterRollback?.status, 'IDLE');

    const ordersAfterRollback = await ctx.db
      .select()
      .from(schema.machineMaintenanceOrders)
      .where(eq(schema.machineMaintenanceOrders.machineId, machineId));
    assert.equal(ordersAfterRollback.length, 4);

    // Unused references assert cleanly
    assert.ok(superAdminId && opUserId && op2UserId && empUserId && qaUserId && pm2UserId);
  });
});
