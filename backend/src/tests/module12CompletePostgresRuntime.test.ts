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
import { DEFAULT_DOCUMENT_SEQUENCES } from '../modules/document-sequences/documentSequence.service.js';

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
const TEST_PASSWORD = 'Rollamo#Module12!2026';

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
  const baseTempDir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'rollamo-m12-pg-'));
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
    files.some((f) => f === '0031_phase12_machine_outcomes_and_integrity.sql'),
    'Migration 0031_phase12_machine_outcomes_and_integrity.sql must exist',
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

  const currentYear = String(new Date().getUTCFullYear());
  await db
    .insert(schema.documentSequences)
    .values(
      DEFAULT_DOCUMENT_SEQUENCES.map((seq) => ({
        documentType: seq.documentType,
        prefix: seq.prefix,
        padding: seq.padding,
        resetCycle: seq.resetCycle,
        currentPeriod: seq.resetCycle === 'NONE' ? 'GLOBAL' : currentYear,
        nextNumber: 1,
        isActive: true,
      })),
    )
    .onConflictDoNothing();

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
  ctx.server.closeAllConnections?.();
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

describe('Module 12 Machine Master & Shop Floor Outcomes Complete PostgreSQL Runtime', () => {
  it('enforces org isolation, 0031 DB triggers, Module 8/11/18/21 integration, concurrent start lock, breakdown hold/release without auto-resume, expected vs QC outcomes, overnight downtime, Dashboard KPIs, Reports & RBAC', async () => {
    assert.ok(ctx);
    const { db, pool, baseUrl } = ctx;
    const { machineService } = await import('../modules/machines/machines.service.js');
    const { machineOutcomesService } = await import(
      '../modules/machines/machineOutcomes.service.js'
    );
    const { maintenanceService } = await import('../modules/machines/maintenance.service.js');

    // 1. Seed Primary Organization & Second Organization for org-scoping checks
    const [orgA, orgB] = await db
      .insert(schema.organizations)
      .values([
        {
          name: 'Rollamo Savli Unit',
          legalName: 'Rollamo Engineering Pvt Ltd',
          code: 'ROL-M12-A',
          timezone: 'Asia/Kolkata',
          isActive: true,
        },
        {
          name: 'Second Org Unit',
          legalName: 'Second Engineering Pvt Ltd',
          code: 'ROL-M12-B',
          timezone: 'Asia/Kolkata',
          isActive: true,
        },
      ])
      .returning();

    const pwHash = await argon2.hash(TEST_PASSWORD);
    const [superUser, prodMgr, opUser, qcHead, salesDir] = await db
      .insert(schema.users)
      .values([
        { email: 'super.m12@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
        { email: 'pm.m12@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
        { email: 'op.m12@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
        { email: 'qc.m12@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
        { email: 'sales.m12@rollamo.test', passwordHash: pwHash, status: 'ACTIVE' },
      ])
      .returning();

    const allRoles = await db.select().from(schema.roles);
    const roleIdByCode = new Map(allRoles.map((r) => [r.code, r.id]));
    await db.insert(schema.userRoles).values([
      { userId: superUser.id, roleId: roleIdByCode.get('SUPER_ADMIN')! },
      { userId: prodMgr.id, roleId: roleIdByCode.get('PRODUCTION_MANAGER')! },
      { userId: opUser.id, roleId: roleIdByCode.get('OPERATOR')! },
      { userId: qcHead.id, roleId: roleIdByCode.get('QUALITY_HEAD')! },
      { userId: salesDir.id, roleId: roleIdByCode.get('SALES_DIRECTOR')! },
    ]);

    const superSess = await loginSession(baseUrl, 'super.m12@rollamo.test', TEST_PASSWORD);
    const pmSess = await loginSession(baseUrl, 'pm.m12@rollamo.test', TEST_PASSWORD);
    const opSess = await loginSession(baseUrl, 'op.m12@rollamo.test', TEST_PASSWORD);
    const qcSess = await loginSession(baseUrl, 'qc.m12@rollamo.test', TEST_PASSWORD);
    const salesSess = await loginSession(baseUrl, 'sales.m12@rollamo.test', TEST_PASSWORD);

    // 2. Seed Overnight Shift (22:00 - 06:00) + Operator Employee Profile
    const [opEmp] = await db
      .insert(schema.employeeProfiles)
      .values({
        employeeCode: 'EMP-M12-NIGHT',
        firstName: 'Vikram',
        lastName: 'NightOperator',
        employmentStatus: 'ACTIVE',
        department: 'Production',
        designation: 'CNC Machinist',
        userId: opUser.id,
        isActive: true,
      })
      .returning();

    const [nightShift] = await db
      .insert(schema.shiftDefinitions)
      .values({
        shiftCode: 'NIGHT_C',
        shiftName: 'Night Shift C',
        category: 'EVENING',
        isActive: true,
        createdBy: prodMgr.id,
      })
      .returning();
    const [nightShiftRev] = await db
      .insert(schema.shiftDefinitionRevisions)
      .values({
        shiftDefinitionId: nightShift.id,
        revisionNumber: 1,
        effectiveFrom: '2026-01-01',
        timezone: 'Asia/Kolkata',
        startTime: '22:00:00',
        endTime: '06:00:00',
        isOvernight: true,
        grossDurationMinutes: 480,
        paidBreakMinutes: 0,
        unpaidBreakMinutes: 0,
        netWorkingMinutes: 480,
        changeReason: 'Initial overnight shift setup',
        status: 'ACTIVE',
        createdBy: prodMgr.id,
      })
      .returning();
    await db
      .update(schema.shiftDefinitions)
      .set({ currentRevisionId: nightShiftRev.id })
      .where(eq(schema.shiftDefinitions.id, nightShift.id));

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
      shiftDefinitionId: nightShift.id,
      effectiveFrom: '2026-01-01',
      reason: 'Overnight schedule active',
      isActive: true,
      createdBy: prodMgr.id,
    });

    await db.insert(schema.employeeShiftAssignments).values({
      employeeId: opEmp.id,
      shiftDefinitionId: nightShift.id,
      calendarId: shiftCal.id,
      effectiveFrom: '2026-01-01',
      status: 'ACTIVE',
      assignmentReason: 'Assigned night shift operator',
      createdBy: prodMgr.id,
    });

    const catListRes = await apiJson(baseUrl, pmSess, 'GET', '/api/v1/machines/categories');
    assert.equal(catListRes.status, 200);
    assert.equal(catListRes.json.data.length, 8);
    const turnCat = catListRes.json.data.find((c: any) => c.code === 'CNC_TURNING');
    const millCat = catListRes.json.data.find((c: any) => c.code === 'CNC_MILLING');
    assert.ok(turnCat && millCat);

    // 3. Machine Creation + Org-Scoped Uniqueness & Isolation
    const m1Res = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/machines', {
      machineCode: 'CNC-M12-01',
      machineName: 'Mazak QuickTurn M12 Primary',
      categoryId: turnCat.id,
      locationDescription: 'Savli Plant 1 - Bay 2',
    });
    assert.equal(m1Res.status, 201);
    const m1Id = m1Res.json.data.id;

    const m2Res = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/machines', {
      machineCode: 'CNC-M12-02',
      machineName: 'Mazak QuickTurn M12 Backup',
      categoryId: turnCat.id,
      locationDescription: 'Savli Plant 1 - Bay 2',
    });
    assert.equal(m2Res.status, 201);
    const m2Id = m2Res.json.data.id;

    const mOtherCatRes = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/machines', {
      machineCode: 'VMC-M12-01',
      machineName: 'HAAS VF-2SS Milling',
      categoryId: millCat.id,
    });
    assert.equal(mOtherCatRes.status, 201);
    const mOtherCatId = mOtherCatRes.json.data.id;

    // Duplicate within Org A fails with 409; same code in Org B succeeds
    const dupInOrgA = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/machines', {
      machineCode: 'CNC-M12-01',
      machineName: 'Duplicate Same Org',
      categoryId: turnCat.id,
    });
    assert.equal(dupInOrgA.status, 409);

    const orgBMachine = await machineService.createMachine(
      {
        machineCode: 'CNC-M12-01',
        machineName: 'Org B Independent Lathe',
        categoryId: turnCat.id,
      },
      { userId: superUser.id, organizationId: orgB.id },
    );
    assert.equal(orgBMachine.organizationId, orgB.id);

    // Cross-org access denied (404)
    await assert.rejects(
      () => machineService.getMachineById(m1Id, { userId: superUser.id, organizationId: orgB.id }),
      (err: any) => err?.statusCode === 404,
    );
    await assert.rejects(
      () =>
        machineOutcomesService.getMachineOutcomes(
          { userId: superUser.id, organizationId: orgB.id },
          m1Id,
        ),
      (err: any) => err?.statusCode === 404,
    );
    await assert.rejects(
      () =>
        maintenanceService.createCorrectiveOrder(
          { machineId: m1Id, severity: 'HIGH', title: 'Cross-org hijack attempt' },
          { userId: superUser.id, organizationId: orgB.id },
        ),
      (err: any) => err?.statusCode === 404,
    );

    // 4. Setup Commercial / BOM / QC / Routing + Two Confirmed Work Orders
    const [cust] = await db
      .insert(schema.customers)
      .values({ customerCode: 'CUST-M12', name: 'Rollamo Auto Tier1', isActive: true, createdBy: prodMgr.id })
      .returning();
    const nowTs = new Date('2026-12-05T10:00:00Z');
    const [quote] = await db
      .insert(schema.quotationHeaders)
      .values({
        organizationId: orgA.id,
        customerId: cust.id,
        quotationNumber: 'QTN-M12-01',
        revisionNumber: 1,
        displayNumber: 'QTN-M12-01-R1',
        status: 'ACCEPTED',
        issueDate: '2026-12-01',
        validUntil: '2027-02-01',
        issuedAt: nowTs,
        acceptedAt: nowTs,
        customerNameSnapshot: cust.name,
        issuerLegalNameSnapshot: orgA.legalName,
        grandTotal: '85000.0000',
        exchangeRateToInr: '1.000000',
        calculationHash: '1'.repeat(64),
        createdBy: prodMgr.id,
      })
      .returning();
    const [so] = await db
      .insert(schema.salesOrderHeaders)
      .values({
        organizationId: orgA.id,
        customerId: cust.id,
        quotationId: quote.id,
        salesOrderNumber: 'SO-M12-01',
        currentRevisionNumber: 1,
        displayNumber: 'SO-M12-01-R1',
        status: 'CONFIRMED',
        orderDate: '2026-12-05',
        customerPoNumber: 'PO-M12',
        customerPoDate: '2026-12-05',
        submittedAt: nowTs,
        approvedAt: nowTs,
        confirmedAt: nowTs,
        quotationNumberSnapshot: quote.quotationNumber,
        quotationRevisionSnapshot: 1,
        quotationDisplayNumberSnapshot: quote.displayNumber,
        quotationCalculationHashSnapshot: '1'.repeat(64),
        customerNameSnapshot: cust.name,
        issuerLegalNameSnapshot: orgA.legalName,
        grandTotal: '85000.0000',
        exchangeRateToInr: '1.000000',
        calculationHash: '2'.repeat(64),
        createdBy: prodMgr.id,
      })
      .returning();
    const [rawMat] = await db
      .insert(schema.rawMaterials)
      .values({ materialGrade: 'SS316', materialNumber: 'RM-SS316-12', isActive: true, createdBy: prodMgr.id })
      .returning();
    const [rawSize] = await db
      .insert(schema.rawMaterialSizes)
      .values({
        rawMaterialId: rawMat.id,
        sizeLabel: 'DIA 25MM',
        normalizedSize: 'DIA25MM',
        isActive: true,
        createdBy: prodMgr.id,
      })
      .returning();
    const [part] = await db
      .insert(schema.parts)
      .values({
        partNumber: 'M12-PIN-25',
        partDescription: 'Precision Valve Pin 25mm',
        itemType: 'MANUFACTURED',
        uom: 'NOS',
        rawMaterialId: rawMat.id,
        rawMaterialSizeId: rawSize.id,
        weightPerPieceKg: '0.4500',
        isActive: true,
        createdBy: prodMgr.id,
      })
      .returning();
    const { bomHdr } = await db.transaction(async (tx) => {
      const [hdr] = await tx
        .insert(schema.bomHeaders)
        .values({ bomNumber: 'BOM-M12-PIN', parentPartId: part.id, isActive: true, createdBy: prodMgr.id })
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
      await tx.update(schema.bomHeaders).set({ activeRevisionId: rev.id }).where(eq(schema.bomHeaders.id, hdr.id));
      return { bomHdr: hdr };
    });

    const eqRes = await apiJson(baseUrl, qcSess, 'POST', '/api/v1/quality/equipment', {
      equipmentCode: 'MIC-M12-01',
      equipmentName: 'Digital Outside Micrometer',
      category: 'MICROMETER',
      lastCalibrationDate: '2026-01-01',
      nextDueDate: '2029-12-31',
    });
    assert.equal(eqRes.status, 201);
    const planRes = await apiJson(baseUrl, qcSess, 'POST', '/api/v1/quality/plans', {
      planCode: 'IP-M12-TURN',
      title: 'Valve Pin Turning Inspection',
      checkpointType: 'IN_PROCESS_PHASE',
      characteristics: [
        {
          sequenceNumber: 1,
          characteristicName: 'Outer Diameter',
          dataType: 'NUMERIC',
          criticality: 'CRITICAL',
          nominalValue: 25.0,
          lowerLimit: 24.95,
          upperLimit: 25.05,
          uom: 'mm',
          requiredSampleCount: 1,
        },
      ],
    });
    assert.equal(planRes.status, 201);
    const gateRes = await apiJson(baseUrl, qcSess, 'POST', '/api/v1/quality/gates', {
      gateCode: 'QG-M12-TURN',
      gateName: 'Pin Turning Gate',
      checkpointType: 'IN_PROCESS_PHASE',
      inspectionPlanId: planRes.json.data.id,
      requiresCalibrationCheck: true,
      requiresCocOnPass: false,
    });
    assert.equal(gateRes.status, 201);

    const rtgRes = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/routings', {
      routingName: 'Valve Pin M12 Routing',
      partId: part.id,
      bomId: bomHdr.id,
      isDefaultForPart: true,
    });
    assert.equal(rtgRes.status, 201);
    const rtgId = rtgRes.json.data.routing.id;
    const revId = rtgRes.json.data.revisions[0].id;

    // 5 minutes per piece => 60 run minutes = 12.000 expected pieces
    const addOpRes = await apiJson(
      baseUrl,
      pmSess,
      'POST',
      `/api/v1/routings/${rtgId}/revisions/${revId}/operations`,
      {
        operationSequence: 10,
        operationCode: 'OP10-TURN',
        operationName: 'CNC Turning Pin',
        machineCategoryId: turnCat.id,
        setupTime: 15,
        cycleTime: 5,
        timeUnit: 'MINUTES',
        expectedOutputBasis: 'PER_PIECE',
        expectedOutputQty: 1,
        checkpointType: 'IN_PROCESS_PHASE',
        qualityGateId: gateRes.json.data.id,
        inspectionPlanId: planRes.json.data.id,
        eligibleMachines: [
          { machineId: m1Id, isPreferred: true },
          { machineId: m2Id, isPreferred: false },
        ],
      },
    );
    assert.equal(addOpRes.status, 201);
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/routings/${rtgId}/revisions/${revId}/submit`, {})).status,
      200,
    );
    assert.equal(
      (
        await apiJson(baseUrl, superSess, 'POST', `/api/v1/routings/${rtgId}/revisions/${revId}/approve`, {
          approvalNotes: 'Approved for M12 runtime suite',
          activate: true,
        })
      ).status,
      200,
    );

    const woARes = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/production/work-orders', {
      salesOrderId: so.id,
      partId: part.id,
      routingRevisionId: revId,
      plannedQty: 20,
      lotNumber: 'LOT-M12-A',
    });
    const woBRes = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/production/work-orders', {
      salesOrderId: so.id,
      partId: part.id,
      routingRevisionId: revId,
      plannedQty: 20,
      lotNumber: 'LOT-M12-B',
    });
    assert.equal(woARes.status, 201);
    assert.equal(woBRes.status, 201);
    const woAId = woARes.json.data.workOrder.id;
    const opAId = woARes.json.data.operations[0].id;
    const woBId = woBRes.json.data.workOrder.id;
    const opBId = woBRes.json.data.operations[0].id;

    assert.equal((await apiJson(baseUrl, pmSess, 'POST', `/api/v1/production/work-orders/${woAId}/release`, {})).status, 200);
    assert.equal((await apiJson(baseUrl, pmSess, 'POST', `/api/v1/production/work-orders/${woBId}/release`, {})).status, 200);

    // Wrong category machine rejected (409)
    const wrongCatAssign = await apiJson(
      baseUrl,
      pmSess,
      'PATCH',
      `/api/v1/production/work-orders/${woAId}/operations/${opAId}/assign`,
      { machineId: mOtherCatId },
    );
    assert.equal(wrongCatAssign.status, 409);

    // Assign m1 to both READY operations, then race concurrent start!
    assert.equal(
      (
        await apiJson(
          baseUrl,
          pmSess,
          'PATCH',
          `/api/v1/production/work-orders/${woAId}/operations/${opAId}/assign`,
          { machineId: m1Id },
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await apiJson(
          baseUrl,
          pmSess,
          'PATCH',
          `/api/v1/production/work-orders/${woBId}/operations/${opBId}/assign`,
          { machineId: m1Id },
        )
      ).status,
      200,
    );

    const [startARes, startBRes] = await Promise.all([
      apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${woAId}/operations/${opAId}/start`, {}),
      apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${woBId}/operations/${opBId}/start`, {}),
    ]);
    const startStatuses = [startARes.status, startBRes.status].sort((a, b) => a - b);
    assert.deepEqual(startStatuses, [200, 409], 'Concurrent start on same machine must yield exactly one 200 and one 409');
    const winnerWoId = startARes.status === 200 ? woAId : woBId;
    const winnerOpId = startARes.status === 200 ? opAId : opBId;
    const loserWoId = winnerWoId === woAId ? woBId : woAId;
    const loserOpId = winnerOpId === opAId ? opBId : opAId;

    // Verify DB trigger blocks direct SQL dual-IN_PROGRESS
    await assert.rejects(
      () =>
        pool.query(
          `UPDATE work_order_operations SET status = 'IN_PROGRESS' WHERE id = $1`,
          [loserOpId],
        ),
      (err: any) => err?.code === '23514',
    );

    // Check m1 status = RUNNING & availability = RUNNING with activeOperation
    const m1RunningDetail = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${m1Id}`);
    assert.equal(m1RunningDetail.status, 200);
    assert.equal(m1RunningDetail.json.data.status, 'RUNNING');
    assert.equal(m1RunningDetail.json.data.availability.availabilityStatus, 'RUNNING');
    assert.equal(m1RunningDetail.json.data.availability.isAvailableForAssignment, false);
    assert.equal(m1RunningDetail.json.data.availability.activeOperation.operationId, winnerOpId);

    // Cannot deactivate or retire RUNNING machine
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/machines/${m1Id}/deactivate`, { reason: 'Try running deactivate' })).status,
      409,
    );
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/machines/${m1Id}/retire`, { reason: 'Try running retire' })).status,
      409,
    );

    // Reassign IN_PROGRESS machine without reason fails 400; with reason succeeds -> m1 IDLE, m2 RUNNING
    assert.equal(
      (
        await apiJson(
          baseUrl,
          pmSess,
          'PATCH',
          `/api/v1/production/work-orders/${winnerWoId}/operations/${winnerOpId}/assign`,
          { machineId: m2Id },
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await apiJson(
          baseUrl,
          pmSess,
          'PATCH',
          `/api/v1/production/work-orders/${winnerWoId}/operations/${winnerOpId}/assign`,
          { machineId: m2Id, reason: 'Moving job to backup lathe for tool offset adjust' },
        )
      ).status,
      200,
    );
    assert.equal((await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${m1Id}`)).json.data.status, 'IDLE');
    assert.equal((await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${m2Id}`)).json.data.status, 'RUNNING');

    // 5. Breakdown During Active Production on m2 -> Interrupts Operation (PAUSED), WO (ON_HOLD), Auto-Logs OPEN Downtime
    const bdRes = await apiJson(baseUrl, pmSess, 'POST', '/api/v1/machines/maintenance-orders', {
      machineId: m2Id,
      severity: 'HIGH',
      title: 'Spindle encoder alarm E-412',
    });
    assert.equal(bdRes.status, 201);
    const mntOrderId = bdRes.json.data.id;

    const m2DuringBd = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${m2Id}`);
    assert.equal(m2DuringBd.json.data.status, 'BREAKDOWN');
    assert.equal(m2DuringBd.json.data.availability.isAvailableForAssignment, false);
    assert.equal(m2DuringBd.json.data.availability.blockingHoldCount, 1);

    const woDuringBd = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/production/work-orders/${winnerWoId}`);
    assert.equal(woDuringBd.json.data.workOrder.status, 'ON_HOLD');
    assert.equal(woDuringBd.json.data.operations[0].status, 'PAUSED');

    // Trigger guard: cannot bypass active blocking hold via direct SQL
    await assert.rejects(
      () => pool.query(`UPDATE machines SET status = 'IDLE' WHERE id = $1`, [m2Id]),
      (err: any) => err?.code === '23514',
    );
    // API status change to IDLE also blocked while hold active
    assert.equal(
      (
        await apiJson(baseUrl, pmSess, 'POST', `/api/v1/machines/${m2Id}/status`, {
          status: 'IDLE',
          reason: 'Premature release bypass',
        })
      ).status,
      409,
    );

    // Check auto-created OPEN downtime log
    const dtOpenList = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${m2Id}/downtime?status=OPEN`);
    assert.equal(dtOpenList.status, 200);
    assert.equal(dtOpenList.json.data.length, 1);
    assert.equal(dtOpenList.json.data[0].maintenanceOrderId, mntOrderId);

    // Assign -> Start -> Complete -> Verify -> Release Maintenance Order (by SUPER_ADMIN)
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/machines/maintenance-orders/${mntOrderId}/assign`, { assignedEmployeeId: opEmp.id })).status,
      200,
    );
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/machines/maintenance-orders/${mntOrderId}/start`, {})).status,
      200,
    );
    assert.equal(
      (
        await apiJson(baseUrl, pmSess, 'POST', `/api/v1/machines/maintenance-orders/${mntOrderId}/complete`, {
          workNotes: 'Replaced encoder cable & recalibrated Z-zero',
          downtimeMinutes: 45,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await apiJson(baseUrl, superSess, 'POST', `/api/v1/machines/maintenance-orders/${mntOrderId}/verify`, {
          verificationNotes: 'Spindle runout within 3 microns',
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await apiJson(baseUrl, superSess, 'POST', `/api/v1/machines/maintenance-orders/${mntOrderId}/release`, {
          releaseNotes: 'Cleared for production scheduling',
        })
      ).status,
      200,
    );

    // Verify m2 is IDLE, hold cleared, downtime auto-RESOLVED, AND Work Order stays ON_HOLD until explicit resume!
    const m2AfterRel = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${m2Id}`);
    assert.equal(m2AfterRel.json.data.status, 'IDLE');
    assert.equal(m2AfterRel.json.data.availability.isAvailableForAssignment, true);

    const dtResolvedList = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${m2Id}/downtime?status=RESOLVED`);
    assert.equal(dtResolvedList.status, 200);
    assert.equal(dtResolvedList.json.data.length, 1);
    const resolvedDtId = dtResolvedList.json.data[0].id;

    // Trigger guard: RESOLVED downtime log cannot be updated or deleted via SQL
    await assert.rejects(
      () => pool.query(`UPDATE machine_downtime_logs SET duration_minutes = 999 WHERE id = $1`, [resolvedDtId]),
      (err: any) => err?.code === '23514',
    );
    await assert.rejects(
      () => pool.query(`DELETE FROM machine_downtime_logs WHERE id = $1`, [resolvedDtId]),
      (err: any) => err?.code === '23514',
    );

    const woStillOnHold = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/production/work-orders/${winnerWoId}`);
    assert.equal(woStillOnHold.json.data.workOrder.status, 'ON_HOLD', 'Maintenance release must NOT auto-resume production');

    // Explicit Work Order resume & re-start operation on m2
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/production/work-orders/${winnerWoId}/resume`, { reason: 'Maintenance released; shift supervisor authorizes resume' })).status,
      200,
    );
    assert.equal(
      (await apiJson(baseUrl, opSess, 'POST', `/api/v1/production/work-orders/${winnerWoId}/operations/${winnerOpId}/start`, {})).status,
      200,
    );

    // 6. Log Operator Production Entry (runMinutes = 60 => Expected = 12 pcs, Produced Good = 10, Scrap = 1) + Submit QC -> Machine Restores IDLE
    const entryRes = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${winnerWoId}/operations/${winnerOpId}/entries`,
      {
        idempotencyKey: 'm12-entry-001',
        productionDate: '2026-12-10',
        goodQty: 10,
        scrapQty: 1,
        scrapReason: 'End piece bar remnant',
        setupMinutes: 15,
        runMinutes: 60,
        downtimeMinutes: 5,
        downtimeReason: 'Chip clear pause',
        notes: 'First batch run on backup lathe',
      },
    );
    assert.equal(entryRes.status, 201);

    const subQcRes = await apiJson(
      baseUrl,
      opSess,
      'POST',
      `/api/v1/production/work-orders/${winnerWoId}/operations/${winnerOpId}/submit-qc`,
      { batchQty: 10, notes: 'Submitting 10 produced pins to QC' },
    );
    assert.equal(subQcRes.status, 201);
    const inspId = subQcRes.json.data.inspection.id;
    assert.equal((await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${m2Id}`)).json.data.status, 'IDLE');

    // Inspect pending handover in Module 18 -> before inspection, outcomes MUST show qcAcceptedQty = 0
    const outBeforeQc = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${m2Id}/outcomes`);
    assert.equal(outBeforeQc.status, 200);
    assert.equal(outBeforeQc.json.data.kpis.expectedOutputQty, 12);
    assert.equal(outBeforeQc.json.data.kpis.producedGoodQty, 10);
    assert.equal(outBeforeQc.json.data.kpis.operatorScrapQty, 1);
    assert.equal(outBeforeQc.json.data.kpis.varianceQty, -2);
    assert.equal(outBeforeQc.json.data.kpis.qcAcceptedQty, 0, 'Pending uninspected output must NOT count as QC accepted');

    // Complete QC inspection: Accept 8, Reject 2
    const measRes = await apiJson(
      baseUrl,
      qcSess,
      'POST',
      `/api/v1/quality/inspections/${inspId}/measurements`,
      {
        samples: [
          {
            equipmentId: eqRes.json.data.id,
            characteristicSequence: 1,
            sampleIndex: 1,
            measuredNumericValue: 25.0,
          },
        ],
      },
    );
    assert.ok([200, 201].includes(measRes.status));
    assert.equal(
      (await apiJson(baseUrl, qcSess, 'POST', `/api/v1/quality/inspections/${inspId}/submit`, {})).status,
      200,
    );
    assert.equal(
      (
        await apiJson(baseUrl, superSess, 'POST', `/api/v1/quality/inspections/${inspId}/disposition`, {
          decision: 'PARTIAL_ACCEPT',
          acceptedQty: 8,
          reworkQty: 0,
          rejectedQty: 2,
          rejectionReasonCode: 'OD_UNDERSIZE',
          rejectionReasonDescription: '2 pins undersize, 8 pins passed',
        })
      ).status,
      200,
    );

    const outAfterQc = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${m2Id}/outcomes`);
    assert.equal(outAfterQc.status, 200);
    assert.equal(outAfterQc.json.data.kpis.qcAcceptedQty, 8);
    assert.equal(outAfterQc.json.data.kpis.qcRejectedQty, 2);
    assert.equal(outAfterQc.json.data.kpis.qcAcceptedVarianceQty, -4);
    assert.equal(outAfterQc.json.data.kpis.utilizationStatus, 'CALCULATED');

    // Machine with 0 logs returns UNAVAILABLE utilization
    const outMOther = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${mOtherCatId}/outcomes`);
    assert.equal(outMOther.status, 200);
    assert.equal(outMOther.json.data.kpis.utilizationStatus, 'UNAVAILABLE');
    assert.equal(outMOther.json.data.kpis.expectedOutputAvailable, false);

    // 7. Manual Overnight Downtime Attribution (01:15+05:30 => previous calendar date!)
    const nightDtRes = await apiJson(baseUrl, opSess, 'POST', `/api/v1/machines/${mOtherCatId}/downtime`, {
      category: 'SETUP',
      startedAt: '2026-12-12T01:15:00+05:30',
      endedAt: '2026-12-12T01:45:00+05:30',
      reasonDetail: 'Overnight fixture indexing setup',
      resolutionNotes: 'Indexed and zeroed work offset',
    });
    assert.equal(nightDtRes.status, 201);
    assert.equal(nightDtRes.json.data.shiftCodeSnapshot, 'NIGHT_C');
    assert.equal(nightDtRes.json.data.shiftProductionDate, '2026-12-11', '01:15 IST on overnight 22:00-06:00 shift must attribute to previous SHIFT_START_DATE');
    assert.equal(nightDtRes.json.data.durationMinutes, 30);

    // 8. Deactivate -> Reactivate -> Retire Lifecycle & Module 1/25 + RBAC Checks
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/machines/${mOtherCatId}/deactivate`, { reason: 'Temporary relocation' })).status,
      200,
    );
    const inactiveCheck = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${mOtherCatId}`);
    assert.equal(inactiveCheck.json.data.availability.availabilityStatus, 'INACTIVE');
    assert.equal(inactiveCheck.json.data.availability.isAvailableForAssignment, false);

    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/machines/${mOtherCatId}/reactivate`, { reason: 'Relocation completed' })).status,
      200,
    );
    const reactivatedCheck = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/machines/${mOtherCatId}`);
    assert.equal(reactivatedCheck.json.data.isActive, true);
    assert.equal(reactivatedCheck.json.data.availability.availabilityStatus, 'AVAILABLE');

    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/machines/${mOtherCatId}/retire`, { reason: 'Decommissioned end of useful life' })).status,
      200,
    );
    assert.equal(
      (await apiJson(baseUrl, pmSess, 'POST', `/api/v1/machines/${mOtherCatId}/reactivate`, { reason: 'Cannot revive retired' })).status,
      409,
    );

    // Dashboard KPIs
    const dashRes = await apiJson(baseUrl, superSess, 'GET', '/api/v1/dashboard/cockpit');
    assert.equal(dashRes.status, 200);
    assert.ok(Array.isArray(dashRes.json.data.machinesAndMaintenance?.kpis));
    const availKpi = dashRes.json.data.machinesAndMaintenance.kpis.find(
      (k: any) => k.key === 'available_machines',
    );
    assert.ok(availKpi && availKpi.value >= 2);

    // Module 25 Reports & CSV Export
    for (const reportKey of [
      'machine_availability',
      'machine_utilization',
      'machine_downtime_analysis',
      'machine_production_output',
      'machine_expected_vs_actual',
      'machine_breakdown_history',
    ]) {
      const repRes = await apiJson(baseUrl, pmSess, 'GET', `/api/v1/reports/views/${reportKey}`);
      assert.equal(repRes.status, 200, `Expected report ${reportKey} 200, got ${repRes.status}`);
      assert.ok(repRes.json.data.rows.length >= 1, `Expected rows in ${reportKey}`);
    }
    const csvRes = await apiJson(
      baseUrl,
      superSess,
      'GET',
      '/api/v1/reports/views/machine_utilization/export?format=csv',
    );
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.rawText.includes('Machine Code'));
    assert.ok(csvRes.rawText.includes('CNC-M12-02'));

    // RBAC negative enforcement
    assert.equal(
      (await apiJson(baseUrl, opSess, 'POST', '/api/v1/machines', { machineCode: 'DENY-OP', machineName: 'Nope', categoryId: turnCat.id })).status,
      403,
    );
    assert.equal(
      (await apiJson(baseUrl, opSess, 'POST', `/api/v1/machines/${m1Id}/retire`, { reason: 'Denied' })).status,
      403,
    );
    assert.equal((await apiJson(baseUrl, salesSess, 'GET', '/api/v1/machines')).status, 403);
    assert.equal((await apiJson(baseUrl, salesSess, 'GET', `/api/v1/machines/${m1Id}/outcomes`)).status, 403);
  });
});
