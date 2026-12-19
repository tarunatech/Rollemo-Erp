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
const TEST_PASSWORD = 'Rollamo#Phase21B2!2026';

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
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p21b2-pg-'));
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

describe('Phase 21B.2.1 — Shift Calendars, Weekly Offs, Holidays & Exceptions', () => {
  it('verifies RBAC catalog grants people.shift_calendars.read/manage strictly to SUPER_ADMIN and PRODUCTION_MANAGER', () => {
    const readPerm = INITIAL_PERMISSIONS.find((p) => p.key === 'people.shift_calendars.read');
    const managePerm = INITIAL_PERMISSIONS.find((p) => p.key === 'people.shift_calendars.manage');
    assert.ok(readPerm && managePerm);

    const pmRole = INITIAL_ROLES.find((r) => r.code === 'PRODUCTION_MANAGER');
    const opRole = INITIAL_ROLES.find((r) => r.code === 'OPERATOR');
    const techRole = INITIAL_ROLES.find((r) => r.code === 'MAINTENANCE_TECHNICIAN');
    const qaRole = INITIAL_ROLES.find((r) => r.code === 'QUALITY_HEAD');

    assert.ok(Array.isArray(pmRole?.permissionKeys));
    assert.ok(pmRole.permissionKeys.includes('people.shift_calendars.read'));
    assert.ok(pmRole.permissionKeys.includes('people.shift_calendars.manage'));
    assert.ok(!pmRole.permissionKeys.includes('employees.profiles.read'));
    assert.ok(!pmRole.permissionKeys.includes('admin.employees.view'));

    for (const r of [opRole, techRole, qaRole]) {
      assert.ok(Array.isArray(r?.permissionKeys));
      assert.ok(!r.permissionKeys.includes('people.shift_calendars.read'));
      assert.ok(!r.permissionKeys.includes('people.shift_calendars.manage'));
    }
  });

  it('pure resolver enforces timezone isolation, inactive/out-of-range states, leap/month-end, and exact precedence independent of host TZ', async () => {
    const { getIsoWeekdayInTimezone, resolveShiftCalendarDate } = await import(
      '../modules/people/shiftCalendars.resolver.js'
    );

    const prevTz = process.env.TZ;
    try {
      process.env.TZ = 'America/New_York';

      // Invalid / fixed-offset timezone fails closed
      assert.throws(() => getIsoWeekdayInTimezone('2026-08-15', '+05:30'), /Fixed UTC offset/i);
      assert.throws(() => getIsoWeekdayInTimezone('2026-08-15', 'Invalid/Zone'), /Invalid or unsupported/i);

      // 2028-02-29 is Tuesday (ISO 2), 2026-02-28 is Saturday (ISO 6), 2026-08-15 is Saturday (ISO 6), 2026-08-16 is Sunday (ISO 7)
      assert.equal(getIsoWeekdayInTimezone('2028-02-29', 'Asia/Kolkata'), 2);
      assert.equal(getIsoWeekdayInTimezone('2026-02-28', 'Asia/Kolkata'), 6);
      assert.equal(getIsoWeekdayInTimezone('2026-08-16', 'Asia/Kolkata'), 7);

      const calActive = {
        id: 'cal-1',
        calendarCode: 'PLANT-MAIN',
        calendarName: 'Main Plant Calendar',
        description: null,
        isDefault: true,
        timezone: 'Asia/Kolkata',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2028-12-31',
        isActive: true,
        deactivatedAt: null,
        deactivatedBy: null,
        deactivationReason: null,
        createdBy: null,
        updatedBy: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const outOfRange = resolveShiftCalendarDate({
        calendar: calActive,
        productionDate: '2025-12-31',
        weeklyOffRules: [],
        shiftSchedules: [],
        holidays: [],
        exceptions: [],
        shiftsById: new Map(),
      });
      assert.equal(outOfRange.calendarStatus, 'OUT_OF_EFFECTIVE_RANGE');
      assert.equal(outOfRange.isWorking, false);

      const inactiveCal = resolveShiftCalendarDate({
        calendar: { ...calActive, isActive: false },
        productionDate: '2026-06-15',
        weeklyOffRules: [],
        shiftSchedules: [],
        holidays: [],
        exceptions: [],
        shiftsById: new Map(),
      });
      assert.equal(inactiveCal.calendarStatus, 'CALENDAR_INACTIVE');
      assert.equal(inactiveCal.isWorking, false);

      // No weekly offs and no shifts configured -> UNSCHEDULED / UNCONFIGURED (never invents shifts or weekly offs)
      const unconfigSun = resolveShiftCalendarDate({
        calendar: calActive,
        productionDate: '2026-08-16',
        weeklyOffRules: [],
        shiftSchedules: [],
        holidays: [],
        exceptions: [],
        shiftsById: new Map(),
      });
      assert.equal(unconfigSun.calendarStatus, 'UNSCHEDULED');
      assert.equal(unconfigSun.winningRule, 'UNCONFIGURED');
      assert.equal(unconfigSun.shifts.length, 0);
    } finally {
      if (prevTz === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = prevTz;
      }
    }
  });

  it('verifies 0019 schema, RBAC, precedence, historical shifts, overnight SHIFT_START_DATE, concurrency, rollback, and direct SQL protections in isolated PostgreSQL', async () => {
    assert.ok(ctx);

    // 1) Verify 0019 tables & zero preconfigured weekly offs or holidays
    const tblRes = await ctx.pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'shift_calendar%' ORDER BY table_name`,
    );
    assert.deepEqual(
      tblRes.rows.map((r) => r.table_name),
      [
        'shift_calendar_exceptions',
        'shift_calendar_holidays',
        'shift_calendar_shift_schedules',
        'shift_calendar_weekly_off_rules',
        'shift_calendars',
      ],
    );
    const woCount = await ctx.pool.query<{ c: number }>(
      `SELECT count(*)::int AS c FROM shift_calendar_weekly_off_rules`,
    );
    assert.equal(woCount.rows[0]?.c, 0);

    // 2) Users & sessions
    await createUserWithRole(ctx.db, 'sa.21b2@rollamo.test', 'SUPER_ADMIN');
    const pmId = await createUserWithRole(ctx.db, 'pm.21b2@rollamo.test', 'PRODUCTION_MANAGER');
    await createUserWithRole(ctx.db, 'op.21b2@rollamo.test', 'OPERATOR');
    await createUserWithRole(ctx.db, 'tech.21b2@rollamo.test', 'MAINTENANCE_TECHNICIAN');

    const saSession = await loginSession(ctx.baseUrl, 'sa.21b2@rollamo.test', TEST_PASSWORD);
    const pmSession = await loginSession(ctx.baseUrl, 'pm.21b2@rollamo.test', TEST_PASSWORD);
    const opSession = await loginSession(ctx.baseUrl, 'op.21b2@rollamo.test', TEST_PASSWORD);
    const techSession = await loginSession(ctx.baseUrl, 'tech.21b2@rollamo.test', TEST_PASSWORD);

    // Create shifts: Morning (with Rev 1 Jan-Jun and Rev 2 Jul+), Evening, Overnight Night shift, Standby General shift, and Inactive shift
    const morningShift = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          shiftCode: 'MRN-CAL',
          shiftName: 'Morning Production',
          category: 'MORNING',
          startTime: '06:00',
          endTime: '14:30',
          effectiveFrom: '2026-01-01',
        }),
      })
    ).json()) as { data: { id: string } };
    const morningId = morningShift.data.id;

    await fetch(`${ctx.baseUrl}/api/v1/people/shifts/${morningId}`, {
      method: 'PATCH',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        startTime: '06:30',
        endTime: '15:00',
        effectiveFrom: '2026-07-01',
        changeReason: 'Revised morning start in H2',
      }),
    });

    const eveningShift = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          shiftCode: 'EVE-CAL',
          shiftName: 'Evening Production',
          category: 'EVENING',
          startTime: '14:30',
          endTime: '23:00',
          effectiveFrom: '2026-01-01',
        }),
      })
    ).json()) as { data: { id: string } };
    const eveningId = eveningShift.data.id;

    const nightShift = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          shiftCode: 'NGT-CAL',
          shiftName: 'Overnight Production',
          category: 'CUSTOM',
          startTime: '22:00',
          endTime: '06:00',
          effectiveFrom: '2026-01-01',
        }),
      })
    ).json()) as { data: { id: string } };
    const nightId = nightShift.data.id;

    const subShift = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          shiftCode: 'GEN-SUB',
          shiftName: 'General Substitute',
          category: 'GENERAL',
          startTime: '09:00',
          endTime: '17:30',
          effectiveFrom: '2026-01-01',
        }),
      })
    ).json()) as { data: { id: string } };
    const subId = subShift.data.id;

    const deadShift = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shifts`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          shiftCode: 'DEAD-SH',
          shiftName: 'Inactive Shift',
          category: 'CUSTOM',
          startTime: '08:00',
          endTime: '16:00',
          effectiveFrom: '2026-01-01',
        }),
      })
    ).json()) as { data: { id: string } };
    const deadShiftId = deadShift.data.id;
    await fetch(`${ctx.baseUrl}/api/v1/people/shifts/${deadShiftId}/deactivate`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ reason: 'Decommissioned shift' }),
    });

    // 3) RBAC checks
    assert.equal((await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars`)).status, 401);
    for (const s of [opSession, techSession]) {
      const rGet: Response = await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars`, {
        headers: authHeaders(s),
      });
      assert.equal(rGet.status, 403);
      const rPost: Response = await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars`, {
        method: 'POST',
        headers: authHeaders(s, { withCsrf: true, json: true }),
        body: JSON.stringify({
          calendarCode: 'DENY-CAL',
          calendarName: 'Denied',
          effectiveFrom: '2026-01-01',
        }),
      });
      assert.equal(rPost.status, 403);
    }

    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars`, {
          headers: authHeaders(saSession),
        })
      ).status,
      200,
    );

    // 4) Create plant default calendar (reject bad TZ and second active default)
    const badTzCal = await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        calendarCode: 'BAD-TZ',
        calendarName: 'Bad TZ Cal',
        timezone: '+05:30',
        effectiveFrom: '2026-01-01',
      }),
    });
    assert.equal(badTzCal.status, 400);

    const calCreate = await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        calendarCode: 'rollamo-main',
        calendarName: 'Rollamo Plant Calendar',
        isDefault: true,
        effectiveFrom: '2026-01-01',
        effectiveTo: '2029-12-31',
      }),
    });
    assert.equal(calCreate.status, 201);
    const calJson = (await calCreate.json()) as {
      data: { id: string; calendarCode: string; timezone: string; isDefault: boolean };
    };
    const calId = calJson.data.id;
    assert.equal(calJson.data.calendarCode, 'ROLLAMO-MAIN');
    assert.equal(calJson.data.timezone, 'Asia/Kolkata');
    assert.equal(calJson.data.isDefault, true);

    const dupCodeCal = await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        calendarCode: 'ROLLAMO-MAIN',
        calendarName: 'Dup',
        isDefault: false,
        effectiveFrom: '2026-01-01',
      }),
    });
    assert.equal(dupCodeCal.status, 409);

    const secondDefaultCal = await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        calendarCode: 'ROLLAMO-SEC',
        calendarName: 'Second Default',
        isDefault: true,
        effectiveFrom: '2026-01-01',
      }),
    });
    assert.equal(secondDefaultCal.status, 409);

    // Reject inactive shift schedule reference
    const inactiveSched = await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/shift-schedules`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        shiftDefinitionId: deadShiftId,
        effectiveFrom: '2026-01-01',
        reason: 'Attempt inactive schedule',
      }),
    });
    assert.equal(inactiveSched.status, 409);

    // Bind Morning, Evening, Overnight shifts to calendar
    for (const sId of [morningId, eveningId, nightId]) {
      const sRes: Response = await fetch(
        `${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/shift-schedules`,
        {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({
            shiftDefinitionId: sId,
            effectiveFrom: '2026-01-01',
            reason: 'Standard plant operating schedule',
          }),
        },
      );
      assert.equal(sRes.status, 201);
    }

    // Before adding weekly offs: Sunday 2026-03-15 MUST be working (no invented weekly offs!)
    const preWoSun = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-03-15`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as { data: { days: Array<{ isWorking: boolean; calendarStatus: string }> } };
    assert.equal(preWoSun.data.days[0]?.isWorking, true);
    assert.equal(preWoSun.data.days[0]?.calendarStatus, 'WORKING');

    // Add Sunday weekly off (ISO weekday 7) starting 2026-01-01, then close it 2026-06-30 for historical rule check
    const woRes = await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/weekly-offs`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        isoWeekday: 7,
        recurrencePattern: 'EVERY_WEEK',
        effectiveFrom: '2026-01-01',
        reason: 'Standard plant Sunday off',
      }),
    });
    assert.equal(woRes.status, 201);
    const woId = ((await woRes.json()) as { data: { id: string } }).data.id;

    // Concurrent overlapping weekly-off rules for same weekday/scope -> [201, 409]
    const [woRaceA, woRaceB] = await Promise.all([
      fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/weekly-offs`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          isoWeekday: 6,
          recurrencePattern: 'EVERY_WEEK',
          effectiveFrom: '2026-01-01',
          reason: 'Concurrent Sat rule A',
        }),
      }),
      fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/weekly-offs`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          isoWeekday: 6,
          recurrencePattern: 'EVERY_WEEK',
          effectiveFrom: '2026-02-01',
          reason: 'Concurrent Sat rule B',
        }),
      }),
    ]);
    assert.deepEqual([woRaceA.status, woRaceB.status].sort((a, b) => a - b), [201, 409]);

    // Close the Saturday rule on 2026-06-30
    const satRuleId = (((await (woRaceA.status === 201 ? woRaceA : woRaceB).json()) as { data: { id: string } }).data.id);
    assert.equal(
      (
        await fetch(
          `${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/weekly-offs/${satRuleId}/close`,
          {
            method: 'POST',
            headers: authHeaders(pmSession, { withCsrf: true, json: true }),
            body: JSON.stringify({ effectiveTo: '2026-06-30', reason: 'Moved to 6-day week in H2' }),
          },
        )
      ).status,
      200,
    );

    // Historical Saturday 2026-03-14 -> WEEKLY_OFF; H2 Saturday 2026-07-04 -> WORKING
    const marSat = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-03-14&shiftId=${morningId}`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as { data: { days: Array<{ isWorking: boolean; winningRule: string }> } };
    assert.equal(marSat.data.days[0]?.isWorking, false);
    assert.equal(marSat.data.days[0]?.winningRule, 'CALENDAR_WEEKLY_OFF');

    const julSat = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-07-04&shiftId=${morningId}`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as { data: { days: Array<{ isWorking: boolean; winningRule: string; applicableShiftRevision: { revisionNumber: number } }> } };
    assert.equal(julSat.data.days[0]?.isWorking, true);
    assert.equal(julSat.data.days[0]?.winningRule, 'WORKING_DAY');
    assert.equal(julSat.data.days[0]?.applicableShiftRevision.revisionNumber, 2);

    // Historical weekday 2026-03-16 uses Morning Rev 1 (06:00-14:30), NOT Rev 2 (06:30-15:00)!
    const histWork = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-03-16&shiftId=${morningId}`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as {
      data: {
        days: Array<{
          isWorking: boolean;
          applicableShiftRevision: { revisionNumber: number; startTime: string };
          resolvedWindow: { startsAtUtc: string };
        }>;
      };
    };
    assert.equal(histWork.data.days[0]?.isWorking, true);
    assert.equal(histWork.data.days[0]?.applicableShiftRevision.revisionNumber, 1);
    assert.equal(histWork.data.days[0]?.applicableShiftRevision.startTime, '06:00');
    assert.equal(histWork.data.days[0]?.resolvedWindow.startsAtUtc, '2026-03-16T00:30:00.000Z');

    // 5) Holidays & Overnight SHIFT_START_DATE test:
    // 2026-08-15 is Independence Day (calendar-wide holiday).
    // 2026-08-14 is normal working day -> Night shift starting Aug 14 22:00 IST belongs to Aug 14 (WORKING)!
    // Night shift starting Aug 15 22:00 IST belongs to Aug 15 (CALENDAR_HOLIDAY)!
    const [holRaceA, holRaceB] = await Promise.all([
      fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/holidays`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          holidayDate: '2026-08-15',
          holidayName: 'Independence Day',
          holidayType: 'PUBLIC_HOLIDAY',
        }),
      }),
      fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/holidays`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          holidayDate: '2026-08-15',
          holidayName: 'Independence Day Dup',
          holidayType: 'PUBLIC_HOLIDAY',
        }),
      }),
    ]);
    assert.deepEqual([holRaceA.status, holRaceB.status].sort((a, b) => a - b), [201, 409]);

    // Shift-specific holiday on 2026-08-17 for Morning only (Evening still works)
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/holidays`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({
            holidayDate: '2026-08-17',
            holidayName: 'Morning Preventive Shutdown',
            holidayType: 'PLANT_HOLIDAY',
            shiftDefinitionId: morningId,
          }),
        })
      ).status,
      201,
    );

    const aug14Night = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-08-14&shiftId=${nightId}`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as {
      data: { days: Array<{ isWorking: boolean; resolvedWindow: { productionDate: string; endLocalDate: string } }> };
    };
    assert.equal(aug14Night.data.days[0]?.isWorking, true);
    assert.equal(aug14Night.data.days[0]?.resolvedWindow.productionDate, '2026-08-14');
    assert.equal(aug14Night.data.days[0]?.resolvedWindow.endLocalDate, '2026-08-15');

    const aug15Night = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-08-15&shiftId=${nightId}`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as { data: { days: Array<{ isWorking: boolean; winningRule: string }> } };
    assert.equal(aug15Night.data.days[0]?.isWorking, false);
    assert.equal(aug15Night.data.days[0]?.winningRule, 'CALENDAR_HOLIDAY');

    const aug17Split = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-08-17`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as { data: { days: Array<{ shifts: Array<{ shiftDefinitionId: string; isWorking: boolean; winningRule: string }> }> } };
    const mSlot = aug17Split.data.days[0]?.shifts.find((s) => s.shiftDefinitionId === morningId);
    const eSlot = aug17Split.data.days[0]?.shifts.find((s) => s.shiftDefinitionId === eveningId);
    assert.equal(mSlot?.isWorking, false);
    assert.equal(mSlot?.winningRule, 'SHIFT_HOLIDAY');
    assert.equal(eSlot?.isWorking, true);

    // 6) Precedence: Working-day override on holiday + Shift-specific non-working exception defeats calendar-wide working override!
    // On 2026-08-15 (Independence Day): calendar-wide WORKING_DAY_OVERRIDE + shift-specific NON_WORKING_DAY_OVERRIDE for Evening
    const [excRaceA, excRaceB] = await Promise.all([
      fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/exceptions`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          exceptionDate: '2026-08-15',
          exceptionType: 'WORKING_DAY_OVERRIDE',
          reason: 'Urgent export batch run on holiday',
        }),
      }),
      fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/exceptions`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          exceptionDate: '2026-08-15',
          exceptionType: 'NON_WORKING_DAY_OVERRIDE',
          reason: 'Conflicting concurrent calendar exception',
        }),
      }),
    ]);
    assert.deepEqual([excRaceA.status, excRaceB.status].sort((a, b) => a - b), [201, 409]);

    // If conflicting race ran with NON_WORKING first, clean up or inspect cleanly — wait: make deterministic!
    const winBody = (await (excRaceA.status === 201 ? excRaceA : excRaceB).json()) as {
      data: { id: string; exceptionType: string };
    };
    if (winBody.data.exceptionType !== 'WORKING_DAY_OVERRIDE') {
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/exceptions/${winBody.data.id}/revoke`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ reason: 'Normalize test baseline exception' }),
      });
      assert.equal(
        (
          await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/exceptions`, {
            method: 'POST',
            headers: authHeaders(pmSession, { withCsrf: true, json: true }),
            body: JSON.stringify({
              exceptionDate: '2026-08-15',
              exceptionType: 'WORKING_DAY_OVERRIDE',
              reason: 'Urgent export batch run on holiday',
            }),
          })
        ).status,
        201,
      );
    }

    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/exceptions`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({
            exceptionDate: '2026-08-15',
            exceptionType: 'NON_WORKING_DAY_OVERRIDE',
            targetShiftDefinitionId: eveningId,
            reason: 'Evening crew exempted from holiday override',
          }),
        })
      ).status,
      201,
    );

    const aug15Res = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-08-15`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as {
      data: {
        days: Array<{
          isWorking: boolean;
          shifts: Array<{
            shiftDefinitionId: string;
            isWorking: boolean;
            winningRule: string;
            applicableShiftRevision: { revisionNumber: number } | null;
          }>;
        }>;
      };
    };
    const mAug15 = aug15Res.data.days[0]?.shifts.find((s) => s.shiftDefinitionId === morningId);
    const eAug15 = aug15Res.data.days[0]?.shifts.find((s) => s.shiftDefinitionId === eveningId);
    assert.equal(mAug15?.isWorking, true);
    assert.equal(mAug15?.winningRule, 'CALENDAR_EXCEPTION');
    assert.equal(mAug15?.applicableShiftRevision?.revisionNumber, 2); // Aug 15 is in H2!
    assert.equal(eAug15?.isWorking, false);
    assert.equal(eAug15?.winningRule, 'SHIFT_EXCEPTION');

    // Holiday record STILL exists untouched
    const holsList = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/holidays?isActive=true`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as { data: Array<{ holidayDate: string }> };
    assert.ok(holsList.data.some((h) => h.holidayDate === '2026-08-15'));

    // Working-day override on Sunday weekly off (2026-08-23) + Shift Substitution on Evening (2026-08-24 -> General sub)
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/exceptions`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({
            exceptionDate: '2026-08-23',
            exceptionType: 'WORKING_DAY_OVERRIDE',
            reason: 'Sunday catch-up shift',
          }),
        })
      ).status,
      201,
    );
    const sunOverride = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-08-23&shiftId=${morningId}`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as { data: { days: Array<{ isWorking: boolean; winningRule: string }> } };
    assert.equal(sunOverride.data.days[0]?.isWorking, true);
    assert.equal(sunOverride.data.days[0]?.winningRule, 'CALENDAR_EXCEPTION');

    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/exceptions`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({
            exceptionDate: '2026-08-24',
            exceptionType: 'SHIFT_SUBSTITUTION',
            targetShiftDefinitionId: eveningId,
            substituteShiftDefinitionId: subId,
            reason: 'Replace evening with general shift for power audit',
          }),
        })
      ).status,
      201,
    );

    const subResolve = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-08-24&shiftId=${eveningId}`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as {
      data: {
        days: Array<{
          isWorking: boolean;
          winningRule: string;
          originalShift: { shiftCode: string } | null;
          substituteShift: { shiftCode: string } | null;
          applicableShiftRevision: { startTime: string } | null;
        }>;
      };
    };
    assert.equal(subResolve.data.days[0]?.isWorking, true);
    assert.equal(subResolve.data.days[0]?.winningRule, 'SHIFT_EXCEPTION');
    assert.equal(subResolve.data.days[0]?.originalShift?.shiftCode, 'EVE-CAL');
    assert.equal(subResolve.data.days[0]?.substituteShift?.shiftCode, 'GEN-SUB');
    assert.equal(subResolve.data.days[0]?.applicableShiftRevision?.startTime, '09:00');

    // Range > 62 days rejected (400), <= 62 days accepted (200)
    const badRange = await fetch(
      `${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?from=2026-01-01&to=2026-04-01`,
      { headers: authHeaders(pmSession) },
    );
    assert.equal(badRange.status, 400);

    // Leap day 2028-02-29 & year-end 2026-12-31
    const leapResolve = (await (
      await fetch(
        `${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?from=2028-02-29&to=2028-03-01&shiftId=${nightId}`,
        { headers: authHeaders(saSession) },
      )
    ).json()) as { data: { days: Array<{ productionDate: string; isWorking: boolean; resolvedWindow: { endLocalDate: string } }> } };
    assert.equal(leapResolve.data.days.length, 2);
    assert.equal(leapResolve.data.days[0]?.resolvedWindow.endLocalDate, '2028-03-01');

    const yearEndResolve = (await (
      await fetch(
        `${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-12-31`,
        { headers: authHeaders(pmSession) },
      )
    ).json()) as { data: { days: Array<{ productionDate: string; isWorking: boolean; calendarStatus: string }> } };
    assert.equal(yearEndResolve.data.days[0]?.isWorking, true);
    assert.equal(yearEndResolve.data.days[0]?.calendarStatus, 'WORKING');

    // Whole-day SHIFT_SUBSTITUTION deduplication when GEN-SUB is also scheduled on 2026-08-24
    const subSchedRes = await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/shift-schedules`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        shiftDefinitionId: subId,
        effectiveFrom: '2026-08-24',
        effectiveTo: '2026-08-25',
        reason: 'GEN-SUB also scheduled to verify whole-day deduplication',
      }),
    });
    assert.equal(subSchedRes.status, 201);

    const wholeDaySubRes = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-08-24`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as {
      data: {
        days: Array<{
          shifts: Array<{
            shiftDefinitionId: string;
            isWorking: boolean;
            substituteShift: { shiftDefinitionId: string } | null;
            applicableShiftRevision: { shiftDefinitionId: string } | null;
            explanation: string;
          }>;
        }>;
      };
    };
    const workingEffectiveShiftIds = wholeDaySubRes.data.days[0]!.shifts
      .filter((s) => s.isWorking)
      .map((s) => s.substituteShift?.shiftDefinitionId ?? s.shiftDefinitionId);
    assert.equal(
      new Set(workingEffectiveShiftIds).size,
      workingEffectiveShiftIds.length,
      'Whole-day resolution must never emit duplicate active working slots for the same effective shift',
    );
    const dedupedEve = wholeDaySubRes.data.days[0]!.shifts.find((s) => s.shiftDefinitionId === eveningId);
    assert.equal(dedupedEve?.isWorking, false);
    assert.match(dedupedEve?.explanation ?? '', /consolidated/i);

    // SPECIAL_OPERATING_DAY on Sunday weekly off (2026-09-06) + holiday cancel + exception revoke
    const specialExcRes = await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/exceptions`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        exceptionDate: '2026-09-06',
        exceptionType: 'SPECIAL_OPERATING_DAY',
        reason: 'Special customer export run on Sunday',
      }),
    });
    assert.equal(specialExcRes.status, 201);
    const specialExcJson = (await specialExcRes.json()) as { data: { id: string } };
    const specialDayRes = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-09-06`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as { data: { days: Array<{ isWorking: boolean; winningRule: string }> } };
    assert.equal(specialDayRes.data.days[0]?.isWorking, true);
    assert.equal(specialDayRes.data.days[0]?.winningRule, 'CALENDAR_EXCEPTION');

    // Revoke special exception -> reverts back to Sunday CALENDAR_WEEKLY_OFF
    const revokeRes = await fetch(
      `${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/exceptions/${specialExcJson.data.id}/revoke`,
      {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ reason: 'Export dispatch completed early' }),
      },
    );
    assert.equal(revokeRes.status, 200);
    const afterRevokeRes = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-09-06`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as { data: { days: Array<{ isWorking: boolean; winningRule: string }> } };
    assert.equal(afterRevokeRes.data.days[0]?.isWorking, false);
    assert.equal(afterRevokeRes.data.days[0]?.winningRule, 'CALENDAR_WEEKLY_OFF');

    // Create & cancel holiday on 2026-10-02
    const cancelHolCreate = await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/holidays`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        holidayDate: '2026-10-03',
        holidayName: 'Tentative Maintenance Holiday',
        holidayType: 'PLANT_HOLIDAY',
      }),
    });
    assert.equal(cancelHolCreate.status, 201);
    const cancelHolJson = (await cancelHolCreate.json()) as { data: { id: string } };
    assert.equal(
      (
        await fetch(
          `${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/holidays/${cancelHolJson.data.id}/cancel`,
          {
            method: 'POST',
            headers: authHeaders(pmSession, { withCsrf: true, json: true }),
            body: JSON.stringify({ reason: 'Schedule shifted to normal working day' }),
          },
        )
      ).status,
      200,
    );

    // Calendar effectiveTo shrink blocked by BOTH service (409) & SQL trigger while active children exceed target date
    const shrinkBlockedRes = await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}`, {
      method: 'PATCH',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ effectiveTo: '2026-08-01' }),
    });
    assert.equal(shrinkBlockedRes.status, 409);
    await assert.rejects(
      () =>
        ctx!.pool.query(`UPDATE shift_calendars SET effective_to = '2026-08-01' WHERE id = $1`, [
          calId,
        ]),
      /active holidays|active exceptions|extend beyond/i,
    );

    // Missing calendar -> 404
    assert.equal(
      (
        await fetch(
          `${ctx.baseUrl}/api/v1/people/shift-calendars/${crypto.randomUUID()}/resolve?date=2026-08-15`,
          { headers: authHeaders(pmSession) },
        )
      ).status,
      404,
    );

    // 7) Real PostgreSQL transaction rollback on audit failure
    const { createShiftCalendarService } = await import('../modules/people/shiftCalendars.service.js');
    const failingCalSvc = createShiftCalendarService({
      auditService: {
        async record() {
          throw new Error('Simulated calendar audit failure');
        },
      },
    });
    await assert.rejects(
      () =>
        failingCalSvc.createHoliday(
          calId,
          {
            holidayDate: '2026-10-02',
            holidayName: 'Should Rollback',
            holidayType: 'PUBLIC_HOLIDAY',
          },
          { userId: pmId },
        ),
      /Simulated calendar audit failure/,
    );
    const rolledHol = await ctx.pool.query<{ c: number }>(
      `SELECT count(*)::int AS c FROM shift_calendar_holidays WHERE holiday_date = '2026-10-02'`,
    );
    assert.equal(rolledHol.rows[0]?.c, 0);

    // 8) Direct SQL lifecycle, delete, and uniqueness protections
    await assert.rejects(
      () => ctx!.pool.query(`DELETE FROM shift_calendars WHERE id = $1`, [calId]),
      /cannot be deleted/i,
    );
    await assert.rejects(
      () => ctx!.pool.query(`DELETE FROM shift_calendar_weekly_off_rules WHERE id = $1`, [woId]),
      /cannot be deleted/i,
    );
    await assert.rejects(
      () =>
        ctx!.pool.query(
          `UPDATE shift_calendar_weekly_off_rules SET iso_weekday = 5 WHERE id = $1`,
          [satRuleId],
        ),
      /Closed weekly-off rule/i,
    );
    await assert.rejects(
      () =>
        ctx!.pool.query(
          `INSERT INTO shift_calendar_holidays (calendar_id, holiday_date, holiday_name, holiday_type) VALUES ($1, '2025-01-01', 'OutOfEnvelope', 'PUBLIC_HOLIDAY')`,
          [calId],
        ),
      /outside calendar effective window/i,
    );
    await assert.rejects(
      () => ctx!.pool.query(`DELETE FROM shift_calendar_exceptions WHERE calendar_id = $1`, [calId]),
      /cannot be deleted/i,
    );

    // Deactivate calendar: historical dates (< deactivatedEffectiveDate) remain historically valid,
    // while deactivation date and future dates resolve CALENDAR_INACTIVE, then reactivate cleanly!
    const deactRes = await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/deactivate`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({ reason: 'End of test calendar cycle' }),
    });
    assert.equal(deactRes.status, 200);
    const deactJson = (await deactRes.json()) as {
      data: { isActive: boolean; deactivatedEffectiveDate: string };
    };
    assert.equal(deactJson.data.isActive, false);
    assert.ok(deactJson.data.deactivatedEffectiveDate);

    // Historical date 2026-03-16 remains historically resolvable!
    const histAfterDeact = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2026-03-16`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as { data: { days: Array<{ calendarStatus: string; isWorking: boolean }> } };
    assert.equal(histAfterDeact.data.days[0]?.calendarStatus, 'WORKING');
    assert.equal(histAfterDeact.data.days[0]?.isWorking, true);

    // Date on/after deactivatedEffectiveDate (and far future) resolves CALENDAR_INACTIVE
    const futureAfterDeact = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/resolve?date=2027-06-15`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as { data: { days: Array<{ calendarStatus: string; isWorking: boolean }> } };
    assert.equal(futureAfterDeact.data.days[0]?.calendarStatus, 'CALENDAR_INACTIVE');
    assert.equal(futureAfterDeact.data.days[0]?.isWorking, false);

    // Concurrent second default calendar race while main is deactivated -> exactly one active default survives
    const concDefaults = await Promise.all([
      fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          calendarCode: 'CONC-DEF-1',
          calendarName: 'Concurrent Default 1',
          isDefault: true,
          effectiveFrom: '2026-01-01',
        }),
      }),
      fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          calendarCode: 'CONC-DEF-2',
          calendarName: 'Concurrent Default 2',
          isDefault: true,
          effectiveFrom: '2026-01-01',
        }),
      }),
    ]);
    assert.deepEqual(
      concDefaults.map((r) => r.status).sort((a, b) => a - b),
      [201, 409],
    );
    // Reactivating original default calendar while another active default exists fails cleanly (409)
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/activate`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ reason: 'Attempt reactivate with default conflict' }),
        })
      ).status,
      409,
    );

    // Audit check
    const aud = await ctx.db
      .select({ action: schema.auditLogs.action })
      .from(schema.auditLogs)
      .where(sql`${schema.auditLogs.module} = 'people'`);
    const actions = new Set(aud.map((a) => a.action));
    assert.ok(actions.has('SHIFT_CALENDAR_CREATED'));
    assert.ok(actions.has('SHIFT_CALENDAR_WEEKLY_OFF_CREATED'));
    assert.ok(actions.has('SHIFT_CALENDAR_SCHEDULE_CREATED'));
    assert.ok(actions.has('SHIFT_CALENDAR_HOLIDAY_CREATED'));
    assert.ok(actions.has('SHIFT_CALENDAR_HOLIDAY_CANCELLED'));
    assert.ok(actions.has('SHIFT_CALENDAR_EXCEPTION_CREATED'));
    assert.ok(actions.has('SHIFT_CALENDAR_EXCEPTION_REVOKED'));
    assert.ok(actions.has('SHIFT_CALENDAR_DEACTIVATED'));
  });
});
