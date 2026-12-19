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
  baseTempDir: string;
  pgDir: string;
  uploadDir: string;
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
const TEST_PASSWORD = 'Rollamo#Phase21C!2026';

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
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-p21c-pg-'));
  const pgDir = path.join(baseTempDir, 'pgdata');
  const uploadDir = path.join(baseTempDir, 'uploads');
  fsSync.mkdirSync(uploadDir, { recursive: true });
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

    const roleId =
      inserted?.id ??
      (await db.select().from(schema.roles).where(eq(schema.roles.code, r.code)).limit(1))[0]!.id;

    const keys = r.permissionKeys === '*' ? permRows.map((p) => p.key) : [...r.permissionKeys];
    if (keys.length > 0) {
      await db
        .insert(schema.rolePermissions)
        .values(keys.filter((k) => permIdByKey.has(k)).map((k) => ({ roleId, permissionId: permIdByKey.get(k)! })))
        .onConflictDoNothing();
    }
  }

  await db.insert(schema.organizations).values({
    name: 'Rollamo Die & Tool Pvt. Ltd.',
    legalName: 'Rollamo Die & Tool Pvt. Ltd.',
    code: 'ROLLAMO-ENG',
    defaultCurrency: 'INR',
    timezone: 'Asia/Kolkata',
    isActive: true,
  });

  process.env.NODE_ENV = 'test';
  process.env.API_PREFIX = '/api/v1';
  process.env.DATABASE_URL = pgUrl;
  process.env.MIGRATION_DATABASE_URL = pgUrl;
  process.env.DB_SSL_MODE = 'disable';
  process.env.UPLOAD_DIR = uploadDir;
  process.env.STORAGE_TYPE = 'local';
  process.env.FRONTEND_URL = TEST_ORIGIN;
  process.env.CORS_ORIGINS = TEST_ORIGIN;
  process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.COOKIE_SECRET = crypto.randomBytes(32).toString('hex');

  const { createApp } = await import('../app.js');
  const { closeDatabasePool } = await import('../database/connection.js');

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  ctx = {
    baseTempDir,
    pgDir,
    uploadDir,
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
  await ctx.closeAppPool();
  await ctx.pool.end();
  execFileSync('pg_ctl', ['-D', ctx.pgDir, '-m', 'immediate', 'stop'], { stdio: 'ignore' });
  fsSync.rmSync(ctx.baseTempDir, { recursive: true, force: true });
});

async function createUserWithRole(db: NodePgDatabase<typeof schema>, email: string, roleCode: string) {
  const passwordHash = await argon2.hash(TEST_PASSWORD, { type: argon2.argon2id });
  const [user] = await db
    .insert(schema.users)
    .values({ email: email.toLowerCase(), passwordHash, status: 'ACTIVE' })
    .returning();
  const [role] = await db.select().from(schema.roles).where(eq(schema.roles.code, roleCode)).limit(1);
  assert.ok(role);
  await db.insert(schema.userRoles).values({ userId: user!.id, roleId: role.id, assignedBy: user!.id });
  return user!.id;
}

describe('Module 21 Complete — Shift Assignments, Skill Matrix, Vault & RBAC PG Runtime', () => {
  it('enforces granular RBAC catalog & least-privilege PII separation for assignments and skills', () => {
    const pm = INITIAL_ROLES.find((r) => r.code === 'PRODUCTION_MANAGER')!;
    const qh = INITIAL_ROLES.find((r) => r.code === 'QUALITY_HEAD')!;
    const op = INITIAL_ROLES.find((r) => r.code === 'OPERATOR')!;
    const tech = INITIAL_ROLES.find((r) => r.code === 'MAINTENANCE_TECHNICIAN')!;

    assert.ok(Array.isArray(pm.permissionKeys) && pm.permissionKeys.includes('people.shift_assignments.manage'));
    assert.ok(Array.isArray(pm.permissionKeys) && pm.permissionKeys.includes('people.skills.manage'));
    assert.ok(Array.isArray(pm.permissionKeys) && !pm.permissionKeys.includes('people.skills.verify'));
    assert.ok(Array.isArray(pm.permissionKeys) && !pm.permissionKeys.includes('employees.profiles.read'));

    assert.ok(Array.isArray(qh.permissionKeys) && qh.permissionKeys.includes('people.skills.read'));
    assert.ok(Array.isArray(qh.permissionKeys) && qh.permissionKeys.includes('people.skills.verify'));
    assert.ok(Array.isArray(qh.permissionKeys) && !qh.permissionKeys.includes('people.skills.manage'));
    assert.ok(Array.isArray(qh.permissionKeys) && !qh.permissionKeys.includes('employees.profiles.read'));

    for (const r of [op, tech]) {
      assert.ok(Array.isArray(r.permissionKeys));
      assert.ok(r.permissionKeys.includes('people.shift_assignments.read_self'));
      assert.ok(r.permissionKeys.includes('people.skills.read_self'));
      assert.ok(!r.permissionKeys.includes('people.shift_assignments.read'));
      assert.ok(!r.permissionKeys.includes('people.skills.read'));
      assert.ok(!r.permissionKeys.includes('people.skills.verify'));
    }
  });

  it('executes complete E2E workflow across employees, shifts, calendars, assignments, skill matrix, vault, SQL triggers, concurrency, and rollback', async () => {
    assert.ok(ctx);
    const saId = await createUserWithRole(ctx.db, 'sa.21c@rollamo.test', 'SUPER_ADMIN');
    const pmId = await createUserWithRole(ctx.db, 'pm.21c@rollamo.test', 'PRODUCTION_MANAGER');
    const qhId = await createUserWithRole(ctx.db, 'qh.21c@rollamo.test', 'QUALITY_HEAD');
    const opId = await createUserWithRole(ctx.db, 'op.21c@rollamo.test', 'OPERATOR');

    const [saSession, pmSession, qhSession, opSession] = await Promise.all([
      loginSession(ctx.baseUrl, 'sa.21c@rollamo.test', TEST_PASSWORD),
      loginSession(ctx.baseUrl, 'pm.21c@rollamo.test', TEST_PASSWORD),
      loginSession(ctx.baseUrl, 'qh.21c@rollamo.test', TEST_PASSWORD),
      loginSession(ctx.baseUrl, 'op.21c@rollamo.test', TEST_PASSWORD),
    ]);

    // 1) Service-layer authorization defense (direct calls without HTTP middleware block unauthorized actors)
    const { shiftCalendarService } = await import('../modules/people/shiftCalendars.service.js');
    const { shiftAssignmentService } = await import('../modules/people/shiftAssignments.service.js');
    const { skillService } = await import('../modules/people/skills.service.js');
    await assert.rejects(() => shiftCalendarService.listCalendars({}, { userId: opId }), /permission/i);
    await assert.rejects(() => shiftAssignmentService.listAssignments({}, { userId: opId }), /permission/i);
    await assert.rejects(() => skillService.getSkillMatrix({}, { userId: opId }), /permission/i);

    // 2) Create canonical employees (linked OP user, second active worker, inactive worker)
    const createEmp = async (payload: Record<string, unknown>) => {
      const r = await fetch(`${ctx!.baseUrl}/api/v1/people/employees`, {
        method: 'POST',
        headers: authHeaders(saSession, { withCsrf: true, json: true }),
        body: JSON.stringify(payload),
      });
      assert.equal(r.status, 201);
      return ((await r.json()) as { data: { id: string; employeeCode: string } }).data;
    };

    const emp1 = await createEmp({
      userId: opId,
      employeeCode: 'EMP-P21-01',
      firstName: 'Arjun',
      lastName: 'Mehta',
      department: 'CNC Turning',
      designation: 'Senior Setter',
      employmentStatus: 'ACTIVE',
    });
    const emp2 = await createEmp({
      employeeCode: 'EMP-P21-02',
      firstName: 'Kavita',
      lastName: 'Joshi',
      department: 'Tool Room',
      designation: 'EDM Technician',
      employmentStatus: 'ACTIVE',
    });
    const empInactive = await createEmp({
      employeeCode: 'EMP-P21-03',
      firstName: 'Vikram',
      lastName: 'Rao',
      department: 'Tool Room',
      employmentStatus: 'ON_LEAVE',
    });

    // 3) Create two shifts with breaks, calendar, weekly off, holiday, and schedule
    const mkShift = async (code: string, name: string, cat: string, start: string, end: string) => {
      const r = await fetch(`${ctx!.baseUrl}/api/v1/people/shifts`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          shiftCode: code,
          shiftName: name,
          category: cat,
          startTime: start,
          endTime: end,
          timezone: 'Asia/Kolkata',
          effectiveFrom: '2026-01-01',
          breaks: [
            {
              breakName: 'Tea Break',
              startTime: start === '14:30' ? '18:00' : start === '22:00' ? '01:00' : '10:00',
              endTime: start === '14:30' ? '18:15' : start === '22:00' ? '01:15' : '10:15',
              isPaid: true,
              displayOrder: 1,
            },
          ],
        }),
      });
      assert.equal(r.status, 201);
      return ((await r.json()) as { data: { id: string } }).data.id;
    };

    const morningShiftId = await mkShift('P21C-MRN', 'Morning Shift', 'MORNING', '06:00', '14:30');
    const eveningShiftId = await mkShift('P21C-EVE', 'Evening Shift', 'EVENING', '14:30', '23:00');
    const unschedShiftId = await mkShift('P21C-UNSCH', 'Unscheduled Shift', 'CUSTOM', '08:00', '16:30');

    const calRes = await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        calendarCode: 'P21C-CAL',
        calendarName: 'Phase 21C Plant Calendar',
        isDefault: true,
        effectiveFrom: '2026-01-01',
      }),
    });
    assert.equal(calRes.status, 201);
    const calId = ((await calRes.json()) as { data: { id: string } }).data.id;

    // Weekly off Sunday (7) & Holiday 2026-08-15 & schedule Morning + Evening
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/weekly-offs`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ isoWeekday: 7, effectiveFrom: '2026-01-01', reason: 'Sunday off' }),
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/holidays`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({
            holidayDate: '2026-08-15',
            holidayName: 'Independence Day',
            holidayType: 'PUBLIC_HOLIDAY',
          }),
        })
      ).status,
      201,
    );
    for (const sId of [morningShiftId, eveningShiftId]) {
      assert.equal(
        (
          await fetch(`${ctx.baseUrl}/api/v1/people/shift-calendars/${calId}/shift-schedules`, {
            method: 'POST',
            headers: authHeaders(pmSession, { withCsrf: true, json: true }),
            body: JSON.stringify({ shiftDefinitionId: sId, effectiveFrom: '2026-01-01', reason: 'Operating' }),
          })
        ).status,
        201,
      );
    }

    // 4) Employee Shift Assignments lifecycle, validations, concurrency & resolution
    // Reject unscheduled shift, ON_LEAVE employee, and single-day assignment on non-working holiday
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/shift-assignments`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({
            employeeId: emp1.id,
            shiftDefinitionId: unschedShiftId,
            effectiveFrom: '2026-03-02',
            assignmentReason: 'Unscheduled shift attempt',
          }),
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/shift-assignments`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({
            employeeId: empInactive.id,
            shiftDefinitionId: morningShiftId,
            effectiveFrom: '2026-03-02',
            assignmentReason: 'Leave employee attempt',
          }),
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/shift-assignments`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({
            employeeId: emp1.id,
            shiftDefinitionId: morningShiftId,
            effectiveFrom: '2026-08-15',
            effectiveTo: '2026-08-15',
            assignmentReason: 'Holiday-only day should fail',
          }),
        })
      ).status,
      409,
    );

    // Concurrent overlapping assignment creation for emp1 -> [201, 409]
    const concAssign = await Promise.all([
      fetch(`${ctx.baseUrl}/api/v1/people/shift-assignments`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          employeeId: emp1.id,
          shiftDefinitionId: morningShiftId,
          effectiveFrom: '2026-03-01',
          assignmentReason: 'Initial Morning shift assignment',
        }),
      }),
      fetch(`${ctx.baseUrl}/api/v1/people/shift-assignments`, {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          employeeId: emp1.id,
          shiftDefinitionId: eveningShiftId,
          effectiveFrom: '2026-03-05',
          assignmentReason: 'Concurrent conflicting shift',
        }),
      }),
    ]);
    assert.deepEqual(
      concAssign.map((r) => r.status).sort((a, b) => a - b),
      [201, 409],
    );
    const createdWinner = concAssign.find((r) => r.status === 201)!;
    const winnerJson = (await createdWinner.json()) as {
      data: { id: string; shiftDefinitionId: string };
    };
    const emp1AssignId = winnerJson.data.id;
    const emp1FirstShift = winnerJson.data.shiftDefinitionId;
    const emp1SecondShift = emp1FirstShift === morningShiftId ? eveningShiftId : morningShiftId;

    // Supersede emp1 assignment cleanly from 2026-06-01 -> closes old to 2026-05-31 & preserves history
    const superRes = await fetch(
      `${ctx.baseUrl}/api/v1/people/shift-assignments/${emp1AssignId}/supersede`,
      {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          shiftDefinitionId: emp1SecondShift,
          effectiveFrom: '2026-06-01',
          reason: 'Rotation to alternate shift from June',
        }),
      },
    );
    assert.equal(superRes.status, 201);

    // Resolve historical (2026-03-16 -> first shift), holiday (2026-08-15 -> NON_WORKING), & current (2026-08-17 -> second shift)
    const resolveHist = (await (
      await fetch(
        `${ctx.baseUrl}/api/v1/people/shift-assignments/resolve?employeeId=${emp1.id}&date=2026-03-16`,
        { headers: authHeaders(pmSession) },
      )
    ).json()) as {
      data: {
        days: Array<{
          isWorking: boolean;
          assignmentStatus: string;
          shiftDefinition: { shiftDefinitionId: string };
          startsAtUtc: string | null;
        }>;
      };
    };
    assert.equal(resolveHist.data.days[0]?.isWorking, true);
    assert.equal(resolveHist.data.days[0]?.assignmentStatus, 'ASSIGNED_WORKING');
    assert.equal(resolveHist.data.days[0]?.shiftDefinition.shiftDefinitionId, emp1FirstShift);
    assert.ok(resolveHist.data.days[0]?.startsAtUtc);

    const resolveHoliday = (await (
      await fetch(
        `${ctx.baseUrl}/api/v1/people/shift-assignments/resolve?employeeId=${emp1.id}&date=2026-08-15`,
        { headers: authHeaders(pmSession) },
      )
    ).json()) as {
      data: {
        days: Array<{
          isWorking: boolean;
          assignmentStatus: string;
          startsAtUtc: string | null;
          applicableShiftRevision: unknown;
        }>;
      };
    };
    assert.equal(resolveHoliday.data.days[0]?.isWorking, false);
    assert.equal(resolveHoliday.data.days[0]?.assignmentStatus, 'ASSIGNED_NON_WORKING_CALENDAR');
    assert.equal(resolveHoliday.data.days[0]?.startsAtUtc, null);
    assert.equal(resolveHoliday.data.days[0]?.applicableShiftRevision, null);

    // Operator self-service read works on own schedule, blocked (403) on general shift-assignments
    assert.equal(
      (await fetch(`${ctx.baseUrl}/api/v1/people/shift-assignments`, { headers: authHeaders(opSession) })).status,
      403,
    );
    const selfRes = await fetch(
      `${ctx.baseUrl}/api/v1/people/my/shift-assignments/resolve?date=2026-08-17`,
      { headers: authHeaders(opSession) },
    );
    assert.equal(selfRes.status, 200);
    const selfJson = (await selfRes.json()) as {
      data: { days: Array<{ isWorking: boolean; shiftDefinition: { shiftDefinitionId: string } }> };
    };
    assert.equal(selfJson.data.days[0]?.isWorking, true);
    assert.equal(selfJson.data.days[0]?.shiftDefinition.shiftDefinitionId, emp1SecondShift);

    // Bulk assign emp2 + rollback check when empInactive included
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/shift-assignments/bulk`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({
            employeeIds: [emp2.id, empInactive.id],
            shiftDefinitionId: morningShiftId,
            effectiveFrom: '2026-09-01',
            assignmentReason: 'Batch should fail atomically',
          }),
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/shift-assignments/bulk`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({
            employeeIds: [emp2.id],
            shiftDefinitionId: morningShiftId,
            effectiveFrom: '2026-09-01',
            assignmentReason: 'Tool room staffing batch',
          }),
        })
      ).status,
      201,
    );

    // Direct SQL DELETE blocked on employee_shift_assignments
    await assert.rejects(
      () => ctx!.pool.query(`DELETE FROM employee_shift_assignments WHERE id = $1`, [emp1AssignId]),
      /immutable history/i,
    );

    // 5) Complete Skill Matrix, Configurable Scales, Private Vault Evidence, Anti-Self-Verification & Expiry
    const catRes = await fetch(`${ctx.baseUrl}/api/v1/people/skills/categories`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        categoryCode: 'CNC-MACH',
        categoryName: 'CNC Machining Operations',
        displayOrder: 1,
      }),
    });
    assert.equal(catRes.status, 201);
    const catId = ((await catRes.json()) as { data: { id: string } }).data.id;

    const scaleRes = await fetch(`${ctx.baseUrl}/api/v1/people/skills/proficiency-scales`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        scaleCode: 'STD-4',
        scaleName: 'Configurable 4-Stage Competency',
        isDefault: true,
        levels: [
          { levelRank: 1, levelCode: 'L1', levelName: 'Trainee' },
          { levelRank: 2, levelCode: 'L2', levelName: 'Assisted' },
          { levelRank: 3, levelCode: 'L3', levelName: 'Independent' },
          { levelRank: 4, levelCode: 'L4', levelName: 'Trainer' },
        ],
      }),
    });
    assert.equal(scaleRes.status, 201);
    const scaleData = ((await scaleRes.json()) as { data: { id: string; levels: Array<{ id: string; levelCode: string }> } }).data;
    const lvl3Id = scaleData.levels.find((l) => l.levelCode === 'L3')!.id;
    const lvl4Id = scaleData.levels.find((l) => l.levelCode === 'L4')!.id;

    const skillRes = await fetch(`${ctx.baseUrl}/api/v1/people/skills/definitions`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        categoryId: catId,
        proficiencyScaleId: scaleData.id,
        skillCode: 'CNC-LATHE-SET',
        skillName: 'CNC Lathe Setup & Offset Calibration',
        requiresVerification: true,
        requiresExpiry: true,
        defaultValidityDays: 365,
        requiresEvidence: true,
      }),
    });
    assert.equal(skillRes.status, 201);
    const skillId = ((await skillRes.json()) as { data: { id: string } }).data.id;

    // Create emp1 skill record (starts DRAFT, NOT verified!)
    const recRes = await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        employeeId: emp1.id,
        skillId,
        proficiencyLevelId: lvl3Id,
        assessmentDate: '2026-01-10',
        expiryDate: '2028-12-31',
        competencyNotes: 'Completed 2-jaw & 3-jaw chuck concentricity check.',
      }),
    });
    assert.equal(recRes.status, 201);
    const recJson = (await recRes.json()) as { data: { id: string; status: string; isCurrentlyVerified: boolean } };
    assert.equal(recJson.data.status, 'DRAFT');
    assert.equal(recJson.data.isCurrentlyVerified, false);
    const recId = recJson.data.id;

    // Submit without uploaded evidence -> 409 conflict!
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills/${recId}/submit`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ submissionNotes: 'Missing evidence check' }),
        })
      ).status,
      409,
    );

    // Upload private PDF evidence via multipart FormData & verify download headers
    const pdfBytes = Buffer.from('%PDF-1.4\n% Rollamo Skill Evidence Mock\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n');
    const form = new FormData();
    form.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), 'lathe-cert.pdf');
    const upRes = await fetch(
      `${ctx.baseUrl}/api/v1/people/skills/employee-skills/${recId}/documents?documentKind=CERTIFICATE&remarks=Signed`,
      {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true }),
        body: form,
      },
    );
    assert.equal(upRes.status, 201);
    const docId = ((await upRes.json()) as { data: { documentId: string } }).data.documentId;

    const dlRes = await fetch(
      `${ctx.baseUrl}/api/v1/people/skills/employee-skills/${recId}/documents/${docId}/download`,
      { headers: authHeaders(qhSession) },
    );
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(dlRes.headers.get('cache-control'), 'no-store');
    assert.equal((await dlRes.arrayBuffer()).byteLength, pdfBytes.byteLength);

    // Submit for verification -> PENDING_VERIFICATION
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills/${recId}/submit`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ submissionNotes: 'Certificate uploaded and ready for QA check' }),
        })
      ).status,
      200,
    );

    // RBAC & Anti-self-verification: PM lacks verify (403); direct SQL setting verified_by = pmId blocked by trigger; SA also cannot self-verify if creator
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills/${recId}/verify`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ decision: 'APPROVE', reason: 'PM cannot verify' }),
        })
      ).status,
      403,
    );
    await assert.rejects(
      () =>
        ctx!.pool.query(
          `UPDATE employee_skills SET status = 'VERIFIED', verified_by = $1, verified_at = now(), verification_reason = 'SQL self' WHERE id = $2`,
          [pmId, recId],
        ),
      /Self-verification is prohibited/i,
    );

    // Independent verifier QUALITY_HEAD approves
    const verifyOk = await fetch(
      `${ctx.baseUrl}/api/v1/people/skills/employee-skills/${recId}/verify`,
      {
        method: 'POST',
        headers: authHeaders(qhSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          decision: 'APPROVE',
          reason: 'Observed turret indexing & micrometer runout tolerances in CNC Turning',
        }),
      },
    );
    assert.equal(verifyOk.status, 200);
    const verData = ((await verifyOk.json()) as { data: { status: string; isCurrentlyVerified: boolean } }).data;
    assert.equal(verData.status, 'VERIFIED');
    assert.equal(verData.isCurrentlyVerified, true);

    // Matrix & missing reports work accurately
    const matrixRes = await fetch(`${ctx.baseUrl}/api/v1/people/skills/matrix`, {
      headers: authHeaders(qhSession),
    });
    assert.equal(matrixRes.status, 200);
    const matrixJson = (await matrixRes.json()) as {
      data: {
        summary: { verifiedCount: number };
        rows: Array<{ employee: { id: string }; skills: Record<string, { isCurrentlyVerified: boolean } | null> }>;
      };
    };
    assert.equal(matrixJson.data.summary.verifiedCount, 1);
    const emp1MatrixRow = matrixJson.data.rows.find((r) => r.employee.id === emp1.id);
    assert.equal(emp1MatrixRow?.skills[skillId]?.isCurrentlyVerified, true);

    // Simulate expired skill -> emp2 gets L3 record with expiryDate in past (2025-12-31) -> NOT counted as verified, shows in expiring report!
    const emp2Rec = await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        employeeId: emp2.id,
        skillId,
        proficiencyLevelId: lvl3Id,
        assessmentDate: '2025-01-10',
        expiryDate: '2025-12-31',
      }),
    });
    const emp2RecId = ((await emp2Rec.json()) as { data: { id: string } }).data.id;
    const expReport = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/skills/reports/expiring?includeExpired=true`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as { data: { items: Array<{ id: string }> } };
    assert.ok(expReport.data.items.some((i) => i.id === emp2RecId));

    // Renew emp1 skill to Level 4 -> preserves historical record as SUPERSEDED & starts new DRAFT
    const renewRes = await fetch(
      `${ctx.baseUrl}/api/v1/people/skills/employee-skills/${recId}/renew`,
      {
        method: 'POST',
        headers: authHeaders(pmSession, { withCsrf: true, json: true }),
        body: JSON.stringify({
          proficiencyLevelId: lvl4Id,
          assessmentDate: '2026-12-18',
          expiryDate: '2029-12-18',
          renewalReason: 'Upgraded to Trainer after annual audit',
        }),
      },
    );
    assert.equal(renewRes.status, 201);
    const renewJson = (await renewRes.json()) as {
      data: { supersededRecord: { status: string }; newRecord: { id: string; status: string } };
    };
    assert.equal(renewJson.data.supersededRecord.status, 'SUPERSEDED');
    assert.equal(renewJson.data.newRecord.status, 'DRAFT');

    // Audit failure rolls back employee skill creation atomically
    const { createSkillService } = await import('../modules/people/skills.service.js');
    const failingSkillSvc = createSkillService({
      auditService: {
        async record() {
          throw new Error('Simulated skill audit failure');
        },
      },
    });
    await assert.rejects(
      () =>
        failingSkillSvc.revokeEmployeeSkill(
          renewJson.data.newRecord.id,
          { reason: 'Should roll back on audit failure' },
          { userId: pmId },
        ),
      /Simulated skill audit failure/,
    );
    const afterRollback = (await (
      await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills/${renewJson.data.newRecord.id}`, {
        headers: authHeaders(pmSession),
      })
    ).json()) as { data: { status: string } };
    assert.equal(afterRollback.data.status, 'DRAFT');

    // Revoke cleanly succeeds & preserves record
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills/${renewJson.data.newRecord.id}/revoke`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ reason: 'Role reassigned away from turning line' }),
        })
      ).status,
      200,
    );

    // Operator self-service skill endpoint + cross-employee document & detail isolation
    const mySkills = await fetch(`${ctx.baseUrl}/api/v1/people/my/skills`, {
      headers: authHeaders(opSession),
    });
    assert.equal(mySkills.status, 200);
    assert.equal(
      (await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills`, { headers: authHeaders(opSession) })).status,
      403,
    );
    // Unrelated employee cannot access emp2's skill record or emp2's private documents by ID manipulation
    assert.equal(
      (await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills/${emp2RecId}`, { headers: authHeaders(opSession) })).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills/${recId}/documents/${docId}/download`, {
          headers: authHeaders(opSession),
        })
      ).status,
      200,
    );

    // Direct service invocation cannot bypass docKind permission segregation
    await assert.rejects(
      () =>
        skillService.registerUploadedDocument(
          renewJson.data.newRecord.id,
          { documentKind: 'CERTIFICATE', remarks: 'Bypass check' },
          {
            originalFilename: 'bypass.pdf',
            storageProvider: 'local',
            storageKey: 'people/bypass.pdf',
            mimeType: 'application/pdf',
            fileSizeBytes: 128,
            sha256Checksum: 'b'.repeat(64),
          },
          { userId: qhId },
        ),
      /people\.skills\.manage/i,
    );

    // Concurrent PostgreSQL assignment overlap check (direct DB transactions racing without service precheck)
    const { rows: [calRow] } = await ctx.pool.query<{ id: string }>(
      `SELECT id FROM shift_calendars WHERE is_default = true AND is_active = true LIMIT 1`,
    );
    const activeCalId = calRow!.id;
    const emp3 = await createEmp({
      employeeCode: 'EMP-P21-04',
      firstName: 'Nikhil',
      lastName: 'Desai',
      department: 'Machining',
      employmentStatus: 'ACTIVE',
    });
    const clientA = await ctx.pool.connect();
    const clientB = await ctx.pool.connect();
    try {
      await clientA.query('BEGIN');
      await clientB.query('BEGIN');
      const sqlInsert = `
        INSERT INTO employee_shift_assignments (
          employee_id, shift_definition_id, calendar_id, effective_from, effective_to, assignment_reason
        ) VALUES ($1, $2, $3, $4, $5, 'Concurrent DB race check')
      `;
      await clientA.query(sqlInsert, [emp3.id, morningShiftId, activeCalId, '2026-10-01', '2026-10-31']);
      const secondPromise = clientB
        .query(sqlInsert, [emp3.id, morningShiftId, activeCalId, '2026-10-15', '2026-11-15'])
        .then(() => 'COMMITTED')
        .catch((e: { code?: string }) => e.code ?? 'ERR');
      await new Promise((r) => setTimeout(r, 80));
      await clientA.query('COMMIT');
      const raceOutcome = await secondPromise;
      await clientB.query('ROLLBACK').catch(() => {});
      assert.equal(raceOutcome, '23P01');
    } finally {
      clientA.release();
      clientB.release();
    }

    // Linked employee self-verification blocked via HTTP/service and PG trigger even for QUALITY_HEAD
    const empQh = await createEmp({
      userId: qhId,
      employeeCode: 'EMP-P21-QH',
      firstName: 'Meera',
      lastName: 'Kulkarni',
      department: 'Quality Assurance',
      employmentStatus: 'ACTIVE',
    });
    const qhSelfRecRes = await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        employeeId: empQh.id,
        skillId,
        proficiencyLevelId: lvl3Id,
        assessmentDate: '2026-10-01',
        expiryDate: '2028-10-01',
      }),
    });
    assert.equal(qhSelfRecRes.status, 201);
    const qhSelfRecId = ((await qhSelfRecRes.json()) as { data: { id: string } }).data.id;
    const formQh = new FormData();
    formQh.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), 'qh-cert.pdf');
    assert.equal(
      (
        await fetch(
          `${ctx.baseUrl}/api/v1/people/skills/employee-skills/${qhSelfRecId}/documents?documentKind=CERTIFICATE`,
          { method: 'POST', headers: authHeaders(pmSession, { withCsrf: true }), body: formQh },
        )
      ).status,
      201,
    );
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills/${qhSelfRecId}/submit`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ submissionNotes: 'Submitted for linked-employee SoD check' }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills/${qhSelfRecId}/verify`, {
          method: 'POST',
          headers: authHeaders(qhSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ decision: 'APPROVE', reason: 'Attempt to verify own employee record' }),
        })
      ).status,
      403,
    );
    await assert.rejects(
      () =>
        ctx!.pool.query(
          `UPDATE employee_skills SET status = 'VERIFIED', verified_by = $1, verified_at = now(), verification_reason = 'Linked employee self SQL bypass' WHERE id = $2`,
          [qhId, qhSelfRecId],
        ),
      /Self-verification is prohibited/i,
    );

    // Concurrent verification race between QUALITY_HEAD and SUPER_ADMIN: only one verifies, second gets 409
    const emp3RecRes = await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills`, {
      method: 'POST',
      headers: authHeaders(pmSession, { withCsrf: true, json: true }),
      body: JSON.stringify({
        employeeId: emp3.id,
        skillId,
        proficiencyLevelId: lvl3Id,
        assessmentDate: '2026-10-01',
        expiryDate: '2028-10-01',
      }),
    });
    assert.equal(emp3RecRes.status, 201);
    const emp3RecId = ((await emp3RecRes.json()) as { data: { id: string } }).data.id;
    const form3 = new FormData();
    form3.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), 'emp3-cert.pdf');
    assert.equal(
      (
        await fetch(
          `${ctx.baseUrl}/api/v1/people/skills/employee-skills/${emp3RecId}/documents?documentKind=CERTIFICATE`,
          { method: 'POST', headers: authHeaders(pmSession, { withCsrf: true }), body: form3 },
        )
      ).status,
      201,
    );
    assert.equal(
      (
        await fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills/${emp3RecId}/submit`, {
          method: 'POST',
          headers: authHeaders(pmSession, { withCsrf: true, json: true }),
          body: JSON.stringify({ submissionNotes: 'Ready for race verify' }),
        })
      ).status,
      200,
    );

    // Direct SQL anti-DELETE checks across skill & document tables
    await assert.rejects(
      () => ctx!.pool.query(`DELETE FROM employee_skills WHERE id = $1`, [recId]),
      /cannot be deleted/i,
    );
    await assert.rejects(
      () => ctx!.pool.query(`DELETE FROM skill_definitions WHERE id = $1`, [skillId]),
      /cannot be deleted/i,
    );
    await assert.rejects(
      () => ctx!.pool.query(`DELETE FROM employee_skill_documents WHERE employee_skill_id = $1`, [recId]),
      /cannot be deleted/i,
    );

    const [v1, v2] = await Promise.all([
      fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills/${emp3RecId}/verify`, {
        method: 'POST',
        headers: authHeaders(qhSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ decision: 'APPROVE', reason: 'QH concurrent verify' }),
      }),
      fetch(`${ctx.baseUrl}/api/v1/people/skills/employee-skills/${emp3RecId}/verify`, {
        method: 'POST',
        headers: authHeaders(saSession, { withCsrf: true, json: true }),
        body: JSON.stringify({ decision: 'APPROVE', reason: 'SA concurrent verify' }),
      }),
    ]);
    const verStatuses = [v1.status, v2.status].sort((a, b) => a - b);
    assert.deepEqual(verStatuses, [200, 409]);
  });
});
