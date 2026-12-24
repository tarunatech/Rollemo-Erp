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
const TEST_PASSWORD = 'Rollamo#Module18!2026';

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
  return { status: res.status, json, headers: res.headers };
}

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-m18-pg-'));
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

  assert.ok(files.some((f) => f.startsWith('0022_phase18_quality_management.sql')), 'Migration 0022 missing');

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

  const { createApp } = await import('../app.js');
  const { closeDatabasePool } = await import('../database/index.js');
  const app = createApp();
  const httpPort = await findFreeLoopbackPort();
  const server = app.listen(httpPort, '127.0.0.1');

  ctx = {
    baseTempDir,
    pgDir,
    pool,
    db,
    server,
    closeAppPool: closeDatabasePool,
    baseUrl: `http://127.0.0.1:${httpPort}`,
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
    // ignore stop failure
  }
  await fs.rm(ctx.baseTempDir, { recursive: true, force: true }).catch(() => {});
});

describe('Module 18 Quality Management & Phase-by-Phase Production Gates Runtime', () => {
  it('enforces complete phase-gate locking, partial acceptance, rework/reinspection, calibration blocking, NCR/CAPA closure, COC PDF, no-self-approval, org isolation, and RBAC', async () => {
    const { db, baseUrl } = ctx!;
    const {
      qualityProductionBridgeService,
      qualityInspectionService,
    } = await import('../modules/quality/index.js');

    // 1. Seed Org A + Org B
    const [orgA] = await db
      .insert(schema.organizations)
      .values({
        name: 'Rollamo Engineering Plant A',
        legalName: 'Rollamo Engineering Pvt Ltd',
        code: 'ROL-A',
        timezone: 'Asia/Kolkata',
        isActive: true,
      })
      .returning();

    const [orgB] = await db
      .insert(schema.organizations)
      .values({
        name: 'Rollamo Second Org B',
        legalName: 'Rollamo Org B Ltd',
        code: 'ROL-B',
        timezone: 'Asia/Kolkata',
        isActive: true,
      })
      .returning();

    // 2. Seed Users: Inspector (QUALITY_HEAD), Approver (SUPER_ADMIN), ProdManager (PRODUCTION_MANAGER), Operator (OPERATOR)
    const pwHash = await argon2.hash(TEST_PASSWORD);
    const [inspectorUser] = await db
      .insert(schema.users)
      .values({ email: 'qc.inspector@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' })
      .returning();
    const [approverUser] = await db
      .insert(schema.users)
      .values({ email: 'qc.approver@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' })
      .returning();
    const [prodMgrUser] = await db
      .insert(schema.users)
      .values({ email: 'prod.mgr@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' })
      .returning();
    const [operatorUser] = await db
      .insert(schema.users)
      .values({ email: 'shop.op@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' })
      .returning();

    const allRoles = await db.select().from(schema.roles);
    const roleIdByCode = new Map(allRoles.map((r) => [r.code, r.id]));

    await db.insert(schema.userRoles).values([
      { userId: inspectorUser.id, roleId: roleIdByCode.get('QUALITY_HEAD')! },
      { userId: approverUser.id, roleId: roleIdByCode.get('SUPER_ADMIN')! },
      { userId: prodMgrUser.id, roleId: roleIdByCode.get('PRODUCTION_MANAGER')! },
      { userId: operatorUser.id, roleId: roleIdByCode.get('OPERATOR')! },
    ]);

    // 3. Seed Module 21 Employee Profile + Active Shift for Inspector/Operator
    const [opEmp] = await db
      .insert(schema.employeeProfiles)
      .values({
        userId: inspectorUser.id,
        employeeCode: 'EMP-QC-01',
        firstName: 'Asha',
        lastName: 'Verma',
        employmentStatus: 'ACTIVE',
        isActive: true,
      })
      .returning();

    const [shiftDef] = await db
      .insert(schema.shiftDefinitions)
      .values({
        shiftCode: 'MORNING',
        shiftName: 'Morning Shift',
        category: 'MORNING',
        isActive: true,
      })
      .returning();

    const [shiftRev] = await db
      .insert(schema.shiftDefinitionRevisions)
      .values({
        shiftDefinitionId: shiftDef.id,
        revisionNumber: 1,
        startTime: '08:00',
        endTime: '16:30',
        isOvernight: false,
        timezone: 'Asia/Kolkata',
        productionDateAnchor: 'SHIFT_START_DATE',
        grossDurationMinutes: 510,
        paidBreakMinutes: 0,
        unpaidBreakMinutes: 0,
        netWorkingMinutes: 510,
        effectiveFrom: '2026-01-01',
        status: 'ACTIVE',
      })
      .returning();

    await db
      .update(schema.shiftDefinitions)
      .set({ currentRevisionId: shiftRev.id })
      .where(eq(schema.shiftDefinitions.id, shiftDef.id));

    const [shiftCal] = await db
      .insert(schema.shiftCalendars)
      .values({
        calendarCode: 'PLANT-MAIN',
        calendarName: 'Main Plant Calendar',
        isDefault: true,
        timezone: 'Asia/Kolkata',
        effectiveFrom: '2026-01-01',
        isActive: true,
      })
      .returning();

    await db.insert(schema.shiftCalendarShiftSchedules).values({
      calendarId: shiftCal.id,
      shiftDefinitionId: shiftDef.id,
      effectiveFrom: '2026-01-01',
      reason: 'Main Plant Morning Shift Schedule',
      isActive: true,
    });

    await db.insert(schema.employeeShiftAssignments).values({
      employeeId: opEmp.id,
      shiftDefinitionId: shiftDef.id,
      calendarId: shiftCal.id,
      effectiveFrom: '2026-01-01',
      status: 'ACTIVE',
      assignmentReason: 'QC Inspector Morning Shift Roster',
    });

    // 4. Lookup seeded Machine Category + Active Machine + Machine on Maintenance Blocking Hold
    const [cat] = await db
      .select()
      .from(schema.machineCategories)
      .where(eq(schema.machineCategories.code, 'CNC_TURNING'))
      .limit(1);
    assert.ok(cat, 'CNC_TURNING machine category must exist from migration 0015');

    const [okMachine] = await db
      .insert(schema.machines)
      .values({
        machineCode: 'CNC-T-01',
        machineName: 'Mazak Lathe 01',
        categoryId: cat.id,
        status: 'IDLE',
        isActive: true,
      })
      .returning();

    const [heldMachine] = await db
      .insert(schema.machines)
      .values({
        machineCode: 'CNC-T-02',
        machineName: 'Mazak Held Machine',
        categoryId: cat.id,
        status: 'BREAKDOWN',
        isActive: true,
      })
      .returning();

    await db.insert(schema.machineMaintenanceOrders).values({
      ticketNumber: 'MNT-2026-999999',
      machineId: heldMachine.id,
      maintenanceType: 'CORRECTIVE',
      severity: 'HIGH',
      status: 'REPORTED',
      title: 'Spindle bearing seizure',
      reportedByUserId: approverUser.id,
      blockingHoldActive: true,
    });

    // 5. Seed Vendor Category & Vendor for vendor scorecard tests
    const [vCat] = await db
      .insert(schema.vendorCategories)
      .values({ code: 'FOUNDRY', name: 'Casting Foundry', isActive: true })
      .returning();

    const [vendor] = await db
      .insert(schema.vendors)
      .values({
        vendorCode: 'VND-00001',
        legalName: 'Apex Foundry Pvt Ltd',
        displayName: 'Apex Foundry',
        categoryId: vCat.id,
        status: 'ACTIVE',
      })
      .returning();

    // Login HTTP sessions
    const inspectorSession = await loginSession(baseUrl, 'qc.inspector@rollamo.test', TEST_PASSWORD);
    const approverSession = await loginSession(baseUrl, 'qc.approver@rollamo.test', TEST_PASSWORD);
    const prodMgrSession = await loginSession(baseUrl, 'prod.mgr@rollamo.test', TEST_PASSWORD);
    const operatorSession = await loginSession(baseUrl, 'shop.op@rollamo.test', TEST_PASSWORD);

    // Unauthenticated & RBAC failure checks
    const unauthRes = await fetch(`${baseUrl}/api/v1/quality/dashboard`);
    assert.equal(unauthRes.status, 401);

    const opGateRes = await apiJson(baseUrl, operatorSession, 'POST', '/api/v1/quality/plans', {
      planCode: 'BLOCK-OP',
      title: 'Should Fail',
      checkpointType: 'IN_PROCESS_PHASE',
      characteristics: [{ sequenceNumber: 1, characteristicName: 'ID', dataType: 'PASS_FAIL', requiredSampleCount: 1 }],
    });
    assert.equal(opGateRes.status, 403, 'Operator cannot create inspection plans');

    // 6. Create Versioned Inspection Plan & Quality Gate
    const planRes = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/plans', {
      planCode: 'BORE-25MM',
      title: 'Precision Bore 25mm Check',
      checkpointType: 'IN_PROCESS_PHASE',
      characteristics: [
        {
          sequenceNumber: 1,
          characteristicName: 'Inner Bore Diameter',
          dataType: 'NUMERIC',
          criticality: 'CRITICAL',
          nominalValue: 25.0,
          lowerLimit: 24.98,
          upperLimit: 25.02,
          uom: 'mm',
          requiredSampleCount: 2,
        },
      ],
    });
    assert.equal(planRes.status, 201);
    const planV1 = planRes.json.data;

    const gateRes = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/gates', {
      gateCode: 'GATE-PHASE10',
      gateName: 'Turning Phase 10 Gate',
      checkpointType: 'IN_PROCESS_PHASE',
      inspectionPlanId: planV1.id,
      blocksNextPhase: true,
      requiresCalibrationCheck: true,
      requiresCocOnPass: true,
    });
    assert.equal(gateRes.status, 201);
    const gateV1 = gateRes.json.data;

    // 7. Register Calibrated Equipment (valid & expired)
    const validEqRes = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/equipment', {
      equipmentCode: 'CMM-ZEISS-01',
      equipmentName: 'Bridge CMM Zeiss',
      category: 'BRIDGE_CMM',
      lastCalibrationDate: '2026-01-01',
      nextDueDate: '2028-12-31',
    });
    assert.equal(validEqRes.status, 201);
    const validEq = validEqRes.json.data;

    const expiredEqRes = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/equipment', {
      equipmentCode: 'MIC-OLD-01',
      equipmentName: 'Overdue Micrometer',
      category: 'MICROMETER',
      lastCalibrationDate: '2024-01-01',
      nextDueDate: '2025-01-01',
    });
    assert.equal(expiredEqRes.status, 201);
    const expiredEq = expiredEqRes.json.data;
    assert.equal(expiredEq.status, 'OVERDUE');

    // 8. Create Work Order with Phase 10 (held check) & Phase 20 (Final CMM + COC)
    // Verify Phase assigned to heldMachine is blocked
    const heldWoAttempt = await apiJson(baseUrl, prodMgrSession, 'POST', '/api/v1/quality/work-orders', {
      partNumberSnapshot: 'PART-HELD',
      partDescriptionSnapshot: 'Held Machine Test',
      plannedQty: 10,
      phases: [
        {
          phaseNumber: 10,
          phaseCode: 'P10',
          phaseName: 'Turning',
          machineId: heldMachine.id,
          isFinalPhase: true,
          stages: [{ stageOrder: 1, stageCode: 'S1', stageName: 'Op 1', isFinalStage: true }],
        },
      ],
    });
    assert.equal(heldWoAttempt.status, 409, 'Machine under active maintenance hold must be blocked');

    const woRes = await apiJson(baseUrl, prodMgrSession, 'POST', '/api/v1/quality/work-orders', {
      partNumberSnapshot: 'ROL-SHAFT-100',
      partDescriptionSnapshot: 'Precision Rotor Shaft',
      lotNumber: 'LOT-2026-A1',
      plannedQty: 20,
      phases: [
        {
          phaseNumber: 10,
          phaseCode: 'P10-TURN',
          phaseName: 'CNC Turning',
          machineId: okMachine.id,
          qualityGateId: gateV1.id,
          checkpointType: 'IN_PROCESS_PHASE',
          isFinalPhase: false,
          stages: [
            { stageOrder: 1, stageCode: 'STG-1', stageName: 'Rough Turn', isFinalStage: false },
            { stageOrder: 2, stageCode: 'STG-2', stageName: 'Finish Turn', isFinalStage: true },
          ],
        },
        {
          phaseNumber: 20,
          phaseCode: 'P20-CMM',
          phaseName: 'Grinding & Final CMM',
          machineId: okMachine.id,
          qualityGateId: gateV1.id,
          checkpointType: 'FINAL_CMM',
          isFinalPhase: true,
          stages: [{ stageOrder: 1, stageCode: 'STG-1', stageName: 'Final Grind', isFinalStage: true }],
        },
      ],
    });
    assert.equal(woRes.status, 201);
    const wo = woRes.json.data.workOrder;
    const phase10 = woRes.json.data.phases[0];
    const phase20 = woRes.json.data.phases[1];

    // Update Inspection Plan to Revision 2 AFTER work order creation -> Verify snapshot isolation
    const planV2Res = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/plans', {
      planCode: 'BORE-25MM',
      title: 'Precision Bore 25mm Loose Rev2',
      checkpointType: 'IN_PROCESS_PHASE',
      characteristics: [
        {
          sequenceNumber: 1,
          characteristicName: 'Inner Bore Diameter',
          dataType: 'NUMERIC',
          criticality: 'CRITICAL',
          nominalValue: 25.0,
          lowerLimit: 24.5,
          upperLimit: 25.5,
          uom: 'mm',
          requiredSampleCount: 2,
        },
      ],
    });
    assert.equal(planV2Res.status, 201);
    assert.equal(planV2Res.json.data.revisionNumber, 2);

    // Phase 20 CANNOT start while Phase 10 has not finished & passed QC
    const earlyPhase20 = await apiJson(
      baseUrl,
      operatorSession,
      'POST',
      `/api/v1/quality/work-orders/${wo.id}/phases/${phase20.id}/stages/${phase20.stages[0].id}/start`,
      {},
    );
    assert.equal(earlyPhase20.status, 409, 'Phase 20 must be blocked before Phase 10 QC approval');

    // Also verify raw SQL insert into Phase 20 stage_logs is blocked by PostgreSQL trigger
    await assert.rejects(
      db.insert(schema.qcProductionStageLogs).values({
        organizationId: orgA.id,
        workOrderId: wo.id,
        phaseId: phase20.id,
        stageOrder: 99,
        stageCode: 'BYPASS',
        stageName: 'Bypass Attempt',
        isFinalStage: false,
        status: 'IN_PROGRESS',
      }),
      (err: unknown) => {
        const msg = String((err as { cause?: { message?: string }; message?: string })?.cause?.message ?? (err as { message?: string })?.message ?? '');
        return /blocked by Quality Control gate/.test(msg);
      },
    );

    // Execute Phase 10 Stage 1 & Stage 2 (final stage -> locks Phase 10 & creates Handover + Inspection)
    assert.equal(
      (
        await apiJson(
          baseUrl,
          operatorSession,
          'POST',
          `/api/v1/quality/work-orders/${wo.id}/phases/${phase10.id}/stages/${phase10.stages[0].id}/start`,
          {},
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await apiJson(
          baseUrl,
          operatorSession,
          'POST',
          `/api/v1/quality/work-orders/${wo.id}/phases/${phase10.id}/stages/${phase10.stages[0].id}/complete`,
          { outputGoodQty: 20, operatorScrapQty: 0 },
        )
      ).status,
      200,
    );

    assert.equal(
      (
        await apiJson(
          baseUrl,
          operatorSession,
          'POST',
          `/api/v1/quality/work-orders/${wo.id}/phases/${phase10.id}/stages/${phase10.stages[1].id}/start`,
          {},
        )
      ).status,
      200,
    );
    const compP10 = await apiJson(
      baseUrl,
      operatorSession,
      'POST',
      `/api/v1/quality/work-orders/${wo.id}/phases/${phase10.id}/stages/${phase10.stages[1].id}/complete`,
      { outputGoodQty: 20, operatorScrapQty: 0 },
    );
    assert.equal(compP10.status, 200);
    assert.ok(compP10.json.data.handover);
    assert.ok(compP10.json.data.inspection);
    const inspP10 = compP10.json.data.inspection;

    // Concurrent check: Phase 20 still locked & blocked while inspP10 is PENDING
    const concurrentEarlyPhase20 = await Promise.all([
      apiJson(
        baseUrl,
        operatorSession,
        'POST',
        `/api/v1/quality/work-orders/${wo.id}/phases/${phase20.id}/stages/${phase20.stages[0].id}/start`,
        {},
      ),
      apiJson(
        baseUrl,
        prodMgrSession,
        'POST',
        `/api/v1/quality/work-orders/${wo.id}/phases/${phase20.id}/stages/${phase20.stages[0].id}/start`,
        {},
      ),
    ]);
    assert.equal(concurrentEarlyPhase20[0].status, 409);
    assert.equal(concurrentEarlyPhase20[1].status, 409);

    // Try recording measurements with OVERDUE micrometer -> MUST be blocked (409)
    const overdueMeasureRes = await apiJson(
      baseUrl,
      inspectorSession,
      'POST',
      `/api/v1/quality/inspections/${inspP10.id}/measurements`,
      {
        samples: [
          {
            characteristicSequence: 1,
            sampleIndex: 1,
            measuredNumericValue: 25.0,
            equipmentId: expiredEq.id,
          },
        ],
      },
    );
    assert.equal(overdueMeasureRes.status, 409, 'Overdue calibration equipment must be blocked');

    // Submit with missing mandatory Sample #2 -> blocked (400)
    await apiJson(
      baseUrl,
      inspectorSession,
      'POST',
      `/api/v1/quality/inspections/${inspP10.id}/measurements`,
      {
        samples: [
          {
            characteristicSequence: 1,
            sampleIndex: 1,
            measuredNumericValue: 25.01,
            equipmentId: validEq.id,
          },
        ],
      },
    );
    const incompleteSubmit = await apiJson(
      baseUrl,
      inspectorSession,
      'POST',
      `/api/v1/quality/inspections/${inspP10.id}/submit`,
      {},
    );
    assert.equal(incompleteSubmit.status, 400, 'Missing mandatory sample #2 must block submission');

    // Add out-of-tolerance sample #2 using FROZEN rev 1 limits (24.98..25.02), NOT rev 2 (24.5..25.5)!
    const measureFailRes = await apiJson(
      baseUrl,
      inspectorSession,
      'POST',
      `/api/v1/quality/inspections/${inspP10.id}/measurements`,
      {
        samples: [
          {
            characteristicSequence: 1,
            sampleIndex: 2,
            measuredNumericValue: 25.09,
            equipmentId: validEq.id,
          },
        ],
      },
    );
    assert.equal(measureFailRes.status, 200);
    assert.equal(measureFailRes.json.data.evaluation.autoEvaluationResult, 'FAIL');
    assert.equal(measureFailRes.json.data.inspection.shiftCodeSnapshot, 'MORNING');

    // Submit completed inspection
    const submitP10 = await apiJson(
      baseUrl,
      inspectorSession,
      'POST',
      `/api/v1/quality/inspections/${inspP10.id}/submit`,
      { remarks: 'Sample 2 oversized' },
    );
    assert.equal(submitP10.status, 200);

    // Inspector CANNOT self-approve own inspection (403)
    const selfApprove = await apiJson(
      baseUrl,
      inspectorSession,
      'POST',
      `/api/v1/quality/inspections/${inspP10.id}/disposition`,
      { decision: 'PARTIAL_ACCEPT', acceptedQty: 15, reworkQty: 3, rejectedQty: 2 },
    );
    assert.equal(selfApprove.status, 403, 'Inspector must not self-approve inspection');

    // Approver CANNOT full-PASS when autoEvaluationResult is FAIL (409)
    const invalidPass = await apiJson(
      baseUrl,
      approverSession,
      'POST',
      `/api/v1/quality/inspections/${inspP10.id}/disposition`,
      { decision: 'PASS', acceptedQty: 20, reworkQty: 0, rejectedQty: 0 },
    );
    assert.equal(invalidPass.status, 409);

    // Invalid quantity sum (15 + 3 + 1 != 20) rejected (400)
    const badQtySum = await apiJson(
      baseUrl,
      approverSession,
      'POST',
      `/api/v1/quality/inspections/${inspP10.id}/disposition`,
      { decision: 'PARTIAL_ACCEPT', acceptedQty: 15, reworkQty: 3, rejectedQty: 1 },
    );
    assert.equal(badQtySum.status, 400);

    // Concurrent PARTIAL_ACCEPT approvals -> ONLY ONE succeeds, second gets 409, zero double-release!
    const [dispA, dispB] = await Promise.all([
      apiJson(
        baseUrl,
        approverSession,
        'POST',
        `/api/v1/quality/inspections/${inspP10.id}/disposition`,
        {
          decision: 'PARTIAL_ACCEPT',
          acceptedQty: 15,
          reworkQty: 3,
          rejectedQty: 2,
          reworkInstructions: 'Re-bore 3 parts within 24.98-25.02mm',
          rejectionReasonCode: 'OVERSIZE_BORE',
          rejectionReasonDescription: '2 units exceeded max bore diameter beyond repair',
        },
      ),
      apiJson(
        baseUrl,
        approverSession,
        'POST',
        `/api/v1/quality/inspections/${inspP10.id}/disposition`,
        {
          decision: 'PARTIAL_ACCEPT',
          acceptedQty: 15,
          reworkQty: 3,
          rejectedQty: 2,
        },
      ),
    ]);

    const dispStatuses = [dispA.status, dispB.status].sort((a, b) => a - b);
    assert.deepEqual(dispStatuses, [200, 409], 'Concurrent duplicate QC approval must be rejected');
    const winningDisp = dispA.status === 200 ? dispA.json.data : dispB.json.data;
    assert.ok(winningDisp.ncrId, 'NCR created automatically on partial rework/reject');
    assert.ok(winningDisp.reworkOrderId, 'Rework order created for 3 rework units');

    // Verify Phase 20 received STRICTLY 15.000 eligible input qty (not 20!)
    const woDetailAfterP10 = await apiJson(
      baseUrl,
      prodMgrSession,
      'GET',
      `/api/v1/quality/work-orders/${wo.id}`,
    );
    assert.equal(woDetailAfterP10.json.data.phases[1].eligibleInputQty, '15.000');
    assert.equal(woDetailAfterP10.json.data.phases[1].status, 'RELEASED_TO_PRODUCTION');

    // Rework Lifecycle: Complete 3 rework units -> Creates NEW child Reinspection without mutating original failed inspection!
    const rwCompleteRes = await apiJson(
      baseUrl,
      prodMgrSession,
      'POST',
      `/api/v1/quality/rework-orders/${winningDisp.reworkOrderId}/complete`,
      { completedReworkQty: 3, scrapDuringReworkQty: 0, notes: 'Re-machined bore to 25.00mm' },
    );
    assert.equal(rwCompleteRes.status, 200);
    const reinspection = rwCompleteRes.json.data.reinspection;
    assert.ok(reinspection);
    assert.equal(reinspection.parentInspectionId, inspP10.id);
    assert.equal(reinspection.inspectionType, 'REINSPECTION');

    // Pass all 3 reworked units on reinspection -> Phase 20 becomes 15 + 3 = 18.000 (2 scrap remain permanently excluded!)
    await apiJson(
      baseUrl,
      inspectorSession,
      'POST',
      `/api/v1/quality/inspections/${reinspection.id}/measurements`,
      {
        samples: [
          { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id },
          { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.01, equipmentId: validEq.id },
        ],
      },
    );
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${reinspection.id}/submit`, {});
    const reinspDisp = await apiJson(
      baseUrl,
      approverSession,
      'POST',
      `/api/v1/quality/inspections/${reinspection.id}/disposition`,
      { decision: 'PASS', acceptedQty: 3, reworkQty: 0, rejectedQty: 0 },
    );
    assert.equal(reinspDisp.status, 200);

    const woDetailAfterReinsp = await apiJson(
      baseUrl,
      prodMgrSession,
      'GET',
      `/api/v1/quality/work-orders/${wo.id}`,
    );
    assert.equal(woDetailAfterReinsp.json.data.phases[1].eligibleInputQty, '18.000');

    // NCR Closure Governance: Fail closing until Containment + 5-Why + Fishbone + Verified Effective CAPA!
    const ncrId = winningDisp.ncrId;
    assert.equal(
      (await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/ncrs/${ncrId}/close`, {})).status,
      409,
    );
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/ncrs/${ncrId}/containment`, {
      containmentAction: 'Quarantined 5 parts in red bin',
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/ncrs/${ncrId}/5why`, {
      steps: [{ whyLevel: 1, questionPrompt: 'Why bore oversize?', answerText: 'Tool offset drifted 0.08mm' }],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/ncrs/${ncrId}/root-cause`, {
      fishboneCategory: 'MACHINE',
      rootCauseSummary: 'Finishing insert wear after 250 parts without offset check',
    });
    const capaRes = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/capas', {
      ncrId,
      capaType: 'CORRECTIVE',
      title: 'Add 100-part tool wear probe offset',
      actionPlan: 'Program automatic Renishaw probe offset verification every 100 cycles',
      targetDate: '2026-12-31',
    });
    const capaId = capaRes.json.data.id;
    // Still fails NCR close because CAPA not verified effective
    assert.equal(
      (await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/ncrs/${ncrId}/close`, {})).status,
      409,
    );
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/capas/${capaId}/complete`, {
      implementationNotes: 'Probe routine updated across CNC lathes',
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/capas/${capaId}/verify`, {
      effectivenessResult: 'EFFECTIVE',
      verificationNotes: 'Zero offset drift observed across 300 test parts',
    });
    const ncrClosedRes = await apiJson(
      baseUrl,
      inspectorSession,
      'POST',
      `/api/v1/quality/ncrs/${ncrId}/close`,
      { dispositionNotes: 'Verified closed' },
    );
    assert.equal(ncrClosedRes.status, 200);
    assert.equal(ncrClosedRes.json.data.status, 'CLOSED');

    // Finish Phase 20 (Final CMM Phase) -> Dispatch blocked BEFORE Final QC, unlocked AFTER Final QC + COC!
    assert.equal(
      (
        await apiJson(
          baseUrl,
          operatorSession,
          'POST',
          `/api/v1/quality/work-orders/${wo.id}/phases/${phase20.id}/stages/${phase20.stages[0].id}/start`,
          {},
        )
      ).status,
      200,
    );
    const compP20 = await apiJson(
      baseUrl,
      operatorSession,
      'POST',
      `/api/v1/quality/work-orders/${wo.id}/phases/${phase20.id}/stages/${phase20.stages[0].id}/complete`,
      { outputGoodQty: 18, operatorScrapQty: 0 },
    );
    const finalInsp = compP20.json.data.inspection;

    // Dispatch blocked before Final QC passes
    assert.equal(
      (
        await apiJson(baseUrl, approverSession, 'POST', '/api/v1/quality/dispatch-authorize', {
          workOrderId: wo.id,
          dispatchQty: 18,
        })
      ).status,
      409,
    );

    // Measure & Approve Final CMM inspection
    await apiJson(
      baseUrl,
      inspectorSession,
      'POST',
      `/api/v1/quality/inspections/${finalInsp.id}/measurements`,
      {
        samples: [
          { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id },
          { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.0, equipmentId: validEq.id },
        ],
      },
    );
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${finalInsp.id}/submit`, {});
    await apiJson(
      baseUrl,
      approverSession,
      'POST',
      `/api/v1/quality/inspections/${finalInsp.id}/disposition`,
      { decision: 'PASS', acceptedQty: 18, reworkQty: 0, rejectedQty: 0 },
    );

    // Gate requires COC -> Dispatch blocked BEFORE COC is issued!
    const preCocDispatch = await apiJson(
      baseUrl,
      approverSession,
      'POST',
      '/api/v1/quality/dispatch-authorize',
      { workOrderId: wo.id, dispatchQty: 18 },
    );
    assert.equal(preCocDispatch.status, 409, 'Dispatch blocked until required COC is issued');

    // Issue COC & download protected PDF
    const cocRes = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/certificates', {
      inspectionId: finalInsp.id,
    });
    assert.equal(cocRes.status, 201);
    const cocId = cocRes.json.data.id;

    // Unauthenticated PDF download rejected
    assert.equal((await fetch(`${baseUrl}/api/v1/quality/certificates/${cocId}/pdf`)).status, 401);

    // Authenticated PDF download succeeds with PDF bytes & Cache-Control: no-store
    const pdfRes = await fetch(`${baseUrl}/api/v1/quality/certificates/${cocId}/pdf`, {
      headers: authHeaders(inspectorSession),
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('cache-control'), 'no-store');
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');

    // Dispatch succeeds strictly for 18 QC-approved units, rejects requesting 19 (including 2 scrap)!
    const overDispatch = await apiJson(
      baseUrl,
      approverSession,
      'POST',
      '/api/v1/quality/dispatch-authorize',
      { workOrderId: wo.id, dispatchQty: 19 },
    );
    assert.equal(overDispatch.status, 409);

    const okDispatch = await apiJson(
      baseUrl,
      approverSession,
      'POST',
      '/api/v1/quality/dispatch-authorize',
      { workOrderId: wo.id, dispatchQty: 18 },
    );
    assert.equal(okDispatch.status, 200);

    // Calibration Out-of-Tolerance Impact Trace (preserves historical measurements intact!)
    const flagRes = await apiJson(
      baseUrl,
      inspectorSession,
      'POST',
      `/api/v1/quality/equipment/${validEq.id}/flag-status`,
      {
        status: 'OUT_OF_TOLERANCE',
        reason: 'Annual verification showed +0.04mm zero shift',
        impactLookbackDays: 30,
      },
    );
    assert.equal(flagRes.status, 200);
    assert.ok(flagRes.json.data.impactReviews.length >= 1, 'Impact reviews generated for recent inspections');

    const storedMeasurements = await db
      .select()
      .from(schema.qualityInspectionMeasurements)
      .where(eq(schema.qualityInspectionMeasurements.inspectionId, finalInsp.id));
    assert.equal(storedMeasurements.length, 2, 'Historical measurements preserved after equipment failure');

    // Vendor Rejection & Scorecard integration check
    await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/rejections', {
      sourceType: 'CASTING',
      vendorId: vendor.id,
      rejectedQty: 4,
      reasonCode: 'POROSITY_DEFECT',
      reasonDescription: 'Shrinkage porosity detected on incoming casting lot',
      disposition: 'RETURN_TO_VENDOR',
    });
    const scorecardRes = await apiJson(
      baseUrl,
      inspectorSession,
      'GET',
      `/api/v1/quality/vendor-scorecards?vendorId=${vendor.id}`,
    );
    assert.equal(scorecardRes.status, 200);
    assert.equal(scorecardRes.json.data[0].totalRejectedQty, '4.000');

    // Multi-organization isolation check via service layer
    await assert.rejects(
      qualityInspectionService.getInspectionDetail(
        { userId: approverUser.id, organizationId: orgB.id },
        finalInsp.id,
      ),
      /not found/,
    );
    await assert.rejects(
      qualityProductionBridgeService.getWorkOrderDetail(
        { userId: approverUser.id, organizationId: orgB.id },
        wo.id,
      ),
      /not found/,
    );
  });

  it('enforces 3-phase gates, 100-unit partial split, partial rework scrap balance, 3-user segregation of duties, concurrency & SQL ledger locks', async () => {
    assert.ok(ctx);
    const { db, baseUrl } = ctx;

    const [orgA] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.code, 'ROL-A'))
      .limit(1);
    assert.ok(orgA);

    const [machine] = await db
      .select()
      .from(schema.machines)
      .where(eq(schema.machines.machineCode, 'CNC-T-01'))
      .limit(1);
    assert.ok(machine);

    const inspectorSession = await loginSession(baseUrl, 'qc.inspector@rollamo.test', TEST_PASSWORD);
    const approverSession = await loginSession(baseUrl, 'qc.approver@rollamo.test', TEST_PASSWORD);
    const prodMgrSession = await loginSession(baseUrl, 'prod.mgr@rollamo.test', TEST_PASSWORD);
    const operatorSession = await loginSession(baseUrl, 'shop.op@rollamo.test', TEST_PASSWORD);

    // Register fresh calibrated CMM equipment for Test 2 (CMM-ZEISS-01 was flagged OUT_OF_TOLERANCE in Test 1)
    const validEqRes = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/equipment', {
      equipmentCode: 'CMM-ZEISS-02',
      equipmentName: 'Bridge CMM Zeiss Secondary',
      category: 'BRIDGE_CMM',
      lastCalibrationDate: '2026-01-01',
      nextDueDate: '2028-12-31',
    });
    assert.equal(validEqRes.status, 201);
    const validEq = validEqRes.json.data;

    // Seed third independent measurer user (QUALITY_HEAD)
    const pwHash = await argon2.hash(TEST_PASSWORD);
    const [measurerUser] = await db
      .insert(schema.users)
      .values({ email: 'qc.measurer@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' })
      .returning();
    const [inspRole] = await db
      .select()
      .from(schema.roles)
      .where(eq(schema.roles.code, 'QUALITY_HEAD'))
      .limit(1);
    assert.ok(inspRole);
    await db.insert(schema.userRoles).values({ userId: measurerUser.id, roleId: inspRole.id });
    const measurerSession = await loginSession(baseUrl, 'qc.measurer@rollamo.test', TEST_PASSWORD);

    const [plan] = await db
      .select()
      .from(schema.qualityInspectionPlans)
      .where(eq(schema.qualityInspectionPlans.planCode, 'BORE-25MM'))
      .limit(1);
    assert.ok(plan);

    const gate3Res = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/gates', {
      gateCode: 'GATE-3PHASE',
      gateName: 'Three Phase Quality Gate',
      checkpointType: 'IN_PROCESS_PHASE',
      inspectionPlanId: plan.id,
      blocksNextPhase: true,
      requiresCalibrationCheck: true,
      requiresCocOnPass: false,
    });
    assert.equal(gate3Res.status, 201);
    const gate = gate3Res.json.data;

    // 1. Create 100-unit 3-phase Work Order + genuine Module 8/11 authoritative references
    const [m18Rm] = await db
      .insert(schema.rawMaterials)
      .values({ materialGrade: 'SS304', materialNumber: 'RM-M18-T2', isActive: true })
      .returning();
    const [m18RmSize] = await db
      .insert(schema.rawMaterialSizes)
      .values({
        rawMaterialId: m18Rm.id,
        sizeLabel: 'DIA 50MM',
        normalizedSize: 'DIA50MM',
        isActive: true,
      })
      .returning();
    const [m18Part] = await db
      .insert(schema.parts)
      .values({
        partNumber: 'ROL-FLANGE-M18-T2',
        partDescription: 'Precision Flange M18 T2',
        itemType: 'MANUFACTURED',
        uom: 'NOS',
        rawMaterialId: m18Rm.id,
        rawMaterialSizeId: m18RmSize.id,
        weightPerPieceKg: '1.0000',
        isActive: true,
      })
      .returning();
    const [m18Rtg] = await db
      .insert(schema.routingHeaders)
      .values({
        organizationId: orgA.id,
        routingCode: 'RTG-M18-T2',
        routingName: 'M18 Bridge Routing',
        partId: m18Part.id,
        isActive: true,
      })
      .returning();
    const [m18Rev] = await db
      .insert(schema.routingRevisions)
      .values({
        organizationId: orgA.id,
        routingId: m18Rtg.id,
        revisionNumber: 1,
        status: 'DRAFT',
      })
      .returning();
    const [m18ProdWo] = await db
      .insert(schema.productionWorkOrders)
      .values({
        organizationId: orgA.id,
        workOrderNumber: 'WO-M18-AUTH-T2',
        sourceType: 'STOCK_REPLENISHMENT',
        partId: m18Part.id,
        routingId: m18Rtg.id,
        routingRevisionId: m18Rev.id,
        routingCodeSnapshot: m18Rtg.routingCode,
        routingRevisionNumberSnapshot: 1,
        partNumberSnapshot: 'ROL-FLANGE-100',
        partNameSnapshot: 'Precision Flange',
        uom: 'NOS',
        plannedQty: '100.000',
        releasedQty: '100.000',
        status: 'RELEASED',
      })
      .returning();
    const [m18WoOp1] = await db
      .insert(schema.workOrderOperations)
      .values({
        organizationId: orgA.id,
        workOrderId: m18ProdWo.id,
        operationSequence: 10,
        phaseNumber: 10,
        operationCode: 'P10',
        operationName: 'Turning',
        isQcRequired: true,
        isFinalOperation: false,
        status: 'READY',
        eligibleInputQty: '100.000',
      })
      .returning();

    const authWoId = m18ProdWo.id;
    const authRoutingId = m18Rtg.id;
    const woRes = await apiJson(baseUrl, prodMgrSession, 'POST', '/api/v1/quality/work-orders', {
      partNumberSnapshot: 'ROL-FLANGE-100',
      partDescriptionSnapshot: 'Precision Flange',
      lotNumber: 'LOT-100-SPLIT',
      plannedQty: 100,
      authoritativeWorkOrderId: authWoId,
      authoritativeRoutingId: authRoutingId,
      phases: [
        {
          phaseNumber: 10,
          phaseCode: 'P10',
          phaseName: 'Turning',
          machineId: machine.id,
          qualityGateId: gate.id,
          checkpointType: 'IN_PROCESS_PHASE',
          authoritativeRoutingOperationId: '33333333-3333-4333-8333-333333333310',
          authoritativeWoOperationId: m18WoOp1.id,
          isFinalPhase: false,
          stages: [{ stageOrder: 1, stageCode: 'S1', stageName: 'CNC Turn', isFinalStage: true }],
        },
        {
          phaseNumber: 20,
          phaseCode: 'P20',
          phaseName: 'Bore Grinding',
          machineId: machine.id,
          qualityGateId: gate.id,
          checkpointType: 'IN_PROCESS_PHASE',
          isFinalPhase: false,
          stages: [{ stageOrder: 1, stageCode: 'S1', stageName: 'ID Grind', isFinalStage: true }],
        },
        {
          phaseNumber: 30,
          phaseCode: 'P30',
          phaseName: 'Final CMM',
          machineId: machine.id,
          qualityGateId: gate.id,
          checkpointType: 'FINAL_CMM',
          isFinalPhase: true,
          stages: [{ stageOrder: 1, stageCode: 'S1', stageName: 'CMM Check', isFinalStage: true }],
        },
      ],
    });
    assert.equal(woRes.status, 201);
    const wo = woRes.json.data.workOrder;
    const [p10, p20, p30] = woRes.json.data.phases;
    assert.equal(wo.ownershipMode, 'MODULE_11_AUTHORITATIVE');
    assert.equal(wo.authoritativeWorkOrderId, authWoId);
    assert.equal(wo.authoritativeRoutingId, authRoutingId);

    // Phase 20 and Phase 30 both strictly blocked while Phase 10 has not passed QC
    assert.equal(
      (await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${wo.id}/phases/${p20.id}/stages/${p20.stages[0].id}/start`, {})).status,
      409,
    );
    assert.equal(
      (await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${wo.id}/phases/${p30.id}/stages/${p30.stages[0].id}/start`, {})).status,
      409,
    );

    // Execute Phase 10 (100 units)
    await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${wo.id}/phases/${p10.id}/stages/${p10.stages[0].id}/start`, {});
    const p10Comp = await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${wo.id}/phases/${p10.id}/stages/${p10.stages[0].id}/complete`, {
      outputGoodQty: 100,
      operatorScrapQty: 0,
    });
    assert.equal(p10Comp.status, 200);
    const insp10 = p10Comp.json.data.inspection;

    // 3-User Segregation of Duties: measurerSession records sample #1, inspectorSession creates/records #2 & submits
    await apiJson(baseUrl, measurerSession, 'POST', `/api/v1/quality/inspections/${insp10.id}/measurements`, {
      samples: [{ characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id }],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${insp10.id}/measurements`, {
      samples: [{ characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.8, equipmentId: validEq.id }],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${insp10.id}/submit`, {});

    // Verify NEITHER measurer (only recorded 1 sample) NOR submitter can self-approve (403)
    const measurerSelfApprove = await apiJson(baseUrl, measurerSession, 'POST', `/api/v1/quality/inspections/${insp10.id}/disposition`, {
      decision: 'PARTIAL_ACCEPT',
      acceptedQty: 70,
      reworkQty: 20,
      rejectedQty: 10,
      reworkInstructions: 'Rework 20 units',
      rejectionReasonCode: 'OVERSIZE',
      rejectionReasonDescription: '10 units unrecoverable scrap',
    });
    assert.equal(measurerSelfApprove.status, 403, 'Any user who recorded a measurement cannot approve');

    const pgMsgMatch = (re: RegExp) => (err: unknown) => {
      const msg = String(
        (err as { cause?: { message?: string }; message?: string })?.cause?.message ??
          (err as { message?: string })?.message ??
          '',
      );
      return re.test(msg);
    };

    // Direct SQL DB trigger must also reject measurerUser.id as approved_by_user_id
    await assert.rejects(
      db.execute(
        sql`UPDATE quality_inspections SET status = 'PARTIALLY_ACCEPTED', approved_by_user_id = ${measurerUser.id} WHERE id = ${insp10.id}`,
      ),
      pgMsgMatch(/Segregation of duties violation|self-approve/),
    );

    // Independent approver splits 100 -> 70 accepted, 20 rework, 10 rejected
    const p10Disp = await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${insp10.id}/disposition`, {
      decision: 'PARTIAL_ACCEPT',
      acceptedQty: 70,
      reworkQty: 20,
      rejectedQty: 10,
      reworkInstructions: 'Rework 20 parts within bore spec',
      rejectionReasonCode: 'SCRAP_10',
      rejectionReasonDescription: '10 units beyond repair',
    });
    assert.equal(p10Disp.status, 200);
    const rwOrderId = p10Disp.json.data.reworkOrderId;

    // Phase 20 receives strictly 70.000; Phase 30 remains LOCKED
    const woAfter100 = await apiJson(baseUrl, prodMgrSession, 'GET', `/api/v1/quality/work-orders/${wo.id}`);
    assert.equal(woAfter100.json.data.phases[0].qcReleasedQty, '70.000');
    assert.equal(woAfter100.json.data.phases[0].qcReworkQty, '20.000');
    assert.equal(woAfter100.json.data.phases[0].qcScrapQty, '10.000');
    assert.equal(woAfter100.json.data.phases[1].eligibleInputQty, '70.000');
    assert.equal(woAfter100.json.data.phases[1].status, 'RELEASED_TO_PRODUCTION');
    assert.equal(woAfter100.json.data.phases[2].status, 'LOCKED');

    // Start Phase 20 so Phase 20 is IN_PROGRESS (tests late rework isolation into qcHeldQty!)
    assert.equal(
      (await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${wo.id}/phases/${p20.id}/stages/${p20.stages[0].id}/start`, {})).status,
      200,
    );

    // Partial Rework Batch #1: 12 reworked + 3 scrapped during rework = 15 processed, 5 remaining
    const rwBatch1 = await apiJson(baseUrl, prodMgrSession, 'POST', `/api/v1/quality/rework-orders/${rwOrderId}/complete`, {
      completedReworkQty: 12,
      scrapDuringReworkQty: 3,
      notes: 'Batch 1: 12 recovered, 3 cracked',
    });
    assert.equal(rwBatch1.status, 200);
    assert.equal(rwBatch1.json.data.reworkOrder.status, 'IN_PROGRESS');
    assert.equal(rwBatch1.json.data.reworkOrder.completedReworkQty, '12.000');
    assert.equal(rwBatch1.json.data.reworkOrder.scrapDuringReworkQty, '3.000');
    const reinsp1 = rwBatch1.json.data.reinspection;

    // Concurrent over-balance rework batch attempts (remaining balance is 5; competing 5 vs 5 -> only one 200, second 409!)
    const [rwDupA, rwDupB] = await Promise.all([
      apiJson(baseUrl, prodMgrSession, 'POST', `/api/v1/quality/rework-orders/${rwOrderId}/complete`, {
        completedReworkQty: 5,
        scrapDuringReworkQty: 0,
        notes: 'Batch 2A',
      }),
      apiJson(baseUrl, prodMgrSession, 'POST', `/api/v1/quality/rework-orders/${rwOrderId}/complete`, {
        completedReworkQty: 5,
        scrapDuringReworkQty: 0,
        notes: 'Batch 2B',
      }),
    ]);
    assert.deepEqual([rwDupA.status, rwDupB.status].sort((a, b) => a - b), [200, 409]);

    // Check balances after Batch 1 (12 good, 3 scrap) + Batch 2 (5 good): qcReworkQty = 17, qcScrapQty = 13
    const woAfterRwComplete = await apiJson(baseUrl, prodMgrSession, 'GET', `/api/v1/quality/work-orders/${wo.id}`);
    assert.equal(woAfterRwComplete.json.data.phases[0].qcReworkQty, '17.000');
    assert.equal(woAfterRwComplete.json.data.phases[0].qcScrapQty, '13.000');
    assert.equal(woAfterRwComplete.json.data.workOrder.scrapQty, '13.000');

    // Reinspect Batch #1 (12 units): 4 pass, 8 fail/rejected -> 4 held on Phase 10 because Phase 20 is IN_PROGRESS!
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${reinsp1.id}/measurements`, {
      samples: [
        { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id },
        { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 26.0, equipmentId: validEq.id },
      ],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${reinsp1.id}/submit`, {});
    const reinsp1Disp = await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${reinsp1.id}/disposition`, {
      decision: 'PARTIAL_ACCEPT',
      acceptedQty: 4,
      reworkQty: 0,
      rejectedQty: 8,
      rejectionReasonCode: 'REWORK_SCRAP',
      rejectionReasonDescription: '8 failed rework tolerance',
    });
    assert.equal(reinsp1Disp.status, 200);

    // Rework order MUST remain COMPLETED_AWAITING_REINSPECTION because Batch 2 reinspection (5 units) is still PENDING
    const [rwAfterR1] = await db
      .select()
      .from(schema.qualityReworkOrders)
      .where(eq(schema.qualityReworkOrders.id, rwOrderId));
    assert.equal(rwAfterR1.status, 'COMPLETED_AWAITING_REINSPECTION');

    // Reconcile quality_rejections ledger sum at this point: 10 (Insp10) + 3 (RwBatch1) + 8 (Reinsp1) = 21.000
    const rejRowsAt21 = await db
      .select()
      .from(schema.qualityRejections)
      .where(eq(schema.qualityRejections.workOrderId, wo.id));
    const rejSumAt21 = rejRowsAt21.reduce((acc, r) => acc + Number(r.rejectedQty), 0);
    assert.equal(rejSumAt21, 21);

    const woAfterReinsp1 = await apiJson(baseUrl, prodMgrSession, 'GET', `/api/v1/quality/work-orders/${wo.id}`);
    // Phase 20 remained untouched at 70.000 because it was already IN_PROGRESS; 4 passed rework moved to qcHeldQty
    assert.equal(woAfterReinsp1.json.data.phases[1].eligibleInputQty, '70.000');
    assert.equal(woAfterReinsp1.json.data.phases[0].qcHeldQty, '4.000');
    assert.equal(woAfterReinsp1.json.data.phases[0].qcReleasedQty, '70.000');
    assert.equal(woAfterReinsp1.json.data.phases[0].qcReworkQty, '5.000');
    assert.equal(woAfterReinsp1.json.data.phases[0].qcScrapQty, '21.000');
    assert.equal(
      Number(woAfterReinsp1.json.data.phases[0].qcReleasedQty) +
        Number(woAfterReinsp1.json.data.phases[0].qcHeldQty) +
        Number(woAfterReinsp1.json.data.phases[0].qcReworkQty) +
        Number(woAfterReinsp1.json.data.phases[0].qcScrapQty),
      100,
    );

    // Held Quantity Resolution RBAC + Gate checks:
    // Operator lacks permission (403)
    const opResolveDenied = await apiJson(
      baseUrl,
      operatorSession,
      'POST',
      `/api/v1/quality/work-orders/${wo.id}/phases/${p10.id}/resolve-held`,
      {
        resolutionType: 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER',
        resolvedQty: 4,
        reason: 'Operator should not resolve held quantities',
      },
    );
    assert.equal(opResolveDenied.status, 403);

    // Direct release to Phase 20 blocked (409) because Phase 20 is already IN_PROGRESS
    const blockedReleaseToActive = await apiJson(
      baseUrl,
      prodMgrSession,
      'POST',
      `/api/v1/quality/work-orders/${wo.id}/phases/${p10.id}/resolve-held`,
      {
        resolutionType: 'RELEASE_TO_NEXT_PHASE',
        resolvedQty: 4,
        reason: 'Cannot mutate active downstream phase',
      },
    );
    assert.equal(blockedReleaseToActive.status, 409);

    // Concurrent held quantity resolution race: only ONE of two parallel calls succeeds [200, 409]
    const [heldRaceA, heldRaceB] = await Promise.all([
      apiJson(
        baseUrl,
        prodMgrSession,
        'POST',
        `/api/v1/quality/work-orders/${wo.id}/phases/${p10.id}/resolve-held`,
        {
          resolutionType: 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER',
          resolvedQty: 4,
          reason: 'Route 4 recovered units into follow-up WO starting Phase 20',
        },
      ),
      apiJson(
        baseUrl,
        approverSession,
        'POST',
        `/api/v1/quality/work-orders/${wo.id}/phases/${p10.id}/resolve-held`,
        {
          resolutionType: 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER',
          resolvedQty: 4,
          reason: 'Competing duplicate held resolution attempt',
        },
      ),
    ]);
    assert.deepEqual([heldRaceA.status, heldRaceB.status].sort((a, b) => a - b), [200, 409]);
    const winningHeldRes = heldRaceA.status === 200 ? heldRaceA.json.data : heldRaceB.json.data;
    const followUpWo = winningHeldRes.followUpWorkOrder;
    assert.ok(followUpWo);
    assert.equal(followUpWo.parentWorkOrderId, wo.id);
    assert.equal(followUpWo.plannedQty, '4.000');

    // Verify historical Phase 10 stage log immutability and qc_held_qty_resolutions append-only triggers
    await assert.rejects(
      db.execute(sql`UPDATE qc_production_stage_logs SET output_good_qty = 123 WHERE phase_id = ${p10.id}`),
      pgMsgMatch(/immutable/),
    );
    await assert.rejects(
      db.execute(sql`UPDATE qc_held_qty_resolutions SET resolved_qty = 99 WHERE id = ${winningHeldRes.resolution.id}`),
      pgMsgMatch(/immutable/),
    );
    await assert.rejects(
      db.execute(sql`DELETE FROM qc_held_qty_resolutions WHERE id = ${winningHeldRes.resolution.id}`),
      pgMsgMatch(/immutable/),
    );

    // Finish Phase 20 (70) -> QC Pass 70 -> Unlocks Phase 30 (Final CMM)
    await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${wo.id}/phases/${p20.id}/stages/${p20.stages[0].id}/complete`, {
      outputGoodQty: 70,
      operatorScrapQty: 0,
    });
    const woDetailP20 = await apiJson(baseUrl, prodMgrSession, 'GET', `/api/v1/quality/work-orders/${wo.id}`);
    assert.ok(woDetailP20.json.data.phases[1].handover.id);
    const woInsp20 = woDetailP20.json.data.inspections.find(
      (i: { phaseId: string }) => i.phaseId === p20.id,
    );
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${woInsp20.id}/measurements`, {
      samples: [
        { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id },
        { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.0, equipmentId: validEq.id },
      ],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${woInsp20.id}/submit`, {});
    await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${woInsp20.id}/disposition`, {
      decision: 'PASS',
      acceptedQty: 70,
      reworkQty: 0,
      rejectedQty: 0,
    });

    // Now Phase 30 unlocked with 70.000; execute Phase 30 & Pass Final QC -> Dispatch 40 + concurrent (40 vs 30)
    assert.equal(
      (await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${wo.id}/phases/${p30.id}/stages/${p30.stages[0].id}/start`, {})).status,
      200,
    );
    const p30Comp = await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${wo.id}/phases/${p30.id}/stages/${p30.stages[0].id}/complete`, {
      outputGoodQty: 70,
      operatorScrapQty: 0,
    });
    const insp30 = p30Comp.json.data.inspection;
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${insp30.id}/measurements`, {
      samples: [
        { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id },
        { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.0, equipmentId: validEq.id },
      ],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${insp30.id}/submit`, {});
    await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${insp30.id}/disposition`, {
      decision: 'PASS',
      acceptedQty: 70,
      reworkQty: 0,
      rejectedQty: 0,
    });

    // Concurrent dispatch race: 2 calls requesting 40 each when only 70 eligible -> one 200, one 409!
    const [dispRaceA, dispRaceB] = await Promise.all([
      apiJson(baseUrl, approverSession, 'POST', '/api/v1/quality/dispatch-authorize', { workOrderId: wo.id, dispatchQty: 40 }),
      apiJson(baseUrl, approverSession, 'POST', '/api/v1/quality/dispatch-authorize', { workOrderId: wo.id, dispatchQty: 40 }),
    ]);
    assert.deepEqual([dispRaceA.status, dispRaceB.status].sort((a, b) => a - b), [200, 409]);

    // Finish remaining Batch 2 reinspection (5 units): PASS 5 -> held on Phase 10, then scrap via SCRAP_HELD_QTY
    const winningRw2 = rwDupA.status === 200 ? rwDupA.json.data : rwDupB.json.data;
    const reinsp2 = winningRw2.reinspection;
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${reinsp2.id}/measurements`, {
      samples: [
        { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id },
        { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.0, equipmentId: validEq.id },
      ],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${reinsp2.id}/submit`, {});
    const reinsp2Disp = await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${reinsp2.id}/disposition`, {
      decision: 'PASS',
      acceptedQty: 5,
      reworkQty: 0,
      rejectedQty: 0,
    });
    assert.equal(reinsp2Disp.status, 200);
    const [rwAfterAll] = await db
      .select()
      .from(schema.qualityReworkOrders)
      .where(eq(schema.qualityReworkOrders.id, rwOrderId));
    assert.equal(rwAfterAll.status, 'REINSPECTED');

    const scrapHeld5 = await apiJson(
      baseUrl,
      prodMgrSession,
      'POST',
      `/api/v1/quality/work-orders/${wo.id}/phases/${p10.id}/resolve-held`,
      {
        resolutionType: 'SCRAP_HELD_QTY',
        resolvedQty: 5,
        reason: 'Customer cancelled remainder; scrap held late rework batch',
        rejectionReasonCode: 'LATE_BATCH_SCRAP',
      },
    );
    assert.equal(scrapHeld5.status, 200);

    // Execute Follow-Up Work Order (4 units) through Phase 20 -> Phase 30 -> Final Finished Goods
    const wo2Detail0 = (await apiJson(baseUrl, prodMgrSession, 'GET', `/api/v1/quality/work-orders/${followUpWo.id}`)).json.data;
    const [fuP20, fuP30] = wo2Detail0.phases;
    assert.equal(fuP20.eligibleInputQty, '4.000');
    assert.equal(fuP20.status, 'RELEASED_TO_PRODUCTION');
    assert.equal(fuP30.status, 'LOCKED');

    await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${followUpWo.id}/phases/${fuP20.id}/stages/${fuP20.stages[0].id}/start`, {});
    const fuP20Comp = await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${followUpWo.id}/phases/${fuP20.id}/stages/${fuP20.stages[0].id}/complete`, { outputGoodQty: 4, operatorScrapQty: 0 });
    const fuInsp20 = fuP20Comp.json.data.inspection;
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${fuInsp20.id}/measurements`, {
      samples: [
        { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id },
        { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.0, equipmentId: validEq.id },
      ],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${fuInsp20.id}/submit`, {});
    await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${fuInsp20.id}/disposition`, { decision: 'PASS', acceptedQty: 4, reworkQty: 0, rejectedQty: 0 });

    await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${followUpWo.id}/phases/${fuP30.id}/stages/${fuP30.stages[0].id}/start`, {});
    const fuP30Comp = await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${followUpWo.id}/phases/${fuP30.id}/stages/${fuP30.stages[0].id}/complete`, { outputGoodQty: 4, operatorScrapQty: 0 });
    const fuInsp30 = fuP30Comp.json.data.inspection;
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${fuInsp30.id}/measurements`, {
      samples: [
        { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id },
        { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.0, equipmentId: validEq.id },
      ],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${fuInsp30.id}/submit`, {});
    await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${fuInsp30.id}/disposition`, { decision: 'PASS', acceptedQty: 4, reworkQty: 0, rejectedQty: 0 });

    // End-to-End 100-Unit System Reconciliation across parent WO + follow-up WO
    const finalWo1 = (await apiJson(baseUrl, prodMgrSession, 'GET', `/api/v1/quality/work-orders/${wo.id}`)).json.data;
    const finalWo2 = (await apiJson(baseUrl, prodMgrSession, 'GET', `/api/v1/quality/work-orders/${followUpWo.id}`)).json.data;
    assert.equal(finalWo1.phases[0].qcReleasedQty, '74.000');
    assert.equal(finalWo1.phases[0].qcHeldQty, '0.000');
    assert.equal(finalWo1.phases[0].qcReworkQty, '0.000');
    assert.equal(finalWo1.phases[0].qcScrapQty, '26.000');
    assert.equal(finalWo1.workOrder.releasedGoodQty, '70.000');
    assert.equal(finalWo2.workOrder.releasedGoodQty, '4.000');
    assert.equal(
      Number(finalWo1.workOrder.releasedGoodQty) +
        Number(finalWo2.workOrder.releasedGoodQty) +
        Number(finalWo1.workOrder.scrapQty) +
        Number(finalWo2.workOrder.scrapQty),
      100,
    );

    // DB ledger integrity: DELETE on qc_phase_handovers & qc_finished_goods_eligibility blocked
    await assert.rejects(
      db.execute(sql`DELETE FROM qc_phase_handovers WHERE work_order_id = ${wo.id}`),
      pgMsgMatch(/cannot delete record|immutable/),
    );
    await assert.rejects(
      db.execute(sql`DELETE FROM qc_finished_goods_eligibility WHERE work_order_id = ${wo.id}`),
      pgMsgMatch(/cannot delete record|immutable/),
    );
    // DB phase balance check / approved accepted qty trigger rejects over-release
    await assert.rejects(
      db.execute(sql`UPDATE qc_production_phases SET qc_released_qty = 999 WHERE id = ${p10.id}`),
      pgMsgMatch(/qc_phases_qc_balance_chk|exceeds approved QC accepted quantity/),
    );
  });

  it('enforces COC lifecycle/concurrency, edge-case dispositions (full accept, zero/full reject), repeated/failed reinspection, and multi-connection DB locks', async () => {
    assert.ok(ctx);
    const { db, pool, baseUrl } = ctx;

    const [orgA] = await db.select().from(schema.organizations).where(eq(schema.organizations.code, 'ROL-A')).limit(1);
    const [machine] = await db.select().from(schema.machines).where(eq(schema.machines.machineCode, 'CNC-T-01')).limit(1);
    const [validEq] = await db.select().from(schema.qualityMeasuringEquipment).where(eq(schema.qualityMeasuringEquipment.equipmentCode, 'CMM-ZEISS-02')).limit(1);
    const [plan] = await db.select().from(schema.qualityInspectionPlans).where(eq(schema.qualityInspectionPlans.planCode, 'BORE-25MM')).limit(1);
    assert.ok(orgA && machine && validEq && plan);

    const inspectorSession = await loginSession(baseUrl, 'qc.inspector@rollamo.test', TEST_PASSWORD);
    const measurerSession = await loginSession(baseUrl, 'qc.measurer@rollamo.test', TEST_PASSWORD);
    const approverSession = await loginSession(baseUrl, 'qc.approver@rollamo.test', TEST_PASSWORD);
    const prodMgrSession = await loginSession(baseUrl, 'prod.mgr@rollamo.test', TEST_PASSWORD);
    const operatorSession = await loginSession(baseUrl, 'shop.op@rollamo.test', TEST_PASSWORD);

    const pgMsgMatch = (re: RegExp) => (err: unknown) => {
      const msg = String(
        (err as { cause?: { message?: string }; message?: string })?.cause?.message ??
          (err as { message?: string })?.message ??
          '',
      );
      return re.test(msg);
    };

    const cocGateRes = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/gates', {
      gateCode: 'GATE-COC-REQ',
      gateName: 'Final COC Required Gate',
      checkpointType: 'FINAL_CMM',
      inspectionPlanId: plan.id,
      blocksNextPhase: true,
      requiresCalibrationCheck: true,
      requiresCocOnPass: true,
    });
    assert.equal(cocGateRes.status, 201);
    const cocGate = cocGateRes.json.data;

    // 1. COC Lifecycle + Partial Accept (6 accept, 2 rework, 2 reject out of 10) + Concurrent & Unauthorized COC
    const cocWoRes = await apiJson(baseUrl, prodMgrSession, 'POST', '/api/v1/quality/work-orders', {
      partNumberSnapshot: 'ROL-COC-10',
      partDescriptionSnapshot: 'COC Verification Part',
      plannedQty: 10,
      phases: [
        {
          phaseNumber: 10,
          phaseCode: 'P10-FIN',
          phaseName: 'Final CMM Phase',
          machineId: machine.id,
          qualityGateId: cocGate.id,
          checkpointType: 'FINAL_CMM',
          isFinalPhase: true,
          stages: [{ stageOrder: 1, stageCode: 'S1', stageName: 'Finish', isFinalStage: true }],
        },
      ],
    });
    assert.equal(cocWoRes.status, 201);
    const cocWo = cocWoRes.json.data.workOrder;
    const cocPhase = cocWoRes.json.data.phases[0];

    // Concurrent stage completion race: two simultaneous complete calls on same IN_PROGRESS stage -> [200, 409]
    await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${cocWo.id}/phases/${cocPhase.id}/stages/${cocPhase.stages[0].id}/start`, {});
    const [stgCompA, stgCompB] = await Promise.all([
      apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${cocWo.id}/phases/${cocPhase.id}/stages/${cocPhase.stages[0].id}/complete`, { outputGoodQty: 10, operatorScrapQty: 0 }),
      apiJson(baseUrl, prodMgrSession, 'POST', `/api/v1/quality/work-orders/${cocWo.id}/phases/${cocPhase.id}/stages/${cocPhase.stages[0].id}/complete`, { outputGoodQty: 10, operatorScrapQty: 0 }),
    ]);
    assert.deepEqual([stgCompA.status, stgCompB.status].sort((a, b) => a - b), [200, 409]);
    const cocInsp = (stgCompA.status === 200 ? stgCompA : stgCompB).json.data.inspection;

    await apiJson(baseUrl, measurerSession, 'POST', `/api/v1/quality/inspections/${cocInsp.id}/measurements`, {
      samples: [
        { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id },
        { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.9, equipmentId: validEq.id },
      ],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${cocInsp.id}/submit`, {});
    const cocDisp = await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${cocInsp.id}/disposition`, {
      decision: 'PARTIAL_ACCEPT',
      acceptedQty: 6,
      reworkQty: 2,
      rejectedQty: 2,
      reworkInstructions: 'Rework 2 units',
      rejectionReasonCode: 'SCRAP_2',
      rejectionReasonDescription: '2 units undersize',
    });
    assert.equal(cocDisp.status, 200);

    // Accepted qty (6) remains on HOLD until COC is issued
    const fgPreCoc = await db.select().from(schema.qcFinishedGoodsEligibility).where(eq(schema.qcFinishedGoodsEligibility.workOrderId, cocWo.id));
    assert.equal(fgPreCoc.length, 1);
    assert.equal(fgPreCoc[0].status, 'HOLD');
    assert.equal(fgPreCoc[0].eligibleQty, '6.000');
    assert.equal((await apiJson(baseUrl, approverSession, 'POST', '/api/v1/quality/dispatch-authorize', { workOrderId: cocWo.id, dispatchQty: 6 })).status, 409);

    // Unauthorized COC issuance (OPERATOR & PRODUCTION_MANAGER lack quality.certificates.issue -> 403)
    assert.equal((await apiJson(baseUrl, operatorSession, 'POST', '/api/v1/quality/certificates', { inspectionId: cocInsp.id })).status, 403);
    assert.equal((await apiJson(baseUrl, prodMgrSession, 'POST', '/api/v1/quality/certificates', { inspectionId: cocInsp.id })).status, 403);

    // Concurrent COC issuance -> strictly ONE succeeds [201, 409], no duplicate eligibility!
    const [cocRaceA, cocRaceB] = await Promise.all([
      apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/certificates', { inspectionId: cocInsp.id }),
      apiJson(baseUrl, approverSession, 'POST', '/api/v1/quality/certificates', { inspectionId: cocInsp.id }),
    ]);
    assert.deepEqual([cocRaceA.status, cocRaceB.status].sort((a, b) => a - b), [201, 409]);

    // Sequential duplicate COC also blocked (409) & FG eligibility remains single 6.000 ELIGIBLE
    assert.equal((await apiJson(baseUrl, approverSession, 'POST', '/api/v1/quality/certificates', { inspectionId: cocInsp.id })).status, 409);
    const fgPostCoc = await db.select().from(schema.qcFinishedGoodsEligibility).where(eq(schema.qcFinishedGoodsEligibility.workOrderId, cocWo.id));
    assert.equal(fgPostCoc.length, 1);
    assert.equal(fgPostCoc[0].status, 'ELIGIBLE');
    assert.equal(fgPostCoc[0].eligibleQty, '6.000');

    // Rework/rejected 4 units CANNOT be dispatched (requesting 7 rejected -> 409; requesting 6 succeeds -> 200)
    assert.equal((await apiJson(baseUrl, approverSession, 'POST', '/api/v1/quality/dispatch-authorize', { workOrderId: cocWo.id, dispatchQty: 7 })).status, 409);
    assert.equal((await apiJson(baseUrl, approverSession, 'POST', '/api/v1/quality/dispatch-authorize', { workOrderId: cocWo.id, dispatchQty: 6 })).status, 200);

    // 2. Zero Acceptance / Full Rejection (0 accept, 0 rework, 10 reject) & Operator Zero Good Output
    const fullRejWoRes = await apiJson(baseUrl, prodMgrSession, 'POST', '/api/v1/quality/work-orders', {
      partNumberSnapshot: 'ROL-REJ-10',
      partDescriptionSnapshot: 'Full Reject Test',
      plannedQty: 10,
      phases: [
        { phaseNumber: 10, phaseCode: 'P10', phaseName: 'Op 10', machineId: machine.id, qualityGateId: cocGate.id, checkpointType: 'IN_PROCESS_PHASE', isFinalPhase: false, stages: [{ stageOrder: 1, stageCode: 'S1', stageName: 'Run', isFinalStage: true }] },
        { phaseNumber: 20, phaseCode: 'P20', phaseName: 'Op 20', machineId: machine.id, qualityGateId: cocGate.id, checkpointType: 'FINAL_CMM', isFinalPhase: true, stages: [{ stageOrder: 1, stageCode: 'S1', stageName: 'Final', isFinalStage: true }] },
      ],
    });
    const fullRejWo = fullRejWoRes.json.data.workOrder;
    const [rejP10, rejP20] = fullRejWoRes.json.data.phases;
    await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${fullRejWo.id}/phases/${rejP10.id}/stages/${rejP10.stages[0].id}/start`, {});
    const rejComp = await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${fullRejWo.id}/phases/${rejP10.id}/stages/${rejP10.stages[0].id}/complete`, { outputGoodQty: 10, operatorScrapQty: 0 });
    const rejInsp = rejComp.json.data.inspection;
    await apiJson(baseUrl, measurerSession, 'POST', `/api/v1/quality/inspections/${rejInsp.id}/measurements`, {
      samples: [
        { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 26.2, equipmentId: validEq.id },
        { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 26.5, equipmentId: validEq.id },
      ],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${rejInsp.id}/submit`, {});
    const fullFailDisp = await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${rejInsp.id}/disposition`, {
      decision: 'SCRAP',
      acceptedQty: 0,
      reworkQty: 0,
      rejectedQty: 10,
      rejectionReasonCode: 'ALL_SCRAP',
      rejectionReasonDescription: 'Entire batch out of spec',
    });
    assert.equal(fullFailDisp.status, 200);
    const afterFullRej = (await apiJson(baseUrl, prodMgrSession, 'GET', `/api/v1/quality/work-orders/${fullRejWo.id}`)).json.data;
    assert.equal(afterFullRej.phases[0].status, 'QC_FAILED');
    assert.equal(afterFullRej.phases[0].qcReleasedQty, '0.000');
    assert.equal(afterFullRej.phases[1].status, 'LOCKED');
    assert.equal((await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${fullRejWo.id}/phases/${rejP20.id}/stages/${rejP20.stages[0].id}/start`, {})).status, 409);

    // Also test separate DB connection concurrent duplicate handover INSERT blocked by qc_handovers_phase_uq
    const clientA = await pool.connect();
    const clientB = await pool.connect();
    try {
      await clientA.query('BEGIN');
      await clientB.query('BEGIN');
      const dupInsertSql = `
        INSERT INTO qc_phase_handovers (organization_id, handover_number, work_order_id, phase_id, next_phase_id, handover_qty, status, handed_over_by_user_id)
        VALUES ($1, $2, $3, $4, NULL, '5.000', 'PENDING_QC', (SELECT id FROM users LIMIT 1))
      `;
      await clientA.query(dupInsertSql, [orgA.id, 'QCH-RACE-A', fullRejWo.id, rejP20.id]);
      let caughtRaceErr = false;
      try {
        await Promise.race([
          clientB.query(dupInsertSql, [orgA.id, 'QCH-RACE-B', fullRejWo.id, rejP20.id]),
          new Promise((_, rej) => setTimeout(() => rej(new Error('LOCK_WAIT_CONFIRMED')), 200)),
        ]);
      } catch {
        caughtRaceErr = true;
      }
      assert.ok(caughtRaceErr, 'Concurrent second handover insert on same phase must block or fail unique constraint');
    } finally {
      await clientA.query('ROLLBACK').catch(() => {});
      await clientB.query('ROLLBACK').catch(() => {});
      clientA.release();
      clientB.release();
    }

    // 3. Repeated & Failed Reinspection + RELEASE_TO_NEXT_PHASE held resolution when next phase is LOCKED
    const rwEdgeWoRes = await apiJson(baseUrl, prodMgrSession, 'POST', '/api/v1/quality/work-orders', {
      partNumberSnapshot: 'ROL-RW-EDGE',
      partDescriptionSnapshot: 'Repeated Reinspection Test',
      plannedQty: 10,
      phases: [
        { phaseNumber: 10, phaseCode: 'P10', phaseName: 'Op 10', machineId: machine.id, qualityGateId: cocGate.id, checkpointType: 'IN_PROCESS_PHASE', isFinalPhase: false, stages: [{ stageOrder: 1, stageCode: 'S1', stageName: 'Run', isFinalStage: true }] },
        { phaseNumber: 20, phaseCode: 'P20', phaseName: 'Op 20', machineId: machine.id, qualityGateId: cocGate.id, checkpointType: 'FINAL_CMM', isFinalPhase: true, stages: [{ stageOrder: 1, stageCode: 'S1', stageName: 'Final', isFinalStage: true }] },
      ],
    });
    const rwEdgeWo = rwEdgeWoRes.json.data.workOrder;
    const [rwP10, rwP20] = rwEdgeWoRes.json.data.phases;
    await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${rwEdgeWo.id}/phases/${rwP10.id}/stages/${rwP10.stages[0].id}/start`, {});
    const rwComp = await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${rwEdgeWo.id}/phases/${rwP10.id}/stages/${rwP10.stages[0].id}/complete`, { outputGoodQty: 10, operatorScrapQty: 0 });
    const rwInsp10 = rwComp.json.data.inspection;
    await apiJson(baseUrl, measurerSession, 'POST', `/api/v1/quality/inspections/${rwInsp10.id}/measurements`, {
      samples: [
        { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id },
        { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.9, equipmentId: validEq.id },
      ],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${rwInsp10.id}/submit`, {});
    const rwDisp10 = await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${rwInsp10.id}/disposition`, {
      decision: 'REWORK',
      acceptedQty: 0,
      reworkQty: 10,
      rejectedQty: 0,
      reworkInstructions: 'Rework all 10',
    });
    const rwId1 = rwDisp10.json.data.reworkOrderId;

    // Batch 1 (6 units) completes -> Reinspection 1: 2 accepted (opens Phase 20!), 3 returned to secondary rework (rwId2), 1 rejected!
    const rwB1 = await apiJson(baseUrl, prodMgrSession, 'POST', `/api/v1/quality/rework-orders/${rwId1}/complete`, { completedReworkQty: 6, scrapDuringReworkQty: 0 });
    const ri1 = rwB1.json.data.reinspection;
    await apiJson(baseUrl, measurerSession, 'POST', `/api/v1/quality/inspections/${ri1.id}/measurements`, {
      samples: [
        { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id },
        { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.9, equipmentId: validEq.id },
      ],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${ri1.id}/submit`, {});
    const ri1Disp = await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${ri1.id}/disposition`, {
      decision: 'PARTIAL_ACCEPT',
      acceptedQty: 2,
      reworkQty: 3,
      rejectedQty: 1,
      reworkInstructions: 'Secondary rework for 3 units',
      rejectionReasonCode: 'RW_SCRAP_1',
      rejectionReasonDescription: '1 unit scrapped during first reinspection',
    });
    assert.equal(ri1Disp.status, 200);
    const rwId2 = ri1Disp.json.data.reworkOrderId;
    assert.ok(rwId2);

    // Crucial verification: Batch 2 (4 units) on rwId1 MUST still succeed even after ri1Disp completed!
    const rwB2 = await apiJson(baseUrl, prodMgrSession, 'POST', `/api/v1/quality/rework-orders/${rwId1}/complete`, { completedReworkQty: 4, scrapDuringReworkQty: 0 });
    assert.equal(rwB2.status, 200);
    const ri2 = rwB2.json.data.reinspection;
    await apiJson(baseUrl, measurerSession, 'POST', `/api/v1/quality/inspections/${ri2.id}/measurements`, {
      samples: [
        { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id },
        { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.0, equipmentId: validEq.id },
      ],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${ri2.id}/submit`, {});
    // Phase 20 is still RELEASED_TO_PRODUCTION (unstarted), so ri2's 4 accepted units release directly to Phase 20 (2 -> 6)!
    assert.equal((await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${ri2.id}/disposition`, { decision: 'PASS', acceptedQty: 4, reworkQty: 0, rejectedQty: 0 })).status, 200);

    // Secondary rework order rwId2 (3 units) completes and FAILS reinspection -> all 3 scrapped!
    const rw2Comp = await apiJson(baseUrl, prodMgrSession, 'POST', `/api/v1/quality/rework-orders/${rwId2}/complete`, { completedReworkQty: 3, scrapDuringReworkQty: 0 });
    const ri3 = rw2Comp.json.data.reinspection;
    await apiJson(baseUrl, measurerSession, 'POST', `/api/v1/quality/inspections/${ri3.id}/measurements`, {
      samples: [
        { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 26.8, equipmentId: validEq.id },
        { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 26.9, equipmentId: validEq.id },
      ],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${ri3.id}/submit`, {});
    const ri3Fail = await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${ri3.id}/disposition`, {
      decision: 'SCRAP',
      acceptedQty: 0,
      reworkQty: 0,
      rejectedQty: 3,
      rejectionReasonCode: 'FAILED_SECOND_REWORK',
      rejectionReasonDescription: 'Failed second rework pass',
    });
    assert.equal(ri3Fail.status, 200);

    const rwEdgeFinal = (await apiJson(baseUrl, prodMgrSession, 'GET', `/api/v1/quality/work-orders/${rwEdgeWo.id}`)).json.data;
    assert.equal(rwEdgeFinal.phases[0].qcReleasedQty, '6.000');
    assert.equal(rwEdgeFinal.phases[0].qcReworkQty, '0.000');
    assert.equal(rwEdgeFinal.phases[0].qcScrapQty, '4.000');
    assert.equal(rwEdgeFinal.phases[1].eligibleInputQty, '6.000');

    // Also test direct RELEASE_TO_NEXT_PHASE held qty resolution on an unstarted LOCKED next phase
    await db
      .update(schema.qcProductionPhases)
      .set({ qcHeldQty: '2.000', completedGoodQty: '10.000', qcReleasedQty: '4.000', qcScrapQty: '4.000' })
      .where(eq(schema.qcProductionPhases.id, rwP10.id));
    await db
      .update(schema.qcProductionPhases)
      .set({ status: 'LOCKED', eligibleInputQty: '4.000' })
      .where(eq(schema.qcProductionPhases.id, rwP20.id));
    const relNextRes = await apiJson(
      baseUrl,
      approverSession,
      'POST',
      `/api/v1/quality/work-orders/${rwEdgeWo.id}/phases/${rwP10.id}/resolve-held`,
      {
        resolutionType: 'RELEASE_TO_NEXT_PHASE',
        resolvedQty: 2,
        reason: 'Release 2 held units to unstarted Phase 20',
      },
    );
    assert.equal(relNextRes.status, 200);
    const afterRelNext = (await apiJson(baseUrl, prodMgrSession, 'GET', `/api/v1/quality/work-orders/${rwEdgeWo.id}`)).json.data;
    assert.equal(afterRelNext.phases[0].qcHeldQty, '0.000');
    assert.equal(afterRelNext.phases[0].qcReleasedQty, '6.000');
    assert.equal(afterRelNext.phases[1].eligibleInputQty, '6.000');
    assert.equal(afterRelNext.phases[1].status, 'RELEASED_TO_PRODUCTION');
  });

  it('enforces D-01 operator scrap closure, D-02 mandatory calibrated equipment, D-04 integration bridge, D-05 direct SQL locks, D-08B rework assignment & D-09 KPIs', async () => {
    assert.ok(ctx);
    const { db, pool, baseUrl } = ctx;
    const { qualityInspectionService } = await import('../modules/quality/qualityInspection.service.js');
    const { qualityProductionBridgeService } = await import('../modules/quality/qualityProductionBridge.service.js');

    const [orgA] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.code, 'ROL-A'))
      .limit(1);
    const [orgB] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.code, 'ROL-B'))
      .limit(1);
    assert.ok(orgA && orgB);

    const [machine] = await db
      .select()
      .from(schema.machines)
      .where(eq(schema.machines.machineCode, 'CNC-T-01'))
      .limit(1);
    assert.ok(machine);

    const inspectorSession = await loginSession(baseUrl, 'qc.inspector@rollamo.test', TEST_PASSWORD);
    const approverSession = await loginSession(baseUrl, 'qc.approver@rollamo.test', TEST_PASSWORD);
    const prodMgrSession = await loginSession(baseUrl, 'prod.mgr@rollamo.test', TEST_PASSWORD);
    const operatorSession = await loginSession(baseUrl, 'shop.op@rollamo.test', TEST_PASSWORD);

    const [inspectorUser] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, 'qc.inspector@rollamo.test'))
      .limit(1);
    const [approverUser] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, 'qc.approver@rollamo.test'))
      .limit(1);
    assert.ok(inspectorUser && approverUser);

    const [plan] = await db
      .select()
      .from(schema.qualityInspectionPlans)
      .where(eq(schema.qualityInspectionPlans.planCode, 'BORE-25MM'))
      .limit(1);
    assert.ok(plan);

    // Gates: one requiring calibration (true), one optional calibration (false)
    const mandatoryGateRes = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/gates', {
      gateCode: 'GATE-CALIB-REQ',
      gateName: 'Mandatory Calibration Gate',
      checkpointType: 'IN_PROCESS_PHASE',
      inspectionPlanId: plan.id,
      blocksNextPhase: true,
      requiresCalibrationCheck: true,
      requiresCocOnPass: false,
    });
    assert.equal(mandatoryGateRes.status, 201);
    const mandatoryGate = mandatoryGateRes.json.data;

    const optionalGateRes = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/gates', {
      gateCode: 'GATE-CALIB-OPT',
      gateName: 'Optional Calibration Gate',
      checkpointType: 'IN_PROCESS_PHASE',
      inspectionPlanId: plan.id,
      blocksNextPhase: true,
      requiresCalibrationCheck: false,
      requiresCocOnPass: false,
    });
    assert.equal(optionalGateRes.status, 201);
    const optionalGate = optionalGateRes.json.data;

    // Fresh calibrated equipment, no-due-date equipment, and expired equipment
    const validEqRes = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/equipment', {
      equipmentCode: 'CMM-VALID-D02',
      equipmentName: 'Valid Calibrated CMM',
      category: 'BRIDGE_CMM',
      lastCalibrationDate: '2026-01-01',
      nextDueDate: '2029-12-31',
    });
    assert.equal(validEqRes.status, 201);
    const validEq = validEqRes.json.data;

    const noDateEqRes = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/equipment', {
      equipmentCode: 'MIC-NODATE-D02',
      equipmentName: 'Uncalibrated No Due Date',
      category: 'MICROMETER',
    });
    assert.equal(noDateEqRes.status, 201);
    const noDateEq = noDateEqRes.json.data;

    const [expiredEq] = await db
      .select()
      .from(schema.qualityMeasuringEquipment)
      .where(eq(schema.qualityMeasuringEquipment.equipmentCode, 'MIC-OLD-01'))
      .limit(1);
    assert.ok(expiredEq);

    // ── D-01 Scenario 1 & D-02: Planned 20 -> Op Good 18, Op Scrap 2 -> Final QC passes 18 -> WO COMPLETED!
    const d01Wo1Res = await apiJson(baseUrl, prodMgrSession, 'POST', '/api/v1/quality/work-orders', {
      partNumberSnapshot: 'ROL-D01-S1',
      partDescriptionSnapshot: 'Operator Scrap Closure Test',
      plannedQty: 20,
      phases: [
        {
          phaseNumber: 10,
          phaseCode: 'P10-D01',
          phaseName: 'Final Turn & Inspect',
          machineId: machine.id,
          qualityGateId: mandatoryGate.id,
          checkpointType: 'FINAL_CMM',
          isFinalPhase: true,
          stages: [{ stageOrder: 1, stageCode: 'STG-1', stageName: 'Turn', isFinalStage: true }],
        },
      ],
    });
    assert.equal(d01Wo1Res.status, 201);
    const d01Wo1 = d01Wo1Res.json.data.workOrder;
    const d01P1 = d01Wo1Res.json.data.phases[0];

    await apiJson(
      baseUrl,
      operatorSession,
      'POST',
      `/api/v1/quality/work-orders/${d01Wo1.id}/phases/${d01P1.id}/stages/${d01P1.stages[0].id}/start`,
      {},
    );
    const d01Comp1 = await apiJson(
      baseUrl,
      operatorSession,
      'POST',
      `/api/v1/quality/work-orders/${d01Wo1.id}/phases/${d01P1.id}/stages/${d01P1.stages[0].id}/complete`,
      { outputGoodQty: 18, operatorScrapQty: 2, notes: '2 scrapped during facing' },
    );
    assert.equal(d01Comp1.status, 200);

    // Verify repeated stage completion is blocked (409) & scrap not double-counted
    const repeatComp = await apiJson(
      baseUrl,
      operatorSession,
      'POST',
      `/api/v1/quality/work-orders/${d01Wo1.id}/phases/${d01P1.id}/stages/${d01P1.stages[0].id}/complete`,
      { outputGoodQty: 18, operatorScrapQty: 2 },
    );
    assert.equal(repeatComp.status, 409);

    const wo1Mid = (await apiJson(baseUrl, prodMgrSession, 'GET', `/api/v1/quality/work-orders/${d01Wo1.id}`)).json.data;
    assert.equal(wo1Mid.workOrder.scrapQty, '2.000');
    assert.equal(wo1Mid.phases[0].operatorRejectedQty, '2.000');
    // Operator scrap must NOT create QC rejection ledger rows
    const opScrapRejRows = await db
      .select()
      .from(schema.qualityRejections)
      .where(eq(schema.qualityRejections.workOrderId, d01Wo1.id));
    assert.equal(opScrapRejRows.length, 0);

    const d01Insp1 = d01Comp1.json.data.inspection;

    // D-02 checks on mandatoryGate inspection:
    // Null equipmentId rejected (HTTP 400)
    assert.equal(
      (
        await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${d01Insp1.id}/measurements`, {
          samples: [
            { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: null },
          ],
        })
      ).status,
      400,
    );
    // Service-layer bypass attempt rejected
    await assert.rejects(
      qualityInspectionService.recordMeasurements(
        { userId: inspectorUser.id, organizationId: orgA.id },
        d01Insp1.id,
        {
          samples: [{ characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: null }],
        },
      ),
      /Measuring equipment/,
    );
    // No-due-date equipment rejected (409)
    assert.equal(
      (
        await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${d01Insp1.id}/measurements`, {
          samples: [
            { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: noDateEq.id },
          ],
        })
      ).status,
      409,
    );
    // Expired calibration rejected (409)
    assert.equal(
      (
        await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${d01Insp1.id}/measurements`, {
          samples: [
            { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: expiredEq.id },
          ],
        })
      ).status,
      409,
    );

    // Valid calibrated equipment succeeds (200)
    assert.equal(
      (
        await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${d01Insp1.id}/measurements`, {
          samples: [
            { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id },
            { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.0, equipmentId: validEq.id },
          ],
        })
      ).status,
      200,
    );
    assert.equal(
      (await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${d01Insp1.id}/submit`, {})).status,
      200,
    );

    // D-05 Direct SQL SUBMITTED snapshot & quantity protection
    const pgClient = await pool.connect();
    try {
      await assert.rejects(
        pgClient.query(
          `UPDATE quality_inspections SET characteristics_snapshot_json = '[]'::jsonb WHERE id = $1`,
          [d01Insp1.id],
        ),
        (err: unknown) => (err as { code?: string }).code === '23514',
      );
      await assert.rejects(
        pgClient.query(`UPDATE quality_inspections SET status = 'IN_PROGRESS' WHERE id = $1`, [d01Insp1.id]),
        (err: unknown) => (err as { code?: string }).code === '23514',
      );
    } finally {
      pgClient.release();
    }

    // Approve remaining 18 -> Work Order reaches COMPLETED with releasedGoodQty = 18.000 & scrapQty = 2.000!
    assert.equal(
      (
        await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${d01Insp1.id}/disposition`, {
          decision: 'PASS',
          acceptedQty: 18,
          reworkQty: 0,
          rejectedQty: 0,
        })
      ).status,
      200,
    );
    const wo1Done = (await apiJson(baseUrl, prodMgrSession, 'GET', `/api/v1/quality/work-orders/${d01Wo1.id}`)).json.data;
    assert.equal(wo1Done.workOrder.status, 'COMPLETED');
    assert.equal(wo1Done.workOrder.releasedGoodQty, '18.000');
    assert.equal(wo1Done.workOrder.scrapQty, '2.000');

    // ── D-01 Scenario 2: Planned 20 -> Op Good 0, Op Scrap 20 -> Phase QC_FAILED, WO COMPLETED!
    const d01Wo2Res = await apiJson(baseUrl, prodMgrSession, 'POST', '/api/v1/quality/work-orders', {
      partNumberSnapshot: 'ROL-D01-S2',
      partDescriptionSnapshot: 'Zero Good Output Full Operator Scrap',
      plannedQty: 20,
      phases: [
        {
          phaseNumber: 10,
          phaseCode: 'P10-ZERO',
          phaseName: 'Blanking',
          machineId: machine.id,
          qualityGateId: mandatoryGate.id,
          checkpointType: 'FINAL_CMM',
          isFinalPhase: true,
          stages: [{ stageOrder: 1, stageCode: 'STG-1', stageName: 'Blank', isFinalStage: true }],
        },
      ],
    });
    const d01Wo2 = d01Wo2Res.json.data.workOrder;
    const d01P2 = d01Wo2Res.json.data.phases[0];
    await apiJson(
      baseUrl,
      operatorSession,
      'POST',
      `/api/v1/quality/work-orders/${d01Wo2.id}/phases/${d01P2.id}/stages/${d01P2.stages[0].id}/start`,
      {},
    );
    const zeroGoodComp = await apiJson(
      baseUrl,
      operatorSession,
      'POST',
      `/api/v1/quality/work-orders/${d01Wo2.id}/phases/${d01P2.id}/stages/${d01P2.stages[0].id}/complete`,
      { outputGoodQty: 0, operatorScrapQty: 20 },
    );
    assert.equal(zeroGoodComp.status, 200);
    assert.equal(zeroGoodComp.json.data.handover, null);
    const wo2Done = (await apiJson(baseUrl, prodMgrSession, 'GET', `/api/v1/quality/work-orders/${d01Wo2.id}`)).json.data;
    assert.equal(wo2Done.phases[0].status, 'QC_FAILED');
    assert.equal(wo2Done.workOrder.status, 'COMPLETED');
    assert.equal(wo2Done.workOrder.scrapQty, '20.000');
    assert.equal(wo2Done.workOrder.releasedGoodQty, '0.000');

    // ── D-01 Scenario 3 & D-02 Optional Calib & D-05 quality_rejections SQL Lock & D-08B Rework Assignment:
    // Multi-stage + Multi-phase WO: Planned 20 -> P10 S1 (18 good, 2 scrap) -> P10 S2 (17 good, 1 scrap) ->
    // P10 QC (15 accept, 1 rework, 1 reject) -> Rework assign & pass 1 -> P20 (16 good, 0 scrap) -> Final QC pass 16 -> WO COMPLETED!
    const [d01ParentWo] = await db
      .select()
      .from(schema.productionWorkOrders)
      .where(eq(schema.productionWorkOrders.organizationId, orgA.id))
      .limit(1);
    assert.ok(d01ParentWo);
    const [d01WoOp10] = await db
      .insert(schema.workOrderOperations)
      .values({
        organizationId: orgA.id,
        workOrderId: d01ParentWo.id,
        operationSequence: 20,
        phaseNumber: 20,
        operationCode: 'P10-MS',
        operationName: 'Multi-Stage Turning',
        isQcRequired: true,
        isFinalOperation: false,
        status: 'LOCKED',
        eligibleInputQty: '0.000',
      })
      .returning();
    const woOpIdPhase10 = d01WoOp10.id;
    const d01Wo3Res = await apiJson(baseUrl, prodMgrSession, 'POST', '/api/v1/quality/work-orders', {
      partNumberSnapshot: 'ROL-D01-S3',
      partDescriptionSnapshot: 'Multi-Stage Multi-Phase Partial Scrap & Mix',
      plannedQty: 20,
      phases: [
        {
          phaseNumber: 10,
          phaseCode: 'P10-MS',
          phaseName: 'Multi-Stage Turning',
          machineId: machine.id,
          qualityGateId: optionalGate.id,
          checkpointType: 'IN_PROCESS_PHASE',
          isFinalPhase: false,
          authoritativeWoOperationId: woOpIdPhase10,
          stages: [
            { stageOrder: 1, stageCode: 'S1', stageName: 'Rough', isFinalStage: false },
            { stageOrder: 2, stageCode: 'S2', stageName: 'Finish', isFinalStage: true },
          ],
        },
        {
          phaseNumber: 20,
          phaseCode: 'P20-FIN',
          phaseName: 'Final CMM',
          machineId: machine.id,
          qualityGateId: optionalGate.id,
          checkpointType: 'FINAL_CMM',
          isFinalPhase: true,
          stages: [{ stageOrder: 1, stageCode: 'S1', stageName: 'Final', isFinalStage: true }],
        },
      ],
    });
    assert.equal(d01Wo3Res.status, 201);
    const d01Wo3 = d01Wo3Res.json.data.workOrder;
    const [mP10, mP20] = d01Wo3Res.json.data.phases;

    // D-04 contract check: mapOperationRefToQualityPhase resolves org-scoped & blocks cross-org
    const adapter = qualityProductionBridgeService.createIntegrationContractAdapter({
      ownershipMode: 'TRANSITIONAL_BRIDGE',
    });
    const mappedPhase = await adapter.mapOperationRefToQualityPhase({
      organizationId: orgA.id,
      authoritativeWoOperationId: woOpIdPhase10,
    });
    assert.ok(mappedPhase);
    assert.equal(mappedPhase.phaseId, mP10.id);
    assert.equal(mappedPhase.workOrderId, d01Wo3.id);
    assert.equal(
      await adapter.mapOperationRefToQualityPhase({
        organizationId: orgB.id,
        authoritativeWoOperationId: woOpIdPhase10,
      }),
      null,
    );

    // P10 S1 (18 good, 2 scrap) -> P10 S2 (17 good, 1 scrap)
    await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${d01Wo3.id}/phases/${mP10.id}/stages/${mP10.stages[0].id}/start`, {});
    await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${d01Wo3.id}/phases/${mP10.id}/stages/${mP10.stages[0].id}/complete`, { outputGoodQty: 18, operatorScrapQty: 2 });
    await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${d01Wo3.id}/phases/${mP10.id}/stages/${mP10.stages[1].id}/start`, {});
    const p10S2Comp = await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${d01Wo3.id}/phases/${mP10.id}/stages/${mP10.stages[1].id}/complete`, { outputGoodQty: 17, operatorScrapQty: 1 });
    const insp3P10 = p10S2Comp.json.data.inspection;

    // Optional calibration gate permits null equipmentId (200)
    assert.equal(
      (
        await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${insp3P10.id}/measurements`, {
          samples: [
            { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: null },
            { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.05, equipmentId: null },
          ],
        })
      ).status,
      200,
    );
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${insp3P10.id}/submit`, {});
    const disp3 = await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${insp3P10.id}/disposition`, {
      decision: 'PARTIAL_ACCEPT',
      acceptedQty: 15,
      reworkQty: 1,
      rejectedQty: 1,
      reworkInstructions: 'Re-finish 1 bore',
      rejectionReasonCode: 'UNDERSIZE_1',
      rejectionReasonDescription: '1 piece below min bore',
    });
    assert.equal(disp3.status, 200);
    const rwOrderId = disp3.json.data.reworkOrderId;

    // D-05 Direct SQL test: quality_rejections UPDATE and DELETE MUST fail with ERRCODE 23514
    const [rejRow] = await db
      .select()
      .from(schema.qualityRejections)
      .where(eq(schema.qualityRejections.workOrderId, d01Wo3.id))
      .limit(1);
    assert.ok(rejRow);
    const rejClient = await pool.connect();
    try {
      await assert.rejects(
        rejClient.query(`UPDATE quality_rejections SET rejected_qty = '999.000' WHERE id = $1`, [rejRow.id]),
        (err: unknown) => (err as { code?: string }).code === '23514',
      );
      await assert.rejects(
        rejClient.query(`DELETE FROM quality_rejections WHERE id = $1`, [rejRow.id]),
        (err: unknown) => (err as { code?: string }).code === '23514',
      );
    } finally {
      rejClient.release();
    }

    // D-08B: Assign & Start Rework with active employee vs inactive employee
    const [activeEmp] = await db
      .insert(schema.employeeProfiles)
      .values({
        employeeCode: 'EMP-RW-01',
        firstName: 'Karan',
        lastName: 'Mehta',
        designation: 'CNC Setter',
        department: 'Production',
        employmentStatus: 'ACTIVE',
        isActive: true,
      })
      .returning();
    const [inactiveEmp] = await db
      .insert(schema.employeeProfiles)
      .values({
        employeeCode: 'EMP-RW-99',
        firstName: 'Former',
        lastName: 'Worker',
        employmentStatus: 'TERMINATED',
        isActive: false,
      })
      .returning();

    assert.equal(
      (
        await apiJson(baseUrl, prodMgrSession, 'POST', `/api/v1/quality/rework-orders/${rwOrderId}/start`, {
          assignedEmployeeId: inactiveEmp.id,
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await apiJson(baseUrl, prodMgrSession, 'POST', `/api/v1/quality/rework-orders/${rwOrderId}/start`, {
          assignedEmployeeId: activeEmp.id,
        })
      ).status,
      200,
    );
    const rwListRes = await apiJson(baseUrl, prodMgrSession, 'GET', '/api/v1/quality/rework-orders?page=1&limit=30');
    const assignedRw = rwListRes.json.data.find((x: { id: string }) => x.id === rwOrderId);
    assert.equal(assignedRw.assignedEmployeeCode, 'EMP-RW-01');
    assert.equal(assignedRw.assignedEmployeeName, 'Karan Mehta');

    const rwDoneRes = await apiJson(
      baseUrl,
      prodMgrSession,
      'POST',
      `/api/v1/quality/rework-orders/${rwOrderId}/complete`,
      { completedReworkQty: 1, scrapDuringReworkQty: 0 },
    );
    const ri3 = rwDoneRes.json.data.reinspection;
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${ri3.id}/measurements`, {
      samples: [
        { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: null },
        { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.0, equipmentId: null },
      ],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${ri3.id}/submit`, {});
    await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${ri3.id}/disposition`, {
      decision: 'PASS',
      acceptedQty: 1,
      reworkQty: 0,
      rejectedQty: 0,
    });

    // Finish Phase 20 with 16 units
    await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${d01Wo3.id}/phases/${mP20.id}/stages/${mP20.stages[0].id}/start`, {});
    const p20Comp = await apiJson(baseUrl, operatorSession, 'POST', `/api/v1/quality/work-orders/${d01Wo3.id}/phases/${mP20.id}/stages/${mP20.stages[0].id}/complete`, { outputGoodQty: 16, operatorScrapQty: 0 });
    const p20Insp = p20Comp.json.data.inspection;
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${p20Insp.id}/measurements`, {
      samples: [
        { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: null },
        { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.0, equipmentId: null },
      ],
    });
    await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${p20Insp.id}/submit`, {});
    await apiJson(baseUrl, approverSession, 'POST', `/api/v1/quality/inspections/${p20Insp.id}/disposition`, {
      decision: 'PASS',
      acceptedQty: 16,
      reworkQty: 0,
      rejectedQty: 0,
    });

    const wo3Done = (await apiJson(baseUrl, prodMgrSession, 'GET', `/api/v1/quality/work-orders/${d01Wo3.id}`)).json.data;
    assert.equal(wo3Done.workOrder.status, 'COMPLETED');
    assert.equal(wo3Done.workOrder.releasedGoodQty, '16.000');
    assert.equal(wo3Done.workOrder.scrapQty, '4.000');
    assert.equal(wo3Done.workOrder.reworkPendingQty, '0.000');

    // D-02 Regression Check: recordMeasurements with calibrated validEq -> flag validEq OUT_OF_TOLERANCE BEFORE submit -> blocks submit (409)!
    const standaloneInspRes = await apiJson(baseUrl, inspectorSession, 'POST', '/api/v1/quality/inspections', {
      inspectionType: 'INCOMING_RAW_MATERIAL',
      checkpointType: 'INCOMING_RAW_MATERIAL',
      qualityGateId: mandatoryGate.id,
      inspectedQty: 5,
    });
    assert.equal(standaloneInspRes.status, 201);
    const standaloneInsp = standaloneInspRes.json.data;
    assert.equal(
      (
        await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${standaloneInsp.id}/measurements`, {
          samples: [
            { characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 25.0, equipmentId: validEq.id },
            { characteristicSequence: 1, sampleIndex: 2, measuredNumericValue: 25.0, equipmentId: validEq.id },
          ],
        })
      ).status,
      200,
    );
    const flagValidRes = await apiJson(
      baseUrl,
      inspectorSession,
      'POST',
      `/api/v1/quality/equipment/${validEq.id}/flag-status`,
      { status: 'OUT_OF_TOLERANCE', reason: 'Post-audit calibration failure check', impactLookbackDays: 30 },
    );
    assert.equal(flagValidRes.status, 200);
    assert.equal(
      (await apiJson(baseUrl, inspectorSession, 'POST', `/api/v1/quality/inspections/${standaloneInsp.id}/submit`, {})).status,
      409,
    );

    // D-07 Final Contract Verification: enforce canonical qc_calibration_impact_status outcomes
    // Reject non-canonical 'NO_IMPACT' and initial 'PENDING_REVIEW' via Zod validation (400),
    // and accept all three canonical terminal outcomes: CONTAINED, REINSPECTED, CLEARED.
    const impactListRes = await apiJson(
      baseUrl,
      inspectorSession,
      'GET',
      '/api/v1/quality/calibration/impact-reviews',
    );
    assert.equal(impactListRes.status, 200);
    const pendingReviews = (
      impactListRes.json.data as Array<{ review: { id: string; status: string } }>
    ).filter((r) => r.review.status === 'PENDING_REVIEW');
    assert.ok(pendingReviews.length >= 3, 'Expected at least 3 pending calibration impact reviews');

    assert.equal(
      (
        await apiJson(
          baseUrl,
          inspectorSession,
          'POST',
          `/api/v1/quality/calibration/impact-reviews/${pendingReviews[0].review.id}/resolve`,
          { status: 'NO_IMPACT', resolutionNotes: 'Attempted non-canonical NO_IMPACT outcome' },
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await apiJson(
          baseUrl,
          inspectorSession,
          'POST',
          `/api/v1/quality/calibration/impact-reviews/${pendingReviews[0].review.id}/resolve`,
          { status: 'PENDING_REVIEW', resolutionNotes: 'Cannot resolve back to PENDING_REVIEW' },
        )
      ).status,
      400,
    );

    const canonicalOutcomes: Array<{ status: 'CONTAINED' | 'REINSPECTED' | 'CLEARED'; notes: string }> = [
      { status: 'CONTAINED', notes: 'Affected batch quarantined in containment hold area' },
      { status: 'REINSPECTED', notes: 'Historical lot reinspected using calibrated CMM-02' },
      { status: 'CLEARED', notes: 'Drift within guard band; lot verified and cleared' },
    ];
    for (let i = 0; i < canonicalOutcomes.length; i += 1) {
      const targetId = pendingReviews[i].review.id;
      const spec = canonicalOutcomes[i];
      const res = await apiJson(
        baseUrl,
        inspectorSession,
        'POST',
        `/api/v1/quality/calibration/impact-reviews/${targetId}/resolve`,
        { status: spec.status, resolutionNotes: spec.notes },
      );
      assert.equal(res.status, 200);
      assert.equal(res.json.data.status, spec.status);
      assert.equal(res.json.data.resolutionNotes, spec.notes);
      assert.equal(res.json.data.reviewedByUserId, inspectorUser.id);
    }

    const reportsRes = await apiJson(baseUrl, approverSession, 'GET', '/api/v1/reports/categories/quality');
    assert.equal(reportsRes.status, 200);
    const kpiKeys = (reportsRes.json.data.kpis as Array<{ key: string; value: number }>).map((k) => k.key);
    assert.ok(kpiKeys.includes('overdue_capas_count'));
    assert.ok(kpiKeys.includes('operator_scrap_qty'));
    const opScrapKpi = (reportsRes.json.data.kpis as Array<{ key: string; value: number }>).find(
      (k) => k.key === 'operator_scrap_qty',
    );
    assert.ok((opScrapKpi?.value ?? 0) >= 25);
  });
});
