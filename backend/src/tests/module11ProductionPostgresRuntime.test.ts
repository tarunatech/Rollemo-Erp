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
const TEST_PASSWORD = 'Rollamo#Module11!2026';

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
  const headers =
    (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
  for (const raw of headers) {
    const first = raw.split(';')[0] ?? '';
    const idx = first.indexOf('=');
    if (idx > 0) {
      cookies[first.slice(0, idx).trim()] = decodeURIComponent(first.slice(idx + 1).trim());
    }
  }
  return cookies;
}

async function loginSession(
  baseUrl: string,
  email: string,
  password: string,
): Promise<HttpSession> {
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
  return { status: res.status, json, headers: res.headers, rawText: text };
}

before(async () => {
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-m11-pg-'));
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

  assert.ok(
    files.some((f) => f === '0029_phase11_work_orders_shop_floor.sql'),
    'Migration 0029_phase11_work_orders_shop_floor.sql must exist',
  );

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
      const pids = targetKeys
        .map((k) => permIdByKey.get(k))
        .filter((id): id is string => Boolean(id));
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
    execFileSync('pg_ctl', ['-D', ctx.pgDir, '-m', 'immediate', '-w', 'stop'], {
      stdio: 'ignore',
    });
  } catch {
    // ignore stop failure
  }
  await fs.rm(ctx.baseTempDir, { recursive: true, force: true }).catch(() => {});
});

describe('Module 11 Work Orders & Shop Floor End-to-End PostgreSQL Runtime', () => {
  it('enforces full Work Order lifecycle, frozen routing snapshot, skill & maintenance holds, idempotent entries, mandatory Module 18 per-phase QC gates (partial/rework/held/COC), DB trigger guards, documents, Dashboard & Reports', async () => {
    assert.ok(ctx);
    const { db, pool, baseUrl } = ctx;

    // 1. Seed Primary Organization & Role Users
    const [org] = await db
      .insert(schema.organizations)
      .values({
        name: 'Rollamo Precision Manufacturing',
        legalName: 'Rollamo Precision Pvt Ltd',
        code: 'ROL-11',
        timezone: 'Asia/Kolkata',
        isActive: true,
      })
      .returning();

    const pwHash = await argon2.hash(TEST_PASSWORD);
    const [prodMgr, opUser, qcInspector, qcHead, salesDir] = await db
      .insert(schema.users)
      .values([
        { email: 'pm.m11@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
        { email: 'op.m11@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
        { email: 'qcinsp.m11@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
        { email: 'qchead.m11@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
        { email: 'sales.m11@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
      ])
      .returning();

    const allRoles = await db.select().from(schema.roles);
    const roleIdByCode = new Map(allRoles.map((r) => [r.code, r.id]));
    await db.insert(schema.userRoles).values([
      { userId: prodMgr.id, roleId: roleIdByCode.get('PRODUCTION_MANAGER')! },
      { userId: opUser.id, roleId: roleIdByCode.get('OPERATOR')! },
      { userId: qcInspector.id, roleId: roleIdByCode.get('QUALITY_HEAD')! },
      { userId: qcHead.id, roleId: roleIdByCode.get('QUALITY_HEAD')! },
      { userId: salesDir.id, roleId: roleIdByCode.get('SALES_DIRECTOR')! },
    ]);

    const pmSess = await loginSession(baseUrl, 'pm.m11@rollamo.test', TEST_PASSWORD);
    const opSess = await loginSession(baseUrl, 'op.m11@rollamo.test', TEST_PASSWORD);
    const qcInspSess = await loginSession(baseUrl, 'qcinsp.m11@rollamo.test', TEST_PASSWORD);
    const qcHeadSess = await loginSession(baseUrl, 'qchead.m11@rollamo.test', TEST_PASSWORD);
    const salesSess = await loginSession(baseUrl, 'sales.m11@rollamo.test', TEST_PASSWORD);

    // 2. Seed Employees, Shift, Verified vs Expired Skills
    const [qualifiedEmp, unqualifiedEmp] = await db
      .insert(schema.employeeProfiles)
      .values([
        {
          employeeCode: 'EMP-M11-Q',
          firstName: 'Qualified',
          lastName: 'Setter',
          department: 'Production',
          designation: 'CNC Machinist',
          employmentStatus: 'ACTIVE',
          isActive: true,
          userId: opUser.id,
        },
        {
          employeeCode: 'EMP-M11-NQ',
          firstName: 'Trainee',
          lastName: 'Helper',
          department: 'Production',
          designation: 'Apprentice',
          employmentStatus: 'ACTIVE',
          isActive: true,
        },
      ])
      .returning();

    const [shiftDef] = await db
      .insert(schema.shiftDefinitions)
      .values({
        shiftCode: 'M11-MORN',
        shiftName: 'Morning Shift',
        category: 'MORNING',
        isActive: true,
        createdBy: prodMgr.id,
      })
      .returning();

    const [shiftRev] = await db
      .insert(schema.shiftDefinitionRevisions)
      .values({
        shiftDefinitionId: shiftDef.id,
        revisionNumber: 1,
        status: 'ACTIVE',
        startTime: '07:00:00',
        endTime: '15:00:00',
        isOvernight: false,
        timezone: 'Asia/Kolkata',
        grossDurationMinutes: 480,
        paidBreakMinutes: 0,
        unpaidBreakMinutes: 0,
        netWorkingMinutes: 480,
        effectiveFrom: '2026-01-01',
        changeReason: 'Initial Morning shift schedule',
        createdBy: prodMgr.id,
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
        calendarName: 'Main Plant Shift Calendar',
        isDefault: true,
        timezone: 'Asia/Kolkata',
        effectiveFrom: '2026-01-01',
        isActive: true,
        createdBy: prodMgr.id,
      })
      .returning();

    await db.insert(schema.shiftCalendarShiftSchedules).values({
      calendarId: shiftCal.id,
      shiftDefinitionId: shiftDef.id,
      effectiveFrom: '2026-01-01',
      reason: 'Default Morning shift operating schedule',
      isActive: true,
      createdBy: prodMgr.id,
    });

    await db.insert(schema.employeeShiftAssignments).values({
      employeeId: qualifiedEmp.id,
      shiftDefinitionId: shiftDef.id,
      calendarId: shiftCal.id,
      effectiveFrom: '2026-01-01',
      status: 'ACTIVE',
      assignmentReason: 'Primary CNC Turning morning operator',
      createdBy: prodMgr.id,
    });

    const [skillCat] = await db
      .insert(schema.skillCategories)
      .values({
        categoryCode: 'CNC_OPS',
        categoryName: 'CNC Machining Operations',
        displayOrder: 1,
        isActive: true,
      })
      .returning();
    const [scale] = await db
      .insert(schema.skillProficiencyScales)
      .values({
        scaleCode: 'STD_1_4',
        scaleName: 'Standard 1-4',
        isDefault: true,
        isActive: true,
      })
      .returning();
    const [lvl2] = await db
      .insert(schema.skillProficiencyLevels)
      .values({
        scaleId: scale.id,
        levelRank: 2,
        levelCode: 'L2',
        levelName: 'Certified Operator',
        isActive: true,
      })
      .returning();
    const [turnSkill] = await db
      .insert(schema.skillDefinitions)
      .values({
        skillCode: 'SK-TURN-11',
        skillName: 'Precision Turning',
        categoryId: skillCat.id,
        proficiencyScaleId: scale.id,
        isActive: true,
      })
      .returning();

    const [skQ, skNq] = await db
      .insert(schema.employeeSkills)
      .values([
        {
          employeeId: qualifiedEmp.id,
          skillId: turnSkill.id,
          proficiencyLevelId: lvl2.id,
          assessmentDate: '2026-01-10',
          expiryDate: '2029-12-31',
          status: 'DRAFT',
          createdBy: opUser.id,
          updatedBy: opUser.id,
        },
        {
          employeeId: unqualifiedEmp.id,
          skillId: turnSkill.id,
          proficiencyLevelId: lvl2.id,
          assessmentDate: '2024-01-10',
          expiryDate: '2025-01-10', // EXPIRED!
          status: 'DRAFT',
          createdBy: opUser.id,
          updatedBy: opUser.id,
        },
      ])
      .returning();

    for (const skRow of [skQ, skNq]) {
      await db
        .update(schema.employeeSkills)
        .set({
          status: 'PENDING_VERIFICATION',
          submittedBy: opUser.id,
          submittedAt: new Date(),
          submissionNotes: 'Submitted for shop-floor qualification',
          updatedBy: opUser.id,
        })
        .where(eq(schema.employeeSkills.id, skRow.id));

      await db
        .update(schema.employeeSkills)
        .set({
          status: 'VERIFIED',
          verifiedBy: prodMgr.id,
          verifiedAt: new Date(),
          verificationReason: 'Shop-floor verification complete',
          updatedBy: prodMgr.id,
        })
        .where(eq(schema.employeeSkills.id, skRow.id));
    }

    // 3. Seed Customer, Quotation, Confirmed Sales Order, Draft Sales Order, Part, Active BOM
    const [cust] = await db
      .insert(schema.customers)
      .values({
        customerCode: 'CUST-M11-01',
        name: 'Rollamo OEM Motors',
        isActive: true,
        createdBy: prodMgr.id,
      })
      .returning();

    const nowTs = new Date('2026-12-05T10:00:00Z');
    const [quoteAcc] = await db
      .insert(schema.quotationHeaders)
      .values({
        organizationId: org.id,
        customerId: cust.id,
        quotationNumber: 'QTN-M11-001',
        revisionNumber: 1,
        displayNumber: 'QTN-M11-001-R1',
        status: 'ACCEPTED',
        issueDate: '2026-12-01',
        validUntil: '2027-01-31',
        issuedAt: nowTs,
        acceptedAt: nowTs,
        customerNameSnapshot: cust.name,
        issuerLegalNameSnapshot: org.legalName,
        grandTotal: '125000.0000',
        exchangeRateToInr: '1.000000',
        calculationHash: 'e'.repeat(64),
        createdBy: prodMgr.id,
      })
      .returning();

    const [confirmedSo, draftSo] = await db
      .insert(schema.salesOrderHeaders)
      .values([
        {
          organizationId: org.id,
          customerId: cust.id,
          quotationId: quoteAcc.id,
          salesOrderNumber: 'SO-M11-CONF',
          currentRevisionNumber: 1,
          displayNumber: 'SO-M11-CONF-R1',
          status: 'CONFIRMED',
          orderDate: '2026-12-05',
          customerPoNumber: 'PO-OEM-M11',
          customerPoDate: '2026-12-05',
          submittedAt: nowTs,
          approvedAt: nowTs,
          confirmedAt: nowTs,
          quotationNumberSnapshot: quoteAcc.quotationNumber,
          quotationRevisionSnapshot: 1,
          quotationDisplayNumberSnapshot: quoteAcc.displayNumber,
          quotationCalculationHashSnapshot: 'e'.repeat(64),
          customerNameSnapshot: cust.name,
          issuerLegalNameSnapshot: org.legalName,
          grandTotal: '125000.0000',
          exchangeRateToInr: '1.000000',
          calculationHash: 'f'.repeat(64),
          createdBy: prodMgr.id,
        },
        {
          organizationId: org.id,
          customerId: cust.id,
          quotationId: quoteAcc.id,
          salesOrderNumber: 'SO-M11-DRAFT',
          currentRevisionNumber: 1,
          displayNumber: 'SO-M11-DRAFT-R1',
          status: 'DRAFT',
          orderDate: '2026-12-06',
          quotationNumberSnapshot: quoteAcc.quotationNumber,
          quotationRevisionSnapshot: 1,
          quotationDisplayNumberSnapshot: quoteAcc.displayNumber,
          quotationCalculationHashSnapshot: 'e'.repeat(64),
          customerNameSnapshot: cust.name,
          issuerLegalNameSnapshot: org.legalName,
          grandTotal: '50000.0000',
          exchangeRateToInr: '1.000000',
          calculationHash: 'a'.repeat(64),
          createdBy: prodMgr.id,
        },
      ])
      .returning();

    const [rawMat] = await db
      .insert(schema.rawMaterials)
      .values({
        materialGrade: 'EN19 Steel',
        materialNumber: 'RM-EN19-11',
        isActive: true,
        createdBy: prodMgr.id,
      })
      .returning();
    const [rawSize] = await db
      .insert(schema.rawMaterialSizes)
      .values({
        rawMaterialId: rawMat.id,
        sizeLabel: 'DIA 40MM',
        normalizedSize: 'DIA40MM',
        isActive: true,
        createdBy: prodMgr.id,
      })
      .returning();
    const [part] = await db
      .insert(schema.parts)
      .values({
        partNumber: 'M11-SHAFT-40',
        partDescription: 'Precision Precision Rotor Shaft 40mm',
        itemType: 'MANUFACTURED',
        uom: 'NOS',
        rawMaterialId: rawMat.id,
        rawMaterialSizeId: rawSize.id,
        weightPerPieceKg: '1.2500',
        isActive: true,
        createdBy: prodMgr.id,
      })
      .returning();

    const { bomHdr } = await db.transaction(async (tx) => {
      const [hdr] = await tx
        .insert(schema.bomHeaders)
        .values({
          bomNumber: 'BOM-M11-SHAFT',
          parentPartId: part.id,
          isActive: true,
          createdBy: prodMgr.id,
        })
        .returning();
      const [rev] = await tx
        .insert(schema.bomRevisions)
        .values({
          bomId: hdr.id,
          revisionNumber: 1,
          status: 'ACTIVE',
          effectiveFrom: '2026-01-01',
          activatedBy: prodMgr.id,
          activatedAt: new Date(),
          createdBy: prodMgr.id,
        })
        .returning();
      await tx
        .update(schema.bomHeaders)
        .set({ activeRevisionId: rev.id })
        .where(eq(schema.bomHeaders.id, hdr.id));
      return { bomHdr: hdr };
    });

    // 4. Machines (Turning OK, CMM/Grinding OK, Maintenance Hold Machine)
    const [catTurn] = await db
      .select()
      .from(schema.machineCategories)
      .where(eq(schema.machineCategories.code, 'CNC_TURNING'))
      .limit(1);
    assert.ok(catTurn);

    const [machOk1, machOk2, machHeld] = await db
      .insert(schema.machines)
      .values([
        {
          machineCode: 'CNC-T11-OK',
          machineName: 'Production CNC Lathe',
          categoryId: catTurn.id,
          status: 'IDLE',
          isActive: true,
        },
        {
          machineCode: 'CNC-T11-FIN',
          machineName: 'Finish Grinding / CMM Cell',
          categoryId: catTurn.id,
          status: 'IDLE',
          isActive: true,
        },
        {
          machineCode: 'CNC-T11-HOLD',
          machineName: 'Blocked Maintenance Lathe',
          categoryId: catTurn.id,
          status: 'BREAKDOWN',
          isActive: true,
        },
      ])
      .returning();

    await db.insert(schema.machineMaintenanceOrders).values({
      ticketNumber: 'MNT-2026-1101',
      machineId: machHeld.id,
      maintenanceType: 'CORRECTIVE',
      severity: 'HIGH',
      status: 'REPORTED',
      title: 'Hydraulic chuck pressure loss',
      reportedByUserId: prodMgr.id,
      blockingHoldActive: true,
    });

    // 5. Setup Module 18 Calibrated Gauge, In-Process Plan + Final CMM Plan (requiresCocOnPass=true) & Gates
    const eqRes = await apiJson(baseUrl, qcHeadSess, 'POST', '/api/v1/quality/equipment', {
      equipmentCode: 'MIC-M11-01',
      equipmentName: 'Mitutoyo Bore Micrometer',
      category: 'MICROMETER',
      lastCalibrationDate: '2026-01-01',
      nextDueDate: '2029-12-31',
    });
    assert.equal(eqRes.status, 201);
    const gauge = eqRes.json.data;

    const inProcPlanRes = await apiJson(baseUrl, qcHeadSess, 'POST', '/api/v1/quality/plans', {
      planCode: 'M11-TURN-OD',
      title: 'Turning OD Tolerance',
      checkpointType: 'IN_PROCESS_PHASE',
      characteristics: [
        {
          sequenceNumber: 1,
          characteristicName: 'Rough OD',
          dataType: 'NUMERIC',
          criticality: 'CRITICAL',
          nominalValue: 40.0,
          lowerLimit: 39.95,
          upperLimit: 40.05,
          uom: 'mm',
          requiredSampleCount: 1,
        },
      ],
    });
    assert.equal(inProcPlanRes.status, 201);

    const finalPlanRes = await apiJson(baseUrl, qcHeadSess, 'POST', '/api/v1/quality/plans', {
      planCode: 'M11-FINAL-CMM',
      title: 'Final CMM Inspection',
      checkpointType: 'FINAL_CMM',
      characteristics: [
        {
          sequenceNumber: 1,
          characteristicName: 'Final Journal Runout',
          dataType: 'NUMERIC',
          criticality: 'CRITICAL',
          nominalValue: 40.0,
          lowerLimit: 39.98,
          upperLimit: 40.02,
          uom: 'mm',
          requiredSampleCount: 1,
        },
      ],
    });
    assert.equal(finalPlanRes.status, 201);

    const gate1Res = await apiJson(baseUrl, qcHeadSess, 'POST', '/api/v1/quality/gates', {
      gateCode: 'GATE-M11-TURN',
      gateName: 'Mandatory Turning Gate',
      checkpointType: 'IN_PROCESS_PHASE',
      inspectionPlanId: inProcPlanRes.json.data.id,
      requiresCalibrationCheck: true,
      requiresCocOnPass: false,
    });
    assert.equal(gate1Res.status, 201);

    const gate2Res = await apiJson(baseUrl, qcHeadSess, 'POST', '/api/v1/quality/gates', {
      gateCode: 'GATE-M11-FINAL',
      gateName: 'Final CMM COC Gate',
      checkpointType: 'FINAL_CMM',
      inspectionPlanId: finalPlanRes.json.data.id,
      requiresCalibrationCheck: true,
      requiresCocOnPass: true,
    });
    assert.equal(gate2Res.status, 201);

    // 6. Create & Activate 2-Operation Manufacturing Routing via API
    const createRtgRes = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/routings', {
      routingName: 'Rotor Shaft 2-Stage Routing',
      partId: part.id,
      bomId: bomHdr.id,
      isDefaultForPart: true,
    });
    assert.equal(createRtgRes.status, 201);
    const rtgId = createRtgRes.json.data.routing.id;
    const rev1Id = createRtgRes.json.data.revisions[0].id;

    const addOp10Res = await apiJson(
      baseUrl,
      pmSess,
      'POST',
      `/api/v1/routings/${rtgId}/revisions/${rev1Id}/operations`,
      {
        operationSequence: 10,
        operationCode: 'OP10-TURN',
        operationName: 'CNC Turning Rough & Semi',
        workInstructions: 'Mount on collet chuck, turn 40.00mm journal',
        machineCategoryId: catTurn.id,
        setupTime: 20,
        cycleTime: 4,
        timeUnit: 'MINUTES',
        expectedOutputBasis: 'PER_PIECE',
        expectedOutputQty: 12,
        checkpointType: 'IN_PROCESS_PHASE',
        qualityGateId: gate1Res.json.data.id,
        inspectionPlanId: inProcPlanRes.json.data.id,
        eligibleMachines: [
          { machineId: machOk1.id, isPreferred: true },
          { machineId: machHeld.id, isPreferred: false },
        ],
        requiredSkills: [
          { skillId: turnSkill.id, minimumLevelId: lvl2.id, isMandatory: true },
        ],
      },
    );
    assert.equal(addOp10Res.status, 201);

    const addOp20Res = await apiJson(
      baseUrl,
      pmSess,
      'POST',
      `/api/v1/routings/${rtgId}/revisions/${rev1Id}/operations`,
      {
        operationSequence: 20,
        operationCode: 'OP20-FINAL',
        operationName: 'Finish & Final CMM Verification',
        machineCategoryId: catTurn.id,
        setupTime: 10,
        cycleTime: 2,
        timeUnit: 'MINUTES',
        expectedOutputBasis: 'PER_PIECE',
        expectedOutputQty: 20,
        dependsOnOperationSequence: 10,
        checkpointType: 'FINAL_CMM',
        qualityGateId: gate2Res.json.data.id,
        inspectionPlanId: finalPlanRes.json.data.id,
        eligibleMachines: [{ machineId: machOk2.id, isPreferred: true }],
      },
    );
    assert.equal(addOp20Res.status, 201);

    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/routings/${rtgId}/revisions/${rev1Id}/submit`, {})).status,
      200,
    );
    // Super Admin or second PM/approver approves; seed superadmin or have qcHead approve? PRODUCTION_MANAGER has routing.revisions.approve
    // Note self-approval block -> create a second PM or use a user with routing.revisions.approve. Wait: create second SUPER_ADMIN quick:
    const [approverUser] = await db
      .insert(schema.users)
      .values({ email: 'approver.m11@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' })
      .returning();
    await db
      .insert(schema.userRoles)
      .values({ userId: approverUser.id, roleId: roleIdByCode.get('SUPER_ADMIN')! });
    const appSess = await loginSession(baseUrl, 'approver.m11@rollamo.test', TEST_PASSWORD);

    const appRevRes = await apiJson(
      baseUrl,
      appSess,
      'POST',
      `/api/v1/routings/${rtgId}/revisions/${rev1Id}/approve`,
      { approvalNotes: 'Approved for Module 11 E2E production', activate: true },
    );
    assert.equal(appRevRes.status, 200);
    assert.equal(appRevRes.json.data.status, 'ACTIVE');

    // 7. RBAC & Commercial Lineage Validations
    const draftSoReject = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/production/work-orders', {
      sourceType: 'SALES_ORDER',
      salesOrderId: draftSo.id,
      partId: part.id,
      routingId: rtgId,
      plannedQty: 50,
    });
    assert.equal(draftSoReject.status, 409, 'DRAFT sales order cannot instantiate Work Order');

    const opCreateDenied = await apiJson(baseUrl, opSess, 'POST', '/api/v1/production/work-orders', {
      sourceType: 'STOCK_REPLENISHMENT',
      partId: part.id,
      routingId: rtgId,
      plannedQty: 25,
    });
    assert.equal(opCreateDenied.status, 403, 'OPERATOR cannot create Work Orders');

    const salesReadDenied = await apiJson(baseUrl, salesSess, 'GET', '/api/v1/production/work-orders');
    assert.equal(salesReadDenied.status, 403, 'SALES_DIRECTOR cannot read production queue');

    // 8. Create Work Order in DRAFT from CONFIRMED Sales Order (100 NOS)
    const createWoRes = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/production/work-orders', {
      sourceType: 'SALES_ORDER',
      salesOrderId: confirmedSo.id,
      partId: part.id,
      routingId: rtgId,
      routingRevisionId: rev1Id,
      plannedQty: 100,
      priority: 'HIGH',
      lotNumber: 'LOT-M11-100',
      plannedStartDate: '2026-12-10',
      plannedDueDate: '2026-12-28',
    });
    assert.equal(createWoRes.status, 201);
    const woDetail = createWoRes.json.data;
    const woId = woDetail.workOrder.id;
    assert.equal(woDetail.workOrder.status, 'DRAFT');
    assert.equal(woDetail.operations.length, 2);
    assert.equal(woDetail.operations[0].status, 'LOCKED');
    assert.equal(woDetail.operations[1].status, 'LOCKED');

    const op1Id = woDetail.operations[0].id;
    const op2Id = woDetail.operations[1].id;

    // Also verify Module 8 instantiate-production delegates cleanly to authoritative Module 11
    const bridgeInstRes = await apiJson(
      baseUrl,
      pmSess,
      'POST',
      `/api/v1/routings/${rtgId}/instantiate-production`,
      { plannedQty: 15, lotNumber: 'LOT-BRIDGE-SYNC' },
    );
    assert.equal(bridgeInstRes.status, 201);
    assert.ok(bridgeInstRes.json.data.authoritativeWorkOrder?.id);
    assert.equal(bridgeInstRes.json.data.workOrder.ownershipMode, 'MODULE_11_AUTHORITATIVE');

    // Verify CANNOT start op on DRAFT WO
    const startDraftDenied = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${woId}/operations/${op1Id}/start`,
      {},
    );
    assert.equal(startDraftDenied.status, 409);

    // Release WO -> Hold -> Resume cycle
    assert.equal(
      (await apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${woId}/release`, {})).status,
      403,
      'OPERATOR cannot release Work Orders',
    );
    const relRes = await apiJson(
      baseUrl,
      pmSess,
      'POST',
      `/api/v1/production/work-orders/${woId}/release`,
      {},
    );
    assert.equal(relRes.status, 200);
    assert.equal(relRes.json.data.workOrder.status, 'RELEASED');
    assert.equal(relRes.json.data.operations[0].status, 'READY');
    assert.equal(Number(relRes.json.data.operations[0].eligibleInputQty), 100);
    assert.equal(relRes.json.data.operations[1].status, 'LOCKED');

    const holdRes = await apiJson(
      baseUrl,
      pmSess,
      'POST',
      `/api/v1/production/work-orders/${woId}/hold`,
      { reason: 'Fixture calibration check before batch start' },
    );
    assert.equal(holdRes.status, 200);
    assert.equal(holdRes.json.data.workOrder.status, 'ON_HOLD');

    const resumeRes = await apiJson(
      baseUrl,
      pmSess,
      'POST',
      `/api/v1/production/work-orders/${woId}/resume`,
      { reason: 'Fixture calibration check cleared' },
    );
    assert.equal(resumeRes.status, 200);
    assert.equal(resumeRes.json.data.workOrder.status, 'RELEASED');

    // 9. Maintenance Hold & Skill Matrix Gate Enforcement
    const badMaintAssign = await apiJson(
      baseUrl,
      pmSess,
      'PATCH',
      `/api/v1/production/work-orders/${woId}/operations/${op1Id}/assign`,
      { machineId: machHeld.id },
    );
    assert.equal(badMaintAssign.status, 409, 'Maintenance-held machine must be blocked');

    const expiredSkillAssign = await apiJson(
      baseUrl,
      pmSess,
      'PATCH',
      `/api/v1/production/work-orders/${woId}/operations/${op1Id}/assign`,
      { employeeId: unqualifiedEmp.id },
    );
    assert.equal(expiredSkillAssign.status, 409, 'Expired skill employee must be blocked');

    const okAssign = await apiJson(
      baseUrl,
      pmSess,
      'PATCH',
      `/api/v1/production/work-orders/${woId}/operations/${op1Id}/assign`,
      { machineId: machOk1.id, employeeId: qualifiedEmp.id },
    );
    assert.equal(okAssign.status, 200);

    // 10. Downstream Operation LOCKED Enforcement (Service + Raw PostgreSQL Trigger)
    const op2PrematureStart = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${woId}/operations/${op2Id}/start`,
      {},
    );
    assert.equal(op2PrematureStart.status, 409, 'Op 20 must stay locked prior to Op 10 QC release');

    await assert.rejects(
      () =>
        pool.query(
          `UPDATE work_order_operations SET status = 'READY', eligible_input_qty = 50 WHERE id = $1`,
          [op2Id],
        ),
      /without QC-accepted quantity|exceeds prior operation QC accepted qty/i,
    );

    await assert.rejects(
      () =>
        pool.query(
          `UPDATE work_order_operations SET is_qc_required = false WHERE id = $1`,
          [op1Id],
        ),
      /wo_ops_mandatory_qc_chk|mandatory Quality Control/i,
    );

    // 11. Operator Executes Op 10: Start -> Idempotent Production Entry (95 Good, 5 Scrap) -> Over-logging Blocked
    const startOp10 = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${woId}/operations/${op1Id}/start`,
      { notes: 'Running Morning Shift' },
    );
    assert.equal(startOp10.status, 200);
    assert.equal(startOp10.json.data.operations[0].status, 'IN_PROGRESS');

    const entry1Res = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${woId}/operations/${op1Id}/entries`,
      {
        idempotencyKey: 'm11-op10-batch1',
        goodQty: 95,
        scrapQty: 5,
        scrapReason: 'Tool tip chip on piece #42',
        setupMinutes: 20,
        runMinutes: 90,
        downtimeMinutes: 5,
        downtimeReason: 'Insert replacement',
      },
    );
    assert.equal(entry1Res.status, 201);
    assert.equal(entry1Res.json.data.idempotentReplay, false);

    // Replay same idempotencyKey -> 200 without duplicating output
    const entry1Replay = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${woId}/operations/${op1Id}/entries`,
      {
        idempotencyKey: 'm11-op10-batch1',
        goodQty: 95,
        scrapQty: 5,
        scrapReason: 'Tool tip chip on piece #42',
      },
    );
    assert.equal(entry1Replay.status, 200);
    assert.equal(entry1Replay.json.data.idempotentReplay, true);
    assert.equal(Number(entry1Replay.json.data.detail.operations[0].actualGoodQty), 95);

    // Over-logging > 100 eligible blocked
    const overLog = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${woId}/operations/${op1Id}/entries`,
      { goodQty: 1 },
    );
    assert.equal(overLog.status, 400);

    // Raw SQL immutability check on append-only production entries & history
    const entryId = entry1Res.json.data.entry.id;
    await assert.rejects(
      () => pool.query(`UPDATE work_order_production_entries SET good_qty = 100 WHERE id = $1`, [entryId]),
      /append-only/i,
    );
    await assert.rejects(
      () => pool.query(`DELETE FROM work_order_production_entries WHERE id = $1`, [entryId]),
      /append-only/i,
    );

    // 12. Submit Op 10 (95 Good) to Mandatory QC -> Complete WO Blocked -> QC Partial Accept (80 Acc, 10 Rew, 5 Rej)
    const submitOp10Qc = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${woId}/operations/${op1Id}/submit-qc`,
      { batchQty: 95, notes: 'Ready for Phase 10 in-process QC' },
    );
    assert.equal(submitOp10Qc.status, 201);
    const insp1Id = submitOp10Qc.json.data.inspection.id;
    assert.equal(submitOp10Qc.json.data.detail.operations[0].status, 'AWAITING_QC');
    assert.equal(submitOp10Qc.json.data.detail.operations[1].status, 'LOCKED');

    // Manager CANNOT bypass QC by calling completeWorkOrder while awaiting QC
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/production/work-orders/${woId}/complete`, {})).status,
      409,
    );

    // QC Inspector records measurement + submits -> QC Head approves PARTIAL_ACCEPT (80, 10, 5)
    const meas1Res = await apiJson(
      baseUrl,
      qcInspSess,
      'POST',
      `/api/v1/quality/inspections/${insp1Id}/measurements`,
      {
        samples: [
          {
            equipmentId: gauge.id,
            characteristicSequence: 1,
            sampleIndex: 1,
            measuredNumericValue: 40.02,
          },
        ],
      },
    );
    assert.ok([200, 201].includes(meas1Res.status));
    assert.equal(
      (
        await apiJson(baseUrl, qcInspSess, 'POST', `/api/v1/quality/inspections/${insp1Id}/submit`, {})
      ).status,
      200,
    );

    const disp1Res = await apiJson(
      baseUrl,
      qcHeadSess,
      'POST',
      `/api/v1/quality/inspections/${insp1Id}/disposition`,
      {
        decision: 'PARTIAL_ACCEPT',
        acceptedQty: 80,
        reworkQty: 10,
        rejectedQty: 5,
        reworkInstructions: 'Skim OD back to 40.00mm on 10 rework pieces',
        rejectionReasonCode: 'OD_UNDERSIZE',
        rejectionReasonDescription: '5 pcs undersize below 39.95mm',
      },
    );
    assert.equal(disp1Res.status, 200);
    const reworkOrderId = disp1Res.json.data.reworkOrderId;
    assert.ok(reworkOrderId);

    // Check Module 11 synced: Op 10 QC_PARTIALLY_RELEASED (acc=80, rew=10, rej=5), Op 20 UNLOCKED to READY (eligibleInput=80)!
    const afterDisp1 = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/production/work-orders/${woId}`);
    assert.equal(afterDisp1.status, 200);
    assert.equal(afterDisp1.json.data.operations[0].status, 'QC_PARTIALLY_RELEASED');
    assert.equal(Number(afterDisp1.json.data.operations[0].qcAcceptedQty), 80);
    assert.equal(Number(afterDisp1.json.data.operations[0].qcReworkQty), 10);
    assert.equal(Number(afterDisp1.json.data.operations[0].qcRejectedQty), 5);
    assert.equal(afterDisp1.json.data.operations[1].status, 'READY');
    assert.equal(Number(afterDisp1.json.data.operations[1].eligibleInputQty), 80);
    assert.equal(Number(afterDisp1.json.data.workOrder.scrapQty), 10); // 5 op + 5 QC
    assert.equal(Number(afterDisp1.json.data.workOrder.reworkQty), 10);

    // 13. Complete Rework BEFORE starting Op 20 so salvaged 8 units release into Op 20 (eligibleInputQty -> 88), then test Held Resolution on secondary scenario
    assert.equal(
      (
        await apiJson(baseUrl, pmSess, 'POST', `/api/v1/quality/rework-orders/${reworkOrderId}/start`, {
          assignedEmployeeId: qualifiedEmp.id,
        })
      ).status,
      200,
    );
    const rwDoneRes = await apiJson(
      baseUrl,
      pmSess,
      'POST',
      `/api/v1/quality/rework-orders/${reworkOrderId}/complete`,
      { completedReworkQty: 8, scrapDuringReworkQty: 2, notes: '8 salvaged, 2 scrapped' },
    );
    assert.equal(rwDoneRes.status, 200);
    const reinspId = rwDoneRes.json.data.reinspection.id;

    // QC Inspector submits Reinspection -> QC Head approves PASS (8) -> releases directly to Op 20 (80 + 8 = 88)!
    const measReinspRes = await apiJson(
      baseUrl,
      qcInspSess,
      'POST',
      `/api/v1/quality/inspections/${reinspId}/measurements`,
      {
        samples: [
          {
            equipmentId: gauge.id,
            characteristicSequence: 1,
            sampleIndex: 1,
            measuredNumericValue: 40.0,
          },
        ],
      },
    );
    assert.ok([200, 201].includes(measReinspRes.status));
    assert.equal(
      (
        await apiJson(baseUrl, qcInspSess, 'POST', `/api/v1/quality/inspections/${reinspId}/submit`, {})
      ).status,
      200,
    );
    assert.equal(
      (
        await apiJson(baseUrl, qcHeadSess, 'POST', `/api/v1/quality/inspections/${reinspId}/disposition`, {
          decision: 'PASS',
          acceptedQty: 8,
          reworkQty: 0,
          rejectedQty: 0,
        })
      ).status,
      200,
    );

    const afterReinspDetail = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/production/work-orders/${woId}`);
    assert.equal(Number(afterReinspDetail.json.data.operations[0].qcHeldQty), 0);
    assert.equal(Number(afterReinspDetail.json.data.operations[0].qcAcceptedQty), 88);
    assert.equal(afterReinspDetail.json.data.operations[0].status, 'QC_RELEASED');
    assert.equal(Number(afterReinspDetail.json.data.operations[1].eligibleInputQty), 88);

    // Operator starts Op 20, logs all 88 good & submits to Final CMM QC
    assert.equal(
      (
        await apiJson(
          baseUrl,
          opSess,
          'POST',
          `/api/v1/production/work-orders/${woId}/operations/${op2Id}/start`,
          {},
        )
      ).status,
      200,
    );
    const qcWoId = afterReinspDetail.json.data.workOrder.qcWorkOrderId;

    const entry2Res = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${woId}/operations/${op2Id}/entries`,
      {
        idempotencyKey: 'm11-op20-all',
        goodQty: 88,
        scrapQty: 0,
        runMinutes: 60,
      },
    );
    assert.equal(entry2Res.status, 201);

    const submitOp20Qc = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${woId}/operations/${op2Id}/submit-qc`,
      { batchQty: 88 },
    );
    assert.equal(submitOp20Qc.status, 201);
    const insp2Id = submitOp20Qc.json.data.inspection.id;

    // QC Inspector measures & submits -> QC Head approves PASS (88)
    const meas2Res = await apiJson(
      baseUrl,
      qcInspSess,
      'POST',
      `/api/v1/quality/inspections/${insp2Id}/measurements`,
      {
        samples: [
          {
            equipmentId: gauge.id,
            characteristicSequence: 1,
            sampleIndex: 1,
            measuredNumericValue: 40.01,
          },
        ],
      },
    );
    assert.ok([200, 201].includes(meas2Res.status));
    assert.equal(
      (await apiJson(baseUrl, qcInspSess, 'POST', `/api/v1/quality/inspections/${insp2Id}/submit`, {})).status,
      200,
    );
    assert.equal(
      (
        await apiJson(baseUrl, qcHeadSess, 'POST', `/api/v1/quality/inspections/${insp2Id}/disposition`, {
          decision: 'PASS',
          acceptedQty: 88,
          reworkQty: 0,
          rejectedQty: 0,
        })
      ).status,
      200,
    );

    // Dispatch still blocked until COC issued -> Issue COC -> Complete accounting synced cleanly (88 good + 12 scrap = 100 planned)!
    assert.equal(
      (
        await apiJson(baseUrl, appSess, 'POST', '/api/v1/quality/dispatch-authorize', {
          workOrderId: qcWoId,
          dispatchQty: 88,
        })
      ).status,
      409,
    );
    const cocRes = await apiJson(baseUrl, qcHeadSess, 'POST', '/api/v1/quality/certificates', {
      inspectionId: insp2Id,
      remarks: 'Full Dimensional COC issued for 88 NOS',
    });
    assert.equal(cocRes.status, 201);
    assert.equal(
      (
        await apiJson(baseUrl, appSess, 'POST', '/api/v1/quality/dispatch-authorize', {
          workOrderId: qcWoId,
          dispatchQty: 88,
        })
      ).status,
      200,
    );

    const finalWoDetail = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/production/work-orders/${woId}`);
    assert.equal(finalWoDetail.status, 200);
    assert.equal(finalWoDetail.json.data.workOrder.status, 'COMPLETED');
    assert.equal(Number(finalWoDetail.json.data.workOrder.completedGoodQty), 88);
    assert.equal(Number(finalWoDetail.json.data.workOrder.scrapQty), 12); // 5 op + 5 qc + 2 rework scrap
    assert.equal(Number(finalWoDetail.json.data.workOrder.reworkQty), 0);

    // 13b. Verify Held-Quantity scenario when Op 20 starts BEFORE rework finishes -> ALLOCATE_TO_FOLLOW_UP_WORK_ORDER
    const heldWoRes = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/production/work-orders', {
      sourceType: 'STOCK_REPLENISHMENT',
      partId: part.id,
      routingId: rtgId,
      plannedQty: 20,
      releaseImmediately: true,
    });
    assert.equal(heldWoRes.status, 201);
    const heldWoId = heldWoRes.json.data.workOrder.id;
    const heldOp1Id = heldWoRes.json.data.operations[0].id;
    const heldOp2Id = heldWoRes.json.data.operations[1].id;
    const heldQcWoId = heldWoRes.json.data.workOrder.qcWorkOrderId;
    const heldQcPh1Id = heldWoRes.json.data.operations[0].qcPhaseId;

    assert.equal(
      (await apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${heldWoId}/operations/${heldOp1Id}/start`, {})).status,
      200,
    );
    assert.equal(
      (await apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${heldWoId}/operations/${heldOp1Id}/entries`, { goodQty: 20 })).status,
      201,
    );
    const subHeldQc = await apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${heldWoId}/operations/${heldOp1Id}/submit-qc`, { batchQty: 20 });
    assert.equal(subHeldQc.status, 201);
    const hInspId = subHeldQc.json.data.inspection.id;
    await apiJson(baseUrl, qcInspSess, 'POST', `/api/v1/quality/inspections/${hInspId}/measurements`, {
      samples: [{ equipmentId: gauge.id, characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 40.0 }],
    });
    await apiJson(baseUrl, qcInspSess, 'POST', `/api/v1/quality/inspections/${hInspId}/submit`, {});
    const hDisp = await apiJson(baseUrl, qcHeadSess, 'POST', `/api/v1/quality/inspections/${hInspId}/disposition`, {
      decision: 'PARTIAL_ACCEPT',
      acceptedQty: 15,
      reworkQty: 5,
      rejectedQty: 0,
      reworkInstructions: 'Rework 5 pcs while 15 run downstream',
    });
    assert.equal(hDisp.status, 200);
    // Start Op 20 with the 15 released units FIRST -> puts subsequent rework acceptance on qcHeldQty!
    assert.equal(
      (await apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${heldWoId}/operations/${heldOp2Id}/start`, {})).status,
      200,
    );
    await apiJson(baseUrl, pmSess, 'POST', `/api/v1/quality/rework-orders/${hDisp.json.data.reworkOrderId}/start`, {});
    const hRwDone = await apiJson(baseUrl, pmSess, 'POST', `/api/v1/quality/rework-orders/${hDisp.json.data.reworkOrderId}/complete`, {
      completedReworkQty: 5,
      scrapDuringReworkQty: 0,
    });
    const hReinspId = hRwDone.json.data.reinspection.id;
    await apiJson(baseUrl, qcInspSess, 'POST', `/api/v1/quality/inspections/${hReinspId}/measurements`, {
      samples: [{ equipmentId: gauge.id, characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 40.0 }],
    });
    await apiJson(baseUrl, qcInspSess, 'POST', `/api/v1/quality/inspections/${hReinspId}/submit`, {});
    await apiJson(baseUrl, qcHeadSess, 'POST', `/api/v1/quality/inspections/${hReinspId}/disposition`, {
      decision: 'PASS',
      acceptedQty: 5,
      reworkQty: 0,
      rejectedQty: 0,
    });
    const chkHeld = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/production/work-orders/${heldWoId}`);
    assert.equal(Number(chkHeld.json.data.operations[0].qcHeldQty), 5);
    const resHeld = await apiJson(
      baseUrl,
      qcHeadSess,
      'POST',
      `/api/v1/quality/work-orders/${heldQcWoId}/phases/${heldQcPh1Id}/resolve-held`,
      {
        resolutionType: 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER',
        resolvedQty: 5,
        reason: 'Route 5 late rework units into dedicated follow-up batch',
      },
    );
    assert.equal(resHeld.status, 200, JSON.stringify(resHeld.json));
    assert.ok(resHeld.json.data.followUpWorkOrder?.id);
    const chkCleared = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/production/work-orders/${heldWoId}`);
    assert.equal(Number(chkCleared.json.data.operations[0].qcHeldQty), 0);

    // Pause heldOp2 before Step 16 batch WO so CNC-T11-FIN (machOk2) is released cleanly back to IDLE
    const machOk2Busy = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${machOk2.id}`);
    assert.equal(machOk2Busy.status, 200);
    assert.equal(machOk2Busy.json.data.status, 'RUNNING');
    assert.equal(
      (
        await apiJson(
          baseUrl,
          opSess,
          'POST',
          `/api/v1/production/work-orders/${heldWoId}/operations/${heldOp2Id}/pause`,
          { notes: 'Pause Op 20 after held-qty reconciliation to release machine CNC-T11-FIN' },
        )
      ).status,
      200,
    );
    const machOk2Released = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${machOk2.id}`);
    assert.equal(machOk2Released.status, 200);
    assert.equal(machOk2Released.json.data.status, 'IDLE');

    // 14. Controlled Document Upload & Download on a Work Order (Module 22)
    const draftWoRes = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/production/work-orders', {
      sourceType: 'TRIAL',
      partId: part.id,
      routingId: rtgId,
      plannedQty: 10,
    });
    assert.equal(draftWoRes.status, 201);
    const trialWoId = draftWoRes.json.data.workOrder.id;

    const formData = new FormData();
    formData.append(
      'file',
      new Blob(['ROLLAMO-M11-TRAVELER-PACKET\nOperation 10 Setup Instructions'], {
        type: 'text/plain',
      }),
      'traveler-m11.txt',
    );
    formData.append('documentCategory', 'TRAVELER_PACKET');
    const upRes = await fetch(`${baseUrl}/api/v1/production/work-orders/${trialWoId}/documents`, {
      method: 'POST',
      headers: authHeaders(pmSess),
      body: formData,
    });
    assert.equal(upRes.status, 201);
    const docLinkJson = (await upRes.json()) as { data: { id: string } };
    const dlRes = await fetch(
      `${baseUrl}/api/v1/production/work-orders/${trialWoId}/documents/${docLinkJson.data.id}/download`,
      { headers: authHeaders(pmSess) },
    );
    assert.equal(dlRes.status, 200);
    const dlBytes = await dlRes.text();
    assert.ok(dlBytes.includes('ROLLAMO-M11-TRAVELER-PACKET'));

    // 15. Dashboard & Reports Live Integration
    const dashRes = await apiJson(baseUrl, pmSess, 'GET', '/api/v1/dashboard/cockpit');
    assert.equal(dashRes.status, 200);
    assert.ok(dashRes.json.data.production);
    assert.equal(dashRes.json.data.production.authorized, true);
    const prodGoodKpi = dashRes.json.data.production.kpis.find(
      (k: any) => k.key === 'completed_good_qty',
    );
    assert.equal(prodGoodKpi.value, 88);

    const repCatRes = await apiJson(baseUrl, pmSess, 'GET', '/api/v1/reports/categories/production');
    assert.equal(repCatRes.status, 200);
    assert.equal(repCatRes.json.data.category.availabilityStatus, 'ACTIVE');

    const repViewRes = await apiJson(
      baseUrl,
      pmSess,
      'GET',
      '/api/v1/reports/views/production_work_order_register',
    );
    assert.equal(repViewRes.status, 200);
    assert.ok(repViewRes.json.data.rows.some((r: any) => r.id === woId));

    // 16. Scenario D (Multiple Partial Batches 60 + 40 on 100-unit WO) & Hold/Resume/Cancel Guards
    const batchWoRes = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/production/work-orders', {
      sourceType: 'STOCK_REPLENISHMENT',
      partId: part.id,
      routingId: rtgId,
      plannedQty: 100,
      releaseImmediately: true,
    });
    assert.equal(batchWoRes.status, 201);
    const batchWoId = batchWoRes.json.data.workOrder.id;
    const bOp1 = batchWoRes.json.data.operations[0];
    const bOp2 = batchWoRes.json.data.operations[1];

    assert.equal(
      (await apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${batchWoId}/operations/${bOp1.id}/start`, {})).status,
      200,
    );
    // Batch 1: 60 good
    assert.equal(
      (
        await apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${batchWoId}/operations/${bOp1.id}/entries`, {
          goodQty: 60,
          idempotencyKey: 'scen-d-batch-1-60',
        })
      ).status,
      201,
    );
    const subB1 = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${batchWoId}/operations/${bOp1.id}/submit-qc`,
      { batchQty: 60 },
    );
    assert.equal(subB1.status, 201);
    const b1InspId = subB1.json.data.inspection.id;
    await apiJson(baseUrl, qcInspSess, 'POST', `/api/v1/quality/inspections/${b1InspId}/measurements`, {
      samples: [{ equipmentId: gauge.id, characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 40.0 }],
    });
    await apiJson(baseUrl, qcInspSess, 'POST', `/api/v1/quality/inspections/${b1InspId}/submit`, {});
    const b1Disp = await apiJson(baseUrl, qcHeadSess, 'POST', `/api/v1/quality/inspections/${b1InspId}/disposition`, {
      decision: 'PASS',
      acceptedQty: 60,
      reworkQty: 0,
      rejectedQty: 0,
    });
    assert.equal(b1Disp.status, 200);

    // Crucial verification: after Batch 1 PASS (60 of 100), Op 1 must remain QC_PARTIALLY_RELEASED so Batch 2 (40) is NOT locked out!
    const afterB1 = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/production/work-orders/${batchWoId}`);
    assert.equal(afterB1.json.data.operations[0].status, 'QC_PARTIALLY_RELEASED');
    assert.equal(afterB1.json.data.operations[0].qcAcceptedQty, '60.000');
    assert.equal(afterB1.json.data.operations[1].status, 'READY');
    assert.equal(afterB1.json.data.operations[1].eligibleInputQty, '60.000');

    // Hold blocks execution; Resume restores execution
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/production/work-orders/${batchWoId}/hold`, { reason: 'Material calibration check' })).status,
      200,
    );
    assert.equal(
      (
        await apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${batchWoId}/operations/${bOp1.id}/entries`, {
          goodQty: 40,
        })
      ).status,
      409,
    );
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/production/work-orders/${batchWoId}/resume`, { reason: 'Calibration cleared for Batch 2' })).status,
      200,
    );
    // Cancel after QC accepted qty > 0 is blocked
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/production/work-orders/${batchWoId}/cancel`, { reason: 'Attempt cancel after partial QC pass' })).status,
      409,
    );

    // Batch 2: remaining 40 good on Op 1
    assert.equal(
      (
        await apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${batchWoId}/operations/${bOp1.id}/entries`, {
          goodQty: 40,
          idempotencyKey: 'scen-d-batch-2-40',
        })
      ).status,
      201,
    );
    const subB2 = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${batchWoId}/operations/${bOp1.id}/submit-qc`,
      { batchQty: 40 },
    );
    assert.equal(subB2.status, 201);
    const b2InspId = subB2.json.data.inspection.id;
    await apiJson(baseUrl, qcInspSess, 'POST', `/api/v1/quality/inspections/${b2InspId}/measurements`, {
      samples: [{ equipmentId: gauge.id, characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 40.0 }],
    });
    await apiJson(baseUrl, qcInspSess, 'POST', `/api/v1/quality/inspections/${b2InspId}/submit`, {});
    const b2Disp = await apiJson(baseUrl, qcHeadSess, 'POST', `/api/v1/quality/inspections/${b2InspId}/disposition`, {
      decision: 'PASS',
      acceptedQty: 40,
      reworkQty: 0,
      rejectedQty: 0,
    });
    assert.equal(b2Disp.status, 200);

    const afterB2 = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/production/work-orders/${batchWoId}`);
    assert.equal(afterB2.json.data.operations[0].status, 'QC_RELEASED');
    assert.equal(afterB2.json.data.operations[0].qcAcceptedQty, '100.000');
    assert.equal(afterB2.json.data.operations[1].eligibleInputQty, '100.000');

    // Finish Op 2 for 100 units -> Final QC Pass -> COC -> COMPLETED
    assert.equal(
      (await apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${batchWoId}/operations/${bOp2.id}/start`, {})).status,
      200,
    );
    // Module 12 concurrent machine exclusivity check: heldOp2 cannot resume on machOk2 while bOp2 holds CNC-T11-FIN
    const competingStart = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${heldWoId}/operations/${heldOp2Id}/start`,
      {},
    );
    assert.equal(competingStart.status, 409);
    assert.equal(
      (await apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${batchWoId}/operations/${bOp2.id}/entries`, { goodQty: 100 })).status,
      201,
    );
    const subB2Op2 = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${batchWoId}/operations/${bOp2.id}/submit-qc`,
      { batchQty: 100 },
    );
    const b2Op2InspId = subB2Op2.json.data.inspection.id;
    await apiJson(baseUrl, qcInspSess, 'POST', `/api/v1/quality/inspections/${b2Op2InspId}/measurements`, {
      samples: [{ equipmentId: gauge.id, characteristicSequence: 1, sampleIndex: 1, measuredNumericValue: 40.0 }],
    });
    await apiJson(baseUrl, qcInspSess, 'POST', `/api/v1/quality/inspections/${b2Op2InspId}/submit`, {});
    await apiJson(baseUrl, qcHeadSess, 'POST', `/api/v1/quality/inspections/${b2Op2InspId}/disposition`, {
      decision: 'PASS',
      acceptedQty: 100,
      reworkQty: 0,
      rejectedQty: 0,
    });
    const finalBatchWo = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/production/work-orders/${batchWoId}`);
    assert.equal(finalBatchWo.json.data.workOrder.status, 'COMPLETED');
    assert.equal(finalBatchWo.json.data.workOrder.completedGoodQty, '100.000');

    // 17. Scenario E — Concurrent Competing Production Entries & Idempotency Replay
    const raceWoRes = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/production/work-orders', {
      sourceType: 'STOCK_REPLENISHMENT',
      partId: part.id,
      routingId: rtgId,
      plannedQty: 50,
      releaseImmediately: true,
    });
    assert.equal(raceWoRes.status, 201);
    const raceWoId = raceWoRes.json.data.workOrder.id;
    const raceOp1 = raceWoRes.json.data.operations[0];
    await apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${raceWoId}/operations/${raceOp1.id}/start`, {});

    const [r1, r2] = await Promise.all([
      apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${raceWoId}/operations/${raceOp1.id}/entries`, {
        goodQty: 30,
        idempotencyKey: 'race-entry-30-a',
      }),
      apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${raceWoId}/operations/${raceOp1.id}/entries`, {
        goodQty: 30,
        idempotencyKey: 'race-entry-30-b',
      }),
    ]);
    const raceStatuses = [r1.status, r2.status].sort();
    assert.deepEqual(raceStatuses, [201, 400]);

    const replay = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${raceWoId}/operations/${raceOp1.id}/entries`,
      { goodQty: 30, idempotencyKey: r1.status === 201 ? 'race-entry-30-a' : 'race-entry-30-b' },
    );
    assert.equal(replay.json.data.idempotentReplay, true);
    const afterRace = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/production/work-orders/${raceWoId}`);
    assert.equal(afterRace.json.data.operations[0].actualGoodQty, '30.000');

    // 18. Authoritative Ownership, Module 18 Stage Anti-Bypass & RBAC Boundaries
    assert.equal(
      (await apiJson(baseUrl, salesSess, 'POST', `/api/v1/production/work-orders/${raceWoId}/operations/${raceOp1.id}/start`, {})).status,
      403,
    );
    assert.equal(
      (await apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${raceWoId}/release`, {})).status,
      403,
    );
    assert.equal(
      (await apiJson(baseUrl, qcHeadSess, 'POST', `/api/v1/production/work-orders/${raceWoId}/operations/${raceOp1.id}/entries`, { goodQty: 5 })).status,
      403,
    );
    // Module 18 direct stage start on ON_HOLD or LOCKED authoritative WO phase must be blocked (409)
    const raceQcWoId = afterRace.json.data.workOrder.qcWorkOrderId;
    const raceQcDetail = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/quality/work-orders/${raceQcWoId}`);
    const raceQcPh1 = raceQcDetail.json.data.phases[0];
    const raceQcPh2 = raceQcDetail.json.data.phases[1];
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/production/work-orders/${raceWoId}/hold`, { reason: 'Temporary hold before bridge check' })).status,
      200,
    );
    const directStageOnHold = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/quality/work-orders/${raceQcWoId}/phases/${raceQcPh1.id}/stages/${raceQcPh1.stages[0].id}/start`,
      {},
    );
    assert.equal(directStageOnHold.status, 409);
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/production/work-orders/${raceWoId}/resume`, { reason: 'Resume after bridge hold test' })).status,
      200,
    );
    const directLockedOp2 = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/quality/work-orders/${raceQcWoId}/phases/${raceQcPh2.id}/stages/${raceQcPh2.stages[0].id}/start`,
      {},
    );
    assert.equal(directLockedOp2.status, 409);

    // Public POST /api/v1/quality/work-orders cannot hijack or duplicate an existing Module 11 authoritative Work Order
    const spoofBridgeRes = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/quality/work-orders', {
      sourceType: 'SUBCONTRACT_RECEIPT',
      partNumberSnapshot: 'SPOOF-M11',
      partDescriptionSnapshot: 'Attempted authoritative link',
      uom: 'NOS',
      plannedQty: 10,
      authoritativeWorkOrderId: raceWoId,
      phases: [
        {
          phaseNumber: 10,
          phaseCode: 'P10',
          phaseName: 'Recv Inspect',
          checkpointType: 'FINAL_CMM',
          isQcRequired: true,
          isFinalPhase: true,
          stages: [{ stageOrder: 1, stageCode: 'S1', stageName: 'S1', isFinalStage: true }],
        },
      ],
    });
    assert.equal(spoofBridgeRes.status, 409);

    // Cancel works cleanly while DRAFT
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/production/work-orders/${trialWoId}/cancel`, { reason: 'Customer cancelled trial request' })).status,
      200,
    );

    // 19. Cross-Organization Isolation via Direct Service Invocation
    const [orgB] = await db
      .insert(schema.organizations)
      .values({
        name: 'Rollamo Isolated Plant B',
        legalName: 'Rollamo Plant B Pvt Ltd',
        code: 'ROL-B11',
        timezone: 'Asia/Kolkata',
        isActive: true,
      })
      .returning();

    const { productionService } = await import('../modules/production/production.service.js');
    const { qualityProductionBridgeService } = await import('../modules/quality/qualityProductionBridge.service.js');
    await assert.rejects(
      productionService.getWorkOrderDetail({ userId: prodMgr.id, organizationId: orgB.id }, raceWoId),
      /not found/i,
    );
    await assert.rejects(
      productionService.logProductionEntry(
        { userId: opUser.id, organizationId: orgB.id },
        raceWoId,
        raceOp1.id,
        { goodQty: 5 },
      ),
      /not found/i,
    );
    await assert.rejects(
      qualityProductionBridgeService.createWorkOrder(
        { userId: prodMgr.id, organizationId: org.id },
        {
          sourceType: 'MANUFACTURING',
          partNumberSnapshot: 'FORGED',
          partDescriptionSnapshot: 'Forged auth link without tx',
          uom: 'NOS',
          plannedQty: 10,
          authoritativeWorkOrderId: raceWoId,
          phases: [
            {
              phaseNumber: 10,
              phaseCode: 'P10',
              phaseName: 'Op',
              checkpointType: 'FINAL_CMM',
              isQcRequired: true,
              isFinalPhase: true,
              stages: [{ stageOrder: 1, stageCode: 'S1', stageName: 'S1', isFinalStage: true }],
            },
          ],
        },
      ),
      /production\/work-orders/i,
    );

    // 20. Migration 0030 Direct SQL Trigger Integrity Proofs
    await assert.rejects(
      pool.query(`UPDATE production_work_orders SET status = 'COMPLETED' WHERE id = $1`, [raceWoId]),
      (err: any) => err?.code === '23514',
    );
    await assert.rejects(
      pool.query(`UPDATE work_order_operations SET qc_accepted_qty = 10 WHERE id = $1`, [raceOp1.id]),
      (err: any) => err?.code === '23514',
    );
    const raceOp2 = raceWoRes.json.data.operations[1];
    await assert.rejects(
      pool.query(
        `UPDATE work_order_operations SET status = 'READY', eligible_input_qty = 10 WHERE id = $1`,
        [raceOp2.id],
      ),
      (err: any) => err?.code === '23514',
    );
    await assert.rejects(
      pool.query(
        `INSERT INTO qc_production_work_orders (organization_id, work_order_number, source_type, part_number_snapshot, part_description_snapshot, planned_qty, ownership_mode, authoritative_work_order_id, created_by, updated_by)
         VALUES ($1, 'QC-WO-XORG-1', 'MANUFACTURING', 'P-X', 'Cross Org', 10, 'MODULE_11_AUTHORITATIVE', $2, $3, $3)`,
        [orgB.id, raceWoId, prodMgr.id],
      ),
      (err: any) => err?.code === '23514',
    );
  });
});
