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
import { eq, sql } from 'drizzle-orm';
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
const TEST_PASSWORD = 'Rollamo#Phase21B1!2026';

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
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p21b1-pg-'));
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
  const [role] = await db.select().from(schema.roles).where(eq(schema.roles.code, roleCode));
  assert.ok(user && role);
  await db.insert(schema.userRoles).values({ userId: user.id, roleId: role.id });
  return user.id;
}

describe('Phase 21B.1 — Shift Definitions & Break Management', () => {
  it('verifies RBAC catalog grants people.shifts.read/manage strictly to SUPER_ADMIN and PRODUCTION_MANAGER without broad HR access', () => {
    const readPerm = INITIAL_PERMISSIONS.find((p) => p.key === 'people.shifts.read');
    const managePerm = INITIAL_PERMISSIONS.find((p) => p.key === 'people.shifts.manage');
    assert.ok(readPerm && managePerm);

    const pmRole = INITIAL_ROLES.find((r) => r.code === 'PRODUCTION_MANAGER');
    const opRole = INITIAL_ROLES.find((r) => r.code === 'OPERATOR');
    const techRole = INITIAL_ROLES.find((r) => r.code === 'MAINTENANCE_TECHNICIAN');
    const qaRole = INITIAL_ROLES.find((r) => r.code === 'QUALITY_HEAD');
    const empRole = INITIAL_ROLES.find((r) => r.code === 'EMPLOYEE');

    assert.ok(Array.isArray(pmRole?.permissionKeys));
    assert.ok(pmRole.permissionKeys.includes('people.shifts.read'));
    assert.ok(pmRole.permissionKeys.includes('people.shifts.manage'));
    assert.ok(!pmRole.permissionKeys.includes('employees.profiles.read'));
    assert.ok(!pmRole.permissionKeys.includes('admin.employees.view'));

    for (const r of [opRole, techRole, qaRole, empRole]) {
      assert.ok(Array.isArray(r?.permissionKeys));
      assert.ok(!r.permissionKeys.includes('people.shifts.read'));
      assert.ok(!r.permissionKeys.includes('people.shifts.manage'));
    }
  });

  it('validates normal/overnight timing, ordered paid/unpaid breaks, invalid timezones, and machine-TZ-independent Asia/Kolkata SHIFT_START_DATE windows', async () => {
    const {
      assertValidIanaTimezone,
      computeShiftTimingAndBreaks,
      resolveShiftWindowForProductionDate,
    } = await import('../modules/people/shifts.time.js');

    // Normal shift with paid + unpaid ordered breaks
    const daytime = computeShiftTimingAndBreaks('09:00', '17:30', [
      { breakName: 'Morning Tea', startTime: '11:00', endTime: '11:15', isPaid: true, displayOrder: 1 },
      { breakName: 'Lunch Break', startTime: '13:00', endTime: '13:30', isPaid: false, displayOrder: 2 },
    ]);
    assert.equal(daytime.isOvernight, false);
    assert.equal(daytime.grossDurationMinutes, 510);
    assert.equal(daytime.paidBreakMinutes, 15);
    assert.equal(daytime.unpaidBreakMinutes, 30);
    assert.equal(daytime.netWorkingMinutes, 480);

    // Overnight shift with cross-midnight unpaid break & early-morning paid break
    const overnight = computeShiftTimingAndBreaks('22:00', '06:00', [
      { breakName: 'Midnight Meal', startTime: '23:45', endTime: '00:15', isPaid: false, displayOrder: 1 },
      { breakName: 'Tea Pause', startTime: '03:00', endTime: '03:15', isPaid: true, displayOrder: 2 },
    ]);
    assert.equal(overnight.isOvernight, true);
    assert.equal(overnight.grossDurationMinutes, 480);
    assert.equal(overnight.paidBreakMinutes, 15);
    assert.equal(overnight.unpaidBreakMinutes, 30);
    assert.equal(overnight.netWorkingMinutes, 450);
    assert.equal(overnight.breaks[0]?.startOffsetMinutes, 105);
    assert.equal(overnight.breaks[0]?.endOffsetMinutes, 135);

    // Rejections: identical times, out-of-window break, overlapping breaks, breaks >= gross, duplicate order
    assert.throws(() => computeShiftTimingAndBreaks('08:00', '08:00', []), /zero duration/i);
    assert.throws(
      () =>
        computeShiftTimingAndBreaks('22:00', '06:00', [
          { breakName: 'Invalid Noon', startTime: '12:00', endTime: '12:30', isPaid: false },
        ]),
      /outside the configured shift window/i,
    );
    assert.throws(
      () =>
        computeShiftTimingAndBreaks('09:00', '17:00', [
          { breakName: 'B1', startTime: '12:00', endTime: '12:30', isPaid: false, displayOrder: 1 },
          { breakName: 'B2', startTime: '12:15', endTime: '12:45', isPaid: false, displayOrder: 2 },
        ]),
      /overlaps/i,
    );
    assert.throws(
      () =>
        computeShiftTimingAndBreaks('09:00', '10:00', [
          { breakName: 'TooLong', startTime: '09:00', endTime: '10:00', isPaid: false },
        ]),
      /strictly less than gross/i,
    );

    // Invalid / fixed-offset timezones rejected without falling back
    assert.throws(() => assertValidIanaTimezone(''), /required/i);
    assert.throws(() => assertValidIanaTimezone('+05:30'), /Fixed UTC offset/i);
    assert.throws(() => assertValidIanaTimezone('Invalid/RollamoZone'), /Invalid or unsupported/i);
    assert.equal(assertValidIanaTimezone('Asia/Kolkata'), 'Asia/Kolkata');

    // SHIFT_START_DATE + midnight + month/leap/year boundaries independent of machine local TZ
    const prevTz = process.env.TZ;
    try {
      process.env.TZ = 'America/New_York';

      const revOvernight = {
        startTime: overnight.startTime,
        endTime: overnight.endTime,
        isOvernight: overnight.isOvernight,
        timezone: 'Asia/Kolkata',
        productionDateAnchor: 'SHIFT_START_DATE' as const,
        grossDurationMinutes: overnight.grossDurationMinutes,
        paidBreakMinutes: overnight.paidBreakMinutes,
        unpaidBreakMinutes: overnight.unpaidBreakMinutes,
        netWorkingMinutes: overnight.netWorkingMinutes,
        effectiveFrom: '2026-01-01',
        effectiveTo: '2029-12-31',
      };

      const yearEndWin = resolveShiftWindowForProductionDate(revOvernight, '2026-12-31');
      assert.equal(yearEndWin.productionDate, '2026-12-31');
      assert.equal(yearEndWin.endLocalDate, '2027-01-01');
      assert.equal(yearEndWin.productionDateAnchor, 'SHIFT_START_DATE');
      // 2026-12-31 22:00 IST == 2026-12-31T16:30:00.000Z; 2027-01-01 06:00 IST == 2027-01-01T00:30:00.000Z
      assert.equal(yearEndWin.startsAtUtc.toISOString(), '2026-12-31T16:30:00.000Z');
      assert.equal(yearEndWin.endsAtUtc.toISOString(), '2027-01-01T00:30:00.000Z');
      assert.equal(yearEndWin.elapsedUtcMinutes, 480);

      const leapWin = resolveShiftWindowForProductionDate(revOvernight, '2028-02-29');
      assert.equal(leapWin.endLocalDate, '2028-03-01');
      assert.equal(leapWin.startsAtUtc.toISOString(), '2028-02-29T16:30:00.000Z');
      assert.equal(leapWin.endsAtUtc.toISOString(), '2028-03-01T00:30:00.000Z');

      // Non-leap February month-end (2026-02-28 -> 2026-03-01)
      const nonLeapWin = resolveShiftWindowForProductionDate(revOvernight, '2026-02-28');
      assert.equal(nonLeapWin.endLocalDate, '2026-03-01');
      assert.equal(nonLeapWin.startsAtUtc.toISOString(), '2026-02-28T16:30:00.000Z');
      assert.equal(nonLeapWin.endsAtUtc.toISOString(), '2026-03-01T00:30:00.000Z');

      // Shift ending exactly at midnight (16:00–00:00)
      const midnightEnd = computeShiftTimingAndBreaks('16:00', '00:00', [
        { breakName: 'Evening Tea', startTime: '19:30', endTime: '20:00', isPaid: false, displayOrder: 1 },
      ]);
      assert.equal(midnightEnd.isOvernight, true);
      assert.equal(midnightEnd.grossDurationMinutes, 480);
      assert.equal(midnightEnd.netWorkingMinutes, 450);

      const midnightEndWin = resolveShiftWindowForProductionDate(
        {
          startTime: midnightEnd.startTime,
          endTime: midnightEnd.endTime,
          isOvernight: midnightEnd.isOvernight,
          timezone: 'Asia/Kolkata',
          productionDateAnchor: 'SHIFT_START_DATE',
          grossDurationMinutes: midnightEnd.grossDurationMinutes,
          paidBreakMinutes: midnightEnd.paidBreakMinutes,
          unpaidBreakMinutes: midnightEnd.unpaidBreakMinutes,
          netWorkingMinutes: midnightEnd.netWorkingMinutes,
          effectiveFrom: '2026-01-01',
          effectiveTo: null,
        },
        '2026-06-15',
      );
      assert.equal(midnightEndWin.productionDate, '2026-06-15');
      assert.equal(midnightEndWin.endLocalDate, '2026-06-16');
      assert.equal(midnightEndWin.startsAtUtc.toISOString(), '2026-06-15T10:30:00.000Z');
      assert.equal(midnightEndWin.endsAtUtc.toISOString(), '2026-06-15T18:30:00.000Z');
      assert.equal(midnightEndWin.elapsedUtcMinutes, 480);
    } finally {
      if (prevTz === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = prevTz;
      }
    }
  });

  it('verifies 0017 schema tables with zero seeded shift timings, RBAC, full HTTP lifecycle, revisions, concurrency, audit & rollback in isolated PostgreSQL', async () => {
    assert.ok(ctx);

    // 1) Verify schema & zero hardcoded/default shift records
    const tblRes = await ctx.pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('shift_definitions', 'shift_definition_revisions', 'shift_break_intervals') ORDER BY table_name`,
    );
    assert.deepEqual(
      tblRes.rows.map((r) => r.table_name),
      ['shift_break_intervals', 'shift_definition_revisions', 'shift_definitions'],
    );
    const emptyCheck = await ctx.pool.query<{ c: number }>(
      `SELECT count(*)::int AS c FROM shift_definitions`,
    );
    assert.equal(emptyCheck.rows[0]?.c, 0);

    // Create actors
    await createUserWithRole(ctx.db, 'sa.21b1@rollamo.test', 'SUPER_ADMIN');
    const pmId = await createUserWithRole(ctx.db, 'pm.21b1@rollamo.test', 'PRODUCTION_MANAGER');
    await createUserWithRole(ctx.db, 'op.21b1@rollamo.test', 'OPERATOR');
    await createUserWithRole(ctx.db, 'tech.21b1@rollamo.test', 'MAINTENANCE_TECHNICIAN');

    const saSession = await loginSession(ctx.baseUrl, 'sa.21b1@rollamo.test', TEST_PASSWORD);
    const pmSession = await loginSession(ctx.baseUrl, 'pm.21b1@rollamo.test', TEST_PASSWORD);
    const opSession = await loginSession(ctx.baseUrl, 'op.21b1@rollamo.test', TEST_PASSWORD);
    const techSession = await loginSession(ctx.baseUrl, 'tech.21b1@rollamo.test', TEST_PASSWORD);

    // 2) RBAC checks (401 unauth, 403 unauthorized roles, 200 SUPER_ADMIN)
    const unauth = await fetch(`${ctx.baseUrl}/api/v1/people/shifts`);
    assert.equal(unauth.status, 401);

    const saList = await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
      headers: authHeaders(saSession),
    });
    assert.equal(saList.status, 200);

    for (const deniedSession of [opSession, techSession]) {
      const denyList: Response = await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
        headers: authHeaders(deniedSession),
      });
      assert.equal(denyList.status, 403);

      const denyCreate: Response = await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
        method: 'POST',
        headers: authHeaders(deniedSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          shiftCode: 'DENY-1',
          shiftName: 'Should Fail',
          category: 'GENERAL',
          startTime: '09:00',
          endTime: '17:30',
          effectiveFrom: '2026-01-01',
        }),
      });
      assert.equal(denyCreate.status, 403);
    }

    // 3) Create shift relying on org timezone Asia/Kolkata + paid/unpaid ordered breaks
    const createGen = await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        shiftCode: 'gen-day',
        shiftName: 'General Day Shift',
        category: 'GENERAL',
        description: 'Standard day shop-floor schedule',
        startTime: '09:00',
        endTime: '17:30',
        effectiveFrom: '2026-01-01',
        breaks: [
          { breakName: 'Tea Break', startTime: '11:00', endTime: '11:15', isPaid: true, displayOrder: 1 },
          { breakName: 'Lunch Break', startTime: '13:00', endTime: '13:30', isPaid: false, displayOrder: 2 },
        ],
      }),
    });
    assert.equal(createGen.status, 201);
    const genJson = (await createGen.json()) as {
      data: {
        id: string;
        shiftCode: string;
        isActive: boolean;
        currentRevision: {
          id: string;
          revisionNumber: number;
          timezone: string;
          isOvernight: boolean;
          productionDateAnchor: string;
          grossDurationMinutes: number;
          paidBreakMinutes: number;
          unpaidBreakMinutes: number;
          netWorkingMinutes: number;
          breaks: Array<{ breakName: string; displayOrder: number }>;
        };
      };
    };
    const genId = genJson.data.id;
    assert.equal(genJson.data.shiftCode, 'GEN-DAY');
    assert.equal(genJson.data.isActive, true);
    assert.equal(genJson.data.currentRevision.revisionNumber, 1);
    assert.equal(genJson.data.currentRevision.timezone, 'Asia/Kolkata');
    assert.equal(genJson.data.currentRevision.isOvernight, false);
    assert.equal(genJson.data.currentRevision.productionDateAnchor, 'SHIFT_START_DATE');
    assert.equal(genJson.data.currentRevision.grossDurationMinutes, 510);
    assert.equal(genJson.data.currentRevision.paidBreakMinutes, 15);
    assert.equal(genJson.data.currentRevision.unpaidBreakMinutes, 30);
    assert.equal(genJson.data.currentRevision.netWorkingMinutes, 480);
    assert.equal(genJson.data.currentRevision.breaks.length, 2);

    // 4) Duplicate code rejected (409), invalid TZ rejected (400), invalid effective dates rejected (400), overlapping break rejected (400)
    const dupRes = await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        shiftCode: 'GEN-DAY',
        shiftName: 'Duplicate',
        category: 'GENERAL',
        startTime: '08:00',
        endTime: '16:30',
        effectiveFrom: '2026-01-01',
      }),
    });
    assert.equal(dupRes.status, 409);

    const badTzRes = await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        shiftCode: 'BAD-TZ',
        shiftName: 'Bad TZ',
        category: 'MORNING',
        startTime: '06:00',
        endTime: '14:30',
        timezone: '+05:30',
        effectiveFrom: '2026-01-01',
      }),
    });
    assert.equal(badTzRes.status, 400);

    const badDatesRes = await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        shiftCode: 'BAD-DT',
        shiftName: 'Bad Effective',
        category: 'MORNING',
        startTime: '06:00',
        endTime: '14:30',
        effectiveFrom: '2026-05-10',
        effectiveTo: '2026-05-01',
      }),
    });
    assert.equal(badDatesRes.status, 400);

    const overlapRes = await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        shiftCode: 'BAD-BRK',
        shiftName: 'Overlap Breaks',
        category: 'EVENING',
        startTime: '14:30',
        endTime: '23:00',
        effectiveFrom: '2026-01-01',
        breaks: [
          { breakName: 'B1', startTime: '18:00', endTime: '18:30', isPaid: false, displayOrder: 1 },
          { breakName: 'B2', startTime: '18:15', endTime: '18:45', isPaid: false, displayOrder: 2 },
        ],
      }),
    });
    assert.equal(overlapRes.status, 400);

    // 5) Overnight shift creation with explicit Asia/Kolkata + cross-midnight break
    const createNight = await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        shiftCode: 'EVE-OVR',
        shiftName: 'Evening Overnight Shift',
        category: 'EVENING',
        startTime: '22:00',
        endTime: '06:00',
        timezone: 'Asia/Kolkata',
        effectiveFrom: '2026-01-01',
        breaks: [
          { breakName: 'Midnight Dinner', startTime: '23:45', endTime: '00:15', isPaid: false, displayOrder: 1 },
        ],
      }),
    });
    assert.equal(createNight.status, 201);
    const nightJson = (await createNight.json()) as {
      data: {
        id: string;
        currentRevision: { isOvernight: boolean; netWorkingMinutes: number };
      };
    };
    assert.equal(nightJson.data.currentRevision.isOvernight, true);
    assert.equal(nightJson.data.currentRevision.netWorkingMinutes, 450);

    // 6) Header-only update keeps revision 1 intact
    const headerPatch = await fetch(`${ctx.baseUrl}/api/v1/people/shifts/${genId}`, {
      method: 'PATCH',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ description: 'Updated shop-floor note only' }),
    });
    assert.equal(headerPatch.status, 200);
    const headerPatchJson = (await headerPatch.json()) as {
      data: { description: string; currentRevision: { revisionNumber: number } };
    };
    assert.equal(headerPatchJson.data.description, 'Updated shop-floor note only');
    assert.equal(headerPatchJson.data.currentRevision.revisionNumber, 1);

    // 7) Timing & break update creates Revision 2, supersedes Rev 1, and preserves historical Rev 1 + breaks
    const revPatch = await fetch(`${ctx.baseUrl}/api/v1/people/shifts/${genId}`, {
      method: 'PATCH',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        startTime: '08:30',
        endTime: '17:00',
        effectiveFrom: '2026-07-01',
        breaks: [
          { breakName: 'Lunch', startTime: '12:30', endTime: '13:00', isPaid: false, displayOrder: 1 },
        ],
        changeReason: 'Summer schedule adjustment',
        expectedRevisionNumber: 1,
      }),
    });
    assert.equal(revPatch.status, 200);
    const rev2Json = (await revPatch.json()) as {
      data: {
        currentRevision: {
          revisionNumber: number;
          effectiveFrom: string;
          unpaidBreakMinutes: number;
          netWorkingMinutes: number;
        };
      };
    };
    assert.equal(rev2Json.data.currentRevision.revisionNumber, 2);
    assert.equal(rev2Json.data.currentRevision.netWorkingMinutes, 480);

    const revsRes = await fetch(`${ctx.baseUrl}/api/v1/people/shifts/${genId}/revisions`, {
      headers: authHeaders(pmSession),
    });
    assert.equal(revsRes.status, 200);
    const revsJson = (await revsRes.json()) as {
      data: Array<{
        revisionNumber: number;
        status: string;
        effectiveTo: string | null;
        breaks: Array<{ breakName: string }>;
      }>;
    };
    assert.equal(revsJson.data.length, 2);
    assert.equal(revsJson.data[0]?.revisionNumber, 2);
    assert.equal(revsJson.data[0]?.status, 'ACTIVE');
    assert.equal(revsJson.data[1]?.revisionNumber, 1);
    assert.equal(revsJson.data[1]?.status, 'SUPERSEDED');
    assert.equal(revsJson.data[1]?.effectiveTo, '2026-06-30');
    assert.equal(revsJson.data[1]?.breaks.length, 2);

    // 8) Backdated, missing-effectiveFrom, and same-date timing revisions rejected (409 Conflict)
    const missingDatePatch = await fetch(`${ctx.baseUrl}/api/v1/people/shifts/${genId}`, {
      method: 'PATCH',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        endTime: '17:15',
        expectedRevisionNumber: 2,
      }),
    });
    assert.equal(missingDatePatch.status, 409);

    const sameDatePatch = await fetch(`${ctx.baseUrl}/api/v1/people/shifts/${genId}`, {
      method: 'PATCH',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        endTime: '17:15',
        effectiveFrom: '2026-07-01',
        expectedRevisionNumber: 2,
      }),
    });
    assert.equal(sameDatePatch.status, 409);

    const backdatedPatch = await fetch(`${ctx.baseUrl}/api/v1/people/shifts/${genId}`, {
      method: 'PATCH',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        endTime: '17:15',
        effectiveFrom: '2026-03-01',
        expectedRevisionNumber: 2,
      }),
    });
    assert.equal(backdatedPatch.status, 409);

    // 8b) Historical & future asOfDate resolution on GET /api/v1/people/shifts?asOfDate=...
    const histRes = await fetch(`${ctx.baseUrl}/api/v1/people/shifts?search=GEN-DAY&asOfDate=2026-03-15`, {
      headers: authHeaders(saSession),
    });
    assert.equal(histRes.status, 200);
    const histJson = (await histRes.json()) as {
      data: Array<{ currentRevision: { revisionNumber: number; startTime: string; effectiveTo: string | null } }>;
      meta: { total: number };
    };
    assert.equal(histJson.meta.total, 1);
    assert.equal(histJson.data[0]?.currentRevision.revisionNumber, 1);
    assert.equal(histJson.data[0]?.currentRevision.startTime, '09:00');
    assert.equal(histJson.data[0]?.currentRevision.effectiveTo, '2026-06-30');

    const futureRes = await fetch(`${ctx.baseUrl}/api/v1/people/shifts?search=GEN-DAY&asOfDate=2026-07-15`, {
      headers: authHeaders(saSession),
    });
    assert.equal(futureRes.status, 200);
    const futureJson = (await futureRes.json()) as {
      data: Array<{ currentRevision: { revisionNumber: number; startTime: string } }>;
      meta: { total: number };
    };
    assert.equal(futureJson.meta.total, 1);
    assert.equal(futureJson.data[0]?.currentRevision.revisionNumber, 2);
    assert.equal(futureJson.data[0]?.currentRevision.startTime, '08:30');

    const beforeStartRes = await fetch(`${ctx.baseUrl}/api/v1/people/shifts?search=GEN-DAY&asOfDate=2025-12-31`, {
      headers: authHeaders(saSession),
    });
    assert.equal(beforeStartRes.status, 200);
    assert.equal(((await beforeStartRes.json()) as { meta: { total: number } }).meta.total, 0);

    // 8c) Intentional gap shift + gap asOfDate verification + SUPER_ADMIN mutation verification
    const gapCreate = await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
      method: 'POST',
      headers: authHeaders(saSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        shiftCode: 'GAP-SHIFT',
        shiftName: 'Seasonal Shift',
        category: 'CUSTOM',
        startTime: '16:00',
        endTime: '00:00',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-05-31',
      }),
    });
    assert.equal(gapCreate.status, 201);
    const gapId = ((await gapCreate.json()) as { data: { id: string } }).data.id;

    const gapRev2 = await fetch(`${ctx.baseUrl}/api/v1/people/shifts/${gapId}`, {
      method: 'PATCH',
      headers: authHeaders(saSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        startTime: '16:30',
        endTime: '00:30',
        effectiveFrom: '2026-08-01',
        changeReason: 'Post-monsoon schedule',
      }),
    });
    assert.equal(gapRev2.status, 200);

    const gapRevs = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shifts/${gapId}/revisions`, {
        headers: authHeaders(saSession),
      })
    ).json()) as { data: Array<{ revisionNumber: number; effectiveTo: string | null }> };
    assert.equal(gapRevs.data[1]?.effectiveTo, '2026-05-31');

    const duringGap = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shifts?search=GAP-SHIFT&asOfDate=2026-06-15`, {
        headers: authHeaders(saSession),
      })
    ).json()) as { meta: { total: number } };
    assert.equal(duringGap.meta.total, 0);

    const afterGap = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shifts?search=GAP-SHIFT&asOfDate=2026-08-15`, {
        headers: authHeaders(saSession),
      })
    ).json()) as { data: Array<{ currentRevision: { revisionNumber: number } }>; meta: { total: number } };
    assert.equal(afterGap.meta.total, 1);
    assert.equal(afterGap.data[0]?.currentRevision.revisionNumber, 2);

    // 8d) Concurrent revision race with expectedRevisionNumber=2: 1 succeeds, 1 gets 409 Conflict
    const [raceA, raceB] = await Promise.all([
      fetch(`${ctx.baseUrl}/api/v1/people/shifts/${genId}`, {
        method: 'PATCH',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          endTime: '17:15',
          effectiveFrom: '2026-09-01',
          expectedRevisionNumber: 2,
          changeReason: 'Concurrent edit A',
        }),
      }),
      fetch(`${ctx.baseUrl}/api/v1/people/shifts/${genId}`, {
        method: 'PATCH',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          endTime: '17:30',
          effectiveFrom: '2026-09-01',
          expectedRevisionNumber: 2,
          changeReason: 'Concurrent edit B',
        }),
      }),
    ]);
    const raceStatuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    assert.deepEqual(raceStatuses, [200, 409]);

    const activeRevCount = await ctx.pool.query<{ c: number }>(
      `SELECT count(*)::int AS c FROM shift_definition_revisions WHERE shift_definition_id = $1 AND status = 'ACTIVE'`,
      [genId],
    );
    assert.equal(activeRevCount.rows[0]?.c, 1);

    // 9) List filters (isOvernight, category, search, asOfDate)
    const overnightFilter = await fetch(`${ctx.baseUrl}/api/v1/people/shifts?isOvernight=true`, {
      headers: authHeaders(pmSession),
    });
    assert.equal(overnightFilter.status, 200);
    const overnightList = (await overnightFilter.json()) as {
      data: Array<{ shiftCode: string }>;
      meta: { total: number };
    };
    assert.equal(overnightList.meta.total, 2);
    assert.deepEqual(
      overnightList.data.map((s) => s.shiftCode),
      ['EVE-OVR', 'GAP-SHIFT'],
    );

    // 10) Deactivate / Reject PATCH when deactivated / Reactivate
    const deactRes = await fetch(`${ctx.baseUrl}/api/v1/people/shifts/${genId}/deactivate`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ reason: 'Seasonal rotation pause' }),
    });
    assert.equal(deactRes.status, 200);

    const patchDeact = await fetch(`${ctx.baseUrl}/api/v1/people/shifts/${genId}`, {
      method: 'PATCH',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ shiftName: 'Blocked Update' }),
    });
    assert.equal(patchDeact.status, 409);

    const actRes = await fetch(`${ctx.baseUrl}/api/v1/people/shifts/${genId}/activate`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ reason: 'Resumed production' }),
    });
    assert.equal(actRes.status, 200);

    // 11) Audit ledger captured lifecycle actions
    const auditRes = await ctx.db
      .select({ action: schema.auditLogs.action })
      .from(schema.auditLogs)
      .where(sql`${schema.auditLogs.entityType} = 'shift_definition' AND ${schema.auditLogs.entityId} = ${genId}`);
    const actions = new Set(auditRes.map((r) => r.action));
    assert.ok(actions.has('SHIFT_DEFINITION_CREATED'));
    assert.ok(actions.has('SHIFT_DEFINITION_UPDATED'));
    assert.ok(actions.has('SHIFT_DEFINITION_REVISION_CREATED'));
    assert.ok(actions.has('SHIFT_DEFINITION_DEACTIVATED'));
    assert.ok(actions.has('SHIFT_DEFINITION_ACTIVATED'));

    // 12) Real PostgreSQL transaction rollback if audit logging fails
    const { createShiftService } = await import('../modules/people/shifts.service.js');
    const failingAuditService = createShiftService({
      auditService: {
        async record() {
          throw new Error('Simulated audit ledger failure');
        },
      },
    });
    await assert.rejects(
      () =>
        failingAuditService.createShift(
          {
            shiftCode: 'ROLLBACK-01',
            shiftName: 'Should Rollback',
            category: 'CUSTOM',
            startTime: '10:00',
            endTime: '18:00',
            timezone: 'Asia/Kolkata',
            effectiveFrom: '2026-01-01',
            breaks: [
              { breakName: 'Break', startTime: '13:00', endTime: '13:30', isPaid: false, displayOrder: 1 },
            ],
          },
          { userId: pmId },
        ),
      /Simulated audit ledger failure/,
    );
    const rolledBack = await ctx.pool.query<{ c: number }>(
      `SELECT count(*)::int AS c FROM shift_definitions WHERE shift_code = 'ROLLBACK-01'`,
    );
    assert.equal(rolledBack.rows[0]?.c, 0);

    // 13) Direct PostgreSQL trigger enforcement (0018 hardening: immutability, effective-date overlap, break integrity)
    const revRows = await ctx.pool.query<{ id: string; status: string }>(
      `SELECT id, status FROM shift_definition_revisions WHERE shift_definition_id = $1 ORDER BY revision_number ASC`,
      [genId],
    );
    const supersededRevId = revRows.rows[0]!.id;
    const activeRevId = revRows.rows[revRows.rows.length - 1]!.id;

    // Immutability: reject UPDATE/DELETE on ACTIVE & SUPERSEDED revisions and break intervals
    await assert.rejects(
      () =>
        ctx!.pool.query(
          `UPDATE shift_definition_revisions SET start_time = '07:00' WHERE id = $1`,
          [activeRevId],
        ),
      /ACTIVE shift definition revision/i,
    );
    await assert.rejects(
      () =>
        ctx!.pool.query(
          `UPDATE shift_definition_revisions SET effective_to = '2026-06-15' WHERE id = $1`,
          [supersededRevId],
        ),
      /SUPERSEDED shift definition revision/i,
    );
    await assert.rejects(
      () =>
        ctx!.pool.query(`DELETE FROM shift_definition_revisions WHERE id = $1`, [supersededRevId]),
      /immutable and cannot be deleted/i,
    );
    await assert.rejects(
      () =>
        ctx!.pool.query(
          `UPDATE shift_break_intervals SET break_name = 'Tampered' WHERE shift_revision_id = $1`,
          [activeRevId],
        ),
      /append-only/i,
    );
    await assert.rejects(
      () =>
        ctx!.pool.query(
          `DELETE FROM shift_break_intervals WHERE shift_revision_id = $1`,
          [supersededRevId],
        ),
      /append-only/i,
    );

    // Effective-date overlap: reject direct SQL INSERT overlapping existing revision dates
    await assert.rejects(
      () =>
        ctx!.pool.query(
          `INSERT INTO shift_definition_revisions (
             shift_definition_id, revision_number, status, start_time, end_time,
             is_overnight, timezone, production_date_anchor, gross_duration_minutes,
             paid_break_minutes, unpaid_break_minutes, net_working_minutes, effective_from
           ) VALUES ($1, 99, 'SUPERSEDED', '08:00', '16:00', false, 'Asia/Kolkata', 'SHIFT_START_DATE', 480, 0, 0, 480, '2026-07-15')`,
          [genId],
        ),
      /Overlapping inclusive effective-date range|strictly greater/i,
    );

    // Break integrity: overlapping breaks, exceeding gross duration, and mismatched break totals rejected at DB layer
    const { rows: [blankRev] } = await ctx.pool.query<{ id: string }>(
      `SELECT id FROM shift_definition_revisions WHERE shift_definition_id = $1 AND status = 'ACTIVE'`,
      [gapId],
    );
    const gapActiveRevId = blankRev!.id;

    // Exceeding parent gross duration (gapActiveRevId has gross = 480)
    await assert.rejects(
      () =>
        ctx!.pool.query(
          `INSERT INTO shift_break_intervals (
             shift_revision_id, break_name, start_time, end_time,
             start_offset_minutes, end_offset_minutes, duration_minutes, is_paid, display_order
           ) VALUES ($1, 'Too Late', '00:15', '00:45', 465, 495, 30, false, 1)`,
          [gapActiveRevId],
        ),
      /exceeds shift revision/i,
    );

    // Overlapping breaks within active revision (genId rev 3 has Lunch 12:30-13:00 -> offset 240..270)
    await assert.rejects(
      () =>
        ctx!.pool.query(
          `INSERT INTO shift_break_intervals (
             shift_revision_id, break_name, start_time, end_time,
             start_offset_minutes, end_offset_minutes, duration_minutes, is_paid, display_order
           ) VALUES ($1, 'Overlap SQL', '12:45', '13:15', 255, 285, 30, true, 9)`,
          [activeRevId],
        ),
      /Overlapping break interval/i,
    );

    // Mismatched declared break totals vs stored break intervals rejected by deferred trigger
    const { rows: [brkHdr] } = await ctx.pool.query<{ id: string }>(
      `INSERT INTO shift_definitions (shift_code, shift_name, category) VALUES ('SQL-BRK-CHK', 'SQL Break Check', 'CUSTOM') RETURNING id`,
    );
    await assert.rejects(
      () =>
        ctx!.pool.query(
          `INSERT INTO shift_definition_revisions (
             shift_definition_id, revision_number, status, start_time, end_time,
             is_overnight, timezone, production_date_anchor, gross_duration_minutes,
             paid_break_minutes, unpaid_break_minutes, net_working_minutes, effective_from
           ) VALUES ($1, 1, 'ACTIVE', '08:00', '16:00', false, 'Asia/Kolkata', 'SHIFT_START_DATE', 480, 15, 30, 450, '2030-01-01')`,
          [brkHdr!.id],
        ),
      /do not match stored break intervals/i,
    );
  });
});
